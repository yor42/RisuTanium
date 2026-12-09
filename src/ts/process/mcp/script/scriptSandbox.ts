/**
 * The pure-script engine: one Lua state per call, a fixed allowlisted environment (scriptPrelude.ts), a bounded
 * allocator and bounded reads of the result. It runs inside the Worker of script.worker.ts and in Node tests.
 *
 * Invariants:
 * - Everything after `createEngine` uses the raw typed `LuaWasm` API. Nothing goes through wasmoon's string runners,
 *   its file loaders or its value conversion, no JavaScript value, function or proxy enters the Lua state, and the
 *   only function registered with `addFunction` is the allocator, which Lua cannot name. Lua has no bridge to any Worker
 *   API.
 * - Only text chunks load (`luaL_loadbufferx` mode `'t'`).
 * - The module closure of the Worker is exactly the glue `?url`, this file, scriptPrelude.ts and serverToolText.ts (which
 *   imports only a type from mcplib). No storage, database, consent or keystore module may enter it.
 * - Inputs are bounded before any engine work: the source and every string argument together are at most 1 MiB of
 *   UTF-8, so the `_malloc` copies of the input fit the initial linear memory.
 * - 32 MiB of counted Lua heap and 128 MiB of Worker linear memory, both hard: growth past either is refused with a
 *   memory error; only an uncaught memory error ends the call; a request refused by the 128 MiB bound stays refused for
 *   the rest of the call; the bounds are ceilings, and a script under them is not guaranteed to finish.
 * - This file and scriptPrelude.ts stay erasable-only TypeScript (no enum, namespace, parameter property or
 *   angle-bracket cast), so Node can load them with type stripping.
 */
import { LuaFactory } from 'wasmoon'
import type { LuaWasm } from 'wasmoon'
import { PRELUDE_LUA, RUNNER_LUA } from './scriptPrelude'
import { capResult } from '../serverToolText'

export interface ScriptArgSchema {
    type: 'object'
    properties: Record<string, { type: 'string' | 'number' | 'integer' | 'boolean'; description?: string }>
    required?: string[]
}

export interface SandboxRequest {
    type: 'run'
    source: string
    args: Record<string, string | number | boolean>
    schema: ScriptArgSchema
    caps: { heapBytes: number; linearBytes: number; resultBytes: number }
}

export type WorkerReply =
    | { type: 'done'; text: string; cut: boolean }
    | { type: 'fail'; kind: 'memory' | 'lua-error' | 'bad-result' | 'unavailable'; detail: string }

export interface AllocatorStats {
    used: number
    refusedHeap: number
    refusedLinear: number
}

export interface MemoryReport extends AllocatorStats {
    linearBytes: number
}

/** Test-only seams: the production Worker shell never passes them. */
export interface SandboxTestOptions {
    onMemory?(report: MemoryReport): void
    installAllocator?: typeof installBoundedAllocator
}

export interface AllocatorBounds {
    heapBytes: number
    linearBytes: number
}

type SandboxModule = LuaWasm['module'] & { _lua_tolstring(L: number, idx: number, lenPtr: number): number }

/** What the installer needs of the engine, as narrow structural types so a stub needs no cast. */
export interface AllocatorLua {
    module: {
        addFunction: (fn: (ud: number, ptr: number, osize: number, nsize: number) => number, signature: string) => number
        HEAPU8: { buffer: { byteLength: number } }
        _realloc: (ptr: number, size: number) => number
        _free: (ptr: number) => void
    }
    lua_setallocf: (L: number, f: number | null, ud: number | null) => void
    lua_getallocf: (L: number, ud: number | null) => number
}

export interface AllocatorGlobal {
    address: number
    getMemoryUsed: () => number
}

const MIB = 1024 * 1024
const INPUT_BYTES_MAX = MIB
const ERROR_READ_BYTES = 4096
const ERROR_POINTS = 1000
const LUA_ERRMEM = 4
const LUA_TSTRING = 4
const MISMATCH_DETAIL = 'arguments do not match the schema'
const OVERSIZE_DETAIL = 'script input is too large'
const HIDDEN_ERROR_CHARS = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g

function align64k(x: number): number {
    return Math.ceil(x / 65536) * 65536
}

/**
 * The size dlmalloc is asked for: requests under 4 KiB as they are, larger ones rounded up to a power of two. The result
 * is never below `n`. Integer arithmetic, never a logarithm.
 */
export function blockClass(n: number): number {
    return n < 4096 ? n : 2 ** (32 - Math.clz32(n - 1))
}

/**
 * Whether a growing request is refused, and by which bound. `heap` when the counted Lua heap would pass its bound.
 * Otherwise `linear` when one wasm growth step from the current linear size, taken for the request's block class, could
 * pass the linear bound: emscripten grows by at most 1.2x per step, aligned to 64 KiB, and one dlmalloc request adds less
 * than 1 MiB of padding. The rule never decreases when `linearNow` or `nsize` grows.
 */
export function growthRefusal(used: number, delta: number, nsize: number, linearNow: number, bounds: AllocatorBounds): 'heap' | 'linear' | null {
    if (used + delta > bounds.heapBytes) {
        return 'heap'
    }
    const size = blockClass(nsize)
    if (align64k(Math.max(linearNow + size + MIB, linearNow * 1.2)) > bounds.linearBytes) {
        return 'linear'
    }
    return null
}

/**
 * Replaces the state's allocator with the bounded one. The count is seeded from the engine's traced count and stays in
 * Lua's own sizes; the block handed to dlmalloc is the class size. Shrinks and frees are never refused. Returns null
 * unless the state reports the new allocator, and `stats` stays live for the rest of the call.
 */
export function installBoundedAllocator(lua: AllocatorLua, global: AllocatorGlobal, bounds: AllocatorBounds): AllocatorStats | null {
    const L = global.address
    const mod = lua.module
    const stats: AllocatorStats = { used: global.getMemoryUsed(), refusedHeap: 0, refusedLinear: 0 }
    const fn = (_ud: number, ptr: number, osizeRaw: number, nsizeRaw: number): number => {
        // Lua's sizes are unsigned: wasm passes them as i32, and a request of 2 GiB or more is a growth that goes through growthRefusal.
        const osize = osizeRaw >>> 0
        const nsize = nsizeRaw >>> 0
        if (nsize === 0) {
            if (ptr) {
                stats.used -= osize
                mod._free(ptr)
            }
            return 0
        }
        // With a null `ptr`, `osize` is a type tag, not a size.
        const delta = ptr ? nsize - osize : nsize
        if (delta > 0) {
            const refusal = growthRefusal(stats.used, delta, nsize, mod.HEAPU8.buffer.byteLength, bounds)
            if (refusal !== null) {
                if (refusal === 'heap') {
                    stats.refusedHeap++
                } else {
                    stats.refusedLinear++
                }
                return 0
            }
        }
        const block = mod._realloc(ptr, blockClass(nsize))
        if (block) {
            stats.used += delta
        }
        return block
    }
    const pointer = mod.addFunction(fn, 'iiiii')
    lua.lua_setallocf(L, pointer, null)
    return lua.lua_getallocf(L, null) === pointer ? stats : null
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false
    }
    const proto = Object.getPrototypeOf(value)
    return proto === Object.prototype || proto === null
}

function isPositiveInteger(value: unknown): boolean {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

/** `null` when the request is well formed, otherwise the fixed detail of the refusal. */
function requestProblem(req: unknown): string | null {
    if (!isPlainObject(req) || req.type !== 'run' || typeof req.source !== 'string') {
        return MISMATCH_DETAIL
    }
    const { args, schema, caps } = req
    if (!isPlainObject(args) || !isPlainObject(schema) || !isPlainObject(schema.properties) || !isPlainObject(caps)) {
        return MISMATCH_DETAIL
    }
    if (!isPositiveInteger(caps.heapBytes) || !isPositiveInteger(caps.linearBytes) || !isPositiveInteger(caps.resultBytes)) {
        return MISMATCH_DETAIL
    }
    // UTF-8 bytes are never fewer than UTF-16 units, so an oversized text is refused without encoding it.
    let total = req.source.length
    if (total > INPUT_BYTES_MAX) {
        return OVERSIZE_DETAIL
    }
    const encoder = new TextEncoder()
    total = encoder.encode(req.source).length
    for (const key of Object.keys(args)) {
        // A key is copied onto the engine's stack, so its bytes count toward the same ceiling.
        if (key.length > INPUT_BYTES_MAX) {
            return OVERSIZE_DETAIL
        }
        total += encoder.encode(key).length
        const property = Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined
        const value = args[key]
        if (!isPlainObject(property)) {
            return MISMATCH_DETAIL
        }
        if (property.type === 'string' && typeof value === 'string') {
            if (value.length > INPUT_BYTES_MAX) {
                return OVERSIZE_DETAIL
            }
            total += encoder.encode(value).length
        } else if (property.type === 'integer' && typeof value === 'number' && Number.isSafeInteger(value)) {
            continue
        } else if (property.type === 'number' && typeof value === 'number' && Number.isFinite(value)) {
            continue
        } else if (property.type === 'boolean' && typeof value === 'boolean') {
            continue
        } else {
            return MISMATCH_DETAIL
        }
    }
    return total > INPUT_BYTES_MAX ? OVERSIZE_DETAIL : null
}

function clipPoints(text: string, points: number): string {
    return Array.from(text).slice(0, points).join('')
}

function fail(kind: 'memory' | 'lua-error' | 'bad-result' | 'unavailable', detail: string): WorkerReply {
    return { type: 'fail', kind, detail: clipPoints(detail, ERROR_POINTS) }
}

/**
 * Runs one script in a fresh engine and returns exactly one reply. Never throws for a bad request or a Lua failure; a
 * wasm trap or an engine that cannot start rejects, and the Worker shell maps that to `unavailable`.
 */
export async function runSandbox(glueLocation: string, req: SandboxRequest, opts?: SandboxTestOptions): Promise<WorkerReply> {
    if (typeof glueLocation !== 'string' || glueLocation === '') {
        return fail('unavailable', 'the script engine is not available')
    }
    const problem = requestProblem(req)
    if (problem !== null) {
        return fail('unavailable', problem)
    }

    const factory = new LuaFactory(glueLocation)
    const engine = await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
    const global = engine.global
    const lua = global.lua
    const stats = (opts?.installAllocator ?? installBoundedAllocator)(lua, global, { heapBytes: req.caps.heapBytes, linearBytes: req.caps.linearBytes })
    if (stats === null) {
        return fail('unavailable', 'the script engine is not available')
    }
    const module = lua.module as SandboxModule
    try {
        return runLoaded(lua, module, global.address, req)
    } finally {
        opts?.onMemory?.({ ...stats, linearBytes: module.HEAPU8.buffer.byteLength })
    }
}

function runLoaded(lua: LuaWasm, module: SandboxModule, L: number, req: SandboxRequest): WorkerReply {
    const lenPtr = module._malloc(8)
    const encoder = new TextEncoder()

    const loadChunk = (text: string, name: string): number => {
        const bytes = encoder.encode(text)
        const ptr = module._malloc(bytes.length + 1)
        module.HEAPU8.set(bytes, ptr)
        const status = lua.luaL_loadbufferx(L, ptr, bytes.length, name, 't')
        module._free(ptr)
        return status
    }

    const pushText = (text: string): void => {
        const bytes = encoder.encode(text)
        const ptr = module._malloc(bytes.length + 1)
        module.HEAPU8.set(bytes, ptr)
        lua.lua_pushlstring(L, ptr, bytes.length)
        module._free(ptr)
    }

    /** At most `limit` bytes of the string at `idx`, with the string's full length; null when it is not a string. */
    const readString = (idx: number, limit: number): { text: string; len: number } | null => {
        if (lua.lua_type(L, idx) !== LUA_TSTRING) {
            return null
        }
        const ptr = module._lua_tolstring(L, idx, lenPtr)
        const len = module.HEAPU32[lenPtr >> 2]
        const bytes = module.HEAPU8.subarray(ptr, ptr + Math.min(len, limit))
        return { text: new TextDecoder().decode(bytes), len }
    }

    const errorReply = (status: number): WorkerReply => {
        if (status === LUA_ERRMEM) {
            return fail('memory', 'not enough memory')
        }
        const read = readString(-1, ERROR_READ_BYTES)
        if (read === null) {
            return fail('lua-error', 'error value is not text')
        }
        return fail('lua-error', clipPoints(read.text.replace(HIDDEN_ERROR_CHARS, ''), ERROR_POINTS))
    }

    if (loadChunk(PRELUDE_LUA, '=prelude') !== 0 || lua.lua_pcallk(L, 0, 0, 0, 0, null) !== 0) {
        return fail('unavailable', 'the script engine is not available')
    }
    if (loadChunk(RUNNER_LUA, '=runner') !== 0 || lua.lua_pcallk(L, 0, 1, 0, 0, null) !== 0) {
        return fail('unavailable', 'the script engine is not available')
    }

    const loaded = loadChunk(req.source, '=script')
    if (loaded !== 0) {
        return errorReply(loaded)
    }

    lua.lua_createtable(L, 0, Object.keys(req.args).length)
    for (const key of Object.keys(req.args)) {
        const value = req.args[key]
        switch (req.schema.properties[key].type) {
            case 'string':
                pushText(value as string)
                break
            case 'integer':
                lua.lua_pushinteger(L, BigInt(value as number))
                break
            case 'number':
                lua.lua_pushnumber(L, value as number)
                break
            case 'boolean':
                lua.lua_pushboolean(L, value ? 1 : 0)
                break
        }
        lua.lua_setfield(L, -2, key)
    }

    const status = lua.lua_pcallk(L, 2, 2, 0, 0, null)
    if (status !== 0) {
        return errorReply(status)
    }
    const tag = readString(-2, 4)
    if (tag?.text === 's') {
        const limit = req.caps.resultBytes
        const read = readString(-1, limit + 4)
        if (read === null) {
            return fail('bad-result', 'string')
        }
        const part = capResult([{ type: 'text', text: read.text }])[0]
        const capped = part.type === 'text' ? part.text : read.text
        return { type: 'done', text: capped, cut: read.len > limit || capped !== read.text }
    }
    const typeName = readString(-1, 64)
    return fail('bad-result', typeName === null ? 'unknown' : typeName.text)
}

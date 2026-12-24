import type { LuaEngine } from 'wasmoon'

// The lua.h values of LUA_MASKCOUNT and LUA_YIELD, kept here so this eager module imports no wasmoon value; the
// test pins them to wasmoon's `LuaEventMasks.Count` and `LuaReturn.Yield`.
export const LUA_MASK_COUNT = 8
export const LUA_YIELD = 1

/**
 * The longest one synchronous stretch of trigger Lua may run on the main thread. A stretch ends at
 * every task boundary, so time spent waiting on an await never counts.
 */
export const LUA_CALL_BUDGET_MS = 10000

/** The text of the error a stopped script raises inside Lua and the run rejects with. */
export const LUA_STOP_MESSAGE = 'trigger script stopped: ran too long'

// Instructions between two hook firings. A tripped state re-arms itself with count 1.
const HOOK_COUNT = 1000

// Bumped by a microtask queued at each stretch's first firing, so counted time never spans a task boundary.
let epoch = 0

export interface LuaTimeCap {
    /** True from the first firing past the budget; never resets. */
    readonly tripped: boolean
    /** Rejects once, at the trip. Already handled, so it never surfaces as an unhandled rejection. */
    readonly tripSignal: Promise<never>
    /**
     * Fills the single listener slot: it runs synchronously inside the hook at the trip (at once if the
     * cap already tripped). The returned function clears the slot only while it still holds this listener.
     */
    armRun(listener: () => void): () => void
    /** Frees the hook function pointer. Call once, after the engine's `global.close()`. */
    dispose(): void
}

export function luaStopError(): Error {
    return new Error(LUA_STOP_MESSAGE)
}

interface CallbackContextHolder {
    callbackContext?: { address: number }
}

// `typeExtensions` is protected in wasmoon; the function extension's own thread is the only other
// state that Lua calls from JS start on, so it needs the hook as well.
function callbackContextAddresses(global: object): number[] {
    const wrappers = (global as { typeExtensions?: { extension?: CallbackContextHolder }[] }).typeExtensions ?? []
    return wrappers.flatMap((wrapper) => {
        const context = wrapper.extension?.callbackContext
        return context ? [context.address] : []
    })
}

/**
 * Installs the count hook on the engine's global state and its callback context. Once the budget is
 * passed inside one stretch, every non-main Lua state raises the stop error at its next firing; the
 * main state is never raised on, because an error there outside a protected call would abort the
 * wasm module. The hook never closes anything: the owner discards the engine after the stop settles.
 * `onTripSync` runs synchronously inside the hook at the trip, once per cap, whether or not a run is armed
 * and before any microtask; it must only record state: no close and no Lua call. `onTrip` runs in a microtask.
 */
export function installLuaTimeCap(engine: LuaEngine, options: { onTrip: () => void, onTripSync?: () => void }): LuaTimeCap {
    const global = engine.global
    const lua = global.lua
    const globalAddress = global.address
    let tripped = false
    let stamp = -1
    let start = 0
    let slot: (() => void) | undefined
    let rejectSignal: (error: Error) => void = () => undefined
    const tripSignal = new Promise<never>((_, reject) => { rejectSignal = reject })
    tripSignal.catch(() => undefined)

    const callListener = (listener: () => void) => {
        try {
            listener()
        } catch (error) {
            console.error(error)
        }
    }

    const hook = lua.module.addFunction((L: number) => {
        const now = performance.now()
        if (stamp !== epoch) {
            stamp = epoch
            start = now
            queueMicrotask(() => { epoch++ })
        }
        if (!tripped && now - start > LUA_CALL_BUDGET_MS) {
            tripped = true
            if (options.onTripSync) {
                callListener(options.onTripSync)
            }
            if (slot) {
                callListener(slot)
            }
            rejectSignal(luaStopError())
            queueMicrotask(() => callListener(options.onTrip))
        }
        if (tripped && L !== globalAddress) {
            lua.lua_sethook(L, hook, LUA_MASK_COUNT, 1)
            lua.lua_pushstring(L, LUA_STOP_MESSAGE)
            lua.lua_error(L)
        }
    }, 'vii')

    lua.lua_sethook(globalAddress, hook, LUA_MASK_COUNT, HOOK_COUNT)
    const contexts = callbackContextAddresses(global)
    if (contexts.length === 1) {
        lua.lua_sethook(contexts[0], hook, LUA_MASK_COUNT, HOOK_COUNT)
    }
    else {
        console.error(`Lua time cap: expected one callback context, found ${contexts.length}`)
    }

    let disposed = false
    return {
        get tripped() {
            return tripped
        },
        tripSignal,
        armRun(listener) {
            slot = listener
            if (tripped) {
                callListener(listener)
            }
            return () => {
                if (slot === listener) {
                    slot = undefined
                }
            }
        },
        dispose() {
            if (disposed) {
                return
            }
            disposed = true
            lua.module.removeFunction(hook)
        },
    }
}

/**
 * Runs one Lua call and settles with it, unless the cap trips first. A call that settles while its cap
 * is tripped is a trip, whatever it returned or threw: it rejects with the stop error. A synchronous
 * throw of `call` propagates as a rejection of the returned promise.
 */
export async function settleLuaCall<T>(cap: LuaTimeCap | undefined, call: () => T | Promise<T>): Promise<T> {
    const pending = call()
    if (!cap) {
        return await pending
    }
    let value: T
    try {
        value = await Promise.race([pending, cap.tripSignal])
    } catch (error) {
        throw cap.tripped ? luaStopError() : error
    }
    if (cap.tripped) {
        throw luaStopError()
    }
    return value
}

function nextTurn(): Promise<void> {
    return new Promise<void>((resolve) => {
        // Absent in a browser WebView: the executor throws and the promise rejects, as wasmoon's own wait does.
        const schedule = (globalThis as { setImmediate?: (callback: () => void) => unknown }).setImmediate
        if (!schedule) {
            throw new ReferenceError('setImmediate is not defined')
        }
        schedule(resolve)
    })
}

/**
 * Runs module code as wasmoon's `doString` does, except that the loop checks before every later resume
 * that the thread's engine is still open and that the run was not stopped. wasmoon's own loop resumes the
 * chunk after any await, including on an engine that was closed meanwhile, which is a use-after-free.
 * The chunk's return value is not converted (nothing reads it).
 */
export async function runLuaChunk(engine: LuaEngine, code: string, stopped: () => boolean): Promise<void> {
    const global = engine.global
    const thread = global.newThread()
    const index = global.getTop()
    try {
        thread.loadString(code)
        let resumed = thread.resume(0)
        while (resumed.result === LUA_YIELD) {
            if (resumed.resultCount > 0) {
                const last = thread.getValue(-1)
                thread.pop(resumed.resultCount)
                if (last === Promise.resolve(last)) {
                    await last
                }
                else {
                    await nextTurn()
                }
            }
            else {
                await nextTurn()
            }
            if (thread.isClosed() || stopped()) {
                throw luaStopError()
            }
            resumed = thread.resume(0)
        }
        thread.assertOk(resumed.result)
    } finally {
        if (!global.isClosed()) {
            global.remove(index)
        }
    }
}

// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const FOLDER = fileURLToPath(new URL('..', import.meta.url))
const MCP_FOLDER = fileURLToPath(new URL('../..', import.meta.url))

function listTs(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
        .map((entry) => entry.name)
        .sort()
}

const SOURCES = new Map(listTs(FOLDER).map((name) => [name, readFileSync(join(FOLDER, name), 'utf8')]))
const TESTS = new Map(listTs(join(FOLDER, 'tests')).map((name) => [name, readFileSync(join(FOLDER, 'tests', name), 'utf8')]))
const ALL = [...SOURCES.entries()]

function code(name: string): string {
    return (SOURCES.get(name) ?? '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

interface ImportStatement {
    specifier: string
    typeOnly: boolean
}

/** Static, re-exporting, dynamic and require imports of one non-test source. */
function imports(name: string): ImportStatement[] {
    const text = code(name)
    const found: ImportStatement[] = []
    for (const match of text.matchAll(/\b(import|export)\s+(type\s+)?(?:[^'";]*?\bfrom\s+)?['"]([^'"]+)['"]/g)) {
        found.push({ specifier: match[3], typeOnly: match[2] !== undefined })
    }
    for (const match of text.matchAll(/\b(?:import|require)\s*\(\s*['"`]([^'"`]+)['"`]/g)) {
        found.push({ specifier: match[1], typeOnly: false })
    }
    const dynamic = text.match(/\b(?:import|require)\s*\(/g) ?? []
    expect(found.filter((entry) => !entry.typeOnly).length).toBeGreaterThanOrEqual(dynamic.length)
    return found
}

function specifiers(name: string): string[] {
    return [...new Set(imports(name).map((entry) => entry.specifier))].sort()
}

function count(pattern: RegExp): number {
    return ALL.reduce((sum, [name]) => sum + (code(name).match(pattern)?.length ?? 0), 0)
}

describe('A11 what the script folder may contain', () => {
    test('(a) one allocator registration, one allocator swap and one engine factory, all in scriptSandbox.ts', () => {
        for (const pattern of [/\baddFunction\(/g, /\blua_setallocf\(/g, /\bnew LuaFactory\(/g]) {
            expect(count(pattern)).toBe(1)
            expect(code('scriptSandbox.ts').match(pattern)).toHaveLength(1)
        }
    })

    test('(b) no engine hook, memory setter, string runner, blob, CDN, close or global setter', () => {
        const banned = [/setMemoryMax/, /lua_sethook/, /loadString\(/, /doString/, /runSync\(/, /Blob/, /createObjectURL/, /unpkg/, /\.close\(/, /global\.set\(/, /(?<!_)lua_tolstring\(/]
        for (const [name] of ALL) {
            for (const pattern of banned) {
                expect(code(name), `${name} ${pattern}`).not.toMatch(pattern)
            }
        }
    })

    test('(b) nothing in the folder imports scriptings.ts', () => {
        for (const [name] of ALL) {
            expect(specifiers(name).filter((specifier) => /scriptings/.test(specifier)), name).toEqual([])
        }
    })

    test('(c) every Lua chunk is loaded in text mode', () => {
        const calls = code('scriptSandbox.ts').match(/luaL_loadbufferx\([^)]*\)/g) ?? []
        expect(calls.length).toBeGreaterThan(0)
        for (const call of calls) {
            expect(call).toMatch(/'t'\)$/)
        }
    })

    test('(d) the Worker is built from the asset URL and its shell imports the bundled glue', () => {
        expect(code('scriptHost.ts')).toContain(`new Worker(new URL('./script.worker.ts', import.meta.url), { type: 'module' })`)
        expect(specifiers('script.worker.ts')).toContain('wasmoon/dist/glue.wasm?url')
    })

    test('(e) the Worker closure holds exactly the glue URL, the sandbox, the prelude and serverToolText', () => {
        expect(specifiers('script.worker.ts')).toEqual(['./scriptSandbox', 'wasmoon/dist/glue.wasm?url'])
        expect(specifiers('scriptSandbox.ts')).toEqual(['../serverToolText', './scriptPrelude', 'wasmoon'])
        expect(specifiers('scriptPrelude.ts')).toEqual([])
        const toolText = readFileSync(join(MCP_FOLDER, 'serverToolText.ts'), 'utf8')
        const toolImports = toolText.match(/^import\b.*$/gm) ?? []
        expect(toolImports.length).toBeGreaterThan(0)
        for (const line of toolImports) {
            expect(line).toMatch(/^import type\b/)
        }
    })

    test('(e) the host reaches the sandbox only through types and imports nothing from wasmoon', () => {
        const host = imports('scriptHost.ts')
        expect(host.filter((entry) => /wasmoon/.test(entry.specifier))).toEqual([])
        const sandbox = host.filter((entry) => entry.specifier === './scriptSandbox')
        expect(sandbox.length).toBeGreaterThan(0)
        expect(sandbox.every((entry) => entry.typeOnly)).toBe(true)
        expect(specifiers('scriptHost.ts')).toEqual(['../serverToolText', './scriptSandbox'])
    })

    test('the sandbox and prelude stay erasable-only TypeScript', () => {
        for (const name of ['scriptSandbox.ts', 'scriptPrelude.ts']) {
            const text = code(name)
            expect(text, name).not.toMatch(/\benum\s+\w/)
            expect(text, name).not.toMatch(/\bnamespace\s+\w/)
            expect(text, name).not.toMatch(/constructor\s*\([^)]*\b(public|private|protected|readonly)\b/)
            expect(text, name).not.toMatch(/(?:=|\(|,|return)\s*<[A-Za-z][\w<>, ]*>\s*[\w(]/)
        }
    })

    test('no file of the folder holds a literal control or bidi character', () => {
        const invisible = new RegExp('[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f-\\u009f\\u061c\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff]')
        for (const [name, text] of [...ALL, ...TESTS.entries()]) {
            expect(text, name).not.toMatch(invisible)
        }
    })
})

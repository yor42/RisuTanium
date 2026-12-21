/**
 * GUARD (structural; n/a before: the scanned memory modules do not exist on a base without the feature, so most tests fail there
 * on the missing files): the isolation of the assistant memory from the RP memory engine and from the default assistant, read from source text. Type-only imports are erased and
 * allowed. The scan reads `import ... from`, `export ... from` and `import()` specifiers; aliasing evades it, so the request
 * tests (`hybridMemorySend`, `memoryRpIsolation`) carry the behaviour.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { describe, expect, test } from 'vitest'

const SRC_TS = resolve(__dirname, '..', '..', '..')
const UTILITY = resolve(SRC_TS, 'process', 'utility')
const CHRO = resolve(SRC_TS, 'process', 'memory', 'chroMemory')
const MEMORY_MODULES = [resolve(UTILITY, 'memory', 'memorySources.ts'), resolve(UTILITY, 'memory', 'memoryRecall.ts')]
const LIFECYCLE = resolve(UTILITY, 'assistants', 'memoryLifecycle.ts')

function stripComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

/** The module specifiers a source imports at runtime: `import type` and `export type` statements are left out. */
function runtimeSpecifiers(source: string): string[] {
    const text = stripComments(source)
    const found: string[] = []
    for (const match of text.matchAll(/(?:^|[;\n])\s*(import|export)\s+(type\s+)?([^;'"]*?)\s*from\s*['"]([^'"]+)['"]/g)) {
        if (match[2] === undefined) {
            found.push(match[4])
        }
    }
    for (const match of text.matchAll(/(?:^|[;\n])\s*import\s*['"]([^'"]+)['"]/g)) {
        found.push(match[1])
    }
    for (const match of text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) {
        found.push(match[1])
    }
    return found
}

function resolveModule(from: string, specifier: string): string | null {
    if (!specifier.startsWith('.')) {
        return null
    }
    const base = resolve(dirname(from), specifier)
    for (const candidate of [base, `${base}.ts`, `${base}.svelte.ts`, resolve(base, 'index.ts')]) {
        if (existsSync(candidate) && statSync(candidate).isFile()) {
            return candidate
        }
    }
    return null
}

const read = (path: string) => readFileSync(path, 'utf8')
const rel = (path: string) => relative(SRC_TS, path).split(sep).join('/')

function directRuntimeImports(path: string): string[] {
    return runtimeSpecifiers(read(path)).map((specifier) => resolveModule(path, specifier)).filter((resolved): resolved is string => resolved !== null)
}

describe('T-B11: the memory modules import only the allowed set at runtime', () => {
    const allowedChro = ['lexical.ts', 'units.ts', 'chatIndex.ts', 'records.ts'].map((name) => resolve(CHRO, name))
    const allowedLocal = [
        resolve(SRC_TS, 'stores.svelte.ts'),
        resolve(UTILITY, 'assistants', 'assistantModel.ts'),
        resolve(UTILITY, 'assistants', 'memoryModel.ts'),
        resolve(UTILITY, 'conversations', 'conversationModel.ts'),
        resolve(UTILITY, 'conversations', 'conversationStore.ts'),
        resolve(UTILITY, 'conversations', 'memoryEligibility.ts'),
        resolve(UTILITY, 'workspace', 'workspaceMemory.ts'),
        ...MEMORY_MODULES,
    ]

    test.each(MEMORY_MODULES)('%s: every runtime import is allowed', (path) => {
        const imports = directRuntimeImports(path)
        expect(imports.length).toBeGreaterThan(0)
        for (const imported of imports) {
            expect(allowedChro.concat(allowedLocal), rel(imported)).toContain(imported)
        }
    })

    test.each(MEMORY_MODULES)('%s: never names the default assistant or an RP store', (path) => {
        const code = stripComments(read(path))
        expect(code).not.toMatch(/defaultAssistant|defaultUtilityAssistantId/)
        expect(code).not.toMatch(/\.characters\b|\bltm|\bshadow\b|\bmemoryEngine\b|\btraceStore\b|\bvectorPersist\b|\bloreBook|\bloreBooks\b/)
    })

    test('the chat memory modules reached through the allowed ones are only the pure ones', () => {
        const reached = new Set<string>()
        const walk = (path: string): void => {
            for (const imported of directRuntimeImports(path)) {
                if (imported.startsWith(CHRO + sep) && !reached.has(imported)) {
                    reached.add(imported)
                    walk(imported)
                }
            }
        }
        for (const path of MEMORY_MODULES) {
            walk(path)
        }
        expect([...reached].map((path) => rel(path)).sort()).toEqual(
            ['chatIndex.ts', 'dense.ts', 'lexical.ts', 'records.ts', 'units.ts'].map((name) => `process/memory/chroMemory/${name}`).sort(),
        )
    })

    test('the importers of the memory modules are limited to process/utility', () => {
        const importers: string[] = []
        const visit = (dir: string): void => {
            for (const name of readdirSync(dir)) {
                const path = resolve(dir, name)
                if (statSync(path).isDirectory()) {
                    visit(path)
                }
                else if (/\.(ts|svelte)$/.test(name) && !MEMORY_MODULES.includes(path)) {
                    if (/utility\/memory\/memory(Recall|Sources)|\.\/memory\/memory(Recall|Sources)/.test(stripComments(read(path)))) {
                        importers.push(rel(path))
                    }
                }
            }
        }
        visit(SRC_TS)
        expect(importers.length).toBeGreaterThan(0)
        for (const importer of importers) {
            expect(importer.startsWith('process/utility/'), importer).toBe(true)
        }
    })
})

describe('T-B11: the delete step module stays out of the Utility graph', () => {
    test('the runtime import closure of memoryLifecycle holds neither assistantLifecycle nor the Utility conversation module', () => {
        const seen = new Set<string>()
        const walk = (path: string): void => {
            for (const imported of directRuntimeImports(path)) {
                if (!seen.has(imported)) {
                    seen.add(imported)
                    walk(imported)
                }
            }
        }
        walk(LIFECYCLE)

        const names = [...seen].map((path) => rel(path))
        expect(names.length).toBeGreaterThan(0)
        expect(names).not.toContain('process/utility/assistants/assistantLifecycle.ts')
        expect(names).not.toContain('process/utility/utilityConversation.svelte.ts')
    })
})

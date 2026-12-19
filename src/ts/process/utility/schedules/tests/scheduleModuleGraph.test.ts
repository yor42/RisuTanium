/**
 * T8: the static value imports of the restore step, the claim registry and the ledger rules. The recovery screen's module graph
 * reaches the restore step, so it must stay free of the store layers, the database, the model list and the platform transport.
 * Type-only imports are erased and dynamic `import()` is lazy, so neither counts. The mutants "the registry imports the platform
 * transport eagerly" and "the restore step imports the claim port" turn these red.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

const DIR = resolve(process.cwd(), 'src/ts/process/utility/schedules')

function source(name: string): string {
    return readFileSync(resolve(DIR, name), 'utf8')
}

/** The module specifiers of the static imports that survive compilation: `import type ...` and comments are skipped. */
function valueImports(name: string): string[] {
    const code = source(name).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    const found: string[] = []
    for (const match of code.matchAll(/^import\s+(?!type\b)(?:[\s\S]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)) {
        found.push(match[1])
    }
    return found.sort()
}

function dynamicImports(name: string): string[] {
    const code = source(name).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    return [...new Set([...code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)].map((match) => match[1]))].sort()
}

describe('the restore step module graph', () => {
    test('the restore step value-imports the registry and the state module only and loads the Node arm store on demand', () => {
        expect(valueImports('scheduleRestoreClear.ts')).toEqual(['./scheduleClaimRegistry', './scheduleState'])
        expect(dynamicImports('scheduleRestoreClear.ts')).toEqual(['./remindArmsLocal', 'src/ts/android/schedHost'])
    })

    test('the host accessor value-imports the host bridge only and imports nothing on demand', () => {
        const code = readFileSync(resolve(process.cwd(), 'src/ts/android/schedHost.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
        const imports = [...code.matchAll(/^import\s+(?!type\b)(?:[\s\S]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((match) => match[1])
        expect(imports).toEqual(['./hostBridge'])
        expect([...code.matchAll(/\bimport\(/g)]).toHaveLength(0)
    })

    test('the registry value-imports the ledger rules and the state module only, and loads the transport on demand', () => {
        expect(valueImports('scheduleClaimRegistry.ts')).toEqual(['./scheduleLedger', './scheduleState'])
        expect(dynamicImports('scheduleClaimRegistry.ts')).toEqual(['src/ts/storage/tauriByteTransport'])
    })

    test('the ledger rules import nothing at run time', () => {
        expect(valueImports('scheduleLedger.ts')).toEqual([])
        expect(dynamicImports('scheduleLedger.ts')).toEqual([])
    })

    test('the state module reaches the store only on demand', () => {
        expect(valueImports('scheduleState.ts')).toEqual(['./scheduleRecordGuard'])
        expect(dynamicImports('scheduleState.ts')).toEqual(['src/ts/storage/store/appStore'])
    })

    test('the restore step reaches neither the runner, its events nor the Utility conversation', () => {
        const reached = ['scheduleRestoreClear.ts', 'scheduleClaimRegistry.ts', 'scheduleLedger.ts', 'scheduleState.ts']
        for (const name of reached) {
            for (const specifier of [...valueImports(name), ...dynamicImports(name)]) {
                expect(specifier).not.toMatch(/scheduledRun|scheduleRunEvents|scheduleDue|scheduleRunTarget|utilityConversation|utilityRuns/)
            }
        }
    })

    test('the import scanner sees a multi-line value import and skips a type import', () => {
        const probe = 'import type { A } from \'./a\'\nimport {\n    b,\n    type C,\n} from \'./b\'\nimport \'./c\'\n'
        const found = [...probe.matchAll(/^import\s+(?!type\b)(?:[\s\S]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((match) => match[1])
        expect(found).toEqual(['./b', './c'])
    })
})

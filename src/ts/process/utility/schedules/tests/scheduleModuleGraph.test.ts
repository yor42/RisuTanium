/**
 * T8: the static value imports of the restore step, the claim registry and the ledger rules. The recovery screen's module graph
 * reaches the restore step, so it must stay free of the store layers, the database, the model list and the platform transport.
 * Type-only imports are erased and dynamic `import()` is lazy, so neither counts. The mutants "the registry imports the platform
 * transport eagerly" and "the restore step imports the claim port" turn these red.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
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
        expect(dynamicImports('scheduleRestoreClear.ts')).toEqual(['../../../plugins/apiV3/runnerPluginConsent.svelte', './remindArmsLocal', './remindServer', './toolPausesFile', 'src/ts/android/remindHost', 'src/ts/android/schedHost'])
    })

    test('the server reminder module stays light and loads the transport on demand', () => {
        expect(valueImports('remindServer.ts')).toEqual(['./scheduleState', 'src/ts/storage/store2/baselineStamp'])
        expect(dynamicImports('remindServer.ts')).toEqual(['./nodeRunnerTransport'])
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

    test('the state module reaches the store and the Node backend only on demand', () => {
        expect(valueImports('scheduleState.ts')).toEqual(['./scheduleRecordGuard'])
        expect(dynamicImports('scheduleState.ts')).toEqual(['./scheduleStateNode', 'src/ts/storage/store/appStore'])
    })

    test('the notice rules import nothing at run time', () => {
        expect(valueImports('scheduleNotices.ts')).toEqual([])
        expect(dynamicImports('scheduleNotices.ts')).toEqual([])
    })

    test('no schedule module value-imports the Node backend, so the restore step never reaches its transport', () => {
        for (const name of readdirSync(DIR).filter((file) => file.endsWith('.ts'))) {
            expect(valueImports(name), name).not.toContain('./scheduleStateNode')
        }
    })

    test('the Node backend value-imports the ledger rules, the notice rules and the rate-limit helper only', () => {
        expect(valueImports('scheduleStateNode.ts')).toEqual(['./nodeRunnerGate', './scheduleLedger', './scheduleNotices', 'src/ts/storage/store/nodeHttpStore'])
        expect(dynamicImports('scheduleStateNode.ts')).toEqual(['src/ts/storage/store/appStore'])
    })

    test('the gate holder imports nothing', () => {
        expect(valueImports('nodeRunnerGate.ts')).toEqual([])
        expect(dynamicImports('nodeRunnerGate.ts')).toEqual([])
    })

    test('the revision signal imports nothing', () => {
        expect(valueImports('nodeStateRevision.ts')).toEqual([])
        expect(dynamicImports('nodeStateRevision.ts')).toEqual([])
    })

    test('the runner note statically imports only the gate and reaches the transport and the store on demand', () => {
        expect(valueImports('nodeRunnerNote.ts')).toEqual(['./nodeRunnerGate'])
        expect(dynamicImports('nodeRunnerNote.ts')).toEqual(['./nodeRunnerTransport', 'src/ts/storage/store/appStore'])
    })

    test('the restore step reaches neither the runner, its events nor the Utility conversation', () => {
        const reached = ['scheduleRestoreClear.ts', 'scheduleClaimRegistry.ts', 'scheduleLedger.ts', 'scheduleState.ts', 'toolPausesFile.ts', 'remindServer.ts']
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
describe('A2-T37 the revocation, reconcile and wiring modules', () => {
    const relative = (name: string): string[] => valueImports(name).filter((specifier) => specifier.startsWith('./')).map((specifier) => `${specifier.slice(2)}.ts`)

    test('the revocation channel value-imports the host wrapper and the event door only', () => {
        expect(valueImports('scheduleRevoke.ts')).toEqual(['./scheduleRunEvents', 'src/ts/android/schedHost'])
    })

    test('the reconcile has the preparer injected and imports neither the preparer nor the wiring', () => {
        const imported = relative('scheduleReconcile.ts')
        expect(imported).toContain('scheduleRevoke.ts')
        expect(imported).not.toContain('schedulePrepare.ts')
        expect(imported).not.toContain('scheduleNativeSync.ts')
    })

    test('the commands reach the revocation channel but not the reconcile, the preparer or the wiring', () => {
        const imported = relative('runCommands.ts')
        expect(imported).toContain('scheduleRevoke.ts')
        for (const name of ['scheduleReconcile.ts', 'schedulePrepare.ts', 'scheduleNativeSync.ts']) {
            expect(imported).not.toContain(name)
        }
    })

    test('only the boot imports the wiring, and only on demand; no other module value-imports it', () => {
        expect(dynamicImports('scheduledRunBoot.ts')).toContain('./scheduleNativeSync')
        expect(valueImports('scheduledRunBoot.ts')).not.toContain('./scheduleNativeSync')
        for (const name of readdirSync(DIR).filter((file) => file.endsWith('.ts'))) {
            expect(valueImports(name), name).not.toContain('./scheduleNativeSync')
        }
    })

    test('T11 the shared runner status value-imports the event door only', () => {
        expect(valueImports('scheduleRunnerStatus.ts')).toEqual(['./scheduleRunEvents'])
    })

    test('T11 the report listener reaches neither the run commands, the runner nor its boot, however deep the relative imports go', () => {
        const closure = new Set<string>()
        const walk = (name: string): void => {
            if (closure.has(name)) {
                return
            }
            closure.add(name)
            for (const specifier of [...valueImports(name), ...dynamicImports(name)].filter((found) => found.startsWith('./'))) {
                walk(`${specifier.slice(2)}.ts`)
            }
        }
        walk('runNotices.ts')
        expect(closure.has('scheduleRunEvents.ts')).toBe(true)
        for (const forbidden of ['runCommands.ts', 'scheduledRun.ts', 'scheduledRunBoot.ts']) {
            expect(closure.has(forbidden), forbidden).toBe(false)
        }
    })

    test('the value imports among the schedule modules form no cycle', () => {
        const names = readdirSync(DIR).filter((file) => file.endsWith('.ts'))
        const edges = new Map(names.map((name) => [name, relative(name).filter((target) => names.includes(target))]))
        const state = new Map<string, 'open' | 'done'>()
        const path: string[] = []
        const visit = (name: string): string[] | null => {
            if (state.get(name) === 'done') {
                return null
            }
            if (state.get(name) === 'open') {
                return [...path.slice(path.indexOf(name)), name]
            }
            state.set(name, 'open')
            path.push(name)
            for (const next of edges.get(name) ?? []) {
                const found = visit(next)
                if (found !== null) {
                    return found
                }
            }
            path.pop()
            state.set(name, 'done')
            return null
        }
        for (const name of names) {
            expect(visit(name), `a cycle through ${name}`).toBeNull()
        }
    })
})

describe('T3b-39 the unattended-run modules reach no platform module through static imports', () => {
    const ROOT = process.cwd()
    const strip = (code: string): string => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

    /** The module specifiers of the static value imports and re-exports of one file (type-only ones are erased by the compiler). */
    function staticValueSpecifiers(file: string): string[] {
        const code = strip(readFileSync(file, 'utf8'))
        const found = [...code.matchAll(/^import\s+(?!type\b)(?:[\s\S]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((match) => match[1])
        for (const match of code.matchAll(/^export\s+(?!type\b)(?:\*|\{[\s\S]*?\})\s+from\s+['"]([^'"]+)['"]/gm)) {
            found.push(match[1])
        }
        return found
    }

    /** The file a relative or `src/` specifier names, or null for a package (outside the repository's own graph). */
    function resolveSpecifier(from: string, specifier: string): string | null {
        const base = specifier.startsWith('src/') ? resolve(ROOT, specifier) : specifier.startsWith('.') ? resolve(dirname(from), specifier) : null
        if (base === null) {
            return null
        }
        for (const candidate of [`${base}.ts`, `${base}.svelte.ts`, join(base, 'index.ts'), base]) {
            if (candidate.endsWith('.ts') && existsSync(candidate) && statSync(candidate).isFile()) {
                return candidate
            }
        }
        return null
    }

    /** The first static value-import chain from `entry` to a file named `target`, or null. */
    function chainTo(entry: string, target: RegExp): string[] | null {
        const seen = new Set<string>()
        const visit = (file: string, path: string[]): string[] | null => {
            if (seen.has(file)) {
                return null
            }
            seen.add(file)
            const here = [...path, relative(ROOT, file).replaceAll('\\', '/')]
            if (target.test(file.replaceAll('\\', '/'))) {
                return here
            }
            for (const specifier of staticValueSpecifiers(file)) {
                const next = resolveSpecifier(file, specifier)
                if (next !== null) {
                    const found = visit(next, here)
                    if (found !== null) {
                        return found
                    }
                }
            }
            return null
        }
        return visit(entry, [])
    }

    const PLATFORM = /src\/ts\/platform\.ts$/
    const NODE_RUN = [
        resolve(ROOT, 'src/ts/process/mcp/unattended.ts'),
        resolve(DIR, 'schedTools.ts'),
        resolve(DIR, 'unattendedRun.ts'),
    ]

    test.each(NODE_RUN)('%s reaches no platform.ts however deep its static value imports go', (entry) => {
        expect(chainTo(entry, PLATFORM)).toBeNull()
    })

    test('the walker finds a platform import where one exists (the page-side report module reads the notification probe lazily, never statically)', () => {
        expect(chainTo(resolve(DIR, 'pageCanNotify.ts'), PLATFORM)).not.toBeNull()
        expect(valueImports('scheduleToolReport.ts')).not.toContain('./pageCanNotify')
        expect(dynamicImports('scheduleToolReport.ts')).toContain('./pageCanNotify')
        expect(dynamicImports('scheduleToolReport.ts')).toContain('src/ts/platform')
    })

    test('T12 the held-runs store value-imports the language table and the toast host only; its static closure reaches no folder undo module or component, and the carrier loads it on demand', () => {
        expect(valueImports('heldRunChanges.svelte.ts')).toEqual(['src/lang', 'src/ts/toast/toastHost.svelte'])
        expect(valueImports('scheduleToolReport.ts')).not.toContain('./heldRunChanges.svelte')
        expect(dynamicImports('scheduleToolReport.ts')).toContain('./heldRunChanges.svelte')
        const files = new Set<string>()
        const components: string[] = []
        const visit = (file: string): void => {
            if (files.has(file)) {
                return
            }
            files.add(file)
            for (const specifier of staticValueSpecifiers(file)) {
                const next = resolveSpecifier(file, specifier)
                if (next !== null) {
                    visit(next)
                } else if (specifier.endsWith('.svelte')) {
                    components.push(specifier)
                }
            }
        }
        visit(resolve(DIR, 'heldRunChanges.svelte.ts'))
        expect(files.size).toBeGreaterThan(1)
        expect([...files].map((file) => relative(ROOT, file).replaceAll('\\', '/')).filter((file) => /folderUndo|folderUndoRun/.test(file))).toEqual([])
        expect(components).toEqual([])
    })

    test('the walker sees a multi-line re-export and skips a type-only one', () => {
        const probe = "export type { A } from './a'\nexport {\n    b,\n} from './b'\nexport * from './c'\n"
        const found = [...probe.matchAll(/^export\s+(?!type\b)(?:\*|\{[\s\S]*?\})\s+from\s+['"]([^'"]+)['"]/gm)].map((match) => match[1])
        expect(found).toEqual(['./b', './c'])
    })

    test('T11 the report listener and the Node intake host reach neither the run commands, the runner nor its boot, dynamic imports included', () => {
        for (const entry of ['runNotices.ts', 'nodeIntakeHost.ts']) {
            const closure = new Set<string>()
            const walk = (name: string): void => {
                if (closure.has(name)) {
                    return
                }
                closure.add(name)
                for (const specifier of [...valueImports(name), ...dynamicImports(name)].filter((found) => found.startsWith('./'))) {
                    walk(`${specifier.slice(2)}.ts`)
                }
            }
            walk(entry)
            expect(closure.has('scheduleToolReport.ts'), `${entry} reaches the report module`).toBe(true)
            for (const forbidden of ['runCommands.ts', 'scheduledRun.ts', 'scheduledRunBoot.ts']) {
                expect(closure.has(forbidden), `${entry} reaches ${forbidden}`).toBe(false)
            }
        }
    })
})

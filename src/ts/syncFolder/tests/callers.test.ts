// @vitest-environment node
/**
 * Who may reach a Sync (T1-CALLERS), over the real source files. Only `src/ts/syncFolder/**` and `src/ts/drive/sync/**` import
 * the entries of a Sync or name a `sync_folder_` command, and the flow and the components of the feature are imported
 * statically only by themselves. The flow is loaded only by the settings row, which a build that offers no sync folder never
 * shows, so such a build starts none. A compatibility guard: it passes on the
 * current tree and fails when a forbidden import is added.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, posix, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { syncFolderOffered } from '../offered'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

/** Paths are relative to `src`, with forward slashes. */
const ENTRY_HOLDERS = ['ts/syncFolder/', 'ts/drive/sync/']
const LAZY_HOLDERS = ['ts/syncFolder/', 'lib/SyncFolder/']

/** A module of which any value import reaches a Sync. */
const ENTRY_MODULES = ['ts/drive/sync/syncRun', 'ts/drive/sync/syncClean', 'ts/drive/sync/syncCheck', 'ts/drive/sync/devSyncSandbox']
/** A module of which only these names are entries. */
const ENTRY_NAMES: Readonly<Record<string, readonly string[]>> = {
    'ts/drive/sync/syncKeys': ['initFolder', 'rewrap'],
    'ts/drive/sync/pageDeps': ['syncOnPage'],
}
const isFlow = (target: string): boolean => /^ts\/syncFolder\/flow(\.svelte)?$/.test(target)
/** Loaded with `await import` only, outside their own folders. */
const isLazyModule = (target: string): boolean => isFlow(target) || target.startsWith('lib/SyncFolder/')
/** The only file outside the feature that loads the flow. */
const FLOW_LOADER = 'lib/SettingsShell/data/DataSyncFolderRow.svelte'

interface Import {
    readonly specifier: string
    readonly dynamic: boolean
    /** Null for a namespace, a side effect, a star re-export or a dynamic import: any name may be taken. */
    readonly names: readonly string[] | null
}

function scriptOf(path: string, text: string): string {
    if (!path.endsWith('.svelte')) {
        return text
    }
    const scripts = [...text.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(match => match[1])
    // A dynamic import in the markup is no part of a script block.
    const markup = [...text.replace(/<script[^>]*>[\s\S]*?<\/script>/g, '').matchAll(/\bimport\(\s*['"][^'"]+['"]\s*\)/g)].map(match => match[0])
    return [...scripts, ...markup].join('\n')
}

/** The runtime imports of a source: type-only imports and re-exports are erased and reach nothing. */
function importsOf(path: string, text: string): Import[] {
    const found: Import[] = []
    const source = ts.createSourceFile(path, scriptOf(path, text), ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
    const add = (specifier: ts.Expression | undefined, names: readonly string[] | null, dynamic = false): void => {
        if (specifier !== undefined && ts.isStringLiteralLike(specifier)) {
            found.push({ specifier: specifier.text, names, dynamic })
        }
    }
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node)) {
            const clause = node.importClause
            if (clause === undefined) {
                add(node.moduleSpecifier, null)
            } else if (!clause.isTypeOnly) {
                const bindings = clause.namedBindings
                if (bindings !== undefined && ts.isNamespaceImport(bindings)) {
                    add(node.moduleSpecifier, null)
                } else {
                    const elements = bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements : []
                    const named = elements.filter(element => !element.isTypeOnly)
                        .map(element => (element.propertyName ?? element.name).text)
                    const names = clause.name === undefined ? named : ['default', ...named]
                    if (names.length > 0) {
                        add(node.moduleSpecifier, names)
                    }
                }
            }
        } else if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
            const clause = node.exportClause
            if (clause === undefined || ts.isNamespaceExport(clause)) {
                add(node.moduleSpecifier, null)
            } else {
                const names = clause.elements.filter(element => !element.isTypeOnly).map(element => (element.propertyName ?? element.name).text)
                if (names.length > 0) {
                    add(node.moduleSpecifier, names)
                }
            }
        } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
            add(node.arguments[0], null, true)
        }
        ts.forEachChild(node, visit)
    }
    visit(source)
    return found
}

/** The module a specifier names, without its extension; null for a package. */
function targetOf(from: string, specifier: string): string | null {
    const path = specifier.startsWith('.') ? posix.join(posix.dirname(from), specifier)
        : specifier.startsWith('src/') ? specifier.slice(4) : specifier.startsWith('/src/') ? specifier.slice(5) : null
    return path === null ? null : path.replace(/\?.*$/, '').replace(/\.ts$/, '')
}

const within = (path: string, folders: readonly string[]): boolean => folders.some(folder => path.startsWith(folder))

/** What `path` does that its folder may not. */
function violationsOf(path: string, text: string): string[] {
    const found: string[] = []
    // Every path and command that could be forbidden spells this, so other files need no parse.
    if (!/syncRun|syncClean|syncCheck|devSyncSandbox|syncKeys|pageDeps|syncFolder|SyncFolder|sync_folder_/.test(text)) {
        return found
    }
    const mayReach = within(path, ENTRY_HOLDERS)
    if (!mayReach && /['"`]sync_folder_\w+/.test(text)) {
        found.push('names a sync_folder_ command')
    }
    for (const entry of importsOf(path, text)) {
        const target = targetOf(path, entry.specifier)
        if (target === null) {
            continue
        }
        const names = ENTRY_NAMES[target]
        const reaches = ENTRY_MODULES.includes(target) || (names !== undefined && (entry.names === null || entry.names.some(name => names.includes(name))))
        if (!mayReach && reaches) {
            found.push(`imports ${target}`)
        }
        if (!entry.dynamic && isLazyModule(target) && !within(path, LAZY_HOLDERS)) {
            found.push(`statically imports ${target}`)
        }
        if (entry.dynamic && isFlow(target) && path !== FLOW_LOADER && !within(path, LAZY_HOLDERS)) {
            found.push(`loads ${target}`)
        }
    }
    return found
}

function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) {
            return sourceFiles(path)
        }
        return /\.(ts|js|svelte)$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : []
    })
}

afterEach(() => {
    vi.unstubAllEnvs()
})

describe('T1-CALLERS: nothing else reaches a Sync', () => {
    const files = sourceFiles(SRC).map(path => relative(SRC, path).replace(/\\/g, '/'))

    test('the scan sees the real files', () => {
        expect(files).toContain('ts/drive/sync/syncRun.ts')
        expect(files).toContain('ts/syncFolder/answers.ts')
        expect(files).toContain('App.svelte')
        expect(importsOf('ts/drive/sync/devSyncSandbox.ts', readFileSync(join(SRC, 'ts/drive/sync/devSyncSandbox.ts'), 'utf8'))
            .map(entry => targetOf('ts/drive/sync/devSyncSandbox.ts', entry.specifier))).toContain('ts/drive/sync/syncRun')
    })

    test('no file outside the two folders imports an entry, names a command or statically imports the flow or a component', () => {
        const found = files.flatMap(path => violationsOf(path, readFileSync(join(SRC, path), 'utf8')).map(what => `${path} ${what}`))
        expect(found).toEqual([])
    }, 60000)

    test.each([
        ['a static import of the run from a page', 'lib/Setting/Pages/Page.svelte', "<script lang=\"ts\">\n    import { syncRun } from 'src/ts/drive/sync/syncRun'\n</script>"],
        ['a relative import from a settings module', 'ts/setting/data.ts', "import { syncRun } from '../drive/sync/syncRun'"],
        ['a dynamic import', 'ts/setting/data.ts', "const run = await import('src/ts/drive/sync/syncCheck')"],
        ['an import in the markup', 'lib/Page.svelte', "{#await import('src/ts/drive/sync/syncClean') then clean}{/await}"],
        ['a re-export', 'ts/barrel.ts', "export * from './drive/sync/syncRun'"],
        ['the set-up of a folder', 'ts/setting/data.ts', "import { initFolder as start } from '../drive/sync/syncKeys'"],
        ['the password change', 'ts/setting/data.ts', "import { rewrap } from '../drive/sync/syncKeys'"],
        ['the clean-up', 'ts/setting/data.ts', "import { syncCleanList } from '../drive/sync/syncClean'"],
        ['a namespace of the keys', 'ts/setting/data.ts', "import * as keys from '../drive/sync/syncKeys'"],
        ['the page entry', 'ts/setting/data.ts', "import { syncOnPage } from '../drive/sync/pageDeps'"],
        ['a command', 'ts/setting/data.ts', "void invoke('sync_folder_status')"],
        ['the flow', 'lib/SettingsShell/data/Row.svelte', "<script lang=\"ts\">\n    import { startSync } from '../../../ts/syncFolder/flow.svelte'\n</script>"],
        ['a shortcut that loads the flow', 'ts/hotkey.ts', "const start = async () => (await import('./syncFolder/flow.svelte')).pressSync()"],
        ['a component', 'App.svelte', "<script lang=\"ts\">\n    import SyncHost from './lib/SyncFolder/SyncHost.svelte'\n</script>"],
    ])('the scan sees %s', (_what, path, text) => {
        expect(violationsOf(path, text)).not.toEqual([])
    })

    test.each([
        ['a type import', 'ts/setting/data.ts', "import type { SyncDid } from '../drive/sync/syncRun'\nimport { type SyncResult } from '../drive/sync/syncRun'"],
        ['another name of the keys', 'ts/setting/data.ts', "import { openFolder } from '../drive/sync/syncKeys'"],
        ['a lazy load of a component', 'App.svelte', "<script lang=\"ts\">\n    const load = () => import('./lib/SyncFolder/SyncHost.svelte')\n</script>"],
        ['the lazy load of the flow by the settings row', FLOW_LOADER, "<script lang=\"ts\">\n    const load = () => import('src/ts/syncFolder/flow.svelte')\n</script>"],
        ['a component that imports the flow', 'lib/SyncFolder/SyncHost.svelte', "<script lang=\"ts\">\n    import { flow } from '../../ts/syncFolder/flow.svelte'\n</script>"],
        ['the sync folder itself', 'ts/syncFolder/flow.svelte.ts', "import { syncRun } from '../drive/sync/syncRun'"],
    ])('the scan allows %s', (_what, path, text) => {
        expect(violationsOf(path, text)).toEqual([])
    })
})

describe('the wiring of the flow', () => {
    // The flow's own tests bring their own ports, so only this sees a port that skips the guard of the page.
    test.each([
        'deps: page.syncPageDeps,',
        'run: page.syncOnPage,',
        'landed: commit.pageHoldsLandedPull,',
        'flush: page.savePageQuietly,',
        'finishLanded: page.keepLandedPage,',
        'check: check.syncCheck,',
        'cleanList: clean.syncCleanList,',
        'cleanApply: clean.syncCleanApply,',
        'rewrap: keys.rewrap,',
    ])('the page hands it `%s`', line => {
        const text = readFileSync(join(SRC, 'ts/syncFolder/flow.svelte.ts'), 'utf8')
        const ports = text.slice(text.indexOf('async function appPorts()'))
        expect(ports.split(/\r?\n/).map(row => row.trim())).toContain(line)
        expect(ports).toContain("const page = await import('../drive/sync/pageDeps')")
        expect(ports).toContain("const commit = await import('../drive/sync/pullCommit')")
        expect(ports).toContain("const keys = await import('../drive/sync/syncKeys')")
        expect(ports).toContain("const clean = await import('../drive/sync/syncClean')")
        expect(ports).toContain("const check = await import('../drive/sync/syncCheck')")
    })
})

describe('the gate', () => {
    test.each([[true, true], [false, false]])('DEV %s: offered %s', (dev, offered) => {
        vi.stubEnv('DEV', dev)
        expect(syncFolderOffered()).toBe(offered)
    })
})

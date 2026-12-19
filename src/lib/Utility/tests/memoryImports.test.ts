/**
 * T-1d: what the memory screens' modules may import. (i) The runtime-import closure of `src/lib/Utility/memory/*` reaches
 * neither `utilityConversation.svelte.ts` nor `assistantLifecycle.ts`. (ii) Each module there imports no `defaultAssistant` and
 * takes only `DBState` from `stores.svelte`. (iii) A component under `src/lib/Utility/memory/` or `src/lib/Manager/` reaches the
 * writers and dialogs only through `memoryActions`, never by importing the requests or the raw writers itself. These are
 * compatibility guards: they pass on the current tree and fail when a forbidden import is added.
 */
import { describe, expect, test } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const MEMORY_DIR = join(SRC, 'lib/Utility/memory')
const HOST_DIRS = [MEMORY_DIR, join(SRC, 'lib/Manager')]

const FORBIDDEN_FILES = ['utilityConversation.svelte.ts', 'assistantLifecycle.ts']
const FORBIDDEN_DIRECT = [
    'requestLegacyAnswer', 'requestInclude', 'requestConfirm', 'enableAssistantMemory', 'deleteNote', 'clearAssistantNotes',
    'changeLegacyChoice', 'setRecallCount',
]

function filesOf(dir: string, pattern: RegExp): string[] {
    if (!existsSync(dir)) {
        return []
    }
    return readdirSync(dir).filter((name) => pattern.test(name) && statSync(join(dir, name)).isFile()).map((name) => join(dir, name))
}

/** Strips comments so a mention in prose is not an import. */
function code(file: string): string {
    return readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

interface Import {
    specifier: string
    names: string[]
}

/** Runtime imports of a file: static `import`/`export ... from` without `import type`, and dynamic `import('...')`. */
function runtimeImports(file: string): Import[] {
    const text = code(file)
    const found: Import[] = []
    for (const match of text.matchAll(/^\s*(import|export)\s+(?!type\b)([^;'"]*?)\s*from\s*['"]([^'"]+)['"]/gm)) {
        const names = match[2].replace(/[{}*]/g, ' ').split(',').map((part) => part.trim().split(/\s+as\s+/)[0].trim()).filter((name) => name !== '' && !name.startsWith('type '))
        found.push({ specifier: match[3], names })
    }
    for (const match of text.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)) {
        found.push({ specifier: match[1], names: [] })
    }
    for (const match of text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) {
        found.push({ specifier: match[1], names: [] })
    }
    return found
}

function resolveSpecifier(from: string, specifier: string): string | null {
    let base: string
    if (specifier.startsWith('.')) {
        base = resolve(dirname(from), specifier)
    }
    else if (specifier.startsWith('src/')) {
        base = join(SRC, specifier.slice(4))
    }
    else {
        return null
    }
    for (const candidate of [base, `${base}.ts`, `${base}.svelte.ts`, `${base}.svelte`, join(base, 'index.ts')]) {
        if (existsSync(candidate) && statSync(candidate).isFile()) {
            return candidate
        }
    }
    return null
}

function closureOf(roots: string[]): Set<string> {
    const seen = new Set<string>()
    const queue = [...roots]
    while (queue.length > 0) {
        const file = queue.pop() as string
        if (seen.has(file)) {
            continue
        }
        seen.add(file)
        if (!/\.(ts|svelte)$/.test(file)) {
            continue
        }
        for (const entry of runtimeImports(file)) {
            const next = resolveSpecifier(file, entry.specifier)
            if (next !== null) {
                queue.push(next)
            }
        }
    }
    return seen
}

describe('the memory modules', () => {
    const modules = filesOf(MEMORY_DIR, /\.(ts|svelte)$/).filter((file) => !/\.test\.ts$/.test(file))

    test('the directory has the engine modules (the scan sees real files)', () => {
        for (const name of ['memoryDialogs.svelte.ts', 'memoryRefusalKey.ts', 'assistantMemoryView.ts', 'memoryActions.ts']) {
            expect(modules.map((file) => file.slice(MEMORY_DIR.length + 1))).toContain(name)
        }
    })

    test('(i) the runtime closure contains neither utilityConversation.svelte.ts nor assistantLifecycle.ts', () => {
        const closure = [...closureOf(modules)].map((file) => file.replace(/\\/g, '/'))
        for (const forbidden of FORBIDDEN_FILES) {
            expect(closure.filter((file) => file.endsWith(`/${forbidden}`)), forbidden).toEqual([])
        }
    })

    test('(ii) no module imports defaultAssistant, and stores.svelte is read for DBState only', () => {
        for (const file of modules) {
            for (const entry of runtimeImports(file)) {
                expect(entry.names, file).not.toContain('defaultAssistant')
                if (/(^|\/)stores\.svelte$/.test(entry.specifier)) {
                    expect(entry.names.filter((name) => name !== 'DBState'), file).toEqual([])
                }
            }
        }
    })

    test('the scan itself sees a forbidden import (it is not vacuous)', () => {
        const probe = join(MEMORY_DIR, 'memoryActions.ts')
        const imports = runtimeImports(probe)
        expect(imports.some((entry) => entry.specifier.endsWith('memoryStore') && entry.names.includes('deleteNote'))).toBe(true)
        expect(imports.some((entry) => entry.specifier.endsWith('stores.svelte') && entry.names.includes('DBState'))).toBe(true)
    })
})

/** The forbidden names a component source imports from anywhere but `memoryActions`, as `name from specifier`. */
function forbiddenImportsOf(text: string): string[] {
    const script = [...text.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((match) => match[1]).join('\n')
    const found: string[] = []
    for (const match of script.matchAll(/import\s+(?!type\b)([^;'"]*?)\s+from\s*['"]([^'"]+)['"]/g)) {
        if (/memoryActions/.test(match[2])) {
            continue
        }
        const names = match[1].replace(/[{}]/g, ' ').split(',').map((part) => part.trim().split(/\s+as\s+/)[0].trim())
        for (const forbidden of FORBIDDEN_DIRECT) {
            if (names.includes(forbidden)) {
                found.push(`${forbidden} from ${match[2]}`)
            }
        }
    }
    return found
}

describe('the components', () => {
    const components = HOST_DIRS.flatMap((dir) => filesOf(dir, /\.svelte$/))

    test('(iii) a component never imports the requests or the raw writers itself; it calls memoryActions', () => {
        for (const file of components) {
            expect(forbiddenImportsOf(readFileSync(file, 'utf8')), file).toEqual([])
        }
    })

    test('(iii) a minimal component that calls the actions with a definition and a trigger passes the guard', () => {
        const compliant = [
            '<script lang="ts">',
            "    import { deleteAllNotes, deleteNote, turnMemoryOn, changeAnswer, type ConfirmDef } from './memoryActions'",
            "    const def: ConfirmDef = { severity: 'danger', headline: 'h', actions: { cancel: 'c', primary: 'p' } }",
            '    let button: HTMLElement | null = $state(null)',
            '</script>',
            '<button bind:this={button} onclick={() => { deleteNote("a", "n", def, button); deleteAllNotes("a", def, button); turnMemoryOn("a", button); changeAnswer("include", button) }}>x</button>',
        ].join('\n')
        expect(forbiddenImportsOf(compliant)).toEqual([])
    })

    test('(iii) the guard flags a component that imports a request or a raw writer (it is not vacuous)', () => {
        const bypass = [
            '<script lang="ts">',
            "    import { deleteNote } from './memoryActions'",
            "    import { requestConfirm } from './memoryDialogs.svelte'",
            "    import { setRecallCount } from '../../../ts/process/utility/assistants/memoryStore'",
            '</script>',
        ].join('\n')
        expect(forbiddenImportsOf(bypass)).toEqual([
            'requestConfirm from ./memoryDialogs.svelte',
            'setRecallCount from ../../../ts/process/utility/assistants/memoryStore',
        ])
    })
})

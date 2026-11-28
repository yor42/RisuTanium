// @vitest-environment node
// Compatibility guard (passes before and after J2a): no validator module joins the main thread. The apply core and the
// judge client are bundled into the app, so a validator reached from their static imports would ship in the main bundle and
// evaluate on every launch. lightBase.ts stays import-free for that reason; lightBase.test.ts recomputes its literals.
//
// The walk follows static imports and re-exports, relative or through the `src/` baseUrl alias. A `{ type X }`-only clause
// counts as a runtime import: under verbatimModuleSyntax it is kept as a bare import and still evaluates the module. A whole
// `import type` statement, a `?raw` import and a `.svelte` or `.css` target are skipped. Dynamic imports are out of scope.
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const PACK_DIR = 'src/ts/themePack'

const ROOTS = ['apply.ts', 'colourAreas.ts', 'lightBase.ts', 'packColours.ts', 'activePack.svelte.ts', 'judgeClient.ts'].map((file) => `${PACK_DIR}/${file}`)

const DENIED_FILES = ['engine', 'appThemeNames', 'index', 'scope', 'cascade', 'failclosed', 'tokens', 'valueRules', 'areaParts', 'worker/judgeHandler'].map((name) => `${PACK_DIR}/${name}.ts`)
const DENIED_DIRS = [`${PACK_DIR}/registries/`]

const IMPORT_PATTERN = /(?:^|\n)[ \t]*(?:import|export)\s+(?!type\b)([^;'"]*?)\s*from\s+['"]([^'"]+)['"]|(?:^|\n)[ \t]*import\s+['"]([^'"]+)['"]/g

type SourceOf = (file: string) => string | null

const diskSource: SourceOf = (file) => (existsSync(file) && statSync(file).isFile() ? readFileSync(file, 'utf8') : null)

function resolveSpecifier(from: string, specifier: string, sourceOf: SourceOf): string | null {
    if (specifier.includes('?')) {
        return null
    }
    let base: string
    if (specifier.startsWith('.')) {
        base = path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier))
    } else if (specifier.startsWith('src/')) {
        base = specifier
    } else {
        return null
    }
    const jsAsTs = base.endsWith('.js') ? [`${base.slice(0, -3)}.ts`, `${base.slice(0, -3)}.svelte.ts`] : []
    const hit = [base, `${base}.ts`, `${base}.svelte.ts`, `${base}/index.ts`, `${base}.js`, ...jsAsTs].find((candidate) => sourceOf(candidate) !== null)
    return hit === undefined || /\.(css|svelte)$/.test(hit) ? null : hit
}

/** Every module reached from the roots, mapped to the module that first imported it. */
export function reachFrom(roots: readonly string[], sourceOf: SourceOf): Map<string, string | null> {
    const seen = new Map<string, string | null>()
    const queue: Array<[string, string | null]> = roots.map((root) => [root, null])
    while (queue.length > 0) {
        const [file, via] = queue.shift() as [string, string | null]
        if (seen.has(file)) {
            continue
        }
        seen.set(file, via)
        const source = sourceOf(file)
        if (source === null) {
            continue
        }
        for (const match of source.matchAll(IMPORT_PATTERN)) {
            const target = resolveSpecifier(file, match[2] ?? match[3], sourceOf)
            if (target !== null) {
                queue.push([target, file])
            }
        }
    }
    return seen
}

const deniedIn = (reached: Map<string, string | null>): string[] => [...reached.keys()].filter((file) => DENIED_FILES.includes(file) || DENIED_DIRS.some((dir) => file.startsWith(dir)))

describe('T40 the main-thread apply core reaches no validator module', () => {
    it('the roots exist and the walk reaches modules beyond them', () => {
        for (const root of ROOTS) {
            expect(existsSync(root), root).toBe(true)
        }
        expect(reachFrom(ROOTS, diskSource).size).toBeGreaterThan(ROOTS.length)
    })

    it('no deny-listed validator module is reachable from the roots', () => {
        const reached = reachFrom(ROOTS, diskSource)
        const hits = deniedIn(reached).map((file) => `${file} <- ${reached.get(file)}`)
        expect(hits).toEqual([])
    })

    // The walker itself, on synthetic sources: each form that lightBase.ts could use to pull the validator in is caught.
    const injected = (line: string): SourceOf => (file) => {
        if (file === `${PACK_DIR}/lightBase.ts`) {
            return `${line}\nexport const x = 1\n`
        }
        return file === `${PACK_DIR}/appThemeNames.ts` ? 'export const allowedTokenNames = 1\n' : null
    }
    const lightRoot = [`${PACK_DIR}/lightBase.ts`]

    it.each([
        ['relative import', "import { allowedTokenNames } from './appThemeNames'"],
        ['src alias import', "import { allowedTokenNames } from 'src/ts/themePack/appThemeNames'"],
        ['inline type-only clause', "import { type ScopedArea } from './appThemeNames'"],
        ['side-effect import', "import './appThemeNames'"],
        ['.js specifier of a .ts module', "import { allowedTokenNames } from './appThemeNames.js'"],
        ['re-export', "export { allowedTokenNames } from './appThemeNames'"],
    ])('the walker catches a %s of the validator', (_label, line) => {
        expect(deniedIn(reachFrom(lightRoot, injected(line)))).toEqual([`${PACK_DIR}/appThemeNames.ts`])
    })

    it.each([
        ['whole import type', "import type { ScopedArea } from './appThemeNames'"],
        ['raw import', "import text from './appThemeNames?raw'"],
    ])('the walker skips a %s', (_label, line) => {
        expect(deniedIn(reachFrom(lightRoot, injected(line)))).toEqual([])
    })
})

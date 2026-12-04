// @vitest-environment node
// The token stylesheets and Studio part registries live once, in src/ts/themePack/reference: the validator bundles them with ?raw,
// the checks in docs/design read them through docs/design/token-reference.mjs, and the mockups link them. These are compatibility
// guards (they pass before and after the move that created the directory, apart from the setup of a missing directory).
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { isTokenReference, TOKEN_REFERENCE_REL, TOKEN_REFERENCE_SHA256 } from './tokenReference.test-helpers'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const REFERENCE = path.resolve(ROOT, TOKEN_REFERENCE_REL)
const DESIGN = path.resolve(ROOT, 'docs/design')

const filesUnder = (dir: string, into: string[] = []): string[] => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) { if (entry.name !== 'node_modules') filesUnder(full, into) } else into.push(full)
    }
    return into
}
const posix = (file: string): string => file.replace(/\\/g, '/')

describe('T1 the reference directory is a closed set of the pinned files', () => {
    const expected = Object.keys(TOKEN_REFERENCE_SHA256).sort()

    it('holds exactly the 11 files', () => {
        expect(expected.length).toBe(11)
        expect(filesUnder(REFERENCE).map((file) => posix(path.relative(REFERENCE, file))).sort()).toEqual(expected)
    })

    it.each(expected)('%s is byte-identical to the pinned file (line endings normalised)', (rel) => {
        const text = fs.readFileSync(path.join(REFERENCE, rel), 'utf8').replace(/\r\n/g, '\n')
        expect(createHash('sha256').update(text).digest('hex')).toBe(TOKEN_REFERENCE_SHA256[rel])
    })

    it('isTokenReference names only the exact reference segment, with either separator', () => {
        expect(isTokenReference('src/ts/themePack/reference/home/home-tokens.css')).toBe(true)
        expect(isTokenReference('src\\ts\\themePack\\reference\\home\\home-tokens.css')).toBe(true)
        expect(isTokenReference(`${ROOT}src/ts/themePack/reference/theme/nexus-tokens.css`)).toBe(true)
        for (const other of [
            'src/styles/home-tokens.css',
            'src/ts/themePack/registries/home.ts',
            'src/ts/themePack/referenceX/a.css',
            'src/lib/reference/a.css',
            'src\\lib\\reference\\a.css',
            'xsrc/ts/themePack/reference/a.css',
        ]) expect(isTokenReference(other), other).toBe(false)
    })
})

describe('T2 the old docs/design locations are gone', () => {
    it('none of the 11 moved paths exists under docs/design', () => {
        const old = (rel: string): string => (rel.startsWith('studio/parts-') ? `studio/checks/th/${rel.slice('studio/'.length)}` : rel)
        for (const rel of Object.keys(TOKEN_REFERENCE_SHA256)) expect(fs.existsSync(path.join(DESIGN, old(rel))), rel).toBe(false)
    })
})

describe('T3 no non-test source imports from docs/design', () => {
    it('no .ts, .svelte or .js file under src has an import specifier naming docs/design/', () => {
        const source = filesUnder(path.join(ROOT, 'src')).filter((file) => /\.(ts|svelte|js)$/.test(file) && !/\.test\.|test-helpers|testHost|\.scenarios\.|Harness|Stub/.test(file) && !/[\\/]tests[\\/]/.test(file))
        expect(source.length).toBeGreaterThan(500)
        const specifier = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"`][^'"`\n]*docs\/design\//
        expect(source.filter((file) => specifier.test(fs.readFileSync(file, 'utf8'))).map((file) => posix(path.relative(ROOT, file)))).toEqual([])
    })
})

describe('T4 the mockups and the Tailwind mapping link the moved files', () => {
    const NAMES = new Set(['theme-tokens.css', 'nexus-tokens.css', 'studio-tokens.css', 'st4.css', 'home-tokens.css', 'pattern-tokens.css', 'overlay-tokens.css'])
    it('every <link href> and @import naming a token stylesheet resolves to a file in the reference directory', () => {
        const links: { file: string, target: string }[] = []
        for (const file of filesUnder(DESIGN)) {
            const text = fs.readFileSync(file, 'utf8')
            const refs = file.endsWith('.html') ? [...text.matchAll(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["']/g)].map((m) => m[1])
                : file.endsWith('.css') ? [...text.matchAll(/@import\s+(?:url\()?\s*["']([^"']+)["']/g)].map((m) => m[1]) : []
            for (const href of refs) if (NAMES.has(path.posix.basename(href))) links.push({ file, target: path.resolve(path.dirname(file), href) })
        }
        // 41 links in 20 mockups plus the nexus.css import.
        expect(links.length).toBe(42)
        const bad = links.filter(({ target }) => !isTokenReference(target) || !fs.existsSync(target))
        expect(bad.map(({ file, target }) => `${posix(path.relative(ROOT, file))} -> ${posix(target)}`)).toEqual([])
    })
})

describe('T5 the reference checks read the moved files and fail when one is missing', () => {
    const load = <T,>(rel: string): Promise<T> => import(/* @vite-ignore */ pathToFileURL(path.join(DESIGN, rel)).href) as Promise<T>
    type Names = Map<string, string>

    it('token-reference resolves all 11 files and throws on a missing one', async () => {
        const reference = await load<{ TOKEN_REFERENCE_DIR: string, tokenReferenceFile: (rel: string) => string, readTokenReference: (rel: string) => string }>('token-reference.mjs')
        expect(reference.TOKEN_REFERENCE_DIR).toBe(REFERENCE)
        for (const rel of Object.keys(TOKEN_REFERENCE_SHA256)) {
            expect(reference.tokenReferenceFile(rel), rel).toBe(path.join(REFERENCE, rel))
            expect(reference.readTokenReference(rel).length, rel).toBeGreaterThan(100)
        }
        expect(() => reference.tokenReferenceFile('theme/absent-tokens.css')).toThrow(/missing/)
        expect(() => reference.readTokenReference('theme/absent-tokens.css')).toThrow(/missing/)
    })

    it('every token map the checks build from the reference is populated', async () => {
        const home = await load<{ HOME_TOKENS: Names }>('home/registry-home.mjs')
        const settings = await load<{ SETTINGS_TOKENS: Names }>('settings/checks/th/packlint-settings.mjs')
        const studio = await load<{ STUDIO_TOKENS: Names, STUDIO_CRITICAL: string[] }>('studio/checks/th4/packlint-studio.mjs')
        const patterns = await load<{ NEXUS_TOKENS: Names, PATTERN_TOKENS: Names }>('patterns/checks/registry.mjs')
        const chat = await load<{ CHAT_REGISTRY: { app: Names } }>('chat/checks/th/packlint.mjs')
        const sentinel = (map: Names, name: string): void => { expect(map.size, name).toBeGreaterThan(20); expect(map.has(name), name).toBe(true) }
        sentinel(home.HOME_TOKENS, '--home-dialog-bg')
        sentinel(settings.SETTINGS_TOKENS, '--settings-radius-dialog')
        sentinel(studio.STUDIO_TOKENS, '--studio-fs-12px')
        sentinel(patterns.NEXUS_TOKENS, '--nexus-text')
        sentinel(patterns.PATTERN_TOKENS, '--pattern-warn-action-height')
        // the chat defaults hold both the chat and the shared stylesheet
        sentinel(chat.CHAT_REGISTRY.app, '--chat-dur-fast')
        expect(chat.CHAT_REGISTRY.app.has('--nexus-text')).toBe(true)
        // the Studio parts registries fill the critical list beyond the fixed names
        expect(studio.STUDIO_CRITICAL.length).toBeGreaterThan(40)
    })
})

// The locale tables are lazy chunks: the loader, its failure rule (MC-9725) and the static-import boundary.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import merge from 'lodash/merge'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const CODES = ['cn', 'de', 'ko', 'vi', 'zh-Hant', 'es', 'ja'] as const

const RAW: Record<typeof CODES[number], () => Promise<object>> = {
    cn: () => import('./cn').then((m) => m.languageChinese),
    de: () => import('./de').then((m) => m.languageGerman),
    ko: () => import('./ko').then((m) => m.languageKorean),
    vi: () => import('./vi').then((m) => m.languageVietnamese),
    'zh-Hant': () => import('./zh-Hant').then((m) => m.languageChineseTraditional),
    es: () => import('./es').then((m) => m.languageSpanish),
    ja: () => import('./ja').then((m) => m.languageJapanese),
}

async function freshLang() {
    vi.resetModules()
    return await import('./index')
}

beforeEach(() => {
    vi.doUnmock('./ko')
})

describe('lazy locale tables', () => {
    // Regression reproducer for the eager graph: fails on a base whose index statically imports the 7 tables.
    test('A1: no source file but the tests statically imports a non-English table', () => {
        const root = join(__dirname, '..')
        const offenders: string[] = []
        const walk = (dir: string) => {
            for (const name of readdirSync(dir)) {
                const path = join(dir, name)
                if (statSync(path).isDirectory()) {
                    if (name !== 'node_modules') walk(path)
                } else if (/\.(ts|svelte)$/.test(name) && !/\.test(-helpers)?\./.test(name) && !/\.test-helpers\./.test(name)) {
                    const text = readFileSync(path, 'utf8')
                    if (/^\s*import\s[^;\n]*from\s+['"][^'"]*\/lang\/(cn|de|ko|vi|zh-Hant|es|ja)['"]/m.test(text)
                        || (/^\s*import\s[^;\n]*from\s+['"]\.\/(cn|de|ko|vi|zh-Hant|es|ja)['"]/m.test(text) && relative(root, path).startsWith('lang'))) {
                        offenders.push(relative(root, path))
                    }
                }
            }
        }
        walk(root)
        expect(offenders.filter((path) => !path.startsWith(join('lang', 'localeParity')))).toEqual([])
    })

    // Compatibility guard: passes before and after.
    test('A2: after a switch every key resolves as before, merged over English', async () => {
        const lang = await freshLang()
        const { languageEnglish } = await import('./en')
        for (const code of CODES) {
            await lang.switchLanguage(code)
            const raw = await RAW[code]()
            expect(lang.language).toEqual(merge(safeStructuredClone(languageEnglish), raw))
            expect(lang.language).not.toBe(languageEnglish)
        }
    })

    test('an unloaded table shows English until it has loaded', async () => {
        const lang = await freshLang()
        const { languageEnglish } = await import('./en')
        lang.changeLanguage('ko')
        expect(lang.language).toBe(languageEnglish)
        expect(await lang.loadLocale('ko')).toBe(true)
        lang.changeLanguage('ko')
        expect(lang.language).not.toBe(languageEnglish)
    })

    test('A3b: a rejected chunk shows English, raises nothing, and the next call imports again', async () => {
        const lang = await freshLang()
        const { languageEnglish } = await import('./en')
        vi.doMock('./ko', () => { throw new Error('chunk failed') })
        await expect(lang.switchLanguage('ko')).resolves.toBeUndefined()
        expect(lang.language).toBe(languageEnglish)
        expect(await lang.loadLocale('ko')).toBe(false)
        expect(readFileSync(join(__dirname, 'index.ts'), 'utf8')).not.toMatch(/alert/i)
        vi.doUnmock('./ko')
        expect(await lang.loadLocale('ko')).toBe(true)
        await lang.switchLanguage('ko')
        expect(lang.language).not.toBe(languageEnglish)
    })

    test('a slow earlier switch does not overwrite a later one', async () => {
        const lang = await freshLang()
        const slow = lang.switchLanguage('ko')
        await lang.switchLanguage('en')
        await slow
        const { languageEnglish } = await import('./en')
        expect(lang.language).toBe(languageEnglish)
    })
})

describe('boot order', () => {
    // Guard of the order rule (I-4): a database install is preceded by the load of its saved language's table.
    test('A3: every boot install of a decoded database awaits the loader first', () => {
        const lines = readFileSync(join(__dirname, '..', 'ts', 'bootstrap.ts'), 'utf8').split(/\r?\n/)
        const installs = lines.flatMap((line, i) => /^\s*setDatabase\((decodedTree|backupDecoded\.db|boot\.database)\)/.test(line) ? [i] : [])
        expect(installs.length).toBe(5)
        for (const i of installs) {
            const prior = lines.slice(Math.max(0, i - 4), i).join('\n')
            expect(prior, lines[i]).toMatch(/await loadLocale\(/)
        }
    })
})

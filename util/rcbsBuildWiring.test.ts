// @vitest-environment node
/**
 * How the RapidCBS wasm check and the notices file are wired into the build, on the real files: the tauribuild script,
 * the CI step, the Docker context, dependabot and the notices plugin.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { parse } from 'yaml'
import pin from '../src/ts/parser/rcbs/pin.json'
// @ts-expect-error The plugin is plain JavaScript without declarations.
import { thirdPartyNoticesPlugin } from './thirdPartyNoticesPlugin.mjs'

type Obj = Record<string, unknown>

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const asObj = (value: unknown): Obj => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Obj) : {})
const asArr = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const read = (...parts: string[]): string => readFileSync(path.join(root, ...parts), 'utf8')

type Plugin = {
    name: string
    apply: string
    configResolved: (config: { root: string }) => void
    generateBundle: (this: { emitFile: (file: Obj) => void }) => void
}

describe('build wiring', () => {
    test('W1 tauribuild runs the check after the build', () => {
        const manifest = asObj(JSON.parse(read('package.json')))
        expect(asObj(manifest.scripts).tauribuild).toBe('vite build && node util/checkRcbsDist.mjs')
    })

    test('W2 the CI check job runs the check once, after the build, unconditionally', () => {
        const ci = asObj(parse(read('.github', 'workflows', 'ci.yml')))
        const steps = asArr(asObj(asObj(ci.jobs).check).steps).map(asObj)
        const runOf = (step: Obj): string => String(step.run ?? '')
        const at = steps.findIndex((step) => runOf(step) === 'node util/checkRcbsDist.mjs')
        expect(at).toBeGreaterThan(-1)
        expect(steps.filter((step) => runOf(step).includes('checkRcbsDist')).length).toBe(1)
        expect(at).toBeGreaterThan(steps.findIndex((step) => runOf(step) === 'pnpm build'))
        expect(steps[at].if).toBeUndefined()
        expect(steps[at]['continue-on-error']).toBeUndefined()
        expect(runOf(steps[at])).not.toContain('||')
    })

    test('W3 the Docker context keeps the notices file and its plugin', () => {
        const rules = read('.dockerignore').split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))
        const toRegExp = (pattern: string): RegExp => {
            const body = pattern
                .replace(/[.+^${}()|[\]\\]/g, '\\$&')
                .replace(/\*\*/g, '\u0000')
                .replace(/\*/g, '[^/]*')
                .replace(/\u0000/g, '.*')
            return new RegExp(`^${body}(/.*)?$`)
        }
        const ignored = (file: string): boolean => {
            let result = false
            for (const rule of rules) {
                const negated = rule.startsWith('!')
                if (toRegExp(negated ? rule.slice(1) : rule).test(file)) {
                    result = !negated
                }
            }
            return result
        }
        expect(ignored('THIRD_PARTY_NOTICES.md')).toBe(false)
        expect(ignored('util/thirdPartyNoticesPlugin.mjs')).toBe(false)
        // The committed source archive is no build input.
        expect(ignored('third_party/rapidcbs/rapidcbs-0.3.2-source.zip')).toBe(true)
        // The matcher is not vacuous: an unrelated root markdown file and util file are still cut.
        expect(ignored('README.md')).toBe(true)
        expect(ignored('util/checkRcbsDist.mjs')).toBe(true)
    })

    test('W4 dependabot ignores the package', () => {
        const dependabot = asObj(parse(read('.github', 'dependabot.yml')))
        const npm = asArr(dependabot.updates).map(asObj).find((entry) => entry['package-ecosystem'] === 'npm')
        const names = asArr(npm?.ignore).map((entry) => asObj(entry)['dependency-name'])
        expect(names).toContain('@panpka/rapidcbs')
    })
})

describe('thirdPartyNoticesPlugin', () => {
    test('N1 emits the root notices file and the licence text as assets in the dist root', () => {
        const plugin = thirdPartyNoticesPlugin() as Plugin
        const emitted: Obj[] = []
        plugin.configResolved({ root })
        plugin.generateBundle.call({ emitFile: (file) => emitted.push(file) })

        expect(plugin.apply).toBe('build')
        expect(emitted.map((file) => file.fileName)).toEqual(['THIRD_PARTY_NOTICES.md', 'RAPIDCBS-LICENSE.txt'])
        expect(emitted.map((file) => file.type)).toEqual(['asset', 'asset'])
        const installed = readFileSync(path.join(root, 'node_modules', '@panpka', 'rapidcbs', 'LICENSE.txt'))
        expect((emitted[1].source as Buffer).equals(installed)).toBe(true)
        const source = emitted[0].source as Buffer
        expect(source.equals(readFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md')))).toBe(true)
        const text = source.toString('utf8')
        for (const needle of ['@panpka/rapidcbs', pin.version, 'GPL-3.0-or-later', 'https://github.com/panpka/rapidcbs']) {
            expect(text).toContain(needle)
        }
    })

    test('N2 a missing source file fails the bundle step', () => {
        const plugin = thirdPartyNoticesPlugin(path.join(root, 'no-such-notices-file.md')) as Plugin

        expect(() => plugin.generateBundle.call({ emitFile: () => {} })).toThrow()
    })

    test('N2 a missing licence file fails the bundle step', () => {
        const plugin = thirdPartyNoticesPlugin(undefined, path.join(root, 'no-such-license-file.txt')) as Plugin
        plugin.configResolved({ root })

        expect(() => plugin.generateBundle.call({ emitFile: () => {} })).toThrow()
    })

    test('N3 the notice names the licence file and where the exact source is', () => {
        const text = read('THIRD_PARTY_NOTICES.md')
        for (const needle of [
            'RAPIDCBS-LICENSE.txt',
            `rapidcbs-${pin.version}-source.zip`,
            '`third_party/rapidcbs`',
            '(https://github.com/yor42/RisuTanium)',
            '(https://github.com/yor42/RisuTanium/releases)',
        ]) {
            expect(text).toContain(needle)
        }
        const source = asObj(JSON.parse(read('third_party', 'rapidcbs', 'source.json')))
        expect(source.commit).toMatch(/^[0-9a-f]{40}$/)
        expect(text).toContain(String(source.commit))
    })
})

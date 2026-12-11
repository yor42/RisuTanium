// @vitest-environment node
import { afterAll, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { moduleTimingEnabled, moduleTimingPlugin } from '../../util/moduleTimingPlugin.mjs'

// #1770: per-module top-level timing exists only in a measurement build. Real `vite build` output is searched, as in
// bootMarks.build.test.ts, because only the config's flag decides whether the plugin is loaded at all.

const root = resolve(__dirname, '..', '..')
const out = mkdtempSync(join(tmpdir(), 'risu-1770-'))

function buildBundle(name: string, measure: boolean): string {
    const outDir = join(out, name)
    const env = { ...process.env, NODE_ENV: 'production', NODE_OPTIONS: '--max-old-space-size=8192', VITE_RISU_MEASURE: measure ? '1' : '' }
    execFileSync(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: root, env, stdio: 'ignore' })
    const assets = join(outDir, 'assets')
    return readdirSync(assets).filter(file => file.endsWith('.js')).map(file => readFileSync(join(assets, file), 'utf8')).join('\n')
}

afterAll(() => rmSync(out, { recursive: true, force: true }))

describe('module timing flag', () => {
    it('is on only for a build with VITE_RISU_MEASURE=1', () => {
        expect(moduleTimingEnabled('build', { VITE_RISU_MEASURE: '1' })).toBe(true)
        expect(moduleTimingEnabled('build', {})).toBe(false)
        expect(moduleTimingEnabled('build', { VITE_RISU_MEASURE: '' })).toBe(false)
        expect(moduleTimingEnabled('serve', { VITE_RISU_MEASURE: '1' })).toBe(false)
    })
})

describe('module timing transform', () => {
    const plugin = moduleTimingPlugin('/repo')
    const run = (code: string, id: string): string | null => plugin.transform(code, id)?.code ?? null

    it('keeps the module body between the start mark and the measure, in order', () => {
        const body = 'import a from "a"\nawait a()\nexport const x = 1 // tail comment'
        const code = run(body, '/repo/src/ts/foo.ts') as string
        expect(code).toContain(`\n${body}\n;performance.measure(`)
        expect(code.startsWith('performance.mark("risu:mod:start:"+"src/ts/foo.ts");')).toBe(true)
    })

    it('skips virtual, query and non-code modules', () => {
        expect(run('x', '\0virtual:thing.js')).toBeNull()
        expect(run('x', '/repo/src/a.ts?worker')).toBeNull()
        expect(run('x', '/repo/src/a.css')).toBeNull()
    })
})

describe('module timing in built output', () => {
    it('a build without VITE_RISU_MEASURE=1 contains no module timing entry', () => {
        expect(buildBundle('prod', false)).not.toContain('risu:mod:')
    }, 600_000)

    it('a VITE_RISU_MEASURE=1 build contains the per-module entries', () => {
        const bundle = buildBundle('measure', true)
        expect(bundle).toContain('risu:mod:')
        expect(bundle).toContain('src/ts/storage/database.svelte.ts')
    }, 600_000)
})

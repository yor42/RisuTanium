// @vitest-environment node
import { afterAll, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// The `.rtb` copy timers (#2111 T1) compile out of a production build: real `vite build` output is searched, because only
// the bundler's constant folding of `MEASURE` removes the module, its call sites and the names below. The last three names
// belong to the restore-timing recorder (#2111 E3 kit): the first test is a compatibility guard that passes before and after,
// the second a new-behaviour check that fails on the base for their absence.

const root = resolve(__dirname, '..', '..', '..', '..', '..')
const out = mkdtempSync(join(tmpdir(), 'risu-rtbtimers-'))
const needles = ['__risuRtbCopyTimers', 'measure_asset_status', 'measure_asset_reset', 'flightWait', 'batchCall', 'rtb-copy entries=', 'measure_restore_log_write', 'restore-timing.jsonl', 'restore-profile.json']

function buildBundle(name: string, measure: boolean): string {
    const outDir = join(out, name)
    const env = { ...process.env, NODE_ENV: 'production', NODE_OPTIONS: '--max-old-space-size=8192', VITE_RISU_MEASURE: measure ? '1' : '' }
    execFileSync(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: root, env, stdio: 'ignore' })
    const assets = join(outDir, 'assets')
    return readdirSync(assets).filter(file => file.endsWith('.js')).map(file => readFileSync(join(assets, file), 'utf8')).join('\n')
}

afterAll(() => rmSync(out, { recursive: true, force: true }))

describe('rtb copy timers in built output', () => {
    it('a build without VITE_RISU_MEASURE=1 contains none of the timer names', () => {
        const bundle = buildBundle('prod', false)
        expect(needles.filter(needle => bundle.includes(needle))).toEqual([])
    }, 600_000)

    it('a VITE_RISU_MEASURE=1 build contains every timer name', () => {
        const bundle = buildBundle('measure', true)
        expect(needles.filter(needle => !bundle.includes(needle))).toEqual([])
    }, 600_000)
})

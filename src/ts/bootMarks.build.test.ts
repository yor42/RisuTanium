// @vitest-environment node
import { afterAll, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// A0: a production build carries no boot phase-mark label (MC-9724, I-7); the measurement build does. Real `vite build`
// output is searched, because only the bundler's constant folding of `MEASURE` removes the call sites.

const root = resolve(__dirname, '..', '..')
const markSites = ['src/main.ts', 'src/ts/bootstrap.ts', 'src/ts/storage/database.svelte.ts', 'src/ts/storage/store2/bootDispatch.ts', 'src/ts/storage/store2/deferredPrevious.ts', 'src/ts/storage/store2/maintenance.ts', 'src/lib/UI/Home/HomeShell.svelte', 'src/lib/UI/Home/HomeRoleplay.svelte']
const out = mkdtempSync(join(tmpdir(), 'risu-a0-'))

function labelsInSource(): string[] {
    const labels = new Set<string>()
    for (const file of markSites) {
        for (const match of readFileSync(join(root, file), 'utf8').matchAll(/bootMark\('([^']+)'\)/g)) {
            labels.add(match[1])
        }
    }
    return [...labels]
}

function buildBundle(name: string, measure: boolean): string {
    const outDir = join(out, name)
    const env = { ...process.env, NODE_ENV: 'production', NODE_OPTIONS: '--max-old-space-size=8192', VITE_RISU_MEASURE: measure ? '1' : '' }
    execFileSync(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: root, env, stdio: 'ignore' })
    const assets = join(outDir, 'assets')
    return readdirSync(assets).filter(file => file.endsWith('.js')).map(file => readFileSync(join(assets, file), 'utf8')).join('\n')
}

afterAll(() => rmSync(out, { recursive: true, force: true }))

describe('boot phase marks in built output', () => {
    const labels = labelsInSource()

    it('lists the mark labels the sources carry', () => {
        expect(labels.length).toBeGreaterThanOrEqual(15)
    })

    it('a build without VITE_RISU_MEASURE=1 contains no label', () => {
        const bundle = buildBundle('prod', false)
        expect(labels.filter(label => bundle.includes(`\`${label}\``) || bundle.includes(`'${label}'`) || bundle.includes(`"${label}"`))).toEqual([])
    }, 600_000)

    it('a VITE_RISU_MEASURE=1 build contains every label', () => {
        const bundle = buildBundle('measure', true)
        expect(labels.filter(label => !bundle.includes(label))).toEqual([])
    }, 600_000)
})

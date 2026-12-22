// @vitest-environment node
/**
 * Structure of the build-pipeline pieces of #1830, on the real files: the tracked Cargo.lock, the version agreement
 * step of the required `check` job, `--locked` in rust-check, and the non-required Linux bundle smoke workflow.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { parse } from 'yaml'

type Obj = Record<string, unknown>

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

const asObj = (value: unknown): Obj => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Obj) : {})
const asArr = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const workflow = (name: string): Obj => asObj(parse(readFileSync(path.join(root, '.github', 'workflows', name), 'utf8')))
const stepsOf = (wf: Obj, job: string): Obj[] => asArr(asObj(asObj(wf.jobs)[job]).steps).map(asObj)
const runOf = (step: Obj): string => String(step.run ?? '')
const git = (...args: string[]): number | null => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).status

describe('the tracked Cargo.lock', () => {
    test('R2: src-tauri/Cargo.lock is tracked and not ignored', () => {
        // --no-index makes check-ignore judge the rules alone, since it skips tracked paths otherwise. It exits 1 when no rule
        // ignores the path; ls-files exits 0 only for a tracked path.
        expect(git('check-ignore', '-q', '--no-index', 'src-tauri/Cargo.lock')).toBe(1)
        expect(git('ls-files', '--error-unmatch', 'src-tauri/Cargo.lock')).toBe(0)
    })
})

describe('the version agreement step in CI', () => {
    const ci = workflow('ci.yml')

    test('W1: the required check job runs the script before the type check, unconditionally', () => {
        const steps = stepsOf(ci, 'check')
        const at = steps.findIndex(step => runOf(step) === 'node util/checkVersionAgreement.mjs')
        expect(at).toBeGreaterThan(-1)
        expect(steps.filter(step => runOf(step).includes('checkVersionAgreement')).length).toBe(1)
        expect(at).toBeLessThan(steps.findIndex(step => runOf(step) === 'pnpm check'))
        const step = steps[at]
        expect(step.if).toBeUndefined()
        expect(step['continue-on-error']).toBeUndefined()
        expect(runOf(step)).not.toContain('||')
        expect(asArr(asObj(asObj(ci.jobs).gate).needs)).toContain('check')
    })
})

describe('rust-check', () => {
    const rust = workflow('rust-check.yml')
    const steps = stepsOf(rust, 'rust')

    test('W2: cargo check and every cargo test run with --locked', () => {
        const cargo = steps.filter(step => /^cargo (check|test)\b/.test(runOf(step)))
        expect(cargo.map(step => runOf(step).split(' ').slice(0, 2).join(' ')).sort()).toEqual(['cargo check', 'cargo test', 'cargo test'].sort())
        expect(cargo.length).toBe(3)
        for (const step of cargo) expect(runOf(step), String(step.name)).toMatch(/(^|\s)--locked(\s|$)/)
    })

    test('S2-VECPATH: both path lists hold the sync vectors file', () => {
        const on = asObj(rust.on)
        for (const trigger of ['push', 'pull_request']) {
            expect(asArr(asObj(on[trigger]).paths), trigger).toContain('src/ts/drive/sync/tests/syncVectors.json')
        }
    })

    test('W2: the drift probe is scheduled, report only, writes its summary and says it is drift', () => {
        const probe = steps.find(step => runOf(step).includes('cargo update --dry-run'))
        expect(probe).toBeDefined()
        expect(String(probe!.if)).toContain("github.event_name == 'schedule'")
        expect(probe!['continue-on-error']).toBe(true)
        expect(runOf(probe!)).toContain('GITHUB_STEP_SUMMARY')
        expect(`${String(probe!.name)} ${runOf(probe!)}`).toMatch(/drift/i)
        expect(runOf(probe!)).not.toMatch(/cargo update(?! --dry-run)/)
    })
})

describe('bundle smoke', () => {
    const textOf = (): string => readFileSync(path.join(root, '.github', 'workflows', 'bundle-smoke.yml'), 'utf8')

    test('S1t: one non-required, secret-free Linux deb build with the test configuration', () => {
        const text = textOf()
        const build = stepsOf(workflow('bundle-smoke.yml'), 'bundle').map(runOf).find(run => run.includes('pnpm tauri build'))
        expect(build).toBeDefined()
        expect(build).toContain('--config src-tauri/tauri.test-build.conf.json')
        expect(build).toContain('--bundles deb')
        expect(text).not.toContain('secrets.')
        expect(asArr(asObj(asObj(workflow('ci.yml').jobs).gate).needs)).not.toContain('bundle')
        expect(text).not.toMatch(/uses:\s*tauri-apps\/tauri-action/)
    })

    test('S1t: it runs on src-tauri, package and lock changes, weekly and on demand', () => {
        const on = asObj(workflow('bundle-smoke.yml').on)
        const paths = asArr(asObj(on.pull_request).paths)
        for (const wanted of ['src-tauri/**', 'package.json', 'pnpm-lock.yaml']) expect(paths).toContain(wanted)
        expect(asArr(on.schedule).length).toBeGreaterThan(0)
        expect(on).toHaveProperty('workflow_dispatch')
    })
})

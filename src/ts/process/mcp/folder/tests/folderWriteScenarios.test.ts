// @vitest-environment happy-dom
/**
 * The shared write scenarios (`src-tauri/tests/fixtures/folder-write-scenarios.json`) through the real
 * `createFolderBackend()` over the invoke wire and the stateful fake of the native write commands. The Rust test
 * `folder_ws1_every_scenario_gives_the_literal_replies_and_end_state` runs the same file against the Rust fake and the
 * host file system, so the replies and end states here and there are one literal.
 */
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, test, vi } from 'vitest'
import scenariosFile from '../../../../../../src-tauri/tests/fixtures/folder-write-scenarios.json'
import { createFolderBackend } from '../folderBackend'
import { FolderWriteFake } from './folderWriteFake'
import { installFolderWire, RejectWith, type FolderWire } from './folderWire'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))

const ROOT = '/work/proj'

type CallRow = {
    cmd: 'write' | 'move' | 'delete' | 'removeTemp' | 'forget' | 'hash'
    rel?: string
    from?: string
    to?: string
    dir?: string
    expect?: string
    expectText?: string
    tmp?: string
    token?: string
    text?: string
    repeat?: number
    mode?: number
    resend?: boolean
    reply: Record<string, unknown>
}

type Scenario = {
    name: string
    insensitive?: boolean
    real?: boolean
    consented?: boolean
    modes?: string[]
    files?: Record<string, { text: string, perm?: number, readOnly?: boolean }>
    dirs?: string[]
    readOnlyDirs?: string[]
    links?: Record<string, string>
    noReplace?: boolean
    noLink?: boolean
    held?: Record<string, 'read' | 'all'>
    appear?: { path: string, text: string }
    calls: CallRow[]
    end: { files?: Record<string, { text: string, perm?: number }>, dirs?: string[] }
}

const scenarios = (scenariosFile as { v: number, scenarios: Scenario[] }).scenarios

let wire: FolderWire | null = null

afterEach(() => {
    wire?.uninstall()
    wire = null
})

function sha(text: string): string {
    return createHash('sha256').update(text).digest('hex')
}

describe('the shared write scenarios through createFolderBackend', () => {
    test('the fixture has the version and the size the Rust runner asserts', () => {
        expect(scenariosFile.v).toBe(1)
        expect(scenarios.length).toBeGreaterThanOrEqual(40)
    })

    test.each(scenarios.map((scenario) => [scenario.name, scenario] as const))('%s', async (_name, scenario) => {
        const fake = new FolderWriteFake(ROOT, {
            insensitive: scenario.insensitive,
            probe: !(scenario.modes?.length === 1 && scenario.modes[0] === 'none'),
            noReplace: scenario.noReplace,
            noLink: scenario.noLink,
        })
        for (const dir of scenario.dirs ?? []) {
            fake.dir(dir)
        }
        for (const [rel, spec] of Object.entries(scenario.files ?? {})) {
            fake.file(rel, spec.text, { perm: spec.perm, readOnly: spec.readOnly })
        }
        for (const dir of scenario.readOnlyDirs ?? []) {
            fake.dir(dir)
        }
        for (const [link, target] of Object.entries(scenario.links ?? {})) {
            fake.link(link, target)
        }
        for (const [rel, how] of Object.entries(scenario.held ?? {})) {
            fake.hold(rel, how)
        }
        if (scenario.appear) {
            fake.appear(scenario.appear.path, scenario.appear.text)
        }
        if (scenario.consented === false) {
            fake.forget(ROOT)
        }
        wire = installFolderWire('windows')
        fake.attach(wire)
        const backend = createFolderBackend()

        for (const [index, row] of scenario.calls.entries()) {
            if (row.expectText !== undefined) {
                expect(sha(row.expectText), `${scenario.name}: call ${index} hash literal`).toBe(row.expect)
            }
            if (row.resend) {
                fake.replayNext()
            }
            const text = (row.text ?? '').repeat(row.repeat ?? 1)
            const result = await (async () => {
                switch (row.cmd) {
                    case 'write':
                        return await backend.write(ROOT, row.rel ?? '', new TextEncoder().encode(text), row.expect ?? '', row.tmp ?? '', row.mode)
                    case 'move':
                        return await backend.move(ROOT, row.from ?? '', row.to ?? '', row.expect ?? '', row.token ?? '')
                    case 'delete':
                        return await backend.delete(ROOT, row.rel ?? '', row.expect ?? '', row.token ?? '')
                    case 'removeTemp':
                        return await backend.removeTemp(ROOT, row.dir ?? '', row.tmp ?? '', row.token ?? '')
                    case 'hash':
                        return await backend.hash(ROOT, row.rel ?? '')
                    case 'forget':
                        // The Rust runner's `forget` row answers the literal `{flushed:true}` too.
                        fake.forget(ROOT)
                        return { ok: true as const, flushed: true }
                }
            })()
            const literal = result.ok ? (({ ok: _ok, ...rest }) => rest)(result) : 'code' in result ? { code: result.code } : { unknown: true }
            expect(literal, `${scenario.name}: call ${index}`).toEqual(row.reply)
        }

        const dump = fake.dump()
        const want = scenario.end.files ?? {}
        expect(Object.keys(dump.files).sort(), `${scenario.name}: files`).toEqual(Object.keys(want).sort())
        for (const [rel, spec] of Object.entries(want)) {
            expect(dump.files[rel].text, `${scenario.name}: ${rel}`).toBe(spec.text)
            if (spec.perm !== undefined) {
                expect(dump.files[rel].perm, `${scenario.name}: bits of ${rel}`).toBe(spec.perm)
            }
        }
        expect(dump.dirs, `${scenario.name}: directories`).toEqual([...(scenario.end.dirs ?? [])].sort())
    })
})

describe('the write fake models what T6-3b relies on', () => {
    function setup(): { fake: FolderWriteFake, backend: ReturnType<typeof createFolderBackend> } {
        const fake = new FolderWriteFake(ROOT)
        wire = installFolderWire('windows')
        fake.attach(wire)
        return { fake, backend: createFolderBackend() }
    }

    test('commitThenReject applies the commit and then the page sees an unknown outcome (J8)', async () => {
        const { fake, backend } = setup()
        fake.commitThenReject('outcome-unknown')
        const result = await backend.write(ROOT, 'n.txt', new TextEncoder().encode('mine'), 'absent', '.rt-0000000000000001.tmp')
        expect(result).toEqual({ ok: false, unknown: true })
        expect(fake.dump().files['n.txt'].text).toBe('mine')
        // The next call is not affected.
        const next = await backend.write(ROOT, 'm.txt', new TextEncoder().encode('x'), 'absent', '.rt-0000000000000002.tmp')
        expect(next).toEqual({ ok: true, flushed: true })
    })

    test('a RejectWith of a code reaches the page as that definite code', async () => {
        const { backend } = setup()
        expect(await backend.delete(ROOT, 'missing.txt', 'a'.repeat(64), '0000000000000001')).toEqual({ ok: false, code: 'changed' })
        expect(new RejectWith('x').value).toBe('x')
    })

    test('hash carries the permission bits', async () => {
        const { fake, backend } = setup()
        fake.file('a.txt', 'old', { perm: 0o755 })
        expect(await backend.hash(ROOT, 'a.txt')).toEqual({ ok: true, hash: sha('old'), size: 3, mode: 0o755 })
    })
})

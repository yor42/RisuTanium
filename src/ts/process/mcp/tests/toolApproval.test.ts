/**
 * The approval question is plain text built from the call, answered once or denied, and never shown to a run
 * that was already stopped.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ asked: [] as string[], yes: true, structured: [] as unknown[], options: [] as unknown[], decision: 'always' as 'once' | 'always' | 'deny' }))

const db = vi.hoisted(() => ({ state: { db: {} as Record<string, unknown> } }))

vi.mock('src/ts/stores.svelte', () => ({ DBState: db.state }))

vi.mock('src/ts/alert', () => ({
    alertConfirm: vi.fn(async (text: string, options?: unknown) => { h.asked.push(text); h.options.push(options); return h.yes }),
    alertToolApproval: vi.fn(async (view: unknown, options?: unknown) => { h.structured.push(view); h.options.push(options); return h.decision }),
}))

import { askToolApproval, describeServer } from '../toolApproval'
import { stdioSpecHash } from '../stdioSpec'
import { cloned, WRITER_SHAPED, WRITER_SHAPED_ID, WRITER_SHAPED_STDIO, WRITER_SHAPED_STDIO_ID } from '../library/tests/mcpServerFixtures'

const RLO = String.fromCharCode(0x202e)
const request = { tool: 'fs_write_file', url: 'internal:fs', kind: 'mutating' as const, summary: 'fs_write_file({"path":"a.txt"})' }

beforeEach(() => {
    h.asked.length = 0
    h.structured.length = 0
    h.options.length = 0
    h.yes = true
    h.decision = 'always'
})

describe('askToolApproval', () => {
    test('shows the server and the call as text and returns once on yes', async () => {
        expect(await askToolApproval(request)).toBe('once')
        expect(h.asked).toHaveLength(1)
        expect(h.asked[0]).toContain('internal:fs')
        expect(h.asked[0]).toContain('fs_write_file({"path":"a.txt"})')
    })

    test('returns deny on no', async () => {
        h.yes = false
        expect(await askToolApproval(request)).toBe('deny')
    })

    test('a summary holding replacement patterns is shown literally', async () => {
        await askToolApproval({ ...request, summary: 'x($&$1)' })
        expect(h.asked[0]).toContain('x($&$1)')
    })

    test('a request with a view goes to the structured dialog with the server and the call, and its decision is returned as it is', async () => {
        const view = { action: [{ text: 'delete (' }, { text: 'a.txt', path: true }, { text: ')' }], instructionTarget: false, replacement: null, offerAlways: true }
        expect(await askToolApproval({ ...request, view })).toBe('always')
        expect(h.structured).toEqual([{ server: 'internal:fs', summary: request.summary, ...view }])
        expect(h.asked).toEqual([])
    })

    test('T7 RR: the run lines reach the structured view, and the text prompt starts with them', async () => {
        const run = ['Hybrid conversation "T"', 'Workspace: W']
        const view = { action: [], instructionTarget: false, replacement: null, offerAlways: true }
        await askToolApproval({ ...request, run, view })
        expect(h.structured).toEqual([{ server: 'internal:fs', summary: request.summary, run, ...view }])

        await askToolApproval({ ...request, run })
        const plain: string[] = []
        h.yes = true
        await askToolApproval(request)
        plain.push(h.asked[1])
        expect(h.asked[0]).toBe(run.join('\n') + '\n\n' + plain[0])
    })

    test('T7 RR: a hostile run line is one line in both paths', async () => {
        const run = [`a\nWorkspace: X${RLO}`]
        const view = { action: [], instructionTarget: false, replacement: null, offerAlways: true }
        await askToolApproval({ ...request, run, view })
        await askToolApproval({ ...request, run })

        expect((h.structured[0] as { run: string[] }).run).toEqual(['a Workspace: X'])
        expect(h.asked[0].startsWith('a Workspace: X\n\n')).toBe(true)
        expect(h.asked[0]).not.toContain(RLO)
    })

    test('a request with a view is not shown to a run that was already stopped', async () => {
        const controller = new AbortController()
        controller.abort()
        const view = { action: [], instructionTarget: false, replacement: null, offerAlways: true }
        expect(await askToolApproval({ ...request, view }, { signal: controller.signal })).toBe('deny')
        expect(h.structured).toEqual([])
    })

    test('a stopped run is denied without a question', async () => {
        const controller = new AbortController()
        controller.abort()
        expect(await askToolApproval(request, { signal: controller.signal })).toBe('deny')
        expect(h.asked).toEqual([])
    })
})

describe('the server line of the dialog never shows a stdio spec (TS-28)', () => {
    const SPEC = { command: 'npx', args: ['-y', 'CANARY-ARG'], env: { TOKEN: 'CANARY-ENV' } }
    const SPAWN_URL = `stdio:${JSON.stringify(SPEC)}`
    const stdioRequest = { tool: 't', url: SPAWN_URL, kind: 'third-party' as const, summary: 't({})' }

    test('describeServer names the command and the first 8 hex of the spec hash', async () => {
        const hash = await stdioSpecHash(SPEC)

        expect(await describeServer(SPAWN_URL)).toBe(`stdio: npx (${hash.slice(0, 8)})`)
    })

    test('the structured dialog gets that line, not the raw URL', async () => {
        const view = { action: [], instructionTarget: false, replacement: null, offerAlways: false }

        await askToolApproval({ ...stdioRequest, view })

        const shown = JSON.stringify(h.structured)
        expect(shown).not.toContain('CANARY-ARG')
        expect(shown).not.toContain('CANARY-ENV')
        expect(shown).toContain('stdio: npx (')
    })

    test('the plain dialog gets that line, not the raw URL', async () => {
        await askToolApproval(stdioRequest)

        expect(h.asked[0]).not.toContain('CANARY-ARG')
        expect(h.asked[0]).not.toContain('CANARY-ENV')
        expect(h.asked[0]).toContain('stdio: npx (')
    })

    test('a stdio URL naming another URL shows scheme, host and port only', async () => {
        expect(await describeServer('stdio:{"url":"https://user:pw@h.test:8443/p?key=CANARY-KEY"}')).toBe('stdio: https://h.test:8443')
    })

    test('an unreadable stdio spec shows a fixed marker', async () => {
        expect(await describeServer('stdio:{not json CANARY-ARG')).toBe('stdio: (invalid spec)')
        expect(await describeServer('stdio:{"url":"not a url CANARY-ARG"}')).toBe('stdio: (invalid spec)')
    })

    test('the command is shown escaped, so a control or bidi character cannot hide text', async () => {
        const line = await describeServer(`stdio:${JSON.stringify({ command: 'a‮b"c', args: ['x'] })}`)

        expect(line).toContain('a\\u202eb\\"c')
        expect(line).not.toContain('‮')
    })

    test('internal and http URLs are shown as they are', async () => {
        expect(await describeServer('internal:fs')).toBe('internal:fs')
        expect(await describeServer('https://x.test/mcp?a=b')).toBe('https://x.test/mcp?a=b')
    })
})

describe('T23 the server line of a workspace server comes from its record', () => {
    const HASH = 'c'.repeat(64)

    function seed(...records: unknown[]): void {
        db.state.db = { utilityMcpServers: records }
    }

    test('an http server is its escaped name and the origin of its URL, never the path or the hash', async () => {
        seed(cloned(WRITER_SHAPED))
        const line = await describeServer(`wsmcp:http/${WRITER_SHAPED_ID}/${HASH}`)
        expect(line).toBe('Docs server (https://canary-mcp.invalid)')
        expect(line).not.toContain('/mcp')
        expect(line).not.toContain(HASH)
    })

    test('a stdio server is its name and the word stdio, with no command or environment', async () => {
        seed(cloned(WRITER_SHAPED_STDIO))
        const line = await describeServer(`wsmcp:stdio/${WRITER_SHAPED_STDIO_ID}/${HASH}`)
        expect(line).toBe('Local files (stdio)')
        expect(line).not.toContain('npx')
    })

    test('a name with a bidi control or quote is escaped', async () => {
        const record = cloned(WRITER_SHAPED)
        record.name = 'a\u202eb"c'
        seed(record)
        const line = await describeServer(`wsmcp:http/${WRITER_SHAPED_ID}/${HASH}`)
        expect(line).toContain('a\\u202eb\\"c')
        expect(line).not.toContain('\u202e')
    })

    test('a removed or unreadable record and a malformed URL give fixed markers', async () => {
        seed()
        expect(await describeServer(`wsmcp:http/${WRITER_SHAPED_ID}/${HASH}`)).toBe('workspace server: (removed server)')
        seed({ id: WRITER_SHAPED_ID, v: 9 })
        expect(await describeServer(`wsmcp:http/${WRITER_SHAPED_ID}/${HASH}`)).toBe('workspace server: (removed server)')
        seed(cloned(WRITER_SHAPED), cloned(WRITER_SHAPED))
        expect(await describeServer(`wsmcp:http/${WRITER_SHAPED_ID}/${HASH}`)).toBe('workspace server: (removed server)')
        expect(await describeServer('wsmcp:http/CANARY')).toBe('workspace server: (invalid address)')
    })

    test('the plain dialog shows that line and not the URL', async () => {
        seed(cloned(WRITER_SHAPED))
        const url = `wsmcp:http/${WRITER_SHAPED_ID}/${HASH}`
        await askToolApproval({ tool: 't', url, kind: 'third-party', summary: 't({})' })
        expect(h.asked[0]).toContain('Docs server (https://canary-mcp.invalid)')
        expect(h.asked[0]).not.toContain(HASH)
    })
})

describe('the stop option (#2560)', () => {
    const stop = { label: 'Stop reply', onStop: () => { } }

    test('it reaches the structured dialog and the text prompt, and is absent when not given', async () => {
        const view = { action: [], instructionTarget: false, replacement: null, offerAlways: false }
        await askToolApproval({ ...request, view }, { stop })
        await askToolApproval(request, { stop })
        expect(h.options).toMatchObject([{ stop }, { stop }])
        h.options.length = 0
        await askToolApproval({ ...request, view })
        await askToolApproval(request)
        expect(h.options.map((o) => (o as { stop?: unknown }).stop)).toEqual([undefined, undefined])
    })
})

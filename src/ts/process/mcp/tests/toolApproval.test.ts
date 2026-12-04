/**
 * The approval question is plain text built from the call, answered once or denied, and never shown to a run
 * that was already stopped.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ asked: [] as string[], yes: true, structured: [] as unknown[], decision: 'always' as 'once' | 'always' | 'deny' }))

vi.mock('src/ts/alert', () => ({
    alertConfirm: vi.fn(async (text: string) => { h.asked.push(text); return h.yes }),
    alertToolApproval: vi.fn(async (view: unknown) => { h.structured.push(view); return h.decision }),
}))

import { askToolApproval, describeServer } from '../toolApproval'
import { stdioSpecHash } from '../stdioSpec'

const request = { tool: 'fs_write_file', url: 'internal:fs', kind: 'mutating' as const, summary: 'fs_write_file({"path":"a.txt"})' }

beforeEach(() => {
    h.asked.length = 0
    h.structured.length = 0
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

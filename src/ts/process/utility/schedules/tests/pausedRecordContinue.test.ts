// @vitest-environment node
/**
 * The record of a run that was asked and went on: the `earlier` calls, `noReply`, `paused-run`, the stored `run` of an entry,
 * the readers of the `continuing` state, and the totals of several parts. All through the real builders.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { buildPauseEntry, landingHeader, readPauseListing, readQuestion, type LandingInput, type PauseEntry, type PauseEntryInput } from '../pausedCall'
import { mergeExternalMembers, type ExternalMember } from '../schedExternal'
import { HEADER_LINE_BYTES, mergeToolsMembers, TOOL_ROWS_MAX, type ToolExceptionRow, type ToolsMember } from '../schedTools'
import type { FileRow, RunRow, StoredRun } from '../runContinuation'

const fixture = (name: string): string => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf-8').trim()

const ASSISTANT = '11111111-2222-4333-8444-555555555555'
const HASH = 'a'.repeat(64)
const KEY = '00000000-0000-4000-8000-000000000001'

const row = (over: Partial<FileRow> = {}): FileRow => ({ tool: 'folder_write', path: 'notes/a.txt', outcome: 'ran', args: HASH, ...over })
const run = (rows: RunRow[], asked = 1): StoredRun => ({ asked, rounds: 2, covers: 1, rows })

function input(over: Partial<PauseEntryInput> = {}): PauseEntryInput {
    return {
        blob: { kind: 'sched', v: 1, id: 'item', stamp: 'old', readRule: { kind: 'node-text', v: 1, usage: null } },
        arm: { hash: 'h'.repeat(64), at: 10 },
        itemAt: 20,
        assistant: ASSISTANT,
        call: { name: 'folder_write', url: 'internal:folder', args: { path: 'notes/b.txt', content: 'x' }, pre: 'absent' },
        request: { summary: 'write', kind: 'mutating', view: { action: [], instructionTarget: false, replacement: null, offerAlways: false } },
        report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null },
        external: null,
        ...over,
    }
}

function built(over: Partial<PauseEntryInput> = {}): PauseEntry {
    const entry = buildPauseEntry(input(over))
    if (entry === null) {
        throw new Error('the entry builder refused')
    }
    return entry
}

type Header = { needs: string[], bodyBytes: number, blob: Record<string, unknown> & { call: Record<string, unknown>, earlier?: unknown } }

const landing = (entry: PauseEntry, over: Partial<LandingInput> = {}): Header =>
    JSON.parse(landingHeader({ key: KEY, restoreGen: 0, at: 7, stamp: 'now', entry, outcome: 'ran', ...over })) as Header

describe('a run with one question that never went on', () => {
    const record = fixture('pause016Record.json')
    const stored = JSON.parse(fixture('pause016Entry.json')) as { pause: PauseEntry }
    const parsed = JSON.parse(record) as { key: string, restoreGen: number, at: number, blob: { stamp: string, tools: ToolsMember } }
    const landed = (entry: PauseEntry) => landingHeader({
        key: parsed.key, restoreGen: parsed.restoreGen, at: parsed.at, stamp: parsed.blob.stamp,
        entry: { ...entry, tools: parsed.blob.tools }, outcome: 'ran',
    })

    test('gives the bytes of the record an earlier build landed', () => {
        expect(landed(stored.pause)).toBe(record)
    })

    test('gives the same bytes with a stored run of its first part, which holds no asked call', () => {
        expect(landed({ ...stored.pause, run: run([row({ made: true }), { tool: 'find', server: 'Search', outcome: 'called' }]) })).toBe(record)
    })
})

describe('the record of a run that went on', () => {
    const asked = (rows: RunRow[], number = 2) => built({ run: run(rows, number) })

    test('names the earlier asked calls, a reply-less change that ran says request-failed, and needs paused-run', () => {
        const header = landing(asked([row({ path: 'notes/a.txt', byAnswer: true })]))

        expect(header.needs).toEqual(['paused-call', 'paused-run'])
        expect(header.blob.earlier).toEqual([{ name: 'folder_write', summary: 'notes/a.txt', outcome: 'ran' }])
        expect(header.blob.call).toEqual({ name: 'folder_write', summary: 'notes/b.txt', outcome: 'ran', noReply: 'request-failed' })
    })

    test('keeps the reason given, and adds none for a change that did not run', () => {
        const entry = asked([row({ byAnswer: true, outcome: 'denied', args: undefined })])

        expect(landing(entry, { noReply: 'rounds' }).blob.call.noReply).toBe('rounds')
        const expired = landing(entry, { outcome: 'denied', reason: 'expired' })
        expect(expired.needs).toContain('paused-run')
        expect(expired.blob.call).not.toHaveProperty('noReply')
        expect(expired.blob.earlier).toEqual([{ name: 'folder_write', summary: 'notes/a.txt', outcome: 'denied', reason: 'user' }])
    })

    test('a reply needs paused-run and names its bytes, without a reason', () => {
        const header = landing(asked([]), { bodyBytes: 4 })

        expect(header).toMatchObject({ needs: ['paused-call', 'paused-run'], bodyBytes: 4 })
        expect(header.blob.call).not.toHaveProperty('noReply')
        expect(header.blob).not.toHaveProperty('earlier')
    })

    test('a reason alone at the first question needs paused-run', () => {
        const header = landing(built(), { noReply: 'stopped', outcome: 'ran' })
        expect(header.needs).toEqual(['paused-call', 'paused-run'])
        expect(header.blob).not.toHaveProperty('earlier')
    })

    test('lists only asked changes, the last two, a move by both names', () => {
        const header = landing(asked([
            row({ path: 'old.txt', byAnswer: true }),
            row({ path: 'quiet.txt' }),
            { tool: 'find', server: 'Search', outcome: 'called' },
            row({ tool: 'folder_move', path: 'a.txt', to: 'b.txt', byAnswer: true }),
            row({ path: 'last.txt', byAnswer: true }),
        ], 3))

        expect(header.blob.earlier).toEqual([
            { name: 'folder_move', summary: 'a.txt -> b.txt', outcome: 'ran' },
            { name: 'folder_write', summary: 'last.txt', outcome: 'ran' },
        ])
    })
})

describe('the stored run of an entry', () => {
    test('is stored as it was given', () => {
        const given = run([{ tool: 'find', server: 'Search', outcome: 'called', count: 3 }])
        expect(built({ run: given }).run).toEqual(given)
    })

    test('is left out of the first question when it is too large, and refuses a later question', () => {
        const rows: RunRow[] = Array.from({ length: 200 }, (_, at) => row({ path: `${'p'.repeat(100)}${at}.txt` }))

        const first = built({ run: run(rows, 1) })
        expect(first.run).toBeUndefined()
        expect(buildPauseEntry(input({ run: run(rows, 2) }))).toBeNull()
    })

    test('keeps more of the landing line free for an entry with a run', () => {
        // A message that leaves room for the plain call member but not for the earlier calls.
        const blob = { ...input().blob, text: 'm'.repeat(HEADER_LINE_BYTES - 6000) }

        expect(built({ blob }).run).toBeUndefined()
        expect(built({ blob, run: run([row()], 1) }).run).toBeUndefined()
        expect(buildPauseEntry(input({ blob, run: run([row()], 2) }))).toBeNull()
    })
})

describe('the readers of a waiting call', () => {
    const entry = built({ run: run([row({ byAnswer: true })], 2) })
    const question = (pause: unknown, extra: Record<string, unknown> = {}) => readQuestion({
        status: 200,
        body: { class: 'live', state: 'continuing', question: 3, expired: false, expires: 9, auth: { epoch: null, grants: 0 }, pause, ...extra },
    })

    test('read a run that is continuing, with its question numbers and what it did', () => {
        const read = question(entry, { firstQuestion: 3 })

        expect(read).toMatchObject({ kind: 'entry', state: 'continuing', question: 3, firstQuestion: 3 })
        expect(read?.kind === 'entry' && read.pause.run).toEqual(entry.run)
    })

    test('take an absent first question as 1 and still read an entry whose run is unusable', () => {
        const read = question({ ...entry, run: { asked: 'two' } })

        expect(read).toMatchObject({ kind: 'entry', firstQuestion: 1 })
        expect(landing({ ...entry, run: { asked: 'two' } }).needs).toEqual(['paused-call'])
    })

    test('list a continuing entry as live', () => {
        const listed = readPauseListing({
            status: 200,
            body: { items: [{ key: KEY, class: 'live', state: 'continuing', question: 2, firstQuestion: 2, expired: true, claim: { id: 'c' }, answer: { d: 'once', at: 1 }, pause: { ...entry, blob: { ...entry.blob, slot: 's', slotAt: 1, conversationId: 'c1' } } }] },
        })

        expect(listed?.[0].live).toMatchObject({ state: 'continuing', question: 2, firstQuestion: 2 })
    })
})

describe('the totals of several parts', () => {
    const name = (part: number, at: number) => `tool-${part}-${at}-${'n'.repeat(60)}`
    const tools = (part: number): ToolsMember => ({
        ran: part,
        policy: 'skip',
        exceptions: [
            { tool: 'shared', cap: null, outcome: 'skipped', reason: 'no-row', n: 1 },
            ...Array.from({ length: 15 }, (_, at): ToolExceptionRow => ({ tool: name(part, at), cap: 'folder-write', outcome: 'denied', reason: 'class', n: 1 })),
        ],
        more: 1,
        undo: { ws: 'w', run: 'r' },
    })
    const servers = (part: number): ExternalMember => ({
        v: 1,
        servers: [
            { name: 'Shared', calls: 1, failed: 0, bytes: 100, tools: [{ name: 'find', calls: 1, failed: 0 }] },
            ...Array.from({ length: 30 }, (_, at) => ({ name: `server-${part}-${at}-${'s'.repeat(50)}`, calls: 1, failed: 1, bytes: 1 })),
        ],
    })

    test('adds a shared server and a shared exception into one row each', () => {
        const merged = mergeToolsMembers(tools(1), tools(2))
        expect(merged.ran).toBe(3)
        expect(merged.exceptions[0]).toEqual({ tool: 'shared', cap: null, outcome: 'skipped', reason: 'no-row', n: 2 })
        expect(merged.exceptions).toHaveLength(TOOL_ROWS_MAX)
        // 31 distinct rows, 16 kept, 15 folded, and the 2 that each part had already folded.
        expect(merged.more).toBe(17)

        const external = mergeExternalMembers(servers(1), servers(2))
        expect(external?.servers[0]).toEqual({ name: 'Shared', calls: 2, failed: 0, bytes: 200, tools: [{ name: 'find', calls: 2, failed: 0 }] })
        expect(external?.servers).toHaveLength(61)
    })

    test('is the other member when one part has none, and changes no input', () => {
        const one = servers(1)
        const before = JSON.stringify(one)
        expect(mergeExternalMembers(null, one)).toBe(one)
        expect(mergeExternalMembers(one, null)).toBe(one)
        expect(mergeExternalMembers(null, null)).toBeNull()
        mergeExternalMembers(one, servers(2))
        expect(JSON.stringify(one)).toBe(before)
    })

    test('T32 totals over three parts fit the header', () => {
        const merged = mergeToolsMembers(mergeToolsMembers(tools(1), tools(2)), tools(3))
        const external = mergeExternalMembers(mergeExternalMembers(servers(1), servers(2)), servers(3))
        const entry = built({
            report: { ran: merged.ran, policy: merged.policy, rows: merged.exceptions, overflow: merged.more ?? 0, undo: merged.undo ?? null },
            external,
            run: run([row({ byAnswer: true })], 3),
        })

        const line = landingHeader({ key: KEY, restoreGen: 0, at: 7, stamp: 'now', entry, outcome: 'ran', noReply: 'interrupted' })

        expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(HEADER_LINE_BYTES)
        const header = JSON.parse(line) as Header
        expect(header.needs).toEqual(['tool-outcomes', 'external-transfer', 'paused-call', 'paused-run'])
        expect((header.blob.tools as ToolsMember).ran).toBe(6)
        expect((header.blob.external as ExternalMember).servers[0]).toMatchObject({ calls: 3, bytes: 300 })
    })
})

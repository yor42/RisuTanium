// @vitest-environment node
/**
 * The pure parts of a waiting call: how the tries of a create end, the entry and landing builders, and the factory of the
 * `pauses` seam against a scripted server. The run around them is tested in `nodeRunnerPause.test.ts`.
 */
import { afterEach, describe, expect, test } from 'vitest'
import { createNodePauseSeams } from '../nodePauses'
import { setNodeRunnerTransportForTests, type RunnerAnswer } from '../nodeRunnerTransport'
import { buildPauseEntry, createResumeApprover, landingHeader, postPause, type FullRead, type PauseAsk, type PauseEntry, type PauseEntryInput, type ResumeRefusal } from '../pausedCall'
import { snapshotArgs } from '../../../mcp/approvalSlot'
import type { ToolApprovalFolderCard } from 'src/ts/alert'

const answer = (status: number, body: Record<string, unknown> = {}): RunnerAnswer => ({ status, body })
const STORED = answer(200, { stored: true, flushed: true })

/** Runs a create whose tries get `script` in order; a `throw` is a transport failure. */
async function run(script: Array<RunnerAnswer | 'throw'>, restoredAfter = Number.POSITIVE_INFINITY) {
    let tries = 0
    const waits: number[] = []
    const result = await postPause(async () => {
        const next = script[Math.min(tries, script.length - 1)]
        tries += 1
        if (next === 'throw') {
            throw new Error('down')
        }
        return next
    }, () => tries >= restoredAfter, async (ms) => { waits.push(ms) })
    return { result, tries, waits }
}

describe('how the tries of a create end', () => {
    test.each<[string, RunnerAnswer[] | Array<RunnerAnswer | 'throw'>, string, number]>([
        ['stored', [STORED], 'stored', 1],
        ['exists', [answer(200, { exists: true })], 'stored', 1],
        ['full', [answer(409, { code: 'schedule-pause-full' })], 'refused', 1],
        ['too large', [answer(413, {})], 'refused', 1],
        ['a runner that is no longer the runner', [answer(403, {})], 'refused', 1],
        ['a stale generation', [answer(409, { code: 'schedule-outbox-stale' })], 'restored', 1],
        ['a moved schedule file, then stored', [answer(409, { code: 'schedule-rev' }), STORED], 'stored', 2],
        ['a moved schedule file, then full', [answer(409, { code: 'schedule-rev' }), answer(409, { code: 'schedule-pause-full' })], 'refused', 2],
        ['a locked server, then full', [answer(423, {}), answer(409, { code: 'schedule-pause-full' })], 'refused', 2],
        ['a 5xx, then full', [answer(500, {}), answer(409, { code: 'schedule-pause-full' })], 'unclear', 2],
        ['no answer, then full', ['throw', answer(409, { code: 'schedule-pause-full' })], 'unclear', 2],
        ['no answer three times', ['throw'], 'unclear', 3],
        ['a locked server three times', [answer(423, {})], 'unclear', 3],
        ['a 200 that says neither', [answer(200, {})], 'unclear', 1],
    ])('%s', async (_name, script, result, tries) => {
        const outcome = await run(script)
        expect(outcome.result).toBe(result)
        expect(outcome.tries).toBe(tries)
    })

    test('the tries wait 2 and 4 seconds and end after the third', async () => {
        expect((await run(['throw'])).waits).toEqual([2_000, 4_000])
    })

    test('no try follows a restore', async () => {
        const outcome = await run(['throw'], 1)
        expect(outcome).toMatchObject({ result: 'restored', tries: 1 })
    })
})

const ASSISTANT = '11111111-2222-4333-8444-555555555555'
const MARK = 'PRIVATE-CONTENT-MARK'

function input(overrides: Partial<PauseEntryInput> = {}): PauseEntryInput {
    return {
        blob: { kind: 'sched', v: 1, id: 'item', stamp: 'old' },
        arm: { hash: 'h'.repeat(64), at: 10 },
        itemAt: 20,
        assistant: ASSISTANT,
        call: { name: 'folder_write', url: 'internal:folder', args: { path: 'notes/a.txt', text: MARK }, pre: 'absent' },
        request: { summary: `write notes/a.txt ${MARK}`, kind: 'mutating', view: { action: [MARK], instructionTarget: false, replacement: null, offerAlways: false } },
        report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null },
        external: null,
        ...overrides,
    } as PauseEntryInput
}

function built(overrides: Partial<PauseEntryInput> = {}): PauseEntry {
    const entry = buildPauseEntry(input(overrides))
    if (entry === null) {
        throw new Error('the entry builder refused')
    }
    return entry
}

describe('the entry builder', () => {
    test('stores exactly the members of a waiting call, whatever else the inputs hold', () => {
        const extra = { apiKey: 'sk-PRIVATE', output: 'EARLIER' }
        const entry = built({
            call: { ...input().call, ...extra },
            request: { ...input().request, ...extra },
            arm: { ...input().arm, ...extra },
        } as Partial<PauseEntryInput>)

        expect(Object.keys(entry).sort()).toEqual(['arm', 'ask', 'assistant', 'blob', 'itemAt', 'tools'])
        expect(Object.keys(entry.ask).sort()).toEqual(['args', 'kind', 'pre', 'summary', 'tool', 'url', 'view'])
        expect(Object.keys(entry.arm).sort()).toEqual(['at', 'hash'])
        expect(JSON.stringify(entry)).not.toMatch(/PRIVATE-KEY|sk-PRIVATE|EARLIER/)
    })

    test('a call that made no other call still stores its tools member', () => {
        expect(built().tools).toEqual({ ran: 0, policy: 'deny', exceptions: [] })
    })
})

describe('the landing record', () => {
    const landing = (entry: PauseEntry, extra: { outcome?: 'stopped' | 'refused', reason?: string } = {}) => JSON.parse(landingHeader({
        key: '00000000-0000-4000-8000-000000000001', restoreGen: 3, at: 7, stamp: 'now', entry, outcome: extra.outcome ?? 'stopped', ...(extra.reason === undefined ? {} : { reason: extra.reason }),
    })) as { needs: string[], blob: Record<string, unknown> } & Record<string, unknown>

    test('is an empty reply that needs paused-call, with the runner\'s stamp and the path only', () => {
        const header = landing(built())

        expect(header).toMatchObject({ v: 1, kind: 'reply', key: '00000000-0000-4000-8000-000000000001', restoreGen: 3, at: 7, needs: ['paused-call'], bodyBytes: 0 })
        expect(header.blob).toMatchObject({ kind: 'sched', id: 'item', stamp: 'now', call: { name: 'folder_write', summary: 'notes/a.txt', outcome: 'stopped' } })
        expect(header.blob).not.toHaveProperty('tools')
        expect(JSON.stringify(header)).not.toContain(MARK)
    })

    test('carries a reason, and the report only when it has something to say', () => {
        const entry = built({ report: { ran: 2, policy: 'deny', rows: [], overflow: 0, undo: { ws: 'w', run: 'r' } } })

        const header = landing(entry, { outcome: 'refused', reason: 'schedule' })

        expect(header.needs).toEqual(['tool-outcomes', 'paused-call'])
        expect(header.blob.tools).toEqual(entry.tools)
        expect(header.blob.call).toMatchObject({ outcome: 'refused', reason: 'schedule' })
    })
})

describe('the pauses seam of the runner', () => {
    afterEach(() => {
        setNodeRunnerTransportForTests(null)
    })

    function serverSays(answers: Array<Response | 'throw'>): { reads: () => number } {
        let reads = 0
        setNodeRunnerTransportForTests({
            fetch: async () => {
                const next = answers[Math.min(reads, answers.length - 1)]
                reads += 1
                if (next === 'throw') {
                    throw new Error('down')
                }
                return next.clone()
            },
            authHeader: async () => 'auth',
            sleep: async () => { },
        })
        return { reads: () => reads }
    }
    const caps = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

    test('is null on a server that holds no waiting calls', async () => {
        serverSays([caps({ scheduleOutbox: 1 })])
        expect(await createNodePauseSeams(new Map())).toBeNull()
    })

    test('is the calls on a server that holds them', async () => {
        const server = serverSays([caps({ schedulePause: 1 })])
        expect(await createNodePauseSeams(new Map())).not.toBeNull()
        expect(await createNodePauseSeams(new Map())).not.toBeNull()
        expect(server.reads()).toBe(1)
    })

    test.each<[string, Response | 'throw']>([['no answer', 'throw'], ['a 500', caps({}, 500)]])('%s is null and is asked again', async (_name, first) => {
        const server = serverSays([first, caps({ schedulePause: 1 })])
        expect(await createNodePauseSeams(new Map())).toBeNull()
        expect(await createNodePauseSeams(new Map())).not.toBeNull()
        expect(server.reads()).toBe(2)
    })
})

describe('the approver of a resume', () => {
    const LONG = `${'x'.repeat(900)}one`
    const ARGS = { path: 'notes/a.txt', text: LONG }
    type Undo = ToolApprovalFolderCard['undo']
    const card = (undo: Undo): ToolApprovalFolderCard => ({ action: { kind: 'create', path: 'notes/a.txt' }, diff: null, size: null, undo })
    const recorded = (undo?: Undo): PauseAsk => ({
        tool: 'folder_write', url: 'internal:folder', args: snapshotArgs(ARGS)!, pre: 'absent', summary: 'the stored summary',
        kind: 'mutating', view: { action: [{ text: 'stored text' }], instructionTarget: false, replacement: null, offerAlways: false, ...(undo === undefined ? {} : { folder: card(undo) }) },
    })
    const stands: FullRead = { kind: 'entry', live: true, state: 'resuming', claim: 'mine', voided: false, restoreGen: 1, pause: null }

    async function ask(change: { args?: unknown, pre?: string, undo?: Undo }, stored = recorded(), read: FullRead | null = stands) {
        const refusals: ResumeRefusal[] = []
        const approve = createResumeApprover({ recorded: stored, claim: 'mine', read: async () => read, refuse: (why) => refusals.push(why) })
        const answered = await approve({
            kind: 'tool',
            request: {
                tool: 'folder_write', url: 'internal:folder', summary: 'a summary made today', kind: 'mutating',
                view: { action: [{ text: 'text made today' }], instructionTarget: false, replacement: null, offerAlways: false, ...(change.undo === undefined ? {} : { folder: card(change.undo) }) },
            },
            call: { name: 'folder_write', url: 'internal:folder', cap: 'folder-write', args: change.args ?? ARGS, pre: change.pre ?? 'absent' },
        }, { signal: null })
        return { decision: answered.decision, refusals }
    }

    test('says once for the recorded call although the summary and the view read otherwise', async () => {
        expect(await ask({})).toEqual({ decision: 'once', refusals: [] })
    })

    test('compares the whole argument text, also past what a summary shows', async () => {
        expect(await ask({ args: { ...ARGS, text: `${'x'.repeat(900)}two` } })).toEqual({ decision: 'deny', refusals: ['mismatch'] })
    })

    test('compares the hash of the file before the change', async () => {
        expect(await ask({ pre: 'c'.repeat(64) })).toEqual({ decision: 'deny', refusals: ['mismatch'] })
    })

    test('refuses a change that lost the Undo it was asked with, and allows one that gained it', async () => {
        expect(await ask({ undo: 'none' }, recorded('available'))).toEqual({ decision: 'deny', refusals: ['mismatch'] })
        expect(await ask({}, recorded('available'))).toEqual({ decision: 'deny', refusals: ['mismatch'] })
        expect(await ask({ undo: 'available' }, recorded('available'))).toEqual({ decision: 'once', refusals: [] })
        expect(await ask({ undo: 'available' }, recorded('none'))).toEqual({ decision: 'once', refusals: [] })
    })

    test.each<[string, FullRead | null, ResumeRefusal]>([
        ['no clear answer', null, 'unavailable'],
        ['a removed entry', { kind: 'gone' }, 'revoked'],
        ['a voided approval', { ...stands, voided: true } as FullRead, 'revoked'],
        ['another claim', { ...stands, claim: 'theirs' } as FullRead, 'revoked'],
    ])('refuses on %s', async (_name, read, why) => {
        expect(await ask({}, recorded(), read)).toEqual({ decision: 'deny', refusals: [why] })
    })
})

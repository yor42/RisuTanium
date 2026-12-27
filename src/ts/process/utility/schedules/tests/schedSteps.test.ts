// @vitest-environment node

/**
 * The pure rules of a record's `steps` member: how it is cut for a record header (T5) and for the entry of a waiting call
 * (T6), how a page reads it back (T7) and how it gives way to the text of a turn (T8). Header lines and entries come from the
 * real builders.
 */
import { describe, expect, test } from 'vitest'
import { turnBytes, type Step, type Turn } from '../../conversations/conversationModel'
import { buildPauseEntry, landingHeader, type PauseEntry, type PauseEntryInput } from '../pausedCall'
import {
    addSteps, CREATE_REQUEST_BYTES, ENTRY_GROUP_BYTES, fitTurnSteps, readStepsMember, STEPS_MEMBER_BYTES, withEntrySteps, withSteps, type RunSteps,
} from '../schedSteps'
import { fitExternalHeader, type ExternalMember } from '../schedExternal'
import { fitHeader, HEADER_LINE_BYTES, recordNeeds, type ToolsMember } from '../schedTools'

const bytes = (value: unknown): number => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value)).length
const long = (at: number): Step => ({ name: `n${at}`.padEnd(128, 'n'), summary: `p${at}`.padEnd(123, 'p'), outcome: 'ran', via: 'grant' })
const short = (at: number): Step => ({ name: `tool${at}`, summary: '', outcome: 'ran' })
const many = (count: number, make: (at: number) => Step = long, omitted = 0): RunSteps => ({ rows: Array.from({ length: count }, (_value, at) => make(at)), omitted })

const tools: ToolsMember = { ran: 2, policy: 'deny', exceptions: [{ tool: 'folder_delete', cap: 'folder-delete', outcome: 'denied', reason: 'class', n: 1 }] }
const external: ExternalMember = { v: 1, servers: [{ name: 'Search', calls: 2, failed: 0, bytes: 40 }] }

/** A reply line in the runner's shape, fitted by the runner's own fitters, with `pad` bytes of message text. */
function replyLine(pad: number): string {
    const build = (member: ToolsMember | null, servers?: ExternalMember): string => {
        const needs = recordNeeds(member, servers !== undefined)
        return JSON.stringify({
            v: 1, kind: 'reply', key: 'k', restoreGen: 0, at: 1, ...(needs === undefined ? {} : { needs }), bodyBytes: 4,
            blob: { v: 1, kind: 'sched', id: 'r1', text: 'x'.repeat(pad), ...(member === null ? {} : { tools: member }), ...(servers === undefined ? {} : { external: servers }) },
        })
    }
    const line = fitExternalHeader(build, tools, external) ?? fitHeader((member) => build(member), tools)
    return line
}

/** A reply line of exactly `target` bytes. */
function replyLineOf(target: number): string {
    const line = replyLine(target - bytes(replyLine(0)))
    expect(bytes(line)).toBe(target)
    return line
}

type Header = { blob: Record<string, unknown> & { steps?: { rows: Step[], omitted?: number } } }
const headerOf = (line: string): Header => JSON.parse(line) as Header
const withoutSteps = (line: string): string => {
    const header = headerOf(line)
    delete header.blob.steps
    return JSON.stringify(header)
}

/** The count of the member `steps` of `total` calls keeping `keep` rows would be. */
const memberBytes = (steps: RunSteps, keep: number): number => {
    const omitted = steps.omitted + steps.rows.length - keep
    return bytes({ rows: steps.rows.slice(0, keep), ...(omitted > 0 ? { omitted } : {}) })
}

describe('T5 the member of a record header', () => {
    test('every step is added as the last member of the blob and the rest of the line is unchanged', () => {
        const line = replyLine(4)
        const out = withSteps(line, many(3, short))
        expect(Object.keys(headerOf(out).blob).at(-1)).toBe('steps')
        expect(headerOf(out).blob.steps).toEqual({ rows: many(3, short).rows })
        expect(withoutSteps(out)).toBe(line)
    })

    test('a run with no call leaves the line as given', () => {
        const line = replyLine(4)
        expect(withSteps(line, { rows: [], omitted: 0 })).toBe(line)
    })

    test('12 KiB: rows leave from the end into the count, no more than needed', () => {
        const steps = many(100, long, 7)
        const out = withSteps(replyLine(4), steps)
        const member = headerOf(out).blob.steps!
        const keep = member.rows.length
        expect(keep).toBeGreaterThan(0)
        expect(member.rows).toEqual(steps.rows.slice(0, keep))
        expect(member.omitted).toBe(107 - keep)
        expect(bytes(member)).toBeLessThanOrEqual(STEPS_MEMBER_BYTES)
        expect(memberBytes(steps, keep + 1)).toBeGreaterThan(STEPS_MEMBER_BYTES)
    })

    test('32 KiB: the line stays within its limit', () => {
        const steps = many(100)
        const line = replyLineOf(HEADER_LINE_BYTES - 3000)
        const out = withSteps(line, steps)
        const keep = headerOf(out).blob.steps!.rows.length
        expect(keep).toBeGreaterThan(0)
        expect(bytes(out)).toBeLessThanOrEqual(HEADER_LINE_BYTES)
        expect(bytes(line) + 9 + memberBytes(steps, keep + 1)).toBeGreaterThan(HEADER_LINE_BYTES)
        expect(withoutSteps(out)).toBe(line)
    })

    test('when not one step fits the count alone is sent, and without room for that the line as given', () => {
        const steps = many(5)
        const counted = bytes({ rows: [], omitted: 5 }) + 9
        const fits = replyLineOf(HEADER_LINE_BYTES - counted)
        const out = withSteps(fits, steps)
        expect(headerOf(out).blob.steps).toEqual({ rows: [], omitted: 5 })
        expect(bytes(out)).toBe(HEADER_LINE_BYTES)
        const full = replyLineOf(HEADER_LINE_BYTES - counted + 1)
        expect(withSteps(full, steps)).toBe(full)
    })

    test('a landing line keeps tools, external, call and earlier as they were', () => {
        const entry = pauseEntry({ external, run: { asked: 2, rounds: 1, covers: 0, rows: [{ tool: 'folder_write', path: 'a.txt', outcome: 'ran', byAnswer: true }] } })
        const line = landingHeader({ key: 'k', restoreGen: 0, at: 1, stamp: 's1', entry, outcome: 'denied', reason: 'user' })
        expect(headerOf(line).blob.earlier).toBeDefined()
        const out = withSteps(line, many(100))
        expect(headerOf(out).blob.steps!.rows.length).toBeGreaterThan(0)
        expect(bytes(out)).toBeLessThanOrEqual(HEADER_LINE_BYTES)
        expect(withoutSteps(out)).toBe(line)
    })

    test('a landing record names the steps of its entry and then those made after it, fitted after everything else', () => {
        const servers: ExternalMember = { v: 1, servers: Array.from({ length: 30 }, (_value, at) => ({ name: `server-${at}-${'s'.repeat(50)}`, calls: 1, failed: 1, bytes: 1 })) }
        const report = { ran: 3, policy: 'deny' as const, exceptions: Array.from({ length: 15 }, (_value, at) => ({ tool: `tool-${at}-${'n'.repeat(60)}`, cap: null, outcome: 'denied' as const, reason: 'class' as const, n: 1 })) }
        const plain: PauseEntry = { ...pauseEntry({ pad: 24 * 1024, external: servers }), tools: report }
        const carrying: PauseEntry = { ...plain, blob: { ...plain.blob, steps: { rows: many(60).rows, omitted: 4 } } }
        const land = (entry: PauseEntry, steps?: RunSteps) => landingHeader({ key: 'k', restoreGen: 0, at: 1, stamp: 's1', entry, outcome: 'ran', ...(steps === undefined ? {} : { steps }) })

        const without = land(plain)
        const out = land(carrying, many(60, short, 1))

        expect(withoutSteps(out)).toBe(without)
        expect(bytes(out)).toBeLessThanOrEqual(HEADER_LINE_BYTES)
        const member = headerOf(out).blob.steps!
        expect(member.rows).toEqual(many(60).rows.slice(0, member.rows.length))
        expect(member.rows.length + member.omitted!).toBe(125)
        expect(headerOf(land(plain, many(2, short))).blob.steps).toEqual({ rows: many(2, short).rows })
        expect(headerOf(land({ ...plain, blob: { ...plain.blob, steps: { rows: [short(9)] } } }, many(2, short))).blob.steps)
            .toEqual({ rows: [short(9), ...many(2, short).rows] })
    })

    test('the steps of two parts are the first 100 of both, the rest counted', () => {
        expect(addSteps(many(90, short, 1), many(30, short, 2))).toEqual({ rows: [...many(90, short).rows, ...many(10, short).rows], omitted: 23 })
    })
})

function pauseEntry(over: { pad?: number, content?: string, viewText?: string, external?: ExternalMember, run?: PauseEntryInput['run'] } = {}): PauseEntry {
    const entry = buildPauseEntry({
        blob: { v: 1, kind: 'sched', id: 'r1', text: 'x'.repeat(over.pad ?? 1) },
        arm: { hash: 'h'.repeat(64), at: 10 },
        itemAt: 20,
        assistant: '11111111-2222-4333-8444-555555555555',
        call: { name: 'folder_write', url: 'internal:folder', args: { path: 'notes/a.txt', content: over.content ?? 'c' }, pre: 'absent' },
        request: { summary: 'write', kind: 'mutating', view: { action: [{ text: over.viewText ?? '' }], instructionTarget: false, replacement: null, offerAlways: false } },
        report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null },
        external: over.external ?? null,
        ...(over.run === undefined ? {} : { run: over.run }),
    })
    if (entry === null) {
        throw new Error('the entry builder refused')
    }
    return entry
}

const groupBytes = (entry: PauseEntry): number => bytes(entry.blob) + bytes(entry.tools) + (entry.external === undefined ? 0 : bytes(entry.external))
const requestBytes = (entry: PauseEntry): number => bytes({ key: '00000000-0000-0000-0000-000000000000', restoreGen: Number.MAX_SAFE_INTEGER, hours: 168, pause: entry })
const entrySteps = (entry: PauseEntry): { rows: Step[], omitted?: number } | undefined => entry.blob.steps as { rows: Step[], omitted?: number } | undefined

describe('T6 the member of a waiting call', () => {
    test('the member limit: rows are cut to 12 KiB and everything else of the entry is unchanged', () => {
        const entry = pauseEntry()
        const out = withEntrySteps(entry, many(100))
        const member = entrySteps(out)!
        expect(member.rows.length).toBeGreaterThan(0)
        expect(member.omitted).toBe(100 - member.rows.length)
        expect(bytes(member)).toBeLessThanOrEqual(STEPS_MEMBER_BYTES)
        expect({ ...out, blob: { ...out.blob, steps: undefined } }).toEqual(entry)
    })

    test('the group limit: blob, tools and external stay within 23 KiB', () => {
        const entry = pauseEntry({ pad: 18 * 1024, external })
        const out = withEntrySteps(entry, many(100))
        expect(entrySteps(out)!.rows.length).toBeGreaterThan(0)
        expect(bytes(entrySteps(out))).toBeLessThan(STEPS_MEMBER_BYTES - 1024)
        expect(groupBytes(out)).toBeLessThanOrEqual(ENTRY_GROUP_BYTES)
    })

    test('the group limit counts the server member', () => {
        const servers: ExternalMember = { v: 1, servers: Array.from({ length: 30 }, (_value, at) => ({ name: `server-${at}-${'s'.repeat(50)}`, calls: 1, failed: 1, bytes: 1 })) }
        const entry = pauseEntry({ pad: 14 * 1024, external: servers })
        expect(bytes(entry.external)).toBeGreaterThan(1024)
        const out = withEntrySteps(entry, many(100))
        expect(entrySteps(out)!.rows.length).toBeGreaterThan(0)
        expect(groupBytes(out)).toBeLessThanOrEqual(ENTRY_GROUP_BYTES)
    })

    test('a group with no room for a row takes the count, and with no room for that the entry is unchanged', () => {
        const base = groupBytes(pauseEntry())
        const counted = bytes({ rows: [], omitted: 100 }) + 9
        const fits = pauseEntry({ pad: 1 + ENTRY_GROUP_BYTES - base - counted })
        expect(entrySteps(withEntrySteps(fits, many(100)))).toEqual({ rows: [], omitted: 100 })
        const full = pauseEntry({ pad: 2 + ENTRY_GROUP_BYTES - base - counted })
        expect(withEntrySteps(full, many(100))).toBe(full)
    })

    test('the request limit: a call near 272 KiB keeps fitting its create request', () => {
        // Quotes are escaped once in the arguments text and again in the request, so the request is far larger than the arguments.
        const content = '"'.repeat(60_000)
        const base = requestBytes(pauseEntry({ content }))
        const nearly = pauseEntry({ content, viewText: 'v'.repeat(CREATE_REQUEST_BYTES - 3000 - base) })
        expect(requestBytes(nearly)).toBeLessThan(CREATE_REQUEST_BYTES)
        const out = withEntrySteps(nearly, many(100))
        expect(entrySteps(out)!.rows.length).toBeGreaterThan(0)
        expect(bytes(entrySteps(out))).toBeLessThan(3000)
        expect(requestBytes(out)).toBeLessThanOrEqual(CREATE_REQUEST_BYTES)

        const over = pauseEntry({ content, viewText: 'v'.repeat(CREATE_REQUEST_BYTES - 100 - base) })
        expect(withEntrySteps(over, many(100))).toBe(over)
    })
})

describe('T6 the builder', () => {
    test('steps are added after the members have been fitted, so the largest blob still waits', () => {
        // The longest message that still leaves a landing line its room.
        const pad = 28 * 1024 - 900
        const entry = pauseEntry({ pad })
        const stepped = buildPauseEntry({
            blob: entry.blob, arm: entry.arm, itemAt: entry.itemAt, assistant: entry.assistant,
            call: { name: 'folder_write', url: 'internal:folder', args: { path: 'notes/a.txt', content: 'c' }, pre: 'absent' },
            request: { summary: 'write', kind: 'mutating', view: entry.ask.view },
            report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null }, external: null, steps: many(100),
        })
        expect(stepped).toEqual(entry)
    })
})

describe('T7 the reader', () => {
    test('a row is rebuilt from its four fields, cleaned and cut', () => {
        const read = readStepsMember({
            rows: [
                { name: 'fo\u0001lder\u202Eread', summary: 'a\u0007/b\n', outcome: 'ran', via: 'grant', args: 'secret', output: 'secret', asked: true },
                { name: 'n'.repeat(200), summary: 's'.repeat(200), outcome: 'denied', via: 'magic' },
                { name: 'x', summary: '', outcome: 'error', via: 7 },
            ],
        })
        expect(read).toStrictEqual({
            rows: [
                { name: 'folder\\u202eread', summary: 'a/b', outcome: 'ran', via: 'grant' },
                { name: 'n'.repeat(128), summary: 's'.repeat(123), outcome: 'denied' },
                { name: 'x', summary: '', outcome: 'error' },
            ],
            omitted: 0,
        })
    })

    test.each(['dialog', 'grant', 'run', 'server', 'auto', 'auto-create'])('the via %s is kept', (via) => {
        expect(readStepsMember({ rows: [{ name: 'a', summary: '', outcome: 'ran', via }] })!.rows[0].via).toBe(via)
    })

    test('a bad row is left out and counted, and rows over 100 are counted', () => {
        const good = { name: 'a', summary: '', outcome: 'stopped' }
        expect(readStepsMember({ rows: [good, null, 'x', { ...good, name: 7 }, { ...good, summary: null }, { ...good, outcome: 'maybe' }, good], omitted: 2 }))
            .toEqual({ rows: [good, good], omitted: 7 })
        const read = readStepsMember({ rows: Array.from({ length: 101 }, () => good) })!
        expect(read.rows).toHaveLength(100)
        expect(read.omitted).toBe(1)
    })

    test('rows may be empty with a count', () => {
        expect(readStepsMember({ rows: [], omitted: 4 })).toEqual({ rows: [], omitted: 4 })
    })

    test.each<[string, unknown]>([
        ['absent', undefined], ['null', null], ['a list', []], ['text', 'steps'], ['no rows', { omitted: 3 }], ['rows that are no list', { rows: {} }],
        ['a negative count', { rows: [], omitted: -1 }], ['a fraction', { rows: [], omitted: 1.5 }], ['a count in text', { rows: [], omitted: '2' }],
    ])('%s reads as no steps', (_name, value) => {
        expect(readStepsMember(value)).toBeNull()
    })
})

const LIMIT = 16 * 1024
const turnOf = (content: string, over: Partial<Turn> = {}): Turn => ({ id: 'k/a', role: 'assistant', content, at: 1, state: 'done', ...over })
/** Content that makes `turn` take exactly `target` bytes. */
function filled(turn: Turn, target: number): Turn {
    const out = { ...turn, content: 'r'.repeat(target - turnBytes({ ...turn, content: '' })) }
    expect(turnBytes(out)).toBe(target)
    return out
}
const rows = (count: number): Step[] => many(count, short).rows
const asked: Step = { name: 'folder_write', summary: 'a.txt', outcome: 'ran', asked: true }
const plainAsked: Step = { name: 'folder_write', summary: 'a.txt', outcome: 'ran' }

describe('T8 steps give way to the text of a turn', () => {
    test('a turn that fits, and a turn without steps, are returned as given', () => {
        const fits = turnOf('short', { steps: rows(3), stepsOmitted: 1 })
        expect(fitTurnSteps(fits, LIMIT)).toBe(fits)
        const over = turnOf('r'.repeat(LIMIT))
        expect(fitTurnSteps(over, LIMIT)).toBe(over)
    })

    test('unmarked steps leave from the end into the count until the turn fits', () => {
        const expected = filled(turnOf('', { steps: rows(2), stepsOmitted: 58 }), LIMIT)
        const out = fitTurnSteps(turnOf(expected.content, { steps: rows(60) }), LIMIT)
        expect(out).toEqual(expected)
    })

    test('the count goes last: with no room for it the turn is the one without steps', () => {
        const bare = filled(turnOf(''), LIMIT)
        expect(fitTurnSteps({ ...bare, steps: rows(60) }, LIMIT)).toEqual(bare)
        expect(fitTurnSteps({ ...bare, stepsOmitted: 5 }, LIMIT)).toEqual(bare)
        const room = filled(turnOf(''), LIMIT - 40)
        expect(fitTurnSteps({ ...room, steps: rows(60) }, LIMIT)).toEqual({ ...room, stepsOmitted: 60 })
        expect(fitTurnSteps({ ...bare, content: `${bare.content}more`, steps: rows(2) }, LIMIT)).toEqual({ ...bare, content: `${bare.content}more` })
    })

    test('asked calls keep their marks while another step or a count is left, and lose them with neither', () => {
        const counted = filled(turnOf('', { steps: [asked] }), LIMIT - 40)
        expect(fitTurnSteps({ ...counted, steps: [asked, ...rows(60)] }, LIMIT, 1)).toEqual({ ...counted, steps: [asked], stepsOmitted: 60 })
        const today = filled(turnOf('', { steps: [plainAsked] }), LIMIT)
        const out = fitTurnSteps({ ...today, steps: [asked, ...rows(60)] }, LIMIT, 1)
        expect(out).toStrictEqual(today)
        expect(fitTurnSteps({ ...today, content: `${today.content}more`, steps: [asked, ...rows(1)] }, LIMIT, 1))
            .toStrictEqual({ ...today, content: `${today.content}more` })
    })

    test('asked calls without a mark never leave, whatever else gives way', () => {
        const lone = filled(turnOf('', { steps: [plainAsked] }), LIMIT + 1)
        expect(fitTurnSteps(lone, LIMIT, 1)).toStrictEqual(lone)
        const long = filled(turnOf('', { steps: [plainAsked] }), LIMIT + 500)
        expect(fitTurnSteps(long, LIMIT, 1)).toStrictEqual(long)
        const two = [plainAsked, { ...plainAsked, summary: 'b.txt' }]
        const tight = filled(turnOf('', { steps: two }), LIMIT + 1)
        expect(fitTurnSteps({ ...tight, steps: [...two, ...rows(3)], stepsOmitted: 2 }, LIMIT, 2)).toStrictEqual(tight)
    })
})

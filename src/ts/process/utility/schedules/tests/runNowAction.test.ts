/**
 * The Run now action of the Scheduled runs section: which preset a tap uses and names, the confirm that gates every call, the
 * closure the engine's `runNow` is given (open the conversation, then send the run's text with the chosen preset), the mapping of
 * every typed result to the line the person sees, and the by-you last line.
 *
 * FAKED: every dependency of the action (`RunNowDeps`), so no engine, alert or database is loaded. The copy lookups, the
 * ledger rules and the eligibility are real.
 *
 * Labels: (G) guard over a new module (no pre-fix run is possible, the module is absent); M<n> names the mutant each row kills.
 */
import { describe, expect, test, vi } from 'vitest'

// The real command is never called here (every test passes its own); the module is replaced so its store and engine graph does not load.
vi.mock('../runCommands', () => ({ runNow: vi.fn() }))

import { language } from '../../../../../lang'
import type { SendRefusal, SendResult } from '../../utilityConversation.svelte'
import type { RunListEntry } from '../runCommands'
import { formatRunWhen } from '../runCopy'
import { BY_YOU_REASON, type ScheduleRunEntry } from '../scheduleLedger'
import type { RunNowRefusal, RunNowResult, RunNowTarget } from '../scheduleRunNow'
import {
    chooseRunNowPreset, lastRunLine, runNowAction, runNowOutcome,
    type RunNowDeps, type RunNowOpen, type RunNowOutcome,
} from '../runNowAction'

const text = language.scheduledRuns
const AT = Date.UTC(2027, 0, 4, 9, 31)

function entry(last: ScheduleRunEntry | null = { slot: 's1', slotAt: 1000, state: 'missed', at: AT, owner: null }, over: Partial<RunListEntry> = {}): RunListEntry {
    return {
        view: { status: 'readable', raw: { id: 'r1' }, index: 1, envelope: { id: 'r1', paused: false } as never },
        fields: { id: 'r1', conversationId: 'conv-1', presetId: 'p1', text: 'say hi', h: 9, m: 30, repeat: { kind: 'daily' } },
        title: 'Trip plan',
        conversationGone: false,
        presetName: 'Alpha',
        group: 'active',
        nextAt: null,
        last,
        ...over,
    }
}

const PRESETS = [{ id: 'p1', name: 'Alpha' }, { id: 'p2', name: 'Beta' }, { id: 'p3', name: '' }]

type Fakes = { deps: RunNowDeps, calls: { confirm: string[], open: string[], send: Array<[string, string]>, runNow: number } }

/** A `runNow` that calls the closure and answers as the real one does for a stored or refused send. */
function fakeRunNow(calls: Fakes['calls']): RunNowDeps['runNow'] {
    return async (_target: RunNowTarget, send: () => Promise<SendResult | null>): Promise<RunNowResult> => {
        calls.runNow++
        const sent = await send()
        if (sent === null || sent.status !== 'sent' || sent.saved === false) {
            return { ok: false, sent: false, reason: 'not-sent', send: sent }
        }
        return { ok: true, already: false }
    }
}

function fakes(over: Partial<RunNowDeps> = {}, confirmAnswer = true, open: 'opened' | 'declined' | 'unavailable' = 'opened'): Fakes {
    const calls: Fakes['calls'] = { confirm: [], open: [], send: [], runNow: 0 }
    const deps: RunNowDeps = {
        runNow: fakeRunNow(calls),
        confirm: async (message) => { calls.confirm.push(message); return confirmAnswer },
        openConversation: async (id) => { calls.open.push(id); return open },
        send: async (presetId, body) => { calls.send.push([presetId, body]); return { status: 'sent', saved: true } },
        leaveConfirm: async () => true,
        presets: () => PRESETS,
        currentPresetId: () => 'p2',
        assistantPresetId: () => null,
        ...over,
    }
    return { deps, calls }
}

describe('chooseRunNowPreset', () => {
    const base = { runPresetId: 'p1', assistantPresetId: null, currentId: 'p2', presets: PRESETS }

    test('(G) M1 M2 M3 the run\'s own preset first, then the current one, never an unusable one; a bound assistant\'s preset wins', () => {
        expect(chooseRunNowPreset(base)).toEqual({ kind: 'use', presetId: 'p1', name: 'Alpha' })
        expect(chooseRunNowPreset({ ...base, runPresetId: 'gone' })).toEqual({ kind: 'use', presetId: 'p2', name: 'Beta' })
        expect(chooseRunNowPreset({ ...base, runPresetId: 'gone', currentId: '' })).toEqual({ kind: 'none' })
        expect(chooseRunNowPreset({ ...base, runPresetId: 'gone', currentId: 'gone' })).toEqual({ kind: 'none' })
        expect(chooseRunNowPreset({ ...base, assistantPresetId: 'p2' })).toEqual({ kind: 'use', presetId: 'p2', name: 'Beta' })
        // A bound assistant's preset replaces any id at send time, so a fallback would be overridden and misnamed.
        expect(chooseRunNowPreset({ ...base, assistantPresetId: 'gone' })).toEqual({ kind: 'none' })
    })

    test('(G) a preset with no name shows the untitled task preset name', () => {
        expect(chooseRunNowPreset({ ...base, runPresetId: 'p3' })).toEqual({ kind: 'use', presetId: 'p3', name: language.utility.editor.untitled })
    })
})

describe('runNowAction', () => {
    test('(G) M4 No on the confirm calls runNow, open and send never', async () => {
        const { deps, calls } = fakes({}, false)
        expect(await runNowAction(entry(), deps)).toEqual({ kind: 'none' })
        expect(calls.confirm).toHaveLength(1)
        expect(calls.runNow).toBe(0)
        expect(calls.open).toEqual([])
        expect(calls.send).toEqual([])
    })

    test('(G) M7 the confirm names the conversation and the preset: the run\'s own, the fallback, and the untitled forms', async () => {
        const own = fakes()
        await runNowAction(entry(), own.deps)
        expect(own.calls.confirm).toEqual([text.runNowConfirm('Trip plan', 'Alpha')])
        const fallback = fakes({ presets: () => [{ id: 'p2', name: 'Beta' }] })
        await runNowAction(entry(), fallback.deps)
        expect(fallback.calls.confirm).toEqual([text.runNowConfirm('Trip plan', 'Beta')])
        expect(fallback.calls.send).toEqual([['p2', 'say hi']])
        const untitled = fakes()
        await runNowAction(entry(undefined, { title: null, fields: { ...entry().fields!, presetId: 'p3' } }), untitled.deps)
        expect(untitled.calls.confirm).toEqual([text.runNowConfirm(language.reminders.untitledConversation, language.utility.editor.untitled)])
        expect(text.runNowConfirm('Trip plan', 'Alpha')).toContain('Alpha')
    })

    test('(G) M6 an opened conversation gets the run\'s text with the chosen preset, not the current one, and the leave question', async () => {
        const leave = vi.fn(async () => true)
        const seen: Array<() => Promise<boolean>> = []
        const { deps, calls } = fakes({
            leaveConfirm: leave,
            openConversation: async (id, confirmDiscard) => { calls.open.push(id); seen.push(confirmDiscard); return 'opened' },
        })
        expect(await runNowAction(entry(), deps)).toEqual({ kind: 'none' })
        expect(calls.open).toEqual(['conv-1'])
        expect(calls.send).toEqual([['p1', 'say hi']])
        expect(seen).toEqual([leave])
    })

    test('(G) M5 a declined leave question sends nothing and shows nothing', async () => {
        const { deps, calls } = fakes({}, true, 'declined')
        expect(await runNowAction(entry(), deps)).toEqual({ kind: 'none' })
        expect(calls.send).toEqual([])
    })

    test('(G) an unavailable conversation says the conversation is gone and sends nothing', async () => {
        const { deps, calls } = fakes({}, true, 'unavailable')
        expect(await runNowAction(entry(), deps)).toEqual({ kind: 'error', text: text.failConversationGone })
        expect(calls.send).toEqual([])
    })

    test('(G) a throwing open reads as failed, a throwing send reads as failed', async () => {
        const opening = fakes({ openConversation: async () => { throw new Error('boom') } })
        const real = opening.deps.runNow
        opening.deps.runNow = async (target, send) => {
            try { return await real(target, send) } catch { return { ok: false, sent: false, reason: 'not-sent', send: null } }
        }
        expect(await runNowAction(entry(), opening.deps)).toEqual({ kind: 'error', text: text.runNowFailed })
    })

    test('(G) M14 an entry Run now is not offered for asks nothing and answers none', async () => {
        const { deps, calls } = fakes()
        const failed = entry({ slot: 's1', slotAt: 1000, state: 'failed', at: AT, owner: null })
        expect(await runNowAction(failed, deps)).toEqual({ kind: 'none' })
        expect(calls.confirm).toEqual([])
        expect(calls.runNow).toBe(0)
    })

    test('(G) M19 no usable preset says so and asks, opens and sends nothing', async () => {
        const { deps, calls } = fakes({ presets: () => [], currentPresetId: () => '' })
        expect(await runNowAction(entry(), deps)).toEqual({ kind: 'error', text: text.runNowNoPreset })
        expect(calls.confirm).toEqual([])
        expect(calls.runNow).toBe(0)
        expect(calls.open).toEqual([])
        expect(calls.send).toEqual([])
    })

    test('(G) a bound assistant\'s preset is the one named and sent', async () => {
        const { deps, calls } = fakes({ assistantPresetId: () => 'p2' })
        await runNowAction(entry(), deps)
        expect(calls.confirm).toEqual([text.runNowConfirm('Trip plan', 'Beta')])
        expect(calls.send).toEqual([['p2', 'say hi']])
    })
})

describe('runNowOutcome', () => {
    const none: RunNowOutcome = { kind: 'none' }
    const failed: RunNowOutcome = { kind: 'error', text: text.runNowFailed }
    const refused = (reason: SendRefusal, message: string): SendResult => ({ status: 'refused', reason, message })
    const notSent = (send: SendResult | null): RunNowResult => ({ ok: false, sent: false, reason: 'not-sent', send })
    const stopped = (reason: RunNowRefusal): RunNowResult => ({ ok: false, sent: false, reason })

    test('(G) M8 an ok result and a pending tap show nothing', () => {
        expect(runNowOutcome({ ok: true, already: false }, 'opened')).toEqual(none)
        expect(runNowOutcome({ ok: true, already: true }, 'opened')).toEqual(none)
        expect(runNowOutcome(stopped('pending'), 'not-reached')).toEqual(none)
    })

    test.each<RunNowRefusal>(['resolved', 'changed', 'already-done'])('(G) a %s slot shows nothing: the refreshed row shows the state', (reason) => {
        expect(runNowOutcome(stopped(reason), 'not-reached')).toEqual(none)
    })

    test.each<RunNowRefusal>(['absent', 'not-ready', 'state-unreadable', 'sealed', 'store-refused', 'unsupported'])('(G) a %s stop reads as failed', (reason) => {
        expect(runNowOutcome(stopped(reason), 'not-reached')).toEqual(failed)
    })

    test('(G) M11a M11b M11c a send refusal is told by its reason, not by an empty message', () => {
        expect(runNowOutcome(notSent(refused('busy', '')), 'opened')).toEqual({ kind: 'error', text: text.runNowBusy })
        // The person's own Stop on the token-cap question is not an error and does not say a reply is in progress.
        expect(runNowOutcome(notSent(refused('cap-stopped', '')), 'opened')).toEqual(none)
        expect(runNowOutcome(notSent(refused('stale', '')), 'opened')).toEqual(failed)
        expect(runNowOutcome(notSent(refused('empty', '')), 'opened')).toEqual(failed)
        expect(runNowOutcome(notSent(refused('preset-gone', 'That preset is gone.')), 'opened')).toEqual({ kind: 'error', text: 'That preset is gone.' })
        // A reason this table does not know, with no message, falls back to the generic line.
        expect(runNowOutcome(notSent(refused('storage-full', '')), 'opened')).toEqual(failed)
    })

    test('(G) M10 a sent message that was not saved says it was sent', () => {
        expect(runNowOutcome(notSent({ status: 'sent', saved: false }), 'opened')).toEqual({ kind: 'error', text: text.runNowNotSaved })
    })

    test.each<[RunNowOpen, RunNowOutcome]>([
        ['declined', none],
        ['unavailable', { kind: 'error', text: text.failConversationGone }],
        ['threw', failed],
        ['not-reached', failed],
        ['opened', failed],
    ])('(G) a not-sent result with no send and the open %s', (open, expected) => {
        expect(runNowOutcome(notSent(null), open)).toEqual(expected)
    })

    test('(G) M9 a send that was not recorded says it was sent: a settled slot as a note, any other code as an error', () => {
        expect(runNowOutcome({ ok: false, sent: true, reason: 'not-recorded', code: 'resolved' }, 'opened')).toEqual({ kind: 'note', text: text.runNowSentSettled })
        expect(runNowOutcome({ ok: false, sent: true, reason: 'not-recorded', code: 'store-refused' }, 'opened')).toEqual({ kind: 'error', text: text.runNowSentNotMarked })
    })
})

describe('lastRunLine', () => {
    const entryOf = (state: ScheduleRunEntry['state'], reason?: string): ScheduleRunEntry => ({ slot: 's', slotAt: 1, state, reason, at: AT, owner: null })
    const when = formatRunWhen(AT)

    test('(G) M15 a run done by you reads done by you; every other entry keeps the engine line', () => {
        const byYou = lastRunLine(entryOf('done', BY_YOU_REASON))
        expect(byYou).toBe(text.lastDoneByYou(when))
        expect(byYou).not.toBe(text.lastDone(when))
        expect(lastRunLine(entryOf('done'))).toBe(text.lastDone(when))
        expect(lastRunLine(entryOf('failed', BY_YOU_REASON))).toBe(text.lastFailed(when))
        expect(lastRunLine(entryOf('skipped'))).toBe(text.lastSkipped(when))
        expect(lastRunLine(entryOf('missed'))).toBe(text.lastMissed(when))
        expect(lastRunLine(entryOf('claimed'))).toBe(text.lastRunning(when))
    })

    test('T4-25 the zone reaches both the done-by-you line and the engine line', () => {
        const zoned = formatRunWhen(AT, 'Pacific/Kiritimati')
        expect(zoned).not.toBe(formatRunWhen(AT, 'Pacific/Pago_Pago'))
        expect(lastRunLine(entryOf('done', BY_YOU_REASON), 'Pacific/Kiritimati')).toBe(text.lastDoneByYou(zoned))
        expect(lastRunLine(entryOf('missed'), 'Pacific/Kiritimati')).toBe(text.lastMissed(zoned))
    })
})

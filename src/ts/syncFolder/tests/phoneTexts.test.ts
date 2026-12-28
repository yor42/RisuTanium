/**
 * The two questions of a phone's upload: what they say, and that a Sync and a Check ask them on the screen of the flow.
 * Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from '../../../lang'
import type { PageSyncOwn } from '../../drive/sync/pageDeps'
import type { OmittedItem, OmittedKind } from '../../drive/sync/snapshotRoot'
import type { PullDeps } from '../../drive/sync/syncPull'
import type { SyncNative, SyncSessionNative } from '../../drive/sync/syncNative'
import { resetTaskHostForTests } from '../../alertTask.svelte'
import { createSyncFlow, type FlowPorts } from '../flow.svelte'
import { answerScreen, hostState, resetHostStateForTests, type HostScreen } from '../hostState.svelte'
import { leftOutPrompt, lostKeysPrompt, retryStopText, stopText, type PromptText } from '../texts'

vi.setConfig({ testTimeout: 60_000 })

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

const item = (kind: OmittedKind, ref: string): OmittedItem => ({ kind, ref, reason: 'unreadable' })
const said = (prompt: PromptText): string => [prompt.title, ...prompt.lines, prompt.cancel, prompt.confirm].join('\n')

describe('the question about keys that cannot be read', () => {
    test('one key: its name, the singular sentences, a danger button and Cancel', () => {
        const prompt = lostKeysPrompt(['My <b>connection</b>'])
        expect(prompt.title).toBe('A saved key can\'t be read on this device.')
        expect(prompt.lines).toEqual([
            'My <b>connection</b>',
            'If you upload, this key is empty in the new sync, and other devices that take it lose their own. To keep it, cancel and enter the key again.',
        ])
        expect([prompt.cancel, prompt.confirm, prompt.danger]).toEqual([language.cancel, 'Upload anyway', true])
    })

    test('many keys: at most 20 names, each cut to 100 characters, and the rest as a count', () => {
        const names = ['x'.repeat(150), ...Array.from({ length: 21 }, (_, index) => `Server (slot ${index})`)]
        const prompt = lostKeysPrompt(names)
        expect(prompt.title).toBe('Some saved keys can\'t be read on this device.')
        expect(prompt.lines[0].startsWith(`${'x'.repeat(100)}..., Server (slot 0), `)).toBe(true)
        expect(prompt.lines[0].endsWith('Server (slot 18) and 2 more')).toBe(true)
        expect(prompt.lines[1]).toContain('these keys are empty in the new sync')
        expect(lostKeysPrompt(['a', 'b']).lines[0]).toBe('a, b')
    })
})

describe('the question about items that would be left out', () => {
    test('every kind: counts, what happens to each sort, the wait line, a danger button and Cancel', () => {
        const prompt = leftOutPrompt([
            item('unit', 'u1'), item('unit', 'u2'), item('asset', 'a'), item('inlay', 'i'), item('side', 's'),
        ])
        expect(prompt.title).toBe('Some items would be left out of this sync.')
        expect(prompt.lines).toEqual([
            '2 items, 1 file, 1 chat media file, and 1 kind of other app data',
            'The last sync may have had them, but they can\'t be uploaded now.',
            'Other devices lose these task presets, alternative replies or saved conversations when they take this sync.',
            'Devices that don\'t have the other items yet won\'t get them.',
            'If your sync app is still working, cancel, wait, and sync again.',
        ])
        expect([prompt.cancel, prompt.confirm, prompt.danger]).toEqual([language.cancel, 'Upload without them', true])
    })

    test('units only and other kinds only leave out the line of the sort that is not there', () => {
        expect(leftOutPrompt([item('unit', 'u1'), item('unit', 'u2')]).lines).toHaveLength(4)
        expect(leftOutPrompt([item('unit', 'u1'), item('unit', 'u2')]).lines.join('\n')).not.toContain('Devices that don\'t have')
        const others = leftOutPrompt([item('asset', 'a'), item('asset', 'b')])
        expect(others.lines).toEqual([
            '2 files',
            'The last sync may have had them, but they can\'t be uploaded now.',
            'Devices that don\'t have these items yet won\'t get them.',
            'If your sync app is still working, cancel, wait, and sync again.',
        ])
    })

    test('one item speaks of one', () => {
        const unit = leftOutPrompt([item('unit', 'u1')])
        expect(unit.title).toBe('An item would be left out of this sync.')
        expect(unit.lines.slice(0, 3)).toEqual([
            '1 item',
            'The last sync may have had it, but it can\'t be uploaded now.',
            'Other devices lose this task preset, alternative reply or saved conversation when they take this sync.',
        ])
        expect(unit.confirm).toBe('Upload without it')
        expect(leftOutPrompt([item('asset', 'a')]).lines[2]).toBe('Devices that don\'t have this item yet won\'t get it.')
        expect(leftOutPrompt([item('unit', 'u1'), item('asset', 'a')]).lines[3]).toBe('Devices that don\'t have the other item yet won\'t get it.')
    })

    test('no text of this stage speaks of a PC or states that the last sync had an item', () => {
        const all = [
            said(lostKeysPrompt(['a'])), said(lostKeysPrompt(['a', 'b'])),
            said(leftOutPrompt([item('unit', 'u'), item('asset', 'a')])), said(leftOutPrompt([item('asset', 'a')])),
            stopText({ code: 'keys-locked' }, { landed: false, afterQuestion: false }).text,
            retryStopText({ code: 'keys-locked' }).text, language.store2Boot.flaggedSync,
        ].join('\n')
        expect(all).not.toMatch(/\bPCs?\b/)
        expect(all).not.toMatch(/(?<!may have )\bhad (it|them)\b/i)
    })

    test('the stop of a locked vault has a text in a Sync and in a Check', () => {
        expect(stopText({ code: 'keys-locked' }, { landed: false, afterQuestion: false }).text).toBe(language.syncFolder.stop.keysLocked)
        expect(retryStopText({ code: 'keys-locked' }).text).toBe(language.syncFolder.retry.keysLocked)
    })
})

// ---------------------------------------------------------------- the flow

const PASSWORD = 'correct horse'

async function lowSpaceScreen(after: number): Promise<Extract<HostScreen, { kind: 'low-space' }>> {
    await vi.waitFor(() => {
        expect(hostState.screen?.kind).toBe('low-space')
        expect(hostState.screen!.id).toBeGreaterThan(after)
    }, { timeout: 30_000, interval: 5 })
    return hostState.screen as Extract<HostScreen, { kind: 'low-space' }>
}

/** A flow whose run and Check put both questions of a phone, as an upload of a phone does, and keep the answers. */
function flowWithQuestions(answers: string[]) {
    let held: PageSyncOwn['phone']
    const ask = async (): Promise<void> => {
        if (held === undefined) {
            throw new Error('no questions')
        }
        answers.push(await held.onLostKeys(['Conn']))
        answers.push(await held.onLeftOut([item('unit', 'u')]))
    }
    const unused = {} as unknown
    const ports: FlowPorts = {
        folder: {
            status: async () => ({
                state: 'bound', label: 'sync', driveRoot: false, running: false, paired: true, name: 'This phone', hostName: null, tag: 'abcdefgh',
            }),
            pick: async () => ({ kind: 'cancelled' }),
            forget: async () => { },
            setName: async () => ({ saved: true }),
            saveRemoved: async () => 'empty',
        },
        slots: unused as SyncNative,
        session: unused as SyncSessionNative,
        init: async () => { throw new Error('no set-up here') },
        deps: async own => {
            held = own.phone
            return {} as unknown as PullDeps
        },
        run: async () => {
            await ask()
            return { kind: 'declined' }
        },
        check: async () => {
            await ask()
            return { kind: 'stopped', stop: { code: 'internal' } }
        },
        cleanList: async () => { throw new Error('no clean-up here') },
        cleanApply: async () => { throw new Error('no clean-up here') },
        rewrap: async () => { throw new Error('no password change here') },
        landed: () => false,
        flush: async () => { },
        finishLanded: async () => { },
        askPassword: async () => PASSWORD,
        restart: async () => { },
        writer: 'test',
        formats: { time: ms => `<${ms}>`, size: bytes => `${bytes} B` },
    }
    return createSyncFlow(async () => ports)
}

describe('a Sync and a Check put the questions of a phone on the screen', () => {
    beforeEach(() => {
        resetHostStateForTests()
        resetTaskHostForTests()
    })
    afterEach(() => {
        resetHostStateForTests()
        resetTaskHostForTests()
    })

    test.each(['press', 'check'] as const)('%s: each question is shown as written and its answer is handed back', async kind => {
        const answers: string[] = []
        const flow = flowWithQuestions(answers)
        const done = flow[kind]()
        const first = await lowSpaceScreen(0)
        expect(first.prompt).toEqual(lostKeysPrompt(['Conn']))
        answerScreen(first.id, { kind: 'prompt', confirmed: true })
        const second = await lowSpaceScreen(first.id)
        expect(second.prompt).toEqual(leftOutPrompt([item('unit', 'u')]))
        answerScreen(second.id, { kind: 'prompt', confirmed: false })
        await vi.waitFor(() => expect(answers).toEqual(['continue', 'cancel']))
        if (kind === 'check') {
            await vi.waitFor(() => expect(hostState.screen?.kind).toBe('message'))
            answerScreen(hostState.screen!.id, { kind: 'ok' })
        }
        await done
    })
})

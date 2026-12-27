/**
 * The one screen of the sync folder and the answer it waits for (#410 S7). Guards: nothing here exists without the state.
 */
import { afterEach, describe, expect, test } from 'vitest'
import {
    answerScreen, closeScreen, hostState, openScreen, resetHostStateForTests, showScreen,
} from '../hostState.svelte'

afterEach(() => {
    resetHostStateForTests()
})

describe('one screen at a time', () => {
    test('an answer closes the screen and resolves with it', async () => {
        const answer = openScreen({ kind: 'result', lines: ['a'] })
        const shown = hostState.screen!
        answerScreen(shown.id, { kind: 'ok' })
        await expect(answer).resolves.toEqual({ kind: 'ok' })
        expect(hostState.screen).toBeNull()
    })

    test('an answer to a gone screen is ignored', async () => {
        const first = openScreen({ kind: 'result', lines: [] })
        const stale = hostState.screen!.id
        const second = openScreen({ kind: 'pick-warning', warnings: [] })
        await expect(first).resolves.toEqual({ kind: 'cancel' })
        answerScreen(stale, { kind: 'ok' })
        expect(hostState.screen?.kind).toBe('pick-warning')
        answerScreen(hostState.screen!.id, { kind: 'warning', choice: 'continue' })
        await expect(second).resolves.toEqual({ kind: 'warning', choice: 'continue' })
    })

    test('a shown screen takes no answer, and closing answers cancel', async () => {
        showScreen({ kind: 'pulling' })
        const id = hostState.screen!.id
        answerScreen(id, { kind: 'ok' })
        expect(hostState.screen?.id).toBe(id)
        const waiting = openScreen({ kind: 'result', lines: [] })
        closeScreen()
        await expect(waiting).resolves.toEqual({ kind: 'cancel' })
        expect(hostState.screen).toBeNull()
    })

    test('the drafts are a screen\'s own, copied from what it opens with', () => {
        const picks = { 'side.iris': 'later' as const }
        void openScreen({ kind: 'result', lines: [] }, { name: 'PC', picks })
        hostState.draft.picks['side.iris'] = 'mine'
        expect(picks['side.iris']).toBe('later')
        expect(hostState.draft.name).toBe('PC')
        void openScreen({ kind: 'result', lines: [] })
        expect([hostState.draft.name, Object.keys(hostState.draft.picks)]).toEqual(['', []])
    })

    test('every screen has its own id', () => {
        void openScreen({ kind: 'result', lines: [] })
        const first = hostState.screen!.id
        void openScreen({ kind: 'result', lines: [] })
        expect(hostState.screen!.id).toBeGreaterThan(first)
    })
})

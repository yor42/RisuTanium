// @vitest-environment jsdom

/**
 * The Utility Home run card (`HomeRunCard`): it shows only for a live run (or a send being prepared, or a compaction) of
 * the open Utility-mode conversation, reads the engine's live state through a lazy import, and its Stop calls only the
 * engine's stop.
 *
 * Class: NA = new-component tests (the base has no run card); their red evidence is the scratch mutants, not a base run.
 *
 * REAL: `HomeRunCard`, the conversation model's placeholder test. MOCKED: the conversation engine (a `$state` fake with the
 * fields the card reads and a `stopUtility` spy) and `hybridEntry.openUtilityScreen` (a spy).
 */

import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'

const h = vi.hoisted(() => ({ stop: vi.fn(), openScreen: vi.fn() }))

vi.mock('src/ts/process/utility/utilityConversation.svelte', () => {
    const state = $state({
        mode: 'utility' as string,
        runId: null as string | null,
        preparing: false,
        compacting: false,
        steps: [] as { name: string }[],
        conversationId: 'c1',
    })
    return { utilityConversation: state, stopUtility: h.stop }
})

vi.mock('../../Utility/hybridEntry', () => ({ openUtilityScreen: h.openScreen }))

import { utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
import type { Conversation, SavedConversation } from 'src/ts/process/utility/conversations/conversationModel'
import HomeRunCard from './HomeRunCard.svelte'

const fake = utilityConversation as unknown as {
    mode: string
    runId: string | null
    preparing: boolean
    compacting: boolean
    steps: { name: string }[]
    conversationId: string
}

// A saved conversation as the engine saves it.
function conversation(id: string, title: unknown): SavedConversation {
    return {
        id,
        record: { mode: 'utility', workspaceId: null, preset: null, title, createdAt: 1, updatedAt: 2 },
        turns: [
            { id: `${id}u`, role: 'user', content: 'q', at: 1 },
            { id: `${id}a`, role: 'assistant', content: 'a', at: 2, state: 'done' },
        ],
    } as unknown as SavedConversation
}

const instances: unknown[] = []
let saved: SavedConversation[] = []

async function mountCard(mode: 'utility' | 'hybrid' = 'utility', titleOf?: (conversation: Conversation) => string): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    instances.push(mount(HomeRunCard, { target, props: { saved, mode, titleOf } }))
    flushSync()
    // The card loads the engine lazily; let that load settle.
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    flushSync()
    return target
}

const part = (root: ParentNode, name: string) => root.querySelector<HTMLElement>(`[data-part="${name}"]`)
const byTestId = (root: ParentNode, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()

beforeEach(() => {
    h.stop.mockReset()
    h.openScreen.mockReset()
    fake.mode = 'utility'
    fake.runId = null
    fake.preparing = false
    fake.compacting = false
    fake.steps = []
    fake.conversationId = 'c1'
    saved = [conversation('c1', 'My run'), conversation('c2', 'Other record')]
})

afterEach(async () => {
    for (const instance of instances.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.replaceChildren()
})

describe('the run card', () => {
    test('RC1 NA: a live run shows the card with the saved title, Working and the latest step name as plain text', async () => {
        fake.runId = 'r1'
        fake.steps = [{ name: 'read_file' }, { name: '<b>grep</b>' }]
        const root = await mountCard()

        expect(byTestId(root, 'utility-home-run-card')).not.toBeNull()
        expect(text(part(root, 'home-run-title'))).toBe('My run')
        expect(text(part(root, 'home-run-status'))).toBe(language.utility.live.working)
        expect(part(root, 'home-run-meta')!.textContent).toBe('<b>grep</b>')
        expect(part(root, 'home-run-meta')!.querySelector('b')).toBeNull()
    })

    test('#2917 R: the Home that gives a title function decides the shown title', async () => {
        fake.mode = 'hybrid'
        fake.runId = 'r1'
        const root = await mountCard('hybrid', (conversation) => `shown ${conversation.id}`)

        expect(text(part(root, 'home-run-title'))).toBe('shown c1')
    })

    test('RC2 NA: an unsaved conversation shows the untitled label', async () => {
        fake.runId = 'r1'
        fake.conversationId = 'not-saved'
        const root = await mountCard()
        expect(text(part(root, 'home-run-title'))).toBe(language.utility.history.untitled)
    })

    test('RC3 NA: preparing shows Preparing, no step even with stale steps, and no Stop', async () => {
        fake.preparing = true
        fake.steps = [{ name: 'stale' }]
        const root = await mountCard()

        expect(text(part(root, 'home-run-status'))).toBe(language.homeUtilityRunPreparing)
        expect(part(root, 'home-run-meta')).toBeNull()
        expect(part(root, 'home-run-stop')).toBeNull()
    })

    test('RC4 NA: compacting with a run id shows Compacting, no step, and Stop', async () => {
        fake.runId = 'r1'
        fake.compacting = true
        fake.steps = [{ name: 'stale' }]
        const root = await mountCard()

        expect(text(part(root, 'home-run-status'))).toBe(language.utility.compacting)
        expect(part(root, 'home-run-meta')).toBeNull()
        expect(text(part(root, 'home-run-stop'))).toBe(language.utility.stop)
    })

    test('RC4 NA: a compaction alone (no run id yet) still shows the card with Compacting and no Stop', async () => {
        fake.compacting = true
        const root = await mountCard()

        expect(byTestId(root, 'utility-home-run-card')).not.toBeNull()
        expect(text(part(root, 'home-run-status'))).toBe(language.utility.compacting)
        expect(part(root, 'home-run-stop')).toBeNull()
    })

    test('RC5 NA: Stop calls only the engine stop; a card tap opens the screen', async () => {
        fake.runId = 'r1'
        const root = await mountCard()

        byTestId(root, 'utility-home-run-stop')!.click()
        expect(h.stop).toHaveBeenCalledTimes(1)
        expect(h.openScreen).not.toHaveBeenCalled()

        byTestId(root, 'utility-home-run-open')!.click()
        expect(h.openScreen).toHaveBeenCalledTimes(1)
        expect(h.stop).toHaveBeenCalledTimes(1)
    })

    test('RC6 NA: idle, or a run of the other mode, shows no card; the card goes when the run ends', async () => {
        const idle = await mountCard()
        expect(byTestId(idle, 'utility-home-run-card')).toBeNull()

        fake.mode = 'hybrid'
        fake.runId = 'r1'
        flushSync()
        expect(byTestId(idle, 'utility-home-run-card')).toBeNull()

        fake.mode = 'utility'
        flushSync()
        expect(byTestId(idle, 'utility-home-run-card')).not.toBeNull()

        fake.runId = null
        flushSync()
        expect(byTestId(idle, 'utility-home-run-card')).toBeNull()
    })

    test('RC7 NA: the card carries the themeable parts', async () => {
        fake.runId = 'r1'
        fake.steps = [{ name: 'read_file' }]
        const root = await mountCard()

        for (const name of ['home-run-card', 'home-run-status', 'home-run-stop', 'home-run-title', 'home-run-meta']) {
            expect(part(root, name), name).not.toBeNull()
        }
        expect(part(root, 'home-run-status')!.getAttribute('role')).toBe('status')
    })

    test('RC8 NA: a Hybrid Home shows a live Hybrid run with the Hybrid test ids, and not a Utility run', async () => {
        fake.runId = 'r1'
        fake.steps = [{ name: 'read_file' }]
        const root = await mountCard('hybrid')
        expect(byTestId(root, 'hybrid-home-run-card')).toBeNull()

        fake.mode = 'hybrid'
        flushSync()
        expect(byTestId(root, 'hybrid-home-run-card')).not.toBeNull()
        expect(byTestId(root, 'utility-home-run-card')).toBeNull()
        expect(text(part(root, 'home-run-title'))).toBe('My run')
        expect(text(part(root, 'home-run-status'))).toBe(language.utility.live.working)
        expect(part(root, 'home-run-meta')!.textContent).toBe('read_file')
    })

    test('RC9 NA: the Hybrid card Stop calls only the engine stop, its tap opens the screen, preparing has no Stop, and it goes when the run ends', async () => {
        fake.mode = 'hybrid'
        fake.runId = 'r1'
        const root = await mountCard('hybrid')

        byTestId(root, 'hybrid-home-run-stop')!.click()
        expect(h.stop).toHaveBeenCalledTimes(1)
        expect(h.openScreen).not.toHaveBeenCalled()
        byTestId(root, 'hybrid-home-run-open')!.click()
        expect(h.openScreen).toHaveBeenCalledTimes(1)

        fake.runId = null
        fake.preparing = true
        flushSync()
        expect(text(part(root, 'home-run-status'))).toBe(language.homeUtilityRunPreparing)
        expect(part(root, 'home-run-stop')).toBeNull()

        fake.preparing = false
        flushSync()
        expect(byTestId(root, 'hybrid-home-run-card')).toBeNull()
    })
})

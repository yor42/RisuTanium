// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { get, writable } from 'svelte/store'

// MOCKED: the alert store the prompts share, and `alertSelect`, `alertMd`, `alertWait`, `alertClear` and `waitAlert` (the full alert module drags in
// the whole app). The replacement asks through the real prompt controller in `alertPrompts` and builds the message exactly
// as `alertSelect` does; `alertMd` posts the markdown alert and records it, and `waitAlert` resolves with the first `none`,
// as the real ones do.
const posted = vi.hoisted(() => ({ markdown: [] as string[], toasts: [] as string[] }))
vi.mock(import('src/ts/stores.svelte'), () => ({
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock(import('src/ts/alert'), async () => {
    const { askPrompt } = await import('src/ts/alertPrompts')
    const { alertStore: store } = await import('src/ts/stores.svelte')
    return {
        alertMd: (msg: string) => {
            posted.markdown.push(msg)
            store.set({ type: 'markdown', msg })
        },
        alertToast: (msg: string) => {
            posted.toasts.push(msg)
        },
        // `alertWait` posts and returns the exact object, as the real one does; `alertClear` leaves a prompt alone, as the real one does.
        alertWait: (msg: string, onCancel?: () => void) => {
            const data = onCancel ? { type: 'wait', msg, onCancel } : { type: 'wait', msg }
            store.set(data as alertData)
            return data
        },
        alertClear: () => {
            if (get(store).type === 'select') {
                return
            }
            store.set({ type: 'none', msg: '' })
        },
        waitAlert: () => new Promise<void>((resolve) => {
            const stop = store.subscribe((value) => {
                if (value.type === 'none') {
                    queueMicrotask(() => stop())
                    resolve()
                }
            })
        }),
        alertSelect: async (msg: string[], display?: string, options?: { cancel?: string }) => await askPrompt({
            type: 'select',
            msg: display !== undefined ? `__DISPLAY__${display}||${msg.join('||')}` : msg.join('||'),
            ...(options?.cancel !== undefined ? { cancelAnswer: options.cancel } : {}),
        }),
    } as unknown as typeof import('src/ts/alert')
})

import { changeLanguage, language } from 'src/lang'
import type { alertData } from 'src/ts/alert'
import { ANSWER_GUARD_MS, resetAlertPromptsForTests } from 'src/ts/alertPrompts'
import { dispatchBack, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { alertStore } from 'src/ts/stores.svelte'
import type { ConflictRecord } from 'src/ts/storage/store2/fastForward'
import type { ConversationSubject } from 'src/ts/storage/store2/fastForward/records'
import type { ParkCheck, PeerLiveState, PeerOffer, PeerParkPrompt } from 'src/ts/storage/store2/saveLoop'
import type { Staging } from 'src/ts/storage/store2/owner'
import { formatTime } from 'src/ts/storage/store2/ui/bootText'
import { acknowledged, createPeerUi, type PeerExportResult } from 'src/ts/storage/store2/ui/peerUi'

/**
 * The in-session peer prompts (`store2/ui/peerUi.ts`). The alert controller is real: a prompt is the `select` alert in
 * the shared store, and an answer is the `none` value a button press puts there once the answer guard has passed.
 * Labels: new behaviour. Real timers: the answer guard is a wall-clock window.
 */

const text = () => language.store2Boot

const sleep = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds))

function shown(): alertData {
    return get(alertStore)
}

/** The title and button labels of the `select` alert on screen. */
function selectParts(): { title: string, labels: string[] } {
    const data = shown()
    expect(data.type).toBe('select')
    expect(data.msg.startsWith('__DISPLAY__')).toBe(true)
    const [title, ...labels] = data.msg.substring('__DISPLAY__'.length).split('||')
    return { title, labels }
}

async function waitForSelect(): Promise<void> {
    await vi.waitFor(() => expect(shown().type).toBe('select'))
}

async function press(index: number): Promise<void> {
    await sleep(ANSWER_GUARD_MS + 40)
    alertStore.set({ type: 'none', msg: String(index) })
}

/** The live state of a tab that is parked with nothing unsaved and no typed text. */
const calm = (): PeerLiveState => ({ parked: true, dirty: false, drafts: false })

/** The loop's answer to a Reload press when every resident is clean. */
const cleanNow = async (): Promise<ParkCheck> => 'clean'

/** A request the test settles itself, counting how often the loop was asked. */
function manualCheck() {
    let settle: (verdict: ParkCheck) => void = () => { }
    const calls = { count: 0 }
    const request = (): Promise<ParkCheck> => {
        calls.count += 1
        return new Promise<ParkCheck>((resolve) => { settle = resolve })
    }
    return { request, calls, answer: (verdict: ParkCheck) => settle(verdict) }
}

function newUi(options: { exportAvailable?: boolean } = {}) {
    const reload = vi.fn()
    return { reload, ui: createPeerUi({ reload, ...options }) }
}

const prompt = (fields: Partial<PeerParkPrompt> & Pick<PeerParkPrompt, 'offers'>): PeerParkPrompt => ({
    reason: 'peer-commit',
    unsaved: true,
    ...fields,
})

beforeEach(() => {
    changeLanguage('en')
    posted.markdown.length = 0
    posted.toasts.length = 0
    resetBackHandlersForTests()
    resetAlertPromptsForTests()
    alertStore.set({ type: 'none', msg: '' })
})

afterEach(() => {
    resetAlertPromptsForTests()
    alertStore.set({ type: 'none', msg: '' })
})

describe('decide: the wording of every reason and every reason save-mine is missing', () => {
    const reasons = [
        ['peer-commit', () => text().peerCommitTitle],
        ['replaced', () => text().peerReplacedTitle],
    ] as const
    const missing = [
        [undefined, () => ''],
        // No export is available in these prompts, so the Node wording names no Export button.
        ['node', () => ` ${text().peerNoSaveNode} ${text().peerNodeReloadDropsOnly}`],
        ['replaced', () => ` ${text().peerNoSaveReplaced}`],
        ['carries', () => ` ${text().peerNoSaveBlockedCount.replace('{count}', '0')}`],
    ] as const
    const offerSets: PeerOffer[][] = [['reload'], ['reload', 'save-mine']]

    for (const [reason, titleOf] of reasons) {
        for (const [unavailable, suffix] of missing) {
            for (const offers of offerSets) {
                test(`${reason}, save-mine unavailable ${String(unavailable)}, offers ${offers.join('+')}`, async () => {
                    const { ui } = newUi()
                    void ui.decide(prompt({ reason, offers, saveMineUnavailable: unavailable }))
                    await waitForSelect()
                    const { title, labels } = selectParts()
                    expect(title).toBe(`${titleOf()}${suffix()}`)
                    expect(labels).toEqual(offers.map((offer) => offer === 'reload' ? text().peerReload : text().peerSaveMine))
                })
            }
        }
    }
})

describe('decide: the shared Save-mine-unavailable message names what is blocked', () => {
    /** Asks a Reload-only prompt that carries `blocked`, and returns the sentence after the title. */
    async function blockedSentence(names: string[], count: number): Promise<string> {
        const { ui } = newUi()
        void ui.decide(prompt({ offers: ['reload'], saveMineUnavailable: 'carries', blocked: { names, count } }))
        await waitForSelect()
        const { title, labels } = selectParts()
        // The title holds no `||`: the buttons after it are exactly the offers.
        expect(labels).toEqual([text().peerReload])
        const head = `${text().peerCommitTitle} `
        expect(title.startsWith(head)).toBe(true)
        return title.substring(head.length)
    }

    const listed = (list: string) => text().peerNoSaveBlocked.replace('{names}', () => list)
    const counted = (count: number) => text().peerNoSaveBlockedCount.replace('{count}', String(count))

    test('no names: the sentence carries the count alone', async () => {
        expect(await blockedSentence([], 3)).toBe(counted(3))
    })

    test('the count is the plan count, not zero, when the list is empty', async () => {
        expect(await blockedSentence([], 7)).toBe(counted(7))
    })

    test('names that clean to nothing leave the count alone', async () => {
        expect(await blockedSentence([' ', '​'], 2)).toBe(counted(2))
    })

    test('one name', async () => {
        expect(await blockedSentence(['Alice'], 1)).toBe(listed('Alice'))
    })

    test('five names are all shown, with no suffix', async () => {
        expect(await blockedSentence(['A', 'B', 'C', 'D', 'E'], 5)).toBe(listed('A, B, C, D, E'))
    })

    test('six names show five and the rest as (+1)', async () => {
        expect(await blockedSentence(['A', 'B', 'C', 'D', 'E', 'F'], 6)).toBe(listed('A, B, C, D, E (+1)'))
    })

    test('six names with two empty show four and (+2): the suffix is the count minus the names shown', async () => {
        expect(await blockedSentence(['A', '', 'B', ' ', 'C', 'D'], 6)).toBe(listed('A, B, C, D (+2)'))
    })

    test('a count above the names listed is counted in the suffix', async () => {
        expect(await blockedSentence(['A', 'B'], 9)).toBe(listed('A, B (+7)'))
    })

    test('a name with || or a run of | never splits the title', async () => {
        expect(await blockedSentence(['a||b', 'c|||||d'], 2)).toBe(listed('a|b, c|d'))
    })

    test('a bar at either end of a name goes, so it cannot meet the separator after the title', async () => {
        expect(await blockedSentence(['x|', '|y|'], 2)).toBe(listed('x, y'))
    })

    test('newlines and tabs become one space', async () => {
        expect(await blockedSentence(['line one\r\nline\ttwo'], 1)).toBe(listed('line one line two'))
    })

    test('control and bidi characters go, and a bar run they separated does not rejoin', async () => {
        expect(await blockedSentence(['a‮b\u0007c', 'p|​|q'], 2)).toBe(listed('abc, p|q'))
    })

    test('a long name is cut to 40 characters with an ellipsis', async () => {
        expect(await blockedSentence(['x'.repeat(200)], 1)).toBe(listed(`${'x'.repeat(39)}…`))
    })

    test('a name with a replacement pattern is shown literally', async () => {
        expect(await blockedSentence(['$&', '$1 $$'], 2)).toBe(listed('$&, $1 $$'))
    })
})

describe('decide: the answer maps over the displayed offers', () => {
    test('export-first is not shown without the export, and reload stays the first button', async () => {
        const { ui } = newUi()
        const answer = ui.decide(prompt({ offers: ['reload', 'export-first'], saveMineUnavailable: 'node' }))
        await waitForSelect()
        expect(selectParts().labels).toEqual([text().peerReload])
        await press(0)
        await expect(answer).resolves.toBe('reload')
    })

    test('an offer left out ahead of another does not shift the answer: index 1 is save-mine, never export-first', async () => {
        const { ui } = newUi()
        const answer = ui.decide(prompt({ offers: ['reload', 'export-first', 'save-mine'] }))
        await waitForSelect()
        expect(selectParts().labels).toEqual([text().peerReload, text().peerSaveMine])
        await press(1)
        await expect(answer).resolves.toBe('save-mine')
    })

    test('with the export available it is shown in its place and answers export-first', async () => {
        const { ui } = newUi({ exportAvailable: true })
        const answer = ui.decide(prompt({ offers: ['reload', 'export-first'], saveMineUnavailable: 'node' }))
        await waitForSelect()
        expect(selectParts().labels).toEqual([text().peerReload, text().peerExportFirst])
        await press(1)
        await expect(answer).resolves.toBe('export-first')
    })

    test('an index no button has is read as reload', async () => {
        const { ui } = newUi()
        const answer = ui.decide(prompt({ offers: ['reload', 'save-mine'] }))
        await waitForSelect()
        await press(7)
        await expect(answer).resolves.toBe('reload')
    })
})

describe('parkedClean: a closable prompt asked once', () => {
    test('the buttons are Reload and Keep reading, and the title names the reason', async () => {
        const { ui } = newUi()
        ui.parkedClean(prompt({ reason: 'peer-commit', unsaved: false, offers: ['reload'] }), () => calm(), cleanNow)
        await waitForSelect()
        expect(selectParts()).toEqual({ title: text().peerCleanCommit, labels: [text().peerReloadOnly, text().peerKeepReading] })
        await press(1)
        await vi.waitFor(() => expect(shown().type).toBe('none'))

        ui.parkedClean(prompt({ reason: 'replaced', unsaved: false, offers: ['reload'] }), () => calm(), cleanNow)
        await waitForSelect()
        expect(selectParts().title).toBe(text().peerCleanReplaced)
    })

    test('Reload reloads', async () => {
        const { ui, reload } = newUi()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => calm(), cleanNow)
        await waitForSelect()
        await press(0)
        await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    })

    test('reproducer: Reload on a tab that became dirty after the prompt was asked reloads nothing', async () => {
        const { ui, reload } = newUi()
        let state = calm()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => state, cleanNow)
        await waitForSelect()
        state = { ...state, dirty: true }
        await press(0)
        await vi.waitFor(() => expect(shown().type).toBe('none'))
        await sleep(30)
        expect(reload).not.toHaveBeenCalled()
    })

    test('reproducer: Reload on a page that was unparked after the prompt was asked reloads nothing', async () => {
        const { ui, reload } = newUi()
        let state = calm()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => state, cleanNow)
        await waitForSelect()
        state = { ...state, parked: false }
        await press(0)
        await vi.waitFor(() => expect(shown().type).toBe('none'))
        await sleep(30)
        expect(reload).not.toHaveBeenCalled()
    })

    test('the state is read when Reload is pressed, so a tab that is clean then still reloads', async () => {
        const { ui, reload } = newUi()
        let state: PeerLiveState = { parked: true, dirty: true, drafts: false }
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => state, cleanNow)
        await waitForSelect()
        state = calm()
        await press(0)
        await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    })

    test('reproducer: a tab with typed text gets the wording that says a reload discards it, for each reason', async () => {
        const { ui } = newUi()
        const typed: PeerLiveState = { parked: true, dirty: false, drafts: true }
        ui.parkedClean(prompt({ reason: 'peer-commit', unsaved: false, offers: ['reload'] }), () => typed, cleanNow)
        await waitForSelect()
        expect(selectParts()).toEqual({ title: text().peerCleanCommitDrafts, labels: [text().peerReloadDrafts, text().peerKeepReading] })
        await press(1)
        await vi.waitFor(() => expect(shown().type).toBe('none'))

        ui.parkedClean(prompt({ reason: 'replaced', unsaved: false, offers: ['reload'] }), () => typed, cleanNow)
        await waitForSelect()
        expect(selectParts()).toEqual({ title: text().peerCleanReplacedDrafts, labels: [text().peerReloadDrafts, text().peerKeepReading] })
    })

    test('Reload on the prompt that warned of typed text reloads', async () => {
        const { ui, reload } = newUi()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => ({ parked: true, dirty: false, drafts: true }), cleanNow)
        await waitForSelect()
        await press(0)
        await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    })

    test('reproducer: text typed after a prompt without the warning was shown makes Reload ask again with the warning, and reload nothing', async () => {
        const { ui, reload } = newUi()
        let state = calm()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => state, cleanNow)
        await waitForSelect()
        expect(selectParts().title).toBe(text().peerCleanCommit)
        state = { ...state, drafts: true }
        await press(0)
        await vi.waitFor(() => expect(selectParts().title).toBe(text().peerCleanCommitDrafts))
        expect(selectParts().labels).toEqual([text().peerReloadDrafts, text().peerKeepReading])
        expect(reload).not.toHaveBeenCalled()

        await press(0)
        await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    })

    test('the second ask follows the same rules: Keep reading closes it, and a tab that became dirty reloads nothing', async () => {
        const { ui, reload } = newUi()
        let state = calm()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => state, cleanNow)
        await waitForSelect()
        state = { ...state, drafts: true }
        await press(0)
        await vi.waitFor(() => expect(selectParts().title).toBe(text().peerCleanCommitDrafts))
        await press(1)
        await vi.waitFor(() => expect(shown().type).toBe('none'))

        state = calm()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => state, cleanNow)
        await waitForSelect()
        state = { ...state, drafts: true }
        await press(0)
        await vi.waitFor(() => expect(selectParts().title).toBe(text().peerCleanCommitDrafts))
        state = { ...state, dirty: true }
        await press(0)
        await vi.waitFor(() => expect(shown().type).toBe('none'))
        await sleep(30)
        expect(reload).not.toHaveBeenCalled()
    })

    test('Keep reading closes the prompt without a reload, and a later prompt then shows', async () => {
        const { ui, reload } = newUi()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => calm(), cleanNow)
        await waitForSelect()
        await press(1)
        await vi.waitFor(() => expect(shown().type).toBe('none'))
        await sleep(30)
        expect(reload).not.toHaveBeenCalled()

        void ui.decide(prompt({ offers: ['reload'] }))
        await waitForSelect()
        expect(selectParts().title).toBe(text().peerCommitTitle)
    })
})

describe('parkedClean: a clean page whose descent is unproven is offered the export', () => {
    const unproven = () => prompt({ reason: 'peer-commit', unsaved: false, offers: ['reload', 'export-first'] })
    const writer = () => vi.fn(async (_manifestKey: string): Promise<PeerExportResult> => ({ status: 'saved', notices: [] }))

    test('the buttons are Reload, Export this tab first and Keep reading, under a title that does not say nothing is unsaved', async () => {
        const { reload } = newUi()
        const ui = createPeerUi({ reload, exportAvailable: true, exportThisTab: writer() })
        ui.parkedClean(unproven(), () => calm(), cleanNow, () => 'manifest-a')
        await waitForSelect()
        expect(selectParts()).toEqual({
            title: text().peerCleanUnproven,
            labels: [text().peerReloadOnly, text().peerExportFirst, text().peerKeepReading],
        })
        expect(text().peerCleanUnproven).not.toContain('Nothing in this tab is unsaved')
    })

    test('Export this tab first writes the export of the loop manifest and then reloads', async () => {
        const write = writer()
        const reload = vi.fn()
        const ui = createPeerUi({ reload, exportAvailable: true, exportThisTab: write })
        ui.parkedClean(unproven(), () => calm(), cleanNow, () => 'manifest-a')
        await waitForSelect()
        await press(1)
        await vi.waitFor(() => expect(write).toHaveBeenCalledWith('manifest-a'))
        await vi.waitFor(() => expect(shown().type).toBe('markdown'))
        alertStore.set({ type: 'none', msg: '' })
        await waitForSelect()
        expect(reload).not.toHaveBeenCalled()
        await press(0)
        await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    })

    test('Keep reading after the export offer reloads nothing and exports nothing', async () => {
        const write = writer()
        const reload = vi.fn()
        const ui = createPeerUi({ reload, exportAvailable: true, exportThisTab: write })
        ui.parkedClean(unproven(), () => calm(), cleanNow, () => 'manifest-a')
        await waitForSelect()
        await press(2)
        await vi.waitFor(() => expect(shown().type).toBe('none'))
        expect(write).not.toHaveBeenCalled()
        expect(reload).not.toHaveBeenCalled()
    })

    test('without an export seam the offer is not shown and the plain clean prompt stands', async () => {
        const { ui } = newUi()
        ui.parkedClean(unproven(), () => calm(), cleanNow, () => 'manifest-a')
        await waitForSelect()
        expect(selectParts()).toEqual({ title: text().peerCleanCommit, labels: [text().peerReloadOnly, text().peerKeepReading] })
    })

    test('a tree-replaced clean prompt keeps its Reload-only buttons and title', async () => {
        const ui = createPeerUi({ reload: vi.fn(), exportAvailable: true, exportThisTab: writer() })
        ui.parkedClean(prompt({ reason: 'tree-replaced', unsaved: false, offers: ['reload'], saveMineUnavailable: 'tree-replaced' }), () => calm(), cleanNow, () => 'manifest-a')
        await waitForSelect()
        expect(selectParts()).toEqual({ title: text().peerCleanReplaced, labels: [text().peerReloadOnly, text().peerKeepReading] })
    })
})

describe('both prompts wait for an alert that needs its OK', () => {
    // Every type whose Escape action closes it: an alert that waits for an OK, or a viewer the prompt would replace.
    const holding = ['error', 'normal', 'markdown', 'wait2', 'requestdata', 'hypaV2', 'branches', 'requestlogs'] as const
    const passing = ['wait', 'progress', 'toast'] as const

    test.each(holding)('decide leaves a %s alert up until it is acknowledged, then asks', async (type) => {
        const { ui } = newUi()
        alertStore.set({ type, msg: 'the save failed' })
        void ui.decide(prompt({ offers: ['reload'] }))
        await sleep(40)
        expect(shown()).toEqual({ type, msg: 'the save failed' })

        alertStore.set({ type: 'none', msg: '' })
        await waitForSelect()
        expect(selectParts().title).toBe(text().peerCommitTitle)
    })

    test.each(holding)('parkedClean leaves a %s alert up until it is acknowledged, then asks', async (type) => {
        const { ui } = newUi()
        alertStore.set({ type, msg: 'the save failed' })
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => calm(), cleanNow)
        await sleep(40)
        expect(shown().type).toBe(type)

        alertStore.set({ type: 'none', msg: '' })
        await waitForSelect()
        expect(selectParts().title).toBe(text().peerCleanCommit)
    })

    test.each(passing)('a %s alert never holds the prompt', async (type) => {
        const { ui } = newUi()
        alertStore.set({ type, msg: 'busy' })
        void ui.decide(prompt({ offers: ['reload'] }))
        await waitForSelect()
        expect(selectParts().title).toBe(text().peerCommitTitle)
    })

    test.each(['decide', 'parkedClean'] as const)('%s: an error posted right after the holding alert closed is not replaced', async (which) => {
        const { ui } = newUi()
        alertStore.set({ type: 'error', msg: 'first' })
        if (which === 'decide') {
            void ui.decide(prompt({ offers: ['reload'] }))
        } else {
            ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => calm(), cleanNow)
        }
        await sleep(20)
        // The close and the next post happen in one synchronous step, before the waiting prompt resumes.
        alertStore.set({ type: 'none', msg: '' })
        alertStore.set({ type: 'error', msg: 'late' })
        await sleep(40)
        expect(shown()).toEqual({ type: 'error', msg: 'late' })

        alertStore.set({ type: 'none', msg: '' })
        await waitForSelect()
    })

    test('acknowledged resolves at once when nothing is up', async () => {
        await expect(acknowledged()).resolves.toBeUndefined()
    })
})

describe('moduleEdited: a closable prompt that names the module', () => {
    const info = { moduleId: 'mod-1', moduleName: 'Edited module' }

    test('new behaviour: the buttons are Reload and Keep working, and the title names the module', async () => {
        const { ui } = newUi()
        ui.moduleEdited(info, () => true)
        await waitForSelect()
        expect(selectParts()).toEqual({
            title: text().moduleEditedTitle.replace('{name}', () => 'Edited module'),
            labels: [text().peerReload, text().moduleEditedKeep],
        })
    })

    test('new behaviour: the title says that characters and chats are still saved, that module changes are not, and that Reload discards what is unsaved', async () => {
        const title = text().moduleEditedTitle
        expect(title).toContain('Your characters and chats are still being saved')
        expect(title).toContain('changes to modules are not saved')
        expect(title).toContain('lost if the app is closed')
        expect(title).toContain('anything else not yet saved in this tab')
        expect(title).not.toContain('nothing in this tab is being saved')
    })

    test('new behaviour: Reload reloads while the stub is still the blocker at the press', async () => {
        const { ui, reload } = newUi()
        ui.moduleEdited(info, () => true)
        await waitForSelect()
        await press(0)
        await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    })

    test('new behaviour: Reload reloads nothing once a later pass has saved, and the probe is read at the press', async () => {
        const { ui, reload } = newUi()
        let blocked = true
        ui.moduleEdited(info, () => blocked)
        await waitForSelect()
        blocked = false
        await press(0)
        await vi.waitFor(() => expect(shown().type).toBe('none'))
        await sleep(30)
        expect(reload).not.toHaveBeenCalled()
    })

    test('new behaviour: Keep working closes the prompt and reloads nothing', async () => {
        const { ui, reload } = newUi()
        ui.moduleEdited(info, () => true)
        await waitForSelect()
        await press(1)
        await vi.waitFor(() => expect(shown().type).toBe('none'))
        await sleep(30)
        expect(reload).not.toHaveBeenCalled()
        expect(shown().type).toBe('none')
    })

    test.each(['error', 'normal', 'markdown'] as const)('new behaviour: a %s alert is left up until it is acknowledged, then the prompt asks', async (type) => {
        const { ui } = newUi()
        alertStore.set({ type, msg: 'the save failed' })
        ui.moduleEdited(info, () => true)
        await sleep(40)
        expect(shown()).toEqual({ type, msg: 'the save failed' })

        alertStore.set({ type: 'none', msg: '' })
        await waitForSelect()
        expect(selectParts().labels).toEqual([text().peerReload, text().moduleEditedKeep])
    })

    test('new behaviour: a name with || or control characters never splits the title or adds a button', async () => {
        const { ui } = newUi()
        ui.moduleEdited({ moduleId: 'mod-1', moduleName: 'Bad||Name‮\nx' }, () => true)
        await waitForSelect()
        const parts = selectParts()
        expect(parts.labels).toEqual([text().peerReload, text().moduleEditedKeep])
        expect(parts.title).toBe(text().moduleEditedTitle.replace('{name}', () => 'Bad|Name x'))
    })

    test('new behaviour: a long name is cut to 40 characters with an ellipsis', async () => {
        const { ui } = newUi()
        ui.moduleEdited({ moduleId: 'mod-1', moduleName: 'n'.repeat(60) }, () => true)
        await waitForSelect()
        expect(selectParts().title).toBe(text().moduleEditedTitle.replace('{name}', () => `${'n'.repeat(39)}…`))
    })

    test('new behaviour: a name with a replacement pattern is shown literally', async () => {
        const { ui } = newUi()
        ui.moduleEdited({ moduleId: 'mod-1', moduleName: 'a$&b' }, () => true)
        await waitForSelect()
        expect(selectParts().title).toBe(text().moduleEditedTitle.replace('{name}', () => 'a$&b'))
    })
})

describe('moduleNotSaved: one toast that names the module', () => {
    test('new behaviour: the toast names the module in both places and no prompt is asked', async () => {
        const { ui } = newUi()
        ui.moduleNotSaved({ moduleId: 'mod-1', moduleName: 'Stuck module' })
        expect(posted.toasts).toEqual([text().moduleNotSaved.replaceAll('{name}', () => 'Stuck module')])
        expect(posted.toasts[0]).toContain('"Stuck module" is deleted or replaced')
        expect(posted.toasts[0]).toContain('Your characters and chats are still being saved')
        expect(posted.toasts[0]).toContain('lost if the app is closed or reloaded')
        expect(shown().type).toBe('none')
    })

    test('new behaviour: a name with || or control characters is cleaned, a long name is cut, a replacement pattern is literal', () => {
        const { ui } = newUi()
        ui.moduleNotSaved({ moduleId: 'mod-1', moduleName: 'Bad||Name‮\nx' })
        ui.moduleNotSaved({ moduleId: 'mod-2', moduleName: 'n'.repeat(60) })
        ui.moduleNotSaved({ moduleId: 'mod-3', moduleName: 'a$&b' })
        expect(posted.toasts).toEqual([
            text().moduleNotSaved.replaceAll('{name}', () => 'Bad|Name x'),
            text().moduleNotSaved.replaceAll('{name}', () => `${'n'.repeat(39)}…`),
            text().moduleNotSaved.replaceAll('{name}', () => 'a$&b'),
        ])
    })
})

describe('foreignMarker: the existing foreign-marker question, Wait first', () => {
    const marker: Staging = { owner: 'peer-page', prefix: 'prefix-1', startedAt: 1_700_000_000_000, label: 'bulk' }

    test('new behaviour: the title carries the operation and start time, and the buttons are Wait then Clear', async () => {
        const { ui } = newUi()
        void ui.foreignMarker?.(marker)
        await waitForSelect()
        expect(selectParts()).toEqual({
            title: `${text().foreignTitle} ${text().foreignBody(text().foreignOpBulk, formatTime(marker.startedAt))}`,
            labels: [text().foreignWait, text().foreignClear],
        })
    })

    test.each([['0', 'wait'], ['1', 'clear'], ['7', 'wait']] as const)('new behaviour: the answer %s maps to %s', async (pressed, expected) => {
        const { ui } = newUi()
        const answer = ui.foreignMarker?.(marker)
        await waitForSelect()
        await sleep(ANSWER_GUARD_MS + 40)
        alertStore.set({ type: 'none', msg: pressed })
        await expect(answer).resolves.toBe(expected)
    })

    test('new behaviour: it waits for a holding alert to be acknowledged before it asks', async () => {
        const { ui } = newUi()
        alertStore.set({ type: 'error', msg: 'the save failed' })
        void ui.foreignMarker?.(marker)
        await sleep(40)
        expect(shown()).toEqual({ type: 'error', msg: 'the save failed' })
        alertStore.set({ type: 'none', msg: '' })
        await waitForSelect()
        expect(selectParts().labels).toEqual([text().foreignWait, text().foreignClear])
    })
})

describe('Back on the peer prompts answers the option that writes nothing', () => {
    test('the clean park prompt: Back is Keep reading, and nothing reloads', async () => {
        const { ui, reload } = newUi()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => calm(), cleanNow)
        await waitForSelect()

        expect(dispatchBack()).toBe(true)

        await vi.waitFor(() => expect(shown().type).toBe('none'))
        await sleep(40)
        expect(reload).not.toHaveBeenCalled()
    })

    test('the clean park prompt with the export offered: Back is still Keep reading, the last button', async () => {
        const { ui, reload } = newUi({ exportAvailable: true })
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload', 'export-first'] }), () => calm(), cleanNow, () => 'manifest')
        await waitForSelect()

        expect(selectParts().labels).toHaveLength(3)
        expect(dispatchBack()).toBe(true)

        await vi.waitFor(() => expect(shown().type).toBe('none'))
        await sleep(40)
        expect(reload).not.toHaveBeenCalled()
    })

    test('the edited module prompt: Back is Keep working, and nothing reloads', async () => {
        const { ui, reload } = newUi()
        ui.moduleEdited({ moduleId: 'mod-1', moduleName: 'Edited module' }, () => true)
        await waitForSelect()

        expect(dispatchBack()).toBe(true)

        await vi.waitFor(() => expect(shown().type).toBe('none'))
        await sleep(40)
        expect(reload).not.toHaveBeenCalled()
    })

    test('the foreign marker prompt: Back is Wait, never Clear', async () => {
        const { ui } = newUi()
        const marker: Staging = { owner: 'peer-page', prefix: 'prefix-1', startedAt: 1_700_000_000_000, label: 'bulk' }
        const answer = ui.foreignMarker?.(marker)
        await waitForSelect()

        expect(dispatchBack()).toBe(true)

        await expect(answer).resolves.toBe('wait')
    })
})

describe('the rest of the handler', () => {
    test('reload is the page reload it was given', () => {
        const { ui, reload } = newUi()
        ui.reload()
        expect(reload).toHaveBeenCalledTimes(1)
    })

    test('the export is not available in this build', async () => {
        const { ui } = newUi()
        await expect(ui.exportThisTab('manifest')).rejects.toThrow(/not available/)
    })
})

describe('exportThisTab: saved only after the person has pressed the hand-off prompt\'s own button', () => {
    /** Closes the writer's report once it is up; the prompt after it is what holds the reload. */
    const closeReport = async () => {
        await vi.waitFor(() => expect(shown().type).toBe('markdown'))
        alertStore.set({ type: 'none', msg: '' })
    }
    const saved = (notices: string[]) => vi.fn(async (_manifestKey: string): Promise<PeerExportResult> => ({ status: 'saved', notices }))

    // New behaviour (Gate 1 C1, mutant M15: resolve without waiting for the answer).
    test('a saved export keeps the prompt up with the writer report and resolves only when its button is pressed', async () => {
        const write = saved(['Partial backup successful.'])
        const reload = vi.fn()
        const ui = createPeerUi({ reload, exportAvailable: true, exportThisTab: write })
        let settled: 'saved' | 'declined' | 'failed' | null = null
        const answer = ui.exportThisTab('manifest').then((value) => { settled = value })
        await closeReport()
        await waitForSelect()
        expect(write).toHaveBeenCalledWith('manifest')
        expect(posted.markdown).toEqual(['Partial backup successful.'])
        const { title, labels } = selectParts()
        expect(title).toBe(text().peerExportHandedOff)
        expect(labels).toEqual([text().peerExportReloadNow])
        await sleep(60)
        expect(settled).toBeNull()
        await press(0)
        await answer
        expect(settled).toBe('saved')
        expect(reload).not.toHaveBeenCalled()
    })

    // New behaviour (Gate 2 R1): a toast or a direct store clear is not this prompt's answer.
    test('a toast landing on the open prompt, and a direct alert-store clear after it, do not answer it: it is shown again until its button is pressed', async () => {
        const ui = createPeerUi({ reload: vi.fn(), exportAvailable: true, exportThisTab: saved([]) })
        let settled: 'saved' | 'declined' | 'failed' | null = null
        const answer = ui.exportThisTab('manifest').then((value) => { settled = value })
        await closeReport()
        await waitForSelect()
        await sleep(ANSWER_GUARD_MS + 40)

        alertStore.set({ type: 'toast', msg: 'late toast' })
        alertStore.set({ type: 'none', msg: '' })
        await vi.waitFor(() => expect(shown().type).toBe('select'))
        expect(settled).toBeNull()

        await sleep(ANSWER_GUARD_MS + 40)
        alertStore.set({ type: 'none', msg: '' })
        await vi.waitFor(() => expect(shown().type).toBe('select'))
        await sleep(60)
        expect(settled).toBeNull()

        await press(0)
        await answer
        expect(settled).toBe('saved')
    })

    test('a plain success posts the inlays-not-included sentence as the report', async () => {
        const ui = createPeerUi({ reload: vi.fn(), exportAvailable: true, exportThisTab: saved([]) })
        const answer = ui.exportThisTab('manifest')
        await closeReport()
        await waitForSelect()
        expect(posted.markdown).toEqual([language.partialBackupInlaysNotIncluded])
        await press(0)
        await expect(answer).resolves.toBe('saved')
    })

    // New behaviour (Gate 2 R2): a report holding `||` must not split the prompt into extra buttons.
    test('a report containing || still gives exactly one Reload now button, at index 0, and the prompt text is the language string alone', async () => {
        const ui = createPeerUi({ reload: vi.fn(), exportAvailable: true, exportThisTab: saved(["'Profile Image' from A||B"]) })
        const answer = ui.exportThisTab('manifest')
        await closeReport()
        await waitForSelect()
        expect(posted.markdown).toEqual(["'Profile Image' from A||B"])
        const { title, labels } = selectParts()
        expect(title).toBe(text().peerExportHandedOff)
        expect(labels).toEqual([text().peerExportReloadNow])
        await press(0)
        await expect(answer).resolves.toBe('saved')
    })

    test('the hand-off prompt tells the person to wait for the download before pressing the button', () => {
        expect(text().peerExportHandedOff).toMatch(/download/i)
        expect(text().peerExportHandedOff).toContain(text().peerExportReloadNow)
    })

    // New behaviour: reload follows only a saved outcome.
    test.each(['declined', 'failed'] as const)('new behaviour: a %s export resolves as itself and posts no hand-off notice', async (status) => {
        const ui = createPeerUi({ reload: vi.fn(), exportAvailable: true, exportThisTab: async () => ({ status }) })
        await expect(ui.exportThisTab('manifest')).resolves.toBe(status)
        expect(shown().type).toBe('none')
    })

    test('a throw of the export is the handler failing: it rejects', async () => {
        const ui = createPeerUi({ reload: vi.fn(), exportAvailable: true, exportThisTab: async () => { throw new Error('boom') } })
        await expect(ui.exportThisTab('manifest')).rejects.toThrow('boom')
    })
})

describe('autoExport: the same export without the blocking hand-off', () => {
    test.each(['saved', 'declined', 'failed'] as const)('new behaviour: a %s export resolves as itself with no alert and no prompt', async (status) => {
        const write = vi.fn(async (_manifestKey: string): Promise<PeerExportResult> => status === 'saved' ? { status, notices: ['Partial backup successful.'] } : { status })
        const ui = createPeerUi({ reload: vi.fn(), exportAvailable: true, exportThisTab: write })
        await expect(ui.autoExport?.('manifest')).resolves.toBe(status)
        expect(write).toHaveBeenCalledTimes(1)
        expect(write).toHaveBeenCalledWith('manifest')
        expect(posted.markdown).toEqual([])
        expect(shown().type).toBe('none')
    })

    test('new behaviour: a throw of the export rejects', async () => {
        const ui = createPeerUi({ reload: vi.fn(), exportAvailable: true, exportThisTab: async () => { throw new Error('boom') } })
        await expect(ui.autoExport?.('manifest')).rejects.toThrow('boom')
    })

    test('new behaviour: without an export in this build it rejects', async () => {
        const { ui } = newUi()
        await expect(ui.autoExport?.('manifest')).rejects.toThrow(/not available/)
    })
})

describe('decide: the Node wording says what Reload drops and what the automatic export did', () => {
    const node = (fields: Partial<PeerParkPrompt> = {}) => prompt({ offers: ['reload', 'export-first'], saveMineUnavailable: 'node', ...fields })
    const restore = () => text().peerRestoreFromBin.replace('{page}', () => language.backupAndFiles).replace('{button}', () => language.loadBackupLocal)
    const savedExport = (suggestedName?: string) => async (_manifestKey: string): Promise<PeerExportResult> =>
        suggestedName === undefined ? { status: 'saved', notices: [] } : { status: 'saved', notices: [], suggestedName }
    const base = () => `${text().peerCommitTitle} ${text().peerNoSaveNode} ${text().peerNodeReloadDrops}`
    const SAVED_OR_DOWNLOADED = /\b(is|was|were|has been|have been) (saved|downloaded)\b/i

    test('reproducer: with the export shown the title says what Reload drops, what Export makes and how to restore it from Settings', async () => {
        const { ui } = newUi({ exportAvailable: true })
        void ui.decide(node())
        await waitForSelect()
        const { title, labels } = selectParts()
        expect(title).toContain(language.backupAndFiles)
        expect(title).toContain(language.loadBackupLocal)
        expect(title).toBe(`${base()} ${restore()}`)
        expect(text().peerNodeReloadDrops).toMatch(/Reload drops this tab's unsaved changes/)
        expect(text().peerNodeReloadDrops).toMatch(/makes a \.bin backup of this tab with those changes/)
        expect(text().peerRestoreFromBin).toMatch(/replaces all your saved data/)
        expect(labels).toEqual([text().peerReload, text().peerExportFirst])
    })

    test('reproducer: both Node texts list what the backup lacks, including unsent text and any data the export lists first, and promise no unsaved change', () => {
        for (const value of [text().peerNodeReloadDrops, text().peerAutoExportSaved]) {
            expect(value).toMatch(/text you typed and did not send/)
            expect(value).toMatch(/any data the export list(s|ed) first/)
            expect(value).not.toMatch(/including (those|its)( unsaved)? changes but/)
        }
    })

    test('compatibility guard: neither Node text names Utility, Hybrid or task presets', () => {
        for (const value of [text().peerNodeReloadDrops, text().peerAutoExportSaved]) {
            expect(value).not.toMatch(/Utility|Hybrid|task preset/i)
        }
    })
    /** A peer UI whose export ends as `exportThisTab` says, with the export button shown unless told otherwise. */
    const exporting = (exportThisTab: (manifestKey: string) => Promise<PeerExportResult>, exportAvailable = true) =>
        createPeerUi({ reload: vi.fn(), exportAvailable, exportThisTab })

    test('reproducer: a saved automatic export names the offered file, hands it to the browser and adds the restore route', async () => {
        const ui = exporting(savedExport('local-partial-20261010.bin'))
        await ui.autoExport?.('m')
        void ui.decide(node({ autoExport: 'saved' }))
        await waitForSelect()
        const { title, labels } = selectParts()
        expect(title).toContain('local-partial-20261010.bin')
        expect(title).toBe(`${base()} ${text().peerAutoExportSaved} ${text().peerAutoExportFileName.replace('{name}', () => 'local-partial-20261010.bin')} ${restore()}`)
        expect(text().peerAutoExportSaved).toMatch(/handed to your browser/)
        expect(text().peerAutoExportSaved).toMatch(/before you press Reload/)
        expect(labels).toEqual([text().peerReload, text().peerExportFirst])
    })

    test('compatibility guard: no sentence of the saved title or of the five Node texts says a file is saved or downloaded', async () => {
        const ui = exporting(savedExport('local-partial-20261010.bin'))
        await ui.autoExport?.('m')
        void ui.decide(node({ autoExport: 'saved' }))
        await waitForSelect()
        const { title } = selectParts()
        const values = [text().peerNodeReloadDrops, text().peerAutoExportSaved, text().peerAutoExportNotFinished, text().peerAutoExportFileName, text().peerRestoreFromBin]
        for (const value of [title, ...values]) {
            expect(value).not.toMatch(SAVED_OR_DOWNLOADED)
        }
    })

    test('compatibility guard: a saved automatic export with no known name has no name sentence and no placeholder or undefined', async () => {
        const { ui } = newUi({ exportAvailable: true })
        void ui.decide(node({ autoExport: 'saved' }))
        await waitForSelect()
        const { title, labels } = selectParts()
        expect(title).toBe(`${base()} ${text().peerAutoExportSaved} ${restore()}`)
        expect(title).not.toMatch(/[{}]|undefined/)
        expect(labels).toEqual([text().peerReload, text().peerExportFirst])
    })

    test('compatibility guard: a hostile name keeps the two buttons and shows $& and bars literally', async () => {
        const ui = exporting(savedExport('a$&||b\u200b.bin'))
        await ui.autoExport?.('m')
        void ui.decide(node({ autoExport: 'saved' }))
        await waitForSelect()
        const { title, labels } = selectParts()
        expect(labels).toEqual([text().peerReload, text().peerExportFirst])
        expect(title).toContain('a$&|b.bin')
    })

    test('compatibility guard: a later saved export without a name does not show the name of the earlier one', async () => {
        const results: PeerExportResult[] = [
            { status: 'saved', notices: [], suggestedName: 'A.bin' },
            { status: 'saved', notices: [] },
        ]
        const ui = exporting(async () => results.shift() ?? { status: 'failed' })
        await ui.autoExport?.('m')
        await ui.autoExport?.('m')
        void ui.decide(node({ autoExport: 'saved' }))
        await waitForSelect()
        expect(selectParts().title).not.toContain('A.bin')
    })

    test('reproducer: an automatic export that did not finish adds the restore route and no saved sentence', async () => {
        const { ui } = newUi({ exportAvailable: true })
        void ui.decide(node({ autoExport: 'not-finished' }))
        await waitForSelect()
        const { title } = selectParts()
        expect(title).toContain(language.loadBackupLocal)
        expect(title).not.toContain(text().peerAutoExportSaved)
    })

    test('compatibility guard: a busy skip after an earlier saved export (no new call) shows neither its name nor the saved sentence', async () => {
        const ui = exporting(savedExport('A.bin'))
        await ui.autoExport?.('m')
        void ui.decide(node({ autoExport: 'not-finished' }))
        await waitForSelect()
        const { title } = selectParts()
        expect(title).not.toContain('A.bin')
        expect(title).not.toContain(text().peerAutoExportSaved)
        expect(title).not.toContain(text().peerAutoExportFileName.replace('{name}', () => 'A.bin'))
    })

    test('compatibility guard: with no export shown and no file the title is exactly the Reload-drops-only title', async () => {
        const { ui } = newUi()
        void ui.decide(node({ offers: ['reload'] }))
        await waitForSelect()
        const { title } = selectParts()
        expect(title).toBe(`${text().peerCommitTitle} ${text().peerNoSaveNode} ${text().peerNodeReloadDropsOnly}`)
    })

    test('compatibility guard: a saved automatic export names the restore route even when the export button is not shown', async () => {
        const ui = exporting(savedExport(), false)
        await ui.autoExport?.('m')
        void ui.decide(node({ offers: ['reload'], autoExport: 'saved' }))
        await waitForSelect()
        expect(selectParts().title).toContain(restore())
    })

    test('compatibility guard: a not-finished export with no export button shown does not name the restore route', async () => {
        const ui = exporting(savedExport(), false)
        void ui.decide(node({ offers: ['reload'], autoExport: 'not-finished' }))
        await waitForSelect()
        expect(selectParts().title).not.toContain(restore())
    })

    test('reproducer: the restore route and its labels follow the language', async () => {
        try {
            changeLanguage('ko')
            const { ui } = newUi({ exportAvailable: true })
            void ui.decide(node())
            await waitForSelect()
            const { title } = selectParts()
            expect(title).toContain('백업 & 파일')
            expect(title).toContain(language.loadBackupLocal)
            expect(title).not.toContain('Backup & Files')
            expect(title).not.toContain('Load Backup Locally')
        } finally {
            changeLanguage('en')
        }
    })

    test('new behaviour: an automatic export that did not finish says no complete backup was made, adds the restore route and keeps both buttons', async () => {
        const { ui } = newUi({ exportAvailable: true })
        void ui.decide(node({ autoExport: 'not-finished' }))
        await waitForSelect()
        const { title, labels } = selectParts()
        expect(title).toBe(`${base()} ${text().peerAutoExportNotFinished} ${restore()}`)
        expect(title).not.toContain(text().peerAutoExportSaved)
        expect(labels).toEqual([text().peerReload, text().peerExportFirst])
    })
})

describe('parkedClean: Reload asks the loop to check before it reloads', () => {
    test('the loop is asked only after an allowed press: Keep reading, a dirty page and an unparked page ask nothing', async () => {
        const { ui, reload } = newUi()
        const check = manualCheck()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => calm(), check.request)
        await waitForSelect()
        await press(1)
        await vi.waitFor(() => expect(shown().type).toBe('none'))

        let state = calm()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => state, check.request)
        await waitForSelect()
        state = { ...state, dirty: true }
        await press(0)
        await vi.waitFor(() => expect(shown().type).toBe('none'))

        state = calm()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => state, check.request)
        await waitForSelect()
        state = { ...state, parked: false }
        await press(0)
        await vi.waitFor(() => expect(shown().type).toBe('none'))
        await sleep(30)
        expect(check.calls.count).toBe(0)
        expect(reload).not.toHaveBeenCalled()
    })

    test('reproducer: the wait alert shows while the loop checks, and every answer clears it; only clean reloads', async () => {
        for (const verdict of ['clean', 'dirty', 'moved'] as const) {
            const { ui, reload } = newUi()
            const check = manualCheck()
            ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => calm(), check.request)
            await waitForSelect()
            await press(0)
            await vi.waitFor(() => expect(shown().type).toBe('wait'))
            expect(shown().msg).toBe(text().peerChecking)
            expect(check.calls.count).toBe(1)
            expect(reload).not.toHaveBeenCalled()
            check.answer(verdict)
            await vi.waitFor(() => expect(shown().type).toBe('none'))
            await sleep(20)
            expect(reload).toHaveBeenCalledTimes(verdict === 'clean' ? 1 : 0)
        }
    })

    test('reproducer: a mark that arrived while the loop checked reloads nothing, although the answer was clean', async () => {
        const { ui, reload } = newUi()
        let state = calm()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => state, async () => {
            state = { ...state, dirty: true }
            return 'clean'
        })
        await waitForSelect()
        await press(0)
        await vi.waitFor(() => expect(shown().type).toBe('none'))
        await sleep(30)
        expect(reload).not.toHaveBeenCalled()
    })

    test('reproducer: a page unparked while the loop checked reloads nothing, although the answer was clean', async () => {
        const { ui, reload } = newUi()
        let state = calm()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => state, async () => {
            state = { ...state, parked: false }
            return 'clean'
        })
        await waitForSelect()
        await press(0)
        await vi.waitFor(() => expect(shown().type).toBe('none'))
        await sleep(30)
        expect(reload).not.toHaveBeenCalled()
    })

    test('reproducer: text typed while the loop checked asks again with the warning and reloads nothing', async () => {
        const { ui, reload } = newUi()
        let state = calm()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => state, async () => {
            state = { ...state, drafts: true }
            return 'clean'
        })
        await waitForSelect()
        await press(0)
        await vi.waitFor(() => expect(selectParts().title).toBe(text().peerCleanCommitDrafts))
        expect(reload).not.toHaveBeenCalled()
    })

    test('Cancel on the wait alert closes it and reloads nothing, even if the loop answers clean afterwards', async () => {
        const { ui, reload } = newUi()
        const check = manualCheck()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => calm(), check.request)
        await waitForSelect()
        await press(0)
        await vi.waitFor(() => expect(shown().type).toBe('wait'))
        shown().onCancel?.()
        await vi.waitFor(() => expect(shown().type).toBe('none'))
        check.answer('clean')
        await sleep(30)
        expect(reload).not.toHaveBeenCalled()
    })

    test('an alert that replaced the wait alert is left on screen when the loop answers', async () => {
        const { ui, reload } = newUi()
        const check = manualCheck()
        ui.parkedClean(prompt({ unsaved: false, offers: ['reload'] }), () => calm(), check.request)
        await waitForSelect()
        await press(0)
        await vi.waitFor(() => expect(shown().type).toBe('wait'))
        alertStore.set({ type: 'error', msg: 'a save failed' })
        check.answer('dirty')
        await sleep(30)
        expect(shown()).toMatchObject({ type: 'error', msg: 'a save failed' })
        expect(reload).not.toHaveBeenCalled()
    })
})

describe('describeSaveFailure: a CodecInputError that no skip rule covers is told once, at the fifth attempt, and retried slowly', () => {
    // The error is matched by its name through a real instance of the codec's class.
    test('reproducer: attempts 1 to 7 show the retry toast once, the raw error once at attempt 5, and wait 5 s every time', async () => {
        const { CodecInputError } = await import('src/ts/storage/store2/codec')
        const { describeSaveFailure } = await import('src/ts/storage/store2/ui/peerUi')
        const reports = [1, 2, 3, 4, 5, 6, 7].map(attempts => describeSaveFailure(new CodecInputError('x'), attempts, false))
        expect(reports.map(report => report.showRaw)).toEqual([false, false, false, false, true, false, false])
        expect(reports.map(report => report.waitMs)).toEqual([5000, 5000, 5000, 5000, 5000, 5000, 5000])
        expect(reports.map(report => report.toast)).toEqual([language.saveRetrying, null, null, null, null, null, null])
        expect(reports.every(report => report.alert === null)).toBe(true)
    })

    test('guard (passes before and after): another error keeps the escalation from attempt 5 and the 1 s wait', async () => {
        const { describeSaveFailure } = await import('src/ts/storage/store2/ui/peerUi')
        const reports = [4, 5, 6].map(attempts => describeSaveFailure(new Error('x'), attempts, false))
        expect(reports.map(report => report.showRaw)).toEqual([false, true, true])
        expect(reports.map(report => report.waitMs)).toEqual([1000, 1000, 1000])
    })
})


describe('resolve: the dialog of the records both tabs changed (J6)', () => {
    const record = (fields: Partial<ConflictRecord> & Pick<ConflictRecord, 'id' | 'label'>): ConflictRecord => ({
        choices: ['mine', 'theirs', 'both'], keepBoth: 'restore-point', preselect: 'both', fingerprint: { mine: 'm', theirs: 't' }, legacy: 'x', ...fields,
    })

    async function answerWith(message: string): Promise<void> {
        await vi.waitFor(() => expect(shown().type).toBe('peerConflicts'))
        await sleep(ANSWER_GUARD_MS + 40)
        alertStore.set({ type: 'none', msg: message })
    }

    test('the rows carry the text in the person\'s language, the choices, the preselection and the keep-both note', async () => {
        const { ui } = newUi()
        const asked = ui.resolve?.({
            conflicts: [
                record({ id: 'config:zoomsize', label: { kind: 'setting', name: 'zoomsize' } }),
                record({ id: 'char:a:chat:b', label: { kind: 'chat', character: 'Ann', chat: 'Chat <b>1</b>' }, keepBoth: 'copy' }),
                record({ id: 'char:a:deletedThere', label: { kind: 'deletedThere', character: 'Ann' }, choices: ['mine', 'theirs'], keepBoth: null, preselect: 'mine' }),
            ],
        })
        await vi.waitFor(() => expect(shown().type).toBe('peerConflicts'))
        const data = shown()
        expect(data.msg).toBe(text().peerConflictTitle)
        expect(data.peerConflicts?.map(row => row.label)).toEqual([
            'Setting: zoomsize',
            text().peerRecordChat.replace('{character}', 'Ann').replace('{chat}', 'Chat <b>1</b>'),
            text().peerRecordDeletedThere.replace('{character}', 'Ann'),
        ])
        expect(data.peerConflicts?.map(row => row.choices)).toEqual([['mine', 'theirs', 'both'], ['mine', 'theirs', 'both'], ['mine', 'theirs']])
        expect(data.peerConflicts?.map(row => row.preselect)).toEqual(['both', 'both', 'mine'])
        expect(data.peerConflicts?.map(row => row.note)).toEqual([text().peerKeepBothRestorePoint, text().peerKeepBothCopy, null])
        await answerWith(JSON.stringify({ 'config:zoomsize': 'theirs', 'char:a:chat:b': 'mine', 'char:a:deletedThere': 'theirs' }))
        expect(await asked).toEqual({ 'config:zoomsize': 'theirs', 'char:a:chat:b': 'mine', 'char:a:deletedThere': 'theirs' })
    })

    test('a malformed answer is the preselection, and a choice a row does not offer is replaced by its preselection', async () => {
        const { ui } = newUi()
        const conflicts = [
            record({ id: 'a', label: { kind: 'presets' } }),
            record({ id: 'b', label: { kind: 'deletedHere', character: 'Bo' }, choices: ['mine', 'theirs'], keepBoth: null, preselect: 'theirs' }),
        ]
        const first = ui.resolve?.({ conflicts })
        await answerWith('not json at all')
        expect(await first).toEqual({ a: 'both', b: 'theirs' })
        const second = ui.resolve?.({ conflicts })
        await answerWith(JSON.stringify({ a: 'sideways', b: 'both' }))
        expect(await second).toEqual({ a: 'both', b: 'theirs' })
    })

    test('it waits for an alert that Escape closes, and asks in the same step it is clear', async () => {
        const { ui } = newUi()
        alertStore.set({ type: 'error', msg: 'something failed' })
        const asked = ui.resolve?.({ conflicts: [record({ id: 'a', label: { kind: 'loadouts' } })] })
        await sleep(30)
        expect(shown().type).toBe('error')
        alertStore.set({ type: 'none', msg: '' })
        await answerWith(JSON.stringify({ a: 'mine' }))
        expect(await asked).toEqual({ a: 'mine' })
    })

    async function shownRows(records: ConflictRecord[]) {
        const { ui } = newUi()
        const asked = ui.resolve?.({ conflicts: records })
        await vi.waitFor(() => expect(shown().type).toBe('peerConflicts'))
        const rows = shown().peerConflicts ?? []
        await answerWith('{}')
        await asked
        return rows
    }

    const saved = (title: string, subject: ConversationSubject | null): ConflictRecord =>
        record({ id: 'conversation:a', keepBoth: 'copy', label: { kind: 'conversation', title, subject } })

    test('C-U1 a conversation row has its own keep-both note while a chat row keeps the chat note', async () => {
        const rows = await shownRows([saved('Trip', null), record({ id: 'char:a:chat:b', label: { kind: 'chat', character: 'Ann', chat: 'One' }, keepBoth: 'copy' })])
        expect(rows.map(row => row.note)).toEqual([text().peerKeepBothConversation, text().peerKeepBothCopy])
    })

    test('C-U1 an empty title reads as untitled and names lose control and format characters', async () => {
        const rows = await shownRows([saved('', null), saved('\u202Ea\nb $&', { kind: 'character', name: 'An\u202En{title}' })])
        expect(rows.map(row => row.label)).toEqual([
            `Conversation: ${language.utility.history.untitled}`,
            'Side chat with Ann{title}: a b $&',
        ])
    })

    test.each([
        ['an ordinary conversation', null, () => 'Conversation: Iris history (Copy)'],
        ['a character', { kind: 'character', name: 'Alice' }, () => 'Side chat with Alice: Iris history (Copy)'],
        ['a group', { kind: 'group', name: 'Duo' }, () => 'Side chat with Duo: Iris history (Copy)'],
        ['a blank name', { kind: 'character', name: '  ' }, () => `Side chat with ${language.utility.sideChatUnnamed}: Iris history (Copy)`],
        ['a removed character', { kind: 'character', name: null }, () => `Side chat with ${language.utility.sideChatRemovedCharacter}: Iris history (Copy)`],
        ['a removed group', { kind: 'group', name: null }, () => `Side chat with ${language.utility.sideChatRemovedGroup}: Iris history (Copy)`],
    ] as const)('C-U2 the row of %s names it with the stored title', async (_name, subject, expected) => {
        const rows = await shownRows([saved('Iris history (Copy)', subject)])
        expect(rows.map(row => row.label)).toEqual([expected()])
    })

    test('names are shown as one clean line: control and format characters go, and "$&" stays literal', async () => {
        const { ui } = newUi()
        const asked = ui.resolve?.({ conflicts: [record({ id: 'a', label: { kind: 'core', character: 'An\u202Ene\n$&' } })] })
        await vi.waitFor(() => expect(shown().type).toBe('peerConflicts'))
        expect(shown().peerConflicts?.[0].label).toBe(text().peerRecordCore.replace('{character}', () => 'Anne $&'))
        await answerWith('{}')
        await asked
    })
})

describe('resolve: the rows of the Utility workspaces (WU5)', () => {
    const record = (fields: Partial<ConflictRecord> & Pick<ConflictRecord, 'id' | 'label'>): ConflictRecord => ({
        choices: ['mine', 'theirs', 'both'], keepBoth: 'restore-point', preselect: 'both', fingerprint: { mine: 'm', theirs: 't' }, legacy: 'workspaces', ...fields,
    })

    async function rowsOf(records: ConflictRecord[]) {
        const { ui } = newUi()
        const asked = ui.resolve?.({ conflicts: records })
        await vi.waitFor(() => expect(shown().type).toBe('peerConflicts'))
        const rows = shown().peerConflicts ?? []
        await sleep(ANSWER_GUARD_MS + 40)
        alertStore.set({ type: 'none', msg: '{}' })
        await asked
        return rows
    }

    const fileRow = (workspace: string, paths: string[], keepBoth: 'copy' | 'restore-point' = 'copy'): ConflictRecord =>
        record({ id: 'workspace:w1:file:f1', keepBoth, label: { kind: 'workspaceFile', workspace, paths } })
    const settingsRow = (workspace: string, parts: Array<'name' | 'skills' | 'servers' | 'denyTools' | 'denyPaths' | 'hooks' | 'scripts' | 'memory' | 'preset' | 'other'>): ConflictRecord =>
        record({ id: 'workspace:w1:settings', label: { kind: 'workspaceSettings', workspace, parts } })

    test('new path: a file row names the workspace and the path, and its note follows what keep both does', async () => {
        const rows = await rowsOf([fileRow('First', ['notes.md']), fileRow('First', ['keys.txt'], 'restore-point')])
        expect(rows.map(row => row.label)).toEqual(['Workspace First: notes.md', 'Workspace First: keys.txt'])
        expect(rows.map(row => row.note)).toEqual([text().peerKeepBothWorkspaceFile, text().peerKeepBothWorkspaceRestore])
    })

    test('new path: the settings row names every part with the heading of its page, and always has the restore-point note of the workspaces', async () => {
        const rows = await rowsOf([settingsRow('First', ['name', 'skills', 'servers', 'denyTools', 'denyPaths', 'hooks', 'scripts', 'memory', 'preset', 'other'])])
        expect(rows.map(row => row.label)).toEqual([
            'Workspace First, settings that differ: Name, Skills, Servers, Denied tools, Denied paths, Hooks, Scripts, Memory, Remembered task preset, Other settings',
        ])
        expect(rows.map(row => row.note)).toEqual([text().peerKeepBothWorkspaceRestore])
    })

    test('new path: the workspace notes leave the notes of the other rows as they were', async () => {
        const rows = await rowsOf([record({ id: 'config:zoomsize', label: { kind: 'setting', name: 'zoomsize' } })])
        expect(rows.map(row => row.note)).toEqual([text().peerKeepBothRestorePoint])
    })

    test('new path: three paths are shown and the rest is counted', async () => {
        const rows = await rowsOf([fileRow('First', ['a', 'b', 'c']), fileRow('First', ['a', 'b', 'c', 'd']), fileRow('First', ['a', 'b', 'c', 'd', 'e'])])
        expect(rows.map(row => row.label)).toEqual([
            'Workspace First: a, b, c', 'Workspace First: a, b, c (+1)', 'Workspace First: a, b, c (+2)',
        ])
    })

    test('new path: names and paths lose control and bidi characters, and a placeholder or "$&" in one stays as written', async () => {
        const rows = await rowsOf([
            fileRow('W\u202E{path}\n$&', ['a\u202Eb', '{workspace}']),
            settingsRow('{parts} \u200Bx', ['hooks']),
        ])
        expect(rows.map(row => row.label)).toEqual([
            'Workspace W{path} $&: ab, {workspace}',
            'Workspace {parts} x, settings that differ: Hooks',
        ])
    })
})

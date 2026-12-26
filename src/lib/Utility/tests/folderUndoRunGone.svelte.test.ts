// @vitest-environment happy-dom
/**
 * The controller's order when the reply that asked for an Undo is gone, and how a notice panel goes on (#2888).
 * (RR) = fails on the base; (CG) = guard; (NR) = new rule.
 *
 * REAL: the run store and its controller, the line builders. FAKE: the four modules the store loads lazily (the engine, the
 * consent, the grants, the conversation), so each test releases the engine's answers itself.
 */
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    consent: vi.fn(),
    find: vi.fn(),
    precheck: vi.fn(),
    grantPrecheck: vi.fn(),
    execute: vi.fn(),
    grantExecute: vi.fn(),
    cancel: vi.fn(),
    open: vi.fn(),
    close: vi.fn(),
    running: { on: false },
    conversation: { runId: null as string | null, workspaceId: null as string | null, assistantId: null as string | null },
}))

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/process/mcp/folder/folderUndo', () => ({
    findFolderUndoGrant: h.find,
    precheckFolderUndo: h.precheck,
    precheckGrantFolderUndo: h.grantPrecheck,
    executeFolderUndo: h.execute,
    executeGrantFolderUndo: h.grantExecute,
    cancelFolderUndo: h.cancel,
}))
vi.mock('src/ts/process/mcp/folder/folderConsent', () => ({ getFolderConsent: h.consent }))
vi.mock('src/ts/process/mcp/folder/folderGrants', () => ({
    folderGrantSubjectRunning: () => h.running.on,
    folderGrantSubjectHolds: () => true,
    openUndoRun: h.open,
    closeFolderRun: h.close,
}))
vi.mock('src/ts/process/utility/utilityConversation.svelte', () => ({ utilityConversation: h.conversation }))

import { language } from 'src/lang'
import type { GrantSubject } from 'src/ts/process/mcp/folder/folderGrants'
import { createFolderUndoController, folderGrantUndoEpoch, loadFolderUndoModules, type FolderUndoController } from '../folderUndoRun.svelte'

const SUB: GrantSubject = { kind: 'assistant', id: 'a1' }
const RESULT = { restored: 1, total: 1, stop: null, skipped: [], noCopy: [] }
const REPLY = { kind: 'reply', run: 'r' } as const
const choose = () => ({ kind: 'choose', ticket: { token: Symbol() }, conflicts: [{ rel: 'a.md', reason: 'conflict' }], offer: 'restore-or-skip' })
const notice = () => language.utility.workspaces.folderUndoOlderGone

/** A promise the test resolves. */
function held<T>() {
    let go: (value: T) => void = () => { }
    const promise = new Promise<T>((resolve) => { go = resolve })
    return { promise, go }
}

const shown = (controller: FolderUndoController) => controller.lines.map((line) => line.parts.map((part) => part.text).join(''))

const surfaces = [
    { kind: 'workspace', pre: h.precheck, run: (c: FolderUndoController) => c.start('ws', { ...REPLY }, 'o') },
    { kind: 'grant', pre: h.grantPrecheck, run: (c: FolderUndoController) => c.startGrant(SUB, 'root', { ...REPLY }, 'o') },
] as const

/** A controller whose panel `choose` can act on, and the pre-check that opened it. */
async function withPanel(surface: (typeof surfaces)[number], onChange = vi.fn()) {
    surface.pre.mockResolvedValueOnce(choose())
    const controller = createFolderUndoController(onChange)
    await surface.run(controller)
    expect(controller.panel).not.toBeNull()
    return controller
}

beforeAll(async () => {
    await loadFolderUndoModules()
}, 60000)

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    for (const fn of [h.consent, h.find, h.precheck, h.grantPrecheck, h.execute, h.grantExecute, h.cancel, h.open, h.close]) {
        fn.mockReset()
    }
    h.running.on = false
    h.consent.mockResolvedValue('canon')
    h.find.mockResolvedValue('grant')
    h.open.mockResolvedValue({ ok: true, run: 'u', handles: [{ grant: 'grant', handle: 'handle' }], refused: [] })
    h.close.mockResolvedValue({ ok: true })
})

describe.each(surfaces)('the reply goes while the pre-check is held ($kind)', (surface) => {
    test('(RR) G1 a choice opens no panel, and its ticket is cancelled once', async () => {
        const gate = held<unknown>()
        surface.pre.mockReturnValueOnce(gate.promise)
        const controller = createFolderUndoController(vi.fn())
        const going = surface.run(controller)
        await vi.waitFor(() => expect(surface.pre).toHaveBeenCalled())
        controller.keepOnly(new Set())
        gate.go(choose())
        await going

        expect(controller.panel).toBeNull()
        expect(h.cancel).toHaveBeenCalledTimes(1)
    })

    test.each([
        ['done', { kind: 'done', result: RESULT }],
        ['refused', { kind: 'refused', reason: 'empty-scope' }],
    ])('(RR) G2 %s writes no line, and still tells the surface', async (_name, answer) => {
        const gate = held<unknown>()
        surface.pre.mockReturnValueOnce(gate.promise)
        const onChange = vi.fn()
        const controller = createFolderUndoController(onChange)
        const before = folderGrantUndoEpoch()
        const going = surface.run(controller)
        await vi.waitFor(() => expect(surface.pre).toHaveBeenCalled())
        controller.keepOnly(new Set())
        gate.go(answer)
        await going

        expect(controller.lines).toEqual([])
        expect(onChange).toHaveBeenCalledTimes(1)
        expect(folderGrantUndoEpoch() - before).toBe(surface.kind === 'grant' ? 1 : 0)
    })

    test('(CG) G7 a surface that still shows the origin gets the panel', async () => {
        const gate = held<unknown>()
        surface.pre.mockReturnValueOnce(gate.promise)
        const controller = createFolderUndoController(vi.fn())
        const going = surface.run(controller)
        await vi.waitFor(() => expect(surface.pre).toHaveBeenCalled())
        controller.keepOnly(new Set(['o', 'other']))
        gate.go(choose())
        await going

        expect(controller.panel).not.toBeNull()
        expect(h.cancel).not.toHaveBeenCalled()
    })
})

describe('the reply goes before the pre-check is asked', () => {
    test.each([
        ['the consent read', surfaces[0], h.consent, 'canon'],
        ['the grant lookup', surfaces[1], h.find, 'grant'],
    ] as const)('(RR) G3 during %s: no panel, one cancel', async (_name, surface, lookup, answer) => {
        const gate = held<string>()
        lookup.mockReturnValueOnce(gate.promise)
        surface.pre.mockResolvedValueOnce(choose())
        const controller = createFolderUndoController(vi.fn())
        const going = surface.run(controller)
        await vi.waitFor(() => expect(lookup).toHaveBeenCalled())
        controller.keepOnly(new Set())
        gate.go(answer)
        await going

        expect(controller.panel).toBeNull()
        expect(h.cancel).toHaveBeenCalledTimes(1)
    })

    test.each([
        ['no consent', surfaces[0], h.consent, null],
        ['no grant', surfaces[1], h.find, null],
        ['a refused undo run', surfaces[1], h.open, { ok: false, code: 'io' }],
    ] as const)('(RR) G4 %s writes no refusal line', async (_name, surface, lookup, answer) => {
        const gate = held<unknown>()
        lookup.mockReturnValueOnce(gate.promise)
        const controller = createFolderUndoController(vi.fn())
        const going = surface.run(controller)
        await vi.waitFor(() => expect(lookup).toHaveBeenCalled())
        controller.keepOnly(new Set())
        gate.go(answer)
        await going

        expect(controller.lines).toEqual([])
    })
})

describe('the reply goes around a confirmed execution', () => {
    test('(RR) G5 a workspace execution completes and writes nothing', async () => {
        const gate = held<unknown>()
        const controller = await withPanel(surfaces[0])
        h.execute.mockReturnValueOnce(gate.promise)
        const going = controller.choose('skip')
        controller.keepOnly(new Set())
        gate.go(RESULT)
        await going

        expect(h.execute).toHaveBeenCalledTimes(1)
        expect(controller.lines).toEqual([])
        expect(controller.panel).toBeNull()
        expect(h.cancel).not.toHaveBeenCalled()
    })

    test('(RR) G5 a grant execution completes, and no result shows while its undo run closes', async () => {
        const gate = held<unknown>()
        const controller = await withPanel(surfaces[1])
        h.close.mockClear()
        const closing = held<unknown>()
        h.close.mockReturnValueOnce(closing.promise)
        h.grantExecute.mockReturnValueOnce(gate.promise)
        const going = controller.choose('skip')
        await vi.waitFor(() => expect(h.grantExecute).toHaveBeenCalled())
        controller.keepOnly(new Set())
        gate.go(RESULT)
        await vi.waitFor(() => expect(h.close).toHaveBeenCalled())
        const whileClosing = controller.lines
        // The close is released before any assertion can fail, or the flight would stay taken for the next test.
        closing.go({ ok: true })
        await going

        expect(whileClosing).toEqual([])
        expect(controller.lines).toEqual([])
        expect(h.cancel).not.toHaveBeenCalled()
    })

    test('(RR) G6 a grant execution that has to wait cannot bring its panel back under another reply', async () => {
        const controller = await withPanel(surfaces[1])
        h.open.mockImplementationOnce(async () => {
            h.running.on = true
            return { ok: true, run: 'v', handles: [{ grant: 'grant', handle: 'handle' }], refused: [] }
        })
        const going = controller.choose('skip')
        controller.keepOnly(new Set())
        await going

        expect(controller.panel).toBeNull()
        expect(h.cancel).toHaveBeenCalledTimes(1)
        expect(h.grantExecute).not.toHaveBeenCalled()
    })
})

describe.each(surfaces)('older changes gone ($kind)', (surface) => {
    const execution = surface.kind === 'workspace' ? h.execute : h.grantExecute

    test('(NR) G10 for a gone reply opens nothing and cancels nothing', async () => {
        const gate = held<unknown>()
        surface.pre.mockReturnValueOnce(gate.promise)
        const controller = createFolderUndoController(vi.fn())
        const going = surface.run(controller)
        await vi.waitFor(() => expect(surface.pre).toHaveBeenCalled())
        controller.keepOnly(new Set())
        gate.go({ kind: 'older-gone' })
        await going

        expect(controller.panel).toBeNull()
        expect(controller.lines).toEqual([])
        expect(h.cancel).not.toHaveBeenCalled()
    })

    test('(NR) G10 Undo the rest sends the scope with rest, drops the panel at once, and the notice follows the conflicts', async () => {
        surface.pre.mockResolvedValueOnce({ kind: 'older-gone' })
        const controller = createFolderUndoController(vi.fn())
        await surface.run(controller)
        const first = controller.panel
        expect(first?.notice).toBe(notice())
        await controller.choose('skip')
        expect(execution).not.toHaveBeenCalled()

        const answer = held<unknown>()
        surface.pre.mockReturnValueOnce(answer.promise)
        const ask = first?.ask
        if (ask === undefined || !('rest' in ask)) {
            throw new Error('expected a notice panel')
        }
        const going = ask.rest()
        expect(controller.panel).toBeNull()
        await vi.waitFor(() => expect(surface.pre).toHaveBeenCalledTimes(2))
        const sent = surface.pre.mock.calls[1]
        expect(sent[surface.kind === 'workspace' ? 2 : 1]).toEqual({ ...REPLY, rest: true })
        answer.go(choose())
        await going
        expect(controller.panel?.notice).toBe(notice())
        expect(h.cancel).not.toHaveBeenCalled()

        execution.mockResolvedValueOnce(RESULT)
        await controller.choose('skip')
        expect(shown(controller).at(-1)).toBe(notice())
    })

    test('(NR) Undo the rest that runs at once ends the result with the notice', async () => {
        surface.pre.mockResolvedValueOnce({ kind: 'older-gone' }).mockResolvedValueOnce({ kind: 'done', result: RESULT })
        const controller = createFolderUndoController(vi.fn())
        await surface.run(controller)
        const ask = controller.panel?.ask
        if (ask === undefined || !('rest' in ask)) {
            throw new Error('expected a notice panel')
        }
        await ask.rest()

        expect(controller.panel).toBeNull()
        expect(shown(controller)).toEqual([language.utility.workspaces.folderUndoResult(1, 1), notice()])
    })
})

describe('the word of the notice', () => {
    test('(NR) U5 a run subject says run', async () => {
        h.precheck.mockResolvedValueOnce({ kind: 'older-gone' })
        const controller = createFolderUndoController(vi.fn())
        await controller.start('ws', { ...REPLY }, 'o', 'run')

        expect(controller.panel?.notice).toBe(language.utility.workspaces.folderUndoOlderGoneRun)
    })
})

// @vitest-environment jsdom
// The active preset's save chip holder (#150) over a mini page: the real DBState with its write hook and the real change
// effects counting the save marks. The ack is a stand-in with the real ack's rule for a noted edit (the mark count moved:
// pending; it did not: failed), so what is asserted is when the holder notes an edit, in either effect order.
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selectedCharID, selIdState } from 'src/ts/stores.svelte'
import { makeDb, startMiniPage } from 'src/ts/storage/tests/dbWriteMarksMiniPage.svelte'
import { createActivePresetAckHolder, productionActivePresetAckDeps, type ActivePresetAckDeps, type ActivePresetAckHolder } from 'src/ts/setting/activePresetAck.svelte'
import type { SaveAck } from 'src/ts/studio/edit/saveAck.svelte'

// The parser's module-level effect reads selIdState while the stores module is still initialising; these tests never parse.
vi.mock('src/ts/parser/parser.svelte', () => ({
    hasher: vi.fn((s: string) => s),
    risuChatParser: vi.fn((text: string) => text ?? ''),
    assetRegex: /{{asset:[^}]+}}/g,
}))
vi.mock('src/ts/parser/chatML', () => ({ parseChatML: vi.fn(() => []) }))

interface FakeAck extends SaveAck {
    notes: Array<{ id: string, before: number }>
    disposed: boolean
}

let page: ReturnType<typeof startMiniPage>
let stops: Array<() => void> = []
let holders: ActivePresetAckHolder[] = []
let acks: FakeAck[] = []

function fakeAckOf(markCount: () => number): FakeAck {
    let state: SaveAck['state'] = 'idle'
    let chaId: string | null = null
    const ack: FakeAck = {
        get state() { return state },
        get chaId() { return chaId },
        changedElsewhere: false,
        display: 'idle',
        notes: [],
        disposed: false,
        canRetry: () => false,
        retry: () => false,
        noteEdit(id, before) {
            ack.notes.push({ id, before })
            chaId = id
            state = markCount() !== before ? 'pending' : 'failed'
        },
        dispose() { ack.disposed = true },
    }
    acks.push(ack)
    return ack
}

function depsOf(markCount: () => number | null = () => page.marks, ackCount: () => number = () => page.marks): ActivePresetAckDeps {
    return {
        ...productionActivePresetAckDeps(),
        markCount,
        loadAck: async () => () => fakeAckOf(ackCount),
    }
}

/** Creates the holder in its own effect root, as a component's script would. */
function mountHolder(deps: ActivePresetAckDeps): ActivePresetAckHolder {
    let holder: ActivePresetAckHolder | null = null
    stops.push($effect.root(() => { holder = createActivePresetAckHolder(deps) }))
    if (holder === null) {
        throw new Error('the holder was not created')
    }
    holders.push(holder)
    flushSync()
    return holder
}

async function drain(): Promise<void> {
    for (let round = 0; round < 6; round++) {
        flushSync()
        await Promise.resolve()
    }
}

function seed(): void {
    DBState.db = {
        ...makeDb(),
        botPresets: [{ id: 'p0', name: 'A', mainPrompt: 'a' }, { id: 'p1', name: 'B', mainPrompt: 'b' }],
        botPresetsId: 0,
        mainPrompt: 'a',
    } as never
}

beforeEach(() => {
    selectedCharID.set(0)
    selIdState.selId = 0
    seed()
    stops = []
    holders = []
    acks = []
})

afterEach(() => {
    for (const holder of holders) holder.dispose()
    for (const stop of stops.splice(0)) stop()
    page?.stop()
})

describe('when the holder notes an edit', () => {
    test('T13 a holder created after the change effects: an edit goes pending', async () => {
        page = startMiniPage()
        const holder = mountHolder(depsOf())
        await drain()
        expect(holder.ack?.state).toBe('idle')
        DBState.db.mainPrompt = 'edited'
        await drain()
        expect(holder.ack?.state).toBe('pending')
        expect(acks[0].notes).toHaveLength(1)
        expect(acks[0].notes[0].id).toBe('p0')
    })

    test('T13b a holder created before the change effects: the edit still goes pending', async () => {
        const holder = mountHolder(depsOf(() => (page === undefined ? 0 : page.marks)))
        page = startMiniPage()
        await drain()
        expect(holder.ack?.state).toBe('idle')
        DBState.db.mainPrompt = 'edited'
        await drain()
        expect(holder.ack?.state).toBe('pending')
    })

    test('T13c a switch gives a fresh idle chip for the new preset, whichever effect order', async () => {
        for (const holderFirst of [false, true]) {
            seed()
            holders.forEach((holder) => holder.dispose())
            stops.splice(0).forEach((stop) => stop())
            page?.stop()
            acks = []
            let holder: ActivePresetAckHolder
            if (holderFirst) {
                holder = mountHolder(depsOf(() => (page === undefined ? 0 : page.marks)))
                page = startMiniPage()
            } else {
                page = startMiniPage()
                holder = mountHolder(depsOf())
            }
            await drain()
            DBState.db.mainPrompt = 'edited'
            await drain()
            const first = holder.ack
            expect(first?.state).toBe('pending')
            DBState.db.botPresetsId = 1
            DBState.db.mainPrompt = 'b'
            await drain()
            expect(first).not.toBe(holder.ack)
            expect(acks.find((ack) => ack === first)?.disposed).toBe(true)
            expect(holder.ack?.state).toBe('idle')
            expect(holder.ack?.chaId).toBeNull()
        }
    })

    test('T13c a write that counts no mark notes nothing', async () => {
        page = startMiniPage()
        const holder = mountHolder(depsOf(() => 5))
        await drain()
        DBState.db.mainPrompt = 'edited'
        await drain()
        expect(holder.ack?.state).toBe('idle')
        expect(acks[0].notes).toEqual([])
    })
})

describe('the count is read after the whole flush, whatever the effect order', () => {
    // On the normal path the write hook counts a mark at the write itself, before any effect. The effect-time count is the
    // change effects' safety net for writes the hook does not see. This rig makes it the only mark: a stand-in for the change
    // effect counts it when its own
    // effect runs, and the holder is created before or after that effect, so the holder's effect runs before or after the
    // count moved.
    for (const holderFirst of [true, false]) {
        test(`T13d the only mark is counted by an effect, holder created ${holderFirst ? 'before' : 'after'} it: the edit goes pending`, async () => {
            let counted = 0
            let ranOnce = false
            const deps = depsOf(() => counted, () => counted)
            const markEffect = () => {
                $effect(() => {
                    void DBState.db.mainPrompt
                    if (ranOnce) {
                        counted += 1
                    }
                    ranOnce = true
                })
            }
            let holder: ActivePresetAckHolder | null = null
            stops.push($effect.root(() => {
                if (holderFirst) {
                    holder = createActivePresetAckHolder(deps)
                    markEffect()
                } else {
                    markEffect()
                    holder = createActivePresetAckHolder(deps)
                }
            }))
            if (holder === null) {
                throw new Error('the holder was not created')
            }
            const created: ActivePresetAckHolder = holder
            holders.push(created)
            await drain()
            expect(created.ack?.state).toBe('idle')
            DBState.db.mainPrompt = 'edited'
            await drain()
            expect(created.ack?.state).toBe('pending')
            expect(acks[0].notes).toHaveLength(1)
        })
    }
})

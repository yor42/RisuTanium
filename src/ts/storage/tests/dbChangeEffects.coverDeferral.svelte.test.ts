// @vitest-environment jsdom
import { flushSync, mount, unmount, type Component } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../database.svelte'
import { registerDbChangeEffects } from '../dbChangeEffects.svelte'
import type { toSaveType } from '../risuSave'

/**
 * D2 (N2), a DIAGNOSTIC: is the first run of a counted effect (a family, a message chunk, a message) deferred into a later
 * batch than the selection change or the chat push that created it, when a pending markup await holds the batch?
 *
 * The rule the readiness counters follow does not depend on the answer: an effect is open from its creation until a run
 * of it completes, so a deferred first run only keeps its counter open longer (a whole encode, never an omission). This
 * test records what the resolved Svelte batch does and pins only the invariants that hold either way: nothing the tree
 * created is ever counted closed before it ran, and once the await is released and the batch flushed the run's counters
 * are at rest. What was observed is written to the test output (the `D2 observation` lines) and recorded in the report.
 */

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../stores.svelte')
})

import { DBState, selectedCharID } from '../../stores.svelte'

type Kind = Parameters<NonNullable<Parameters<typeof registerDbChangeEffects>[0]['onPartitionRun']>>[0]

function chatOf(id: string): Record<string, unknown> {
    return { id, message: [{ role: 'user', data: `hello ${id}`, time: 1 }, { role: 'char', data: `reply ${id}`, time: 2 }], note: '', name: id, localLore: [] }
}

function installDb(): void {
    DBState.db = {
        botPresetsId: 0,
        botPresets: [],
        modules: [],
        loadouts: [],
        plugins: [],
        pluginCustomStorage: {},
        characterOrder: ['char-0', 'char-1'],
        characters: [
            { chaId: 'char-0', name: 'A', type: 'character', chatPage: 0, chats: [chatOf('a0'), chatOf('a1')] },
            { chaId: 'char-1', name: 'B', type: 'character', chatPage: 0, chats: [chatOf('b0')] },
        ],
    } as unknown as Database
    selectedCharID.set(0)
}

let cleanup: Array<() => void> = []

afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose()
    selectedCharID.set(-1)
})

async function pause(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 60))
}

interface Armed {
    tracker: toSaveType
    runs: Kind[]
    release: () => void
}

/** Registers the real effects over a two-character database, mounts the pending-await fixture and lets everything settle. */
async function armed(): Promise<Armed> {
    installDb()
    const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    const runs: Kind[] = []
    cleanup.push($effect.root(() => {
        registerDbChangeEffects({ tracker, markChanged: vi.fn(), onPartitionRun: (kind) => { runs.push(kind) } })
    }))
    flushSync()
    const fixture: { default: Component<{ load: (name: string) => Promise<string> }> } = await import('./CoverDeferral.asyncFixture.svelte')
    let release: (value: string) => void = () => {}
    const load = (name: string) => name === 'A' || name === 'B'
        ? Promise.resolve('ready')
        : new Promise<string>((resolve) => { release = resolve })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const component = mount(fixture.default, { target: host, props: { load } })
    cleanup.push(() => { void unmount(component); host.remove() })
    await pause()
    flushSync()
    return { tracker, runs, release: () => release('done') }
}

function summary(runs: readonly Kind[]): Record<string, number> {
    const counts: Record<string, number> = {}
    for (const kind of runs) {
        counts[kind] = (counts[kind] ?? 0) + 1
    }
    return counts
}

/** The live run (not ended) and the counters it holds. */
function liveRun(tracker: toSaveType): { open: number, sealed: boolean, families: number } | null {
    const run = (tracker.covers ?? []).find((one) => one.endedAt === null)
    if (run === undefined) {
        return null
    }
    const chats = (DBState.db.characters[Number(0)].chats as object[])
    return { open: run.open, sealed: run.sealed, families: chats.filter((chat) => run.families.has(chat)).length }
}

describe('D2 (diagnostic): a pending markup await in the same batch as a selection change or a chat push', () => {
    test('a chat push in the batch of a write the await reads: what runs before the await is released, and what is at rest after', async () => {
        const { tracker, runs, release } = await armed()
        const before = runs.length
        DBState.db.characters[0].name = 'trigger'
        ;(DBState.db.characters[0].chats as unknown[]).push(chatOf('pushed'))
        flushSync()
        const early = summary(runs.slice(before))
        const openEarly = liveRun(tracker)
        release()
        await pause()
        flushSync()
        await pause()
        flushSync()
        const late = summary(runs.slice(before))
        const rest = liveRun(tracker)
        console.log('D2 observation (chat push): before release', JSON.stringify(early), JSON.stringify(openEarly), 'after release', JSON.stringify(late), JSON.stringify(rest))
        // Whatever ran early, the pushed chat's partition has run once the await is released and the batch flushed.
        expect(late.chat ?? 0).toBeGreaterThanOrEqual(1)
        expect(rest).not.toBeNull()
        expect(rest?.sealed).toBe(true)
        // The pushed chat has a family record the run tracks, deferred or not.
        expect(rest?.families).toBe(3)
    })

    test('a selection change in the batch of a write the await reads: what runs before the await is released, and what is at rest after', async () => {
        const { tracker, runs, release } = await armed()
        const before = runs.length
        DBState.db.characters[0].name = 'trigger'
        selectedCharID.set(1)
        flushSync()
        const early = summary(runs.slice(before))
        release()
        await pause()
        flushSync()
        await pause()
        flushSync()
        const late = summary(runs.slice(before))
        const run = (tracker.covers ?? []).find((one) => one.endedAt === null)
        console.log('D2 observation (selection change): before release', JSON.stringify(early), 'after release', JSON.stringify(late), JSON.stringify(run === undefined ? null : { open: run.open, sealed: run.sealed }))
        // The run for the newly selected character exists and is sealed once everything has flushed.
        expect(run).toBeDefined()
        expect(run?.sealed).toBe(true)
        expect(late.char ?? 0).toBeGreaterThanOrEqual(1)
    })
})

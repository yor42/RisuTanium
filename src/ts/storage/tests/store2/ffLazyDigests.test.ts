// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        loadedStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/process/index.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
})
vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    markIdentitySeen: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))
vi.mock(import('src/ts/characters'), () => ({
    characterFormatUpdate: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/storage/store/appStore'), () => ({
    getAppStore: vi.fn(async () => ({
        read: async () => ({ bytes: null, version: null }),
        has: async () => false,
    })),
}) as unknown as typeof import('src/ts/storage/store/appStore'))

// The copy of the units is observed at the call: the digests of the character that the fast-forward copies must be there then.
let onCopy: ((old: PreviousEncoding) => void) | null = null
vi.mock(import('src/ts/storage/store2/fastForward/advancePrevious'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        advancePrevious: (old: PreviousEncoding, ...rest: [StoredTree, PreviousOfTreeOptions?]) => {
            onCopy?.(old)
            return actual.advancePrevious(old, ...rest)
        },
    }
})

import type { character } from 'src/ts/storage/database.svelte'
import type { PreviousEncoding } from 'src/ts/storage/store2/codec'
import type { PreviousOfTreeOptions, StoredTree } from 'src/ts/storage/store2/previousOfTree'
import { previousEntryOf } from 'src/ts/storage/store2/codec'
import { createFastForward, type FastForwardFrame, type FastForwardOutcome } from 'src/ts/storage/store2/fastForward'
import type { GuardEntry } from 'src/ts/storage/store2/fastForward/guard'
import { defaultKeyEnv, type ShardEntry } from 'src/ts/storage/store2/format'
import { registerEntityUnits } from 'src/ts/storage/store2/previousOfTree'
import { createResidency } from 'src/ts/storage/store2/residency'
import { getResidency } from 'src/ts/storage/store2/residencyActive'
import { fakeLists } from './codecFixtures'
import { chaIdOf, chars, parsedKey } from './lineFixtures'
import { bootB, chatsAt, FF_HOSTS, ffSetup, ffTeardown, ffWorld, useFfHost } from './ffFixtures'

/**
 * T-H6: a peer changes a chat of a restored character whose units have not been hydrated yet. The fast-forward copies the
 * acknowledged encoding's units (`advancePrevious`), so the digests must be there before that copy, and the oracle's fresh
 * encode runs over the copy. `run` is driven directly with a hand-built frame and the real apply, so the oracle runs.
 */

let hostHandle: ReturnType<typeof ffSetup>

beforeEach(() => {
    hostHandle = ffSetup()
})

afterEach(() => {
    onCopy = null
    ffTeardown()
})

interface Outcome {
    outcome: FastForwardOutcome
    guard: string[]
    digested: boolean[]
    verdict: string
    /** Whether every unit of the character had its digest at each call of `advancePrevious`, in call order. */
    copiedDigested: boolean[]
}

/** One world: character 3 restored and undrained (`mode: 'lazy'`) or eagerly hydrated, then a peer edit of its second chat and one run. */
type Edit = 'chat' | 'core'

async function run(mode: 'lazy' | 'eager' | 'unflushed' | 'wired', edit: Edit = 'chat'): Promise<Outcome> {
    const { memory, page } = await ffWorld()
    const b = await bootB(memory)
    const chaId = chaIdOf(b.db, 3)
    hostHandle.host.state.inUse.add(chaId)
    const encoder = b.context.encoder
    const previous = encoder.acknowledged()
    const u = previous.entities.get(`${chaId}#0`) as string
    const entry = previousEntryOf(previous, u) as ShardEntry

    // The boot reads an archived character's units without computing their digests: take them off, then install.
    // `wired` is the page's own residency and fast-forward, which the dispatch binds to each other.
    const residency = mode === 'wired' ? getResidency() : createResidency({ backend: memory, context: { lists: fakeLists, env: defaultKeyEnv, encoder }, scheduleDrain: () => { } })
    if (residency === null) {
        throw new Error('The page registered no residency.')
    }
    const read = await residency.readCharacter(u)
    if (read.status !== 'ok') {
        throw new Error('The character did not read.')
    }
    registerEntityUnits(entry, (identity) => {
        const unit = previous.units.get(identity)
        if (unit !== undefined) {
            delete unit.digest
        }
    })
    if (mode === 'eager') {
        residency.hydrate(read)
    } else {
        residency.installed(read)
    }

    const copiedDigested: boolean[] = []
    onCopy = (old) => {
        let all = true
        registerEntityUnits(entry, (identity) => { all &&= old.units.get(identity)?.digest !== undefined })
        copiedDigested.push(all)
    }
    const fastForward = mode === 'wired'
        ? b.context.fastForward
        : createFastForward({
            backend: memory, kind: 'node', lists: fakeLists, env: defaultKeyEnv,
            ...(mode === 'unflushed' ? {} : { flushDigests: () => residency.flush() }),
        })
    if (fastForward === undefined) {
        throw new Error('The page has no fast-forward.')
    }
    const armed: GuardEntry[] = []
    const arm = fastForward.guard.arm.bind(fastForward.guard)
    fastForward.guard.arm = (entries) => { armed.push(...entries); arm(entries) }
    const frame: FastForwardFrame = {
        read: await memory.readCommit(),
        key: await parsedKey(memory),
        baseKey: encoder.manifestKey,
        encoder,
        port: { getDatabase: () => b.db, now: () => Date.now() },
        snapshot: null,
    }
    await page.commitEdit((db) => {
        if (edit === 'chat') {
            chatsAt(db, 3)[1].note = 'peer note'
        } else {
            chars(db)[3].personality = 'peer card'
        }
    })
    frame.read = await memory.readCommit()
    frame.key = await parsedKey(memory)
    const outcome = await fastForward.run(frame)

    const after = encoder.acknowledged()
    const states: boolean[] = []
    registerEntityUnits(previousEntryOf(after, after.entities.get(`${chaId}#0`) as string) as ShardEntry, (identity) => {
        states.push(after.units.get(identity)?.digest !== undefined)
    })
    if (process.env.DBG_FF === '1') { throw new Error(`DBG ${mode} ${JSON.stringify(outcome)} ${states.join(',')}`) }
    const verdict = await encoder.verdictOfYielding(b.db.characters[3] as character, async () => { })
    return { outcome, guard: armed.map(item => JSON.stringify(item)).sort(), digested: states, verdict, copiedDigested }
}

describe.each(FF_HOSTS)('T-H6 a peer change to an undrained restored character (%s host)', (mode) => {
    useFfHost(mode)

    test('the fast-forward applies, every unit of the character has a digest in the adopted encoding and a verdict straight after is clean', async () => {
        const lazy = await run('lazy')

        expect(lazy.outcome).toEqual({ kind: 'applied' })
        // N3: the flush precedes every copy, so no copy carries a missing digest into the adopted encoding.
        expect(lazy.copiedDigested.length).toBeGreaterThan(0)
        expect(lazy.copiedDigested.every(held => held)).toBe(true)
        expect(lazy.digested.length).toBeGreaterThan(0)
        expect(lazy.digested.every(held => held)).toBe(true)
        expect(lazy.verdict).toBe('clean')
    })

    test('a peer change that needs no second read of the tree applies too: the flush precedes the copy of the units', async () => {
        const lazy = await run('lazy', 'core')

        expect(lazy.outcome).toEqual({ kind: 'applied' })
        expect(lazy.copiedDigested.every(held => held)).toBe(true)
        expect(lazy.digested.every(held => held)).toBe(true)
        expect(lazy.verdict).toBe('clean')
    })

    test('the guard entries equal those of an eagerly hydrated twin', async () => {
        const eager = await run('eager')
        ffTeardown()
        hostHandle = ffSetup()
        const lazy = await run('lazy')

        expect(eager.outcome).toEqual({ kind: 'applied' })
        expect(lazy.outcome).toEqual(eager.outcome)
        expect(lazy.guard).toEqual(eager.guard)
    })

    test('the dispatch wiring of the page flushes the restored character before the copy', async () => {
        const wired = await run('wired')

        expect(wired.outcome).toEqual({ kind: 'applied' })
        expect(wired.digested.every(held => held)).toBe(true)
        expect(wired.verdict).toBe('clean')
    })

    test('control: with no flush port the same run parks or adopts undigested units, so the port is what makes it apply cleanly', async () => {
        const unflushed = await run('unflushed')

        const sound = unflushed.outcome.kind === 'applied' && unflushed.digested.every(held => held)
        expect(sound).toBe(false)
    })
})

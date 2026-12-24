// @vitest-environment happy-dom

/**
 * Normalization cost of the REAL `loadLoreBookV3Prompt` (`../lorebook.svelte`).
 *
 * `regression reproducer:` the scan must normalize each distinct scanned text
 * once per call, not once per searched entry. A chain of 60 entries, each one's
 * content holding the next one's key, activates entirely inside the first pass,
 * so every later search sees every earlier entry's content as a recursed text.
 * A scan that strips and de-spaces every window message and every recursed text
 * on every search does work proportional to entries x texts; the bound below is
 * proportional to texts + keys + logged hits.
 *
 * The counts come from wrapping `String.prototype.replace` and counting calls
 * whose first argument is the scan's own comment-stripping regex (one per strip)
 * or the global single-space regex (one per space removal). The scenario uses the
 * default matching mode (no word-start matcher, which strips spaces on its own),
 * one key per query and no all-mode query, so every counted call comes from the
 * scan's normalization. If the strip expression in the scan changes, update
 * `STRIP_SOURCE` with it.
 *
 * Bounds derive from this run's own outputs:
 * - strips <= scanned messages + activated entries (distinct recursed texts)
 *   + logged hits (one lazily stripped prompt per hit);
 * - space removals <= (scanned messages + activated entries) + keys searched
 *   (one per distinct stripped text, one per key per search call).
 *
 * The space bound is tight by construction (it equals the design's exact count),
 * so it can fail falsely when a harmless extra single-space replace is added to
 * the scan, but it can never pass falsely.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Chat, character } from '../../storage/database.svelte'
import type { RunSubject } from '../chatOrigin'
import type { LoreEntryRecord, LoreScanProbe } from '../lorebook.svelte'
import '../../polyfill'

const h = vi.hoisted(() => ({
    db: {
        characters: [] as unknown[],
        username: 'User',
        loreBookDepth: 5,
        loreBookToken: 100000,
        templateDefaultVariables: '',
    },
}))

vi.mock('../../stores.svelte', async () => {
    const { writable: store } = await import('svelte/store')
    return {
        DBState: { db: h.db },
        selectedCharID: store(0),
    }
})
vi.mock('../../storage/database.svelte', () => ({
    getDatabase: () => h.db,
    getCurrentChat: () => undefined,
    getCurrentCharacter: () => undefined,
}))
vi.mock('../../alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('../../../lang', () => ({ language: {} }))
vi.mock('../../globalApi.svelte', () => ({ downloadFile: vi.fn() }))
vi.mock('../../util', () => ({
    findCharacterbyId: vi.fn(() => undefined),
    pickHashRand: (_cid: number, word: string) => word.length,
    selectSingleFile: vi.fn(),
    parseKeyValue: () => [],
}))
vi.mock('../../parser/chatVar.svelte', async () => {
    const real = await vi.importActual<typeof import('../../parser/chatVar.svelte')>('../../parser/chatVar.svelte')
    return { ...real }
})
vi.mock('../../parser/parser.svelte', () => ({ risuChatParser: (text: string) => text }))
vi.mock('../../tokenizer', () => ({ tokenize: async (text: string) => text.length }))
vi.mock('../modules', () => ({ getModuleLorebooks: () => [] }))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: () => {} }))
vi.mock('../memory/busyActions', () => ({ beginBusy: vi.fn() }))

import { loadLoreBookV3Prompt } from '../lorebook.svelte'
import { createRunSubject, originOf } from '../chatOrigin'
import { selectedCharID } from '../../stores.svelte'

const STRIP_SOURCE = /\{\{\/\/(.+?)\}\}/gi.source
const SPACE_SOURCE = / /g.source

const nativeReplace = String.prototype.replace
let counting = false
const counts = { strip: 0, space: 0 }

function install(): void {
    String.prototype.replace = function (this: string, ...args: unknown[]) {
        const pattern = args[0]
        if (counting && pattern instanceof RegExp) {
            if (pattern.source === STRIP_SOURCE && pattern.flags === 'gi') {
                counts.strip++
            } else if (pattern.source === SPACE_SOURCE && pattern.flags === 'g') {
                counts.space++
            }
        }
        return (nativeReplace as (...a: unknown[]) => string).apply(this, args)
    } as typeof String.prototype.replace
}

afterEach(() => {
    counting = false
    String.prototype.replace = nativeReplace
})

const CHAIN = 60
// Fixed-width tokens that never occur inside another token, even with spaces removed.
const token = (i: number) => `xq${String(i).padStart(2, '0')}`

function scene(): { char: character, chat: Chat } {
    const chat = {
        id: 'chat-1',
        name: 'Chat',
        localLore: [],
        message: [
            { role: 'char', data: `the scene mentions ${token(0)} near the gate`, time: 0 },
            { role: 'user', data: 'a plain reply with nothing special', time: 0 },
            { role: 'char', data: 'another line of narration', time: 0 },
            { role: 'user', data: 'and one more short message', time: 0 },
        ],
    } as unknown as Chat
    const globalLore = Array.from({ length: CHAIN }, (_, i) => ({
        key: token(i),
        comment: `L${i}`,
        content: i < CHAIN - 1 ? `lore ${i} points to ${token(i + 1)}` : 'the chain ends here',
        mode: 'normal',
        insertorder: 100,
        alwaysActive: false,
        secondkey: '',
        selective: false,
    }))
    const char = {
        name: 'Char',
        chaId: 'cha-1',
        chatPage: 0,
        globalLore,
        // Depth 10 is at least twice the chat, so the oldest message, which starts the chain, is scanned with or
        // without the upstream window (#2843).
        loreSettings: { scanDepth: 10, tokenBudget: 100000, fullWordMatching: false, recursiveScanning: true },
        chats: [chat],
    } as unknown as character
    h.db.characters = [char]
    selectedCharID.set(0)
    return { char, chat }
}

describe('lorebook scan normalization cost', () => {
    test('regression reproducer: strips and space removals are bounded by distinct texts, keys and logged hits', async () => {
        const { char, chat } = scene()
        const origin = originOf(char, chat)
        if (!origin) {
            throw new Error('fixture has no origin')
        }
        const subject: RunSubject = createRunSubject(origin)
        const records: LoreEntryRecord[] = []
        const probe: LoreScanProbe = {
            roll: () => 0,
            begin: () => {},
            entry: (record) => { records.push(JSON.parse(JSON.stringify(record))) },
            final: () => {},
        }
        vi.spyOn(console, 'log').mockImplementation(() => {})
        install()
        counts.strip = 0
        counts.space = 0
        counting = true
        const result = await loadLoreBookV3Prompt(subject, undefined, probe)
        counting = false

        // The cascade really happened inside one pass, so the bound is not vacuous.
        expect(result.actives).toHaveLength(CHAIN)
        const queries = records.flatMap((r) => r.queries)
        expect(queries.length).toBeGreaterThanOrEqual(CHAIN)
        expect(queries.every((q) => q.kind === 'key')).toBe(true)
        const window = chat.message.length
        const keysSearched = queries.length // one key per query
        const stripBound = window + result.actives.length + result.matchLog.length
        const spaceBound = (window + result.actives.length) + keysSearched
        expect(counts.strip, `strip calls ${counts.strip} against bound ${stripBound}; space removals ${counts.space} against bound ${spaceBound}`).toBeLessThanOrEqual(stripBound)
        expect(counts.space, `space removals ${counts.space} against bound ${spaceBound}; strip calls ${counts.strip} against bound ${stripBound}`).toBeLessThanOrEqual(spaceBound)
    })
})

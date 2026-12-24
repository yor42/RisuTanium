// @vitest-environment happy-dom

/**
 * Output equivalence of the REAL `loadLoreBookV3Prompt` (`../lorebook.svelte`)
 * over a corpus of in-memory characters. Every test here is a compatibility
 * guard: it passes on the engine the golden was recorded from and on any
 * change that keeps the scan's output byte-identical.
 *
 * Invariants pinned by the golden (`fixtures/lorebookScanEquivalence.golden.json`,
 * recorded from base 8bb5ce790 before any scan change):
 * - `actives` (order and every field), `matchLog` (order and fields: the stripped
 *   prompt on a plain hit, the raw prompt on a regex hit), `used`,
 *   `disabledUIPrompts`, `recalled`, the chat variables written, the probe's
 *   `begin`/`entry`/`final` payloads (including `hits[].at` and `invalidRegex`)
 *   and the ordered call log across `Math.random`, the probe roll, `getChatVar`,
 *   `setChatVar`, `markCharacterForSave`, `risuChatParser` and `tokenize`.
 * - Entries later in a pass see text activated earlier in the same pass.
 * - A message or the username changed across a `tokenize` await is seen by the
 *   entries searched after it (T2).
 * - No state survives between calls (T3).
 *
 * T1 compares with `toEqual` and is the order-agnostic check. T4 hashes
 * `JSON.stringify` output, so it is sensitive to property insertion order on
 * purpose: a reordered object literal fails it, never passes it falsely.
 *
 * Golden mechanics: the default run only reads the golden and fails when it is
 * missing. `LORE_SCAN_GOLDEN=write` rewrites the section a test owns and then
 * fails that test on purpose, so a write run never counts as a pass. Name this
 * file exactly when writing; a folder-wide run must never be given the variable.
 *
 * The real `chatVar`, `chatOrigin`, `cbs` prompt view and the CCardLib decorator
 * parser run; the CBS parser is an identity that logs its argument, and the
 * tokenizer counts characters.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Chat, character } from '../../storage/database.svelte'
import type { RunSubject } from '../chatOrigin'
import type { LoreEntryRecord, LoreScanProbe } from '../lorebook.svelte'
import type { LoreRecallTap } from '../memory/chroMemory/loreRecall'
import '../../polyfill'

const h = vi.hoisted(() => ({
    db: {
        characters: [] as unknown[],
        username: 'User',
        loreBookDepth: 5,
        loreBookToken: 100000,
        templateDefaultVariables: '',
    },
    log: [] as string[],
    tokenizeCount: 0,
    onTokenize: null as null | ((n: number) => void),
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
    return {
        ...real,
        getChatVar: (key: string, subject?: RunSubject) => {
            h.log.push(`getChatVar:${key}`)
            return real.getChatVar(key, subject)
        },
        setChatVar: (key: string, value: string, subject?: RunSubject) => {
            h.log.push(`setChatVar:${key}=${value}`)
            return real.setChatVar(key, value, subject)
        },
    }
})
vi.mock('../../parser/parser.svelte', () => ({
    risuChatParser: (text: string) => {
        h.log.push(`parse:${text}`)
        return text
    },
}))
vi.mock('../../tokenizer', () => ({
    tokenize: async (text: string) => {
        h.tokenizeCount++
        h.log.push(`tokenize:${text}`)
        h.onTokenize?.(h.tokenizeCount)
        return text.length
    },
}))
vi.mock('../modules', () => ({ getModuleLorebooks: () => [] }))
vi.mock('../../storage/characterSaveMarks', () => ({
    markCharacterForSave: (chaId: string) => {
        h.log.push(`mark:${chaId}`)
    },
}))
vi.mock('../memory/busyActions', () => ({ beginBusy: vi.fn() }))

import { loadLoreBookV3Prompt } from '../lorebook.svelte'
import { createRunSubject, originOf } from '../chatOrigin'
import { promptViewOf, splitSentMessages } from '../../cbs'
import { selectedCharID } from '../../stores.svelte'

type Entry = Record<string, unknown>
type Variant = 'none' | 'subject' | 'view' | 'probe'

interface ProbeRecords {
    begin: unknown[]
    entries: LoreEntryRecord[]
    final: unknown[]
}

interface Snap {
    actives: { source: string, prompt: string }[]
    matchLog: { prompt: string, source: string, activated: string }[]
    used: unknown[]
    disabledUIPrompts: string[]
    recalled: unknown[] | null
    scriptstate: Record<string, string> | null
    probe: ProbeRecords | null
    log: string[]
}

type RunSet = Record<Variant, Snap>

const ROLLS = [0.9, 0.1, 0.4]

function entry(key: string, content: string, over: Entry = {}): Entry {
    return {
        key,
        content,
        mode: 'normal',
        insertorder: 100,
        alwaysActive: false,
        secondkey: '',
        selective: false,
        ...over,
    }
}

// Entries get a stable `L<index>` name so `source` fields stay readable.
const lore = (entries: Entry[]): Entry[] => entries.map((e, i) => ({ comment: `L${i}`, ...e }))

const U = (data: string, over: Entry = {}): Entry => ({ role: 'user', data, time: 0, ...over })
const C = (data: string, over: Entry = {}): Entry => ({ role: 'char', data, time: 0, ...over })

const CS = { extentions: { risu_case_sensitive: true } }
const RX = { useRegex: true }

interface Scenario {
    name: string
    lore: () => Entry[]
    messages: () => Entry[]
    settings?: Entry
    username?: string
    group?: boolean
    recall?: boolean
}

function buildScene(sc: Scenario): { char: character, chat: Chat } {
    const chat = {
        id: 'chat-1',
        name: 'Chat',
        localLore: [],
        message: sc.messages(),
    } as unknown as Chat
    const base: Entry = {
        name: sc.group ? 'Party' : 'Char',
        chaId: 'cha-1',
        chatPage: 0,
        globalLore: sc.lore(),
        // Depth 10 is at least twice every scenario's chat, so the whole chat is scanned with or without the
        // upstream window (#2843); the scenarios pin other invariants.
        loreSettings: { scanDepth: 10, tokenBudget: 100000, fullWordMatching: false, recursiveScanning: true, ...sc.settings },
        chats: [chat],
    }
    const char = (sc.group
        ? { ...base, type: 'group', risutanium_members: { m1: { name: 'Ayla', slot: 0 } } }
        : base) as unknown as character
    return { char, chat }
}

function sha(value: unknown): string {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32)
}

async function runOne(char: character, chat: Chat, variant: Variant, username: string, recall: boolean): Promise<Snap> {
    h.db.username = username
    h.db.characters = [char]
    selectedCharID.set(0)
    h.log.length = 0
    h.tokenizeCount = 0
    let randomCalls = 0
    let rollCalls = 0
    vi.restoreAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(Math, 'random').mockImplementation(() => {
        h.log.push('random')
        return ROLLS[randomCalls++ % ROLLS.length]
    })
    const tap: LoreRecallTap | undefined = recall ? { cap: 1000, run: (view) => [...view.missed.keys()] } : undefined
    const records: ProbeRecords | null = variant === 'probe' ? { begin: [], entries: [], final: [] } : null
    const probe: LoreScanProbe | undefined = records ? {
        roll: () => {
            h.log.push('roll')
            return ROLLS[rollCalls++ % ROLLS.length]
        },
        begin: (info) => { records.begin.push(info) },
        entry: (record) => { records.entries.push(JSON.parse(JSON.stringify(record))) },
        final: (info) => { records.final.push(info) },
    } : undefined
    let result: Awaited<ReturnType<typeof loadLoreBookV3Prompt>>
    if (variant === 'none') {
        result = await loadLoreBookV3Prompt(undefined, undefined, undefined, tap)
    } else {
        const origin = originOf(char, chat)
        if (!origin) {
            throw new Error('fixture has no origin')
        }
        const subject = createRunSubject(origin)
        if (variant === 'subject') {
            result = await loadLoreBookV3Prompt(subject, undefined, undefined, tap)
        } else {
            const split = splitSentMessages(chat.message)
            const view = promptViewOf(split, split.resetAt === -1)
            result = await loadLoreBookV3Prompt(subject, view, probe, variant === 'view' ? tap : undefined)
        }
    }
    return JSON.parse(JSON.stringify({
        actives: result.actives,
        matchLog: result.matchLog,
        used: result.used,
        disabledUIPrompts: result.disabledUIPrompts,
        recalled: result.recalled ?? null,
        scriptstate: chat.scriptstate ?? null,
        probe: records,
        log: [...h.log],
    })) as Snap
}

async function runAll(sc: Scenario): Promise<RunSet> {
    const out = {} as RunSet
    for (const variant of ['none', 'subject', 'view', 'probe'] as Variant[]) {
        const { char, chat } = buildScene(sc)
        out[variant] = await runOne(char, chat, variant, sc.username ?? 'User', sc.recall === true)
    }
    return out
}

// Full snapshots for the shape without a probe and the probe shape (its call log
// by digest, keeping the file small); the other two shapes are pinned by digest.
function packed(set: RunSet) {
    const { log, ...probeRun } = set.probe
    return { none: set.none, probe: probeRun, probeLogDigest: sha(log), subjectDigest: sha(set.subject), viewDigest: sha(set.view) }
}

// vitest runs from the repository root; `import.meta.url` is not a file URL under happy-dom.
const GOLDEN = path.resolve(process.cwd(), 'src/ts/process/tests/fixtures/lorebookScanEquivalence.golden.json')
const WRITE = process.env.LORE_SCAN_GOLDEN === 'write'

function readGolden(): Record<string, unknown> {
    if (!fs.existsSync(GOLDEN)) {
        throw new Error('golden file is missing: ' + GOLDEN)
    }
    return JSON.parse(fs.readFileSync(GOLDEN, 'utf8')) as Record<string, unknown>
}

function writeSection(section: string, value: unknown): never {
    const existing: Record<string, unknown> = fs.existsSync(GOLDEN) ? JSON.parse(fs.readFileSync(GOLDEN, 'utf8')) : {}
    existing[section] = JSON.parse(JSON.stringify(value))
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(existing).sort()) {
        sorted[key] = existing[key]
    }
    fs.mkdirSync(path.dirname(GOLDEN), { recursive: true })
    fs.writeFileSync(GOLDEN, JSON.stringify(sorted, null, 1))
    throw new Error('golden written; rerun without LORE_SCAN_GOLDEN')
}

function checkGolden(section: string, value: unknown): void {
    if (WRITE) {
        writeSection(section, value)
    }
    const golden = readGolden()
    expect(golden[section], `golden section ${section} is missing`).toBeDefined()
    expect(JSON.parse(JSON.stringify(value))).toEqual(golden[section])
}

beforeEach(() => {
    h.db.loreBookDepth = 5
    h.db.loreBookToken = 100000
    h.db.username = 'User'
    h.log.length = 0
    h.onTokenize = null
})

afterEach(() => {
    h.onTokenize = null
    vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------
// Corpus

const SCENARIOS: Scenario[] = []
const sanity: Record<string, (set: RunSet) => void> = {}

const order = (s: Snap): number[] => (s.probe?.entries ?? []).filter((e) => e.activated).map((e) => e.index)
// The latest evaluation of the entry: an entry is recorded once per pass until it activates.
const queryOf = (s: Snap, index: number, kind: string) =>
    s.probe?.entries.filter((e) => e.index === index).slice(-1).flatMap((e) => e.queries).find((q) => q.kind === kind)
const hasPrompt = (s: Snap, activated: string) => s.matchLog.find((m) => m.activated === activated)

// Within-pass growth, next-pass growth, an exclude placed after the activator
// (L5: a pass-start snapshot of the recursed texts would activate it), and an
// @@unrecursive entry whose content must not be searched.
SCENARIOS.push({
    name: 'S-casc',
    messages: () => [C('the dragon sleeps beside the old gate'), U('a knight arrives at dawn')],
    lore: () => lore([
        entry('reef', 'pearl found'),
        entry('knight', 'Ken the knight mentions amber'),
        entry('amber', 'amber text mentions coral'),
        entry('dragon', 'dragon note'),
        entry('coral', 'coral reef'),
        entry('knight', '@@exclude_keys coral\nguarded knight'),
        entry('dragon', '@@unrecursive\nsecret lava stash'),
        entry('lava', 'lava should stay dormant'),
    ]),
})
sanity['S-casc'] = (set) => {
    expect(order(set.probe)).toEqual([1, 2, 3, 4, 6, 0])
    expect(queryOf(set.probe, 5, 'exclude')?.result).toBe(true)
    expect(queryOf(set.probe, 0, 'key')?.hits[0].at).toEqual({ entry: 4 })
    expect(queryOf(set.probe, 2, 'key')?.hits[0].at).toEqual({ entry: 1 })
}

// Global recursion off: only an @@recursive entry feeds later entries.
SCENARIOS.push({
    name: 'S-casc-off',
    settings: { recursiveScanning: false },
    messages: () => [C('the dragon sleeps beside the old gate'), U('a knight arrives at dawn')],
    lore: () => lore([
        entry('knight', '@@recursive\nKen mentions amber'),
        entry('amber', 'amber via recursive'),
        entry('dragon', 'plain dragon mentions onyx'),
        entry('onyx', 'onyx must stay dormant'),
        entry('dragon', '@@unrecursive\nmentions jade'),
        entry('jade', 'jade dormant'),
    ]),
})
sanity['S-casc-off'] = (set) => {
    expect(order(set.probe)).toEqual([0, 1, 2, 4])
}

// Regex mode: valid, flagged, invalid-after-a-plain-hit (the query fails with
// invalidRegex even though `dragon` is in the text), mixed lists, plain keys
// against comment-stripped text, and a regex hit on a recursed entry.
SCENARIOS.push({
    name: 'S-regex',
    messages: () => [C('A dragon and a draaagon roar. {{// hidden note}} Plain Text here'), U('The Knight said Hi there')],
    lore: () => lore([
        entry('/dra+gon/i', 'Regex Hit {{// c}} more', RX),
        entry('/dragon/g', 'g flag hit', RX),
        entry('/^a dragon/iy', 'sticky hit', RX),
        entry('dragon, /(/', 'invalid after a plain hit', RX),
        entry('zzz, /kni.ht/i', 'mixed list, regex second', RX),
        entry('hidden note', 'plain key against stripped text', RX),
        entry('plain text', 'plain key hit', RX),
        entry('/Regex Hit/', 'regex on a recursed entry', RX),
        entry('/DRAGON/, fox', 'case mismatch', RX),
    ]),
})
sanity['S-regex'] = (set) => {
    const invalid = queryOf(set.probe, 3, 'key')
    expect(invalid?.result).toBe(false)
    expect(invalid?.invalidRegex).toBe('/(/')
    expect(order(set.probe)).toEqual([0, 1, 2, 4, 6, 7])
    expect(queryOf(set.probe, 7, 'key')?.hits[0].at).toEqual({ entry: 0 })
    expect(hasPrompt(set.none, '/Regex Hit/')?.prompt).toBe('Regex Hit {{// c}} more')
    expect(hasPrompt(set.none, '/dra+gon/i')?.prompt).toBe('\x01{{Char}}:A dragon and a draaagon roar. {{// hidden note}} Plain Text here\x01')
    expect(hasPrompt(set.none, 'plain text')?.prompt).toBe('\x01{{char}}:a dragon and a draaagon roar.  plain text here\x01')
}

// The same text requested case-insensitively and case-sensitively, both orders.
SCENARIOS.push({
    name: 'S-case',
    messages: () => [C('a DRAGON roars at dawn'), U('A Knight rides at noon')],
    lore: () => lore([
        entry('dragon', 'Mixed CASE Token'),
        entry('dragon', 'case entry 1', CS),
        entry('DRAGON', 'case entry 2', CS),
        entry('Knight', 'case entry 3', CS),
        entry('knight', 'case entry 4'),
        entry('knight', 'case entry 5', CS),
        entry('Token', 'case entry 6', CS),
        entry('token', 'case entry 7'),
        entry('token', 'case entry 8', CS),
        entry('CASE Token', 'case entry 9', CS),
    ]),
})
sanity['S-case'] = (set) => {
    expect(order(set.probe)).toEqual([0, 2, 3, 4, 6, 7, 9])
}

SCENARIOS.push({
    name: 'S-sel',
    messages: () => [C('the dragon and the knight'), U('hello world')],
    lore: () => lore([
        entry('dragon', 'sel hit', { selective: true, secondkey: 'knight' }),
        entry('dragon', 'sel miss', { selective: true, secondkey: 'zzz' }),
        entry('dragon', 'second key ignored when not selective', { secondkey: 'zzz' }),
        entry('dragon, zzz', 'list hit', { selective: true, secondkey: 'zzz, hello' }),
        entry('dragon', '@@additional_keys knight\nadditional hit'),
        entry('dragon', '@@additional_keys zzz\nadditional miss'),
        entry('dragon', '@@additional_keys knight,world\nadditional two keys'),
    ]),
})
sanity['S-sel'] = (set) => {
    expect(order(set.probe)).toEqual([0, 2, 3, 4, 6])
}

SCENARIOS.push({
    name: 'S-const',
    messages: () => [C('the dragon roars')],
    lore: () => lore([
        entry('', 'always body', { alwaysActive: true }),
        entry('never', '@@activate\nforced'),
        entry('dragon', '@@dont_activate\noff'),
        entry('dragon', '@@keep_activate_after_match\nkeeps'),
        entry('dragon', '@@dont_activate_after_match\nspent', { id: 'id-dn' }),
        entry('dragon', '@@probability 50\nroll one'),
        entry('dragon', '@@activate_only_after 99\nlate'),
        entry('dragon', '@@probability 50\nroll two'),
        entry('dragon', '@@disable_ui_prompt system_prompt\nui off'),
        entry('dragon', '@@depth 4\n@@role user\n@@priority 7\ndepth entry'),
        entry('dragon', '@@inject_lore target\nappend me', { comment: 'injector' }),
        entry('dragon', 'target body', { comment: 'target' }),
        entry('dragon', '@@ignore_on_max_context\nlow'),
    ]),
})
sanity['S-const'] = (set) => {
    // Entry 5 is blocked by its first roll and passes on the next pass's roll.
    expect(order(set.probe)).toEqual([0, 1, 3, 4, 7, 8, 9, 10, 11, 12, 5])
    expect(set.none.scriptstate).not.toBeNull()
    expect(set.none.disabledUIPrompts).toEqual(['system_prompt'])
}

SCENARIOS.push({
    name: 'S-word',
    settings: { fullWordMatching: true },
    messages: () => [C('the dragon roars, dragonfly flies, café menu'), U('a knight-errant at the castle')],
    lore: () => lore([
        entry('drag', 'partial word, full-word mode'),
        entry('dragon', 'whole word'),
        entry('dragon roars', 'phrase key'),
        entry('drag', '@@match_partial_word\npartial hit'),
        entry('knight', 'hyphen boundary'),
        entry('errant', 'after hyphen'),
        entry('ight', 'inside a word'),
        entry('dragonfly, drag', 'second key irrelevant'),
        entry('e dragon', '@@match_partial_word\nspaces dropped in partial mode'),
        entry('e dragon', 'phrase across a word edge, full-word mode'),
        entry('caf', 'unicode boundary'),
    ]),
})
sanity['S-word'] = (set) => {
    expect(order(set.probe)).toEqual([1, 2, 3, 4, 5, 7, 8])
}

SCENARIOS.push({
    name: 'S-word-ascii',
    settings: { fullWordMatching: true, fullWordAsciiBoundary: true },
    messages: () => [C('café dragon naïve')],
    lore: () => lore([
        entry('caf', 'ascii boundary hit'),
        entry('dragon', 'plain whole word'),
        entry('na', 'ascii boundary hit two'),
        entry('cafe', 'no match'),
    ]),
})
sanity['S-word-ascii'] = (set) => {
    expect(order(set.probe)).toEqual([0, 1, 2])
}

// exclude_keys_all: every key must hit in every scanned item. The window of one
// message makes it hit; the wider window makes it miss because the other
// messages lack the keys.
function exclusionScenario(name: string, fullWord: boolean): Scenario {
    return {
        name,
        settings: { fullWordMatching: fullWord },
        messages: () => [C('the old castle stands'), U('hello there'), C('the knight rides to the castle with dragon')],
        lore: () => lore([
            entry('dragon', '@@scan_depth 1\n@@exclude_keys_all knight,castle\nall-hit suppressed'),
            entry('dragon', '@@scan_depth 1\n@@exclude_keys_all knight,zzz\nall-miss kept'),
            entry('dragon', '@@exclude_keys_all knight,castle\nsplit across items kept'),
            entry('dragon', '@@exclude_keys knight\nexclude hit suppressed'),
            entry('dragon', '@@exclude_keys zzz\nexclude miss kept'),
        ]),
    }
}
SCENARIOS.push(exclusionScenario('S-excl', false), exclusionScenario('S-excl-fw', true))
for (const name of ['S-excl', 'S-excl-fw']) {
    sanity[name] = (set) => {
        // Entry 0 is suppressed in the first pass and passes once recursed texts without the keys join its window.
        expect(order(set.probe)).toEqual([1, 2, 4, 0])
        expect(set.probe.probe?.entries.find((e) => e.index === 0)?.queries[0]).toMatchObject({ kind: 'excludeAll', result: true })
        expect(queryOf(set.probe, 1, 'excludeAll')?.result).toBe(false)
        expect(queryOf(set.probe, 1, 'excludeAll')?.hits.map((x) => x.key)).toEqual(['knight'])
        expect(queryOf(set.probe, 2, 'excludeAll')?.result).toBe(false)
        expect(queryOf(set.probe, 3, 'exclude')?.result).toBe(true)
    }
}

// Hangul keys only: whether a boundary exists after a space or inside a word
// does not depend on dictionary data.
SCENARIOS.push({
    name: 'S-cjk',
    settings: { cjkWordStart: true },
    messages: () => [C('ab 한국어 학교 가나다'), U('lorem 한글 ipsum')],
    lore: () => lore([
        entry('학교', 'word start after a space'),
        entry('교', 'inside a word'),
        entry('한국', 'prefix of the first word'),
        entry('국어', 'inside the first word'),
        entry('lorem', 'latin key'),
        entry('orem ips', 'latin phrase'),
        entry('학교, /zzz/', 'regex mode plain key', RX),
        entry('국어', 'regex mode inside a word', RX),
    ]),
})
sanity['S-cjk'] = (set) => {
    const activated = order(set.probe)
    expect(activated).toContain(0)
    expect(activated).toContain(4)
    expect(activated).not.toContain(3)
}

// Raw and comment-stripped, lower-cased text differ here: `lorem` hits only on
// the stripped text and `학교` only on the raw text (inside a comment), for the
// plain path and for regex-mode entries with plain keys.
SCENARIOS.push({
    name: 'S-cjk-strip',
    settings: { cjkWordStart: true },
    messages: () => [C('Lorem {{// 학교}} 가')],
    lore: () => lore([
        entry('lorem', 'plain: stripped lower-cased text only'),
        entry('학교', 'plain: raw-only text inside a comment'),
        entry('lorem, /zzz/', 'regex mode: stripped lower-cased text only', RX),
        entry('학교, /zzz/', 'regex mode: raw-only text inside a comment', RX),
    ]),
})
sanity['S-cjk-strip'] = (set) => {
    const activated = order(set.probe)
    expect(activated).toContain(0)
    expect(activated).toContain(2)
    expect(activated).not.toContain(1)
    expect(activated).not.toContain(3)
}

SCENARIOS.push({
    name: 'S-depth',
    messages: () => [C('m0 dragon'), U('m1 knight'), C('m2 alpha'), U('m3 beta')],
    lore: () => lore([
        entry('beta', '@@scan_depth 1\nd1 hit quartz'),
        entry('dragon', '@@scan_depth 1\nd1 miss'),
        entry('dragon', '@@scan_depth 99\nbig depth hit'),
        entry('dragon', '@@scan_depth 0\nzero depth, messages unreachable'),
        entry('quartz', '@@scan_depth 0\nzero depth, recursion only'),
        entry('quartz', '@@no_recursive_search\nmessages only, no recursion'),
        entry('knight', '@@no_recursive_search\nmessages only hit'),
        entry('d1 hit', 'phrase in recursed text'),
    ]),
})
sanity['S-depth'] = (set) => {
    expect(order(set.probe)).toEqual([0, 2, 4, 6, 7])
    expect(queryOf(set.probe, 5, 'key')?.result).toBe(false)
}

SCENARIOS.push({
    name: 'S-child',
    messages: () => [C('the knight sleeps'), U('hello')],
    lore: () => lore([
        entry('knight', 'original one', { id: 'L1' }),
        entry('x', 'child body one', { id: 'L1', mode: 'child' }),
        entry('zzz', 'original two', { id: 'L2' }),
        entry('y', 'child body two', { id: 'L2', mode: 'child' }),
        entry('x', 'orphan child', { id: 'L3', mode: 'child' }),
        entry('knight', 'fog mist'),
        entry('mist', 'original late', { id: 'L4' }),
        entry('q', 'child of a late original', { id: 'L4', mode: 'child' }),
    ]),
})
sanity['S-child'] = (set) => {
    expect(order(set.probe)).toEqual([0, 3, 5, 6])
    expect(set.probe.probe?.entries.find((e) => e.index === 1)?.child).toBe('originalActive')
    expect(set.probe.probe?.entries.find((e) => e.index === 3)?.child).toBe('linked')
    expect(set.probe.probe?.entries.find((e) => e.index === 4)?.child).toBe('noOriginal')
}

// A `//` username and a `//` member name make the message prompt's prefix a
// comment of its own, so the logged prompt can only be right when it is stripped
// as one whole string.
SCENARIOS.push({
    name: 'S-cmt',
    username: '//note',
    messages: () => [
        U('The knight wields {{// secret}} a sword {{comment:foo}} END'),
        C('dragon ΟΔΟΣ ΑΣΤΗΡ {{// multi\nline}} x', { name: '//Bob' }),
        C('plain third'),
    ],
    lore: () => lore([
        entry('knight', 'hit on the message of a // username'),
        entry('dragon', 'hit on the message of a // name'),
        entry('secret', 'key only inside a comment'),
        entry('a sword', 'phrase key, spaces dropped'),
        entry('οδος', 'final sigma in a message'),
        entry('{{// x}}', 'key is itself a comment'),
        entry('sword', 'Tale {{// x}} of amber {{comment:zorp}} Sigma ΑΣ'),
        entry('amber', 'amber seen through stripped content'),
        entry('ας', 'final sigma at the data edge of a recursed text'),
        entry('zorp', 'comment text only'),
        entry('foo', 'comment text only in a message'),
    ]),
})
sanity['S-cmt'] = (set) => {
    expect(order(set.probe)).toEqual([0, 1, 3, 4, 6, 7, 8])
    // The whole `{{//note}}` prefix is a comment, so only the stripped text is left.
    expect(hasPrompt(set.none, 'knight')?.prompt).toBe('\x01:the knight wields  a sword  end\x01')
    expect(hasPrompt(set.none, 'dragon')?.prompt).toBe('\x01:dragon οδος αστηρ {{// multi\nline}} x\x01')
}

SCENARIOS.push({
    name: 'S-group',
    group: true,
    messages: () => [C('dragon speaks', { saying: 'm1' }), C('knight speaks', { saying: 'gone' }), U('hello'), C('named speaks', { name: 'Zed', saying: 'm1' })],
    lore: () => lore([
        entry('dragon', 'known member'),
        entry('knight', 'gone member'),
        entry('named', 'explicit name'),
        entry('hello', 'user line'),
    ]),
})
sanity['S-group'] = (set) => {
    expect(order(set.probe)).toEqual([0, 1, 2, 3])
    expect(hasPrompt(set.none, 'dragon')?.prompt).toContain('{{ayla}}')
    expect(hasPrompt(set.none, 'knight')?.prompt).toContain('{{unknown character}}')
    expect(hasPrompt(set.none, 'named')?.prompt).toContain('{{zed}}')
}

SCENARIOS.push({
    name: 'S-view',
    messages: () => [C('alpha only in a hidden message', { disabled: true }), C('beta visible dragon'), U('gamma')],
    lore: () => lore([
        entry('alpha', 'hidden-only key'),
        entry('beta', 'visible key'),
        entry('dragon', 'visible key two'),
        entry('gamma', 'visible key three'),
    ]),
})
sanity['S-view'] = (set) => {
    expect(set.none.actives.map((a) => a.source).sort()).toEqual(['L0', 'L1', 'L2', 'L3'])
    expect(set.view.actives.map((a) => a.source).sort()).toEqual(['L1', 'L2', 'L3'])
    expect(order(set.probe)).toEqual([1, 2, 3])
}

SCENARIOS.push({
    name: 'S-recall',
    recall: true,
    messages: () => [C('dragon here')],
    lore: () => lore([
        entry('dragon', 'found one'),
        entry('zzz', 'missed one'),
        entry('qqq', 'missed two'),
    ]),
})
sanity['S-recall'] = (set) => {
    expect(set.none.recalled).toHaveLength(2)
    expect(set.view.recalled).toHaveLength(2)
    expect(set.probe.recalled).toBeNull()
}

describe('T1 corpus equivalence', () => {
    test.each(SCENARIOS.map((sc) => [sc.name, sc] as const))('guard: %s equals the golden from the pre-change base', async (name, sc) => {
        const set = await runAll(sc)
        for (const variant of ['none', 'subject', 'view', 'probe'] as Variant[]) {
            expect(set[variant].matchLog.length, `${name} ${variant} matchLog is not empty`).toBeGreaterThan(0)
        }
        sanity[name](set)
        checkGolden(`T1/${name}`, packed(set))
    })
})

// ---------------------------------------------------------------------------
// T2: a message and the username change across a `tokenize` await.

const MUTATION_SCENARIO: Scenario = {
    name: 'mutation',
    messages: () => [C('the dragon sleeps'), U('hello there')],
    lore: () => lore([
        // Never matches, so every message is scanned (and memoized) before the first tokenize.
        entry('qqqq', 'never matches; scans every message first'),
        entry('dragon', 'dragon wakes'),
        entry('amber', 'amber found'),
        entry('hello', 'hello matched'),
    ]),
}

async function runMutation(mutate: boolean): Promise<{ none: Snap, probe: Snap }> {
    const out = {} as { none: Snap, probe: Snap }
    for (const variant of ['none', 'probe'] as const) {
        const { char, chat } = buildScene(MUTATION_SCENARIO)
        const last = chat.message[chat.message.length - 1]
        // The first tokenize call is the first activation's; later entries are searched after it.
        h.onTokenize = mutate ? (n) => {
            if (n === 1) {
                last.data = 'hello amber'
                h.db.username = 'Mutant'
            }
        } : null
        out[variant] = await runOne(char, chat, variant, 'User', false)
    }
    h.onTokenize = null
    return out
}

describe('T2 mid-scan mutation', () => {
    test('guard: a message and the username changed at a tokenize await are seen by later entries', async () => {
        const unchanged = await runMutation(false)
        const changed = await runMutation(true)
        // The change flips a later entry, so the two runs must differ.
        expect(order(unchanged.probe)).toEqual([1, 3])
        expect(order(changed.probe)).toEqual([1, 2, 3])
        expect(changed.none.actives.length).toBeGreaterThan(unchanged.none.actives.length)
        expect(changed.none.matchLog.find((m) => m.activated === 'hello')?.prompt).toBe('\x01{{mutant}}:hello amber\x01')
        expect(unchanged.none.matchLog.find((m) => m.activated === 'hello')?.prompt).toBe('\x01{{user}}:hello there\x01')
        checkGolden('T2', { unchanged, changed })
    })
})

// ---------------------------------------------------------------------------
// T3: no state survives between calls.

describe('T3 no cross-call leak', () => {
    test('guard: S-casc, S-case, S-casc in one module instance each equal their golden', async () => {
        const names = ['S-casc', 'S-case', 'S-casc']
        const outs = []
        for (const name of names) {
            const sc = SCENARIOS.find((s) => s.name === name)
            if (!sc) {
                throw new Error('missing scenario ' + name)
            }
            outs.push(packed(await runAll(sc)))
        }
        if (WRITE) {
            writeSection('T3', { sequence: names })
        }
        const golden = readGolden()
        expect(golden['T3']).toEqual({ sequence: names })
        for (let i = 0; i < names.length; i++) {
            expect(JSON.parse(JSON.stringify(outs[i])), `run ${i} (${names[i]})`).toEqual(golden['T1/' + names[i]])
        }
    })
})

// ---------------------------------------------------------------------------
// T4: small lorecalib cascades, hashed.

function calibration(): Record<string, character> {
    let a = 14631 >>> 0
    const rnd = () => {
        a = (a + 0x6D2B79F5) | 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const pick = <T,>(list: T[]): T => list[Math.floor(rnd() * list.length)]
    const hex = (n: number) => Array.from({ length: n }, () => '0123456789abcdef'[Math.floor(rnd() * 16)]).join('')
    const uuid = () => `${hex(8)}-${hex(4)}-4${hex(3)}-8${hex(3)}-${hex(12)}`
    const makeWords = (syllables: string[], n: number): string[] => {
        const out = new Set<string>()
        while (out.size < n) {
            let word = ''
            for (let k = 3 + Math.floor(rnd() * 2); k > 0; k--) {
                word += pick(syllables)
            }
            out.add(word)
        }
        return [...out]
    }
    const A = makeWords(['ka', 'ri', 'to', 'mu', 'se', 'da', 'vo', 'ne', 'qu', 'li'], 3000)
    const B = makeWords(['zor', 'phy', 'xel', 'gwi', 'brun', 'thak', 'yel', 'oom', 'fip', 'kesh'], 3000)
    const text = (vocab: string[], chars: number): string => {
        const parts: string[] = []
        let n = 0
        while (n < chars) {
            const word = pick(vocab)
            parts.push(word)
            n += word.length + 1
        }
        return parts.join(' ')
    }
    const T0 = 1700000000000
    const chatFrom = (count: number, msgChars: number) => Array.from({ length: count }, (_, m) => ({
        role: m % 2 === 0 ? 'char' : 'user',
        data: text(A, msgChars),
        time: T0 + m * 60000,
        chatId: `c-${m}-${Math.floor(rnd() * 1e9)}`,
    }))
    const loreFor = (entries: number, active: number, chat: { data: string }[]) => {
        const recent = chat.slice(-3).map((m) => m.data.split(' ')).flat()
        return Array.from({ length: entries }, (_, e) => ({
            key: e < active ? `${recent[(e * 7) % recent.length]}, ${pick(B)}` : `${pick(B)}, ${pick(B)}`,
            secondkey: '',
            comment: `LB-${e}`,
            content: `LBMARK${e} ` + text(B, 600),
            mode: 'normal',
            insertorder: 100 + (e % 50),
            alwaysActive: false,
            selective: false,
            bookVersion: 2,
        }))
    }
    const chars: Record<string, character> = {}
    const add = (name: string, o: { entries: number, active?: number, recursive?: boolean, scanDepth?: number }) => {
        const message = chatFrom(40, 300)
        const loreSettings: Entry = {}
        if (o.recursive !== undefined) {
            loreSettings.recursiveScanning = o.recursive
        }
        if (o.scanDepth !== undefined) {
            loreSettings.scanDepth = o.scanDepth
        }
        const c: Entry = {
            type: 'character',
            chaId: uuid(),
            name,
            chatPage: 0,
            chats: [{ id: uuid(), localLore: [], message }],
            globalLore: loreFor(o.entries, o.active ?? 0, message),
        }
        if (Object.keys(loreSettings).length) {
            c.loreSettings = loreSettings
        }
        chars[name] = c as unknown as character
    }
    add('E150 A10', { entries: 150, active: 10 })
    add('E150 A10 norec', { entries: 150, active: 10, recursive: false })
    add('E150 A0 d20', { entries: 150, scanDepth: 20 })
    return chars
}

describe('T4 small lorecalib cascade', () => {
    test('guard: E150 A10, E150 A10 norec and E150 A0 d20 hash to their golden digests', async () => {
        const rows: Record<string, unknown> = {}
        for (const name of ['E150 A10', 'E150 A10 norec', 'E150 A0 d20']) {
            const digests: Record<string, string> = {}
            let counts: Record<string, number> = {}
            for (const variant of ['none', 'probe'] as Variant[]) {
                const char = calibration()[name]
                const chat = char.chats[0]
                const snap = await runOne(char, chat, variant, 'Synthetic User', false)
                digests[variant] = sha({ actives: snap.actives, matchLog: snap.matchLog, used: snap.used, probe: snap.probe, log: snap.log })
                counts = {
                    actives: snap.actives.length,
                    matchLog: snap.matchLog.length,
                    recursedHits: snap.matchLog.filter((m) => m.source.startsWith('lorebook ')).length,
                    used: snap.used.length,
                    probeEntries: snap.probe?.entries.length ?? 0,
                    logLength: snap.log.length,
                }
            }
            if (name === 'E150 A10') {
                expect(counts.actives, 'the cascade row activates more than its seeded entries').toBeGreaterThan(10)
                expect(counts.recursedHits, 'the cascade row hits recursed entries').toBeGreaterThan(0)
            }
            if (name !== 'E150 A0 d20') {
                expect(counts.matchLog, `${name} has hits`).toBeGreaterThan(0)
            }
            rows[name] = { digests, counts }
        }
        checkGolden('T4', rows)
    }, 120000)
})

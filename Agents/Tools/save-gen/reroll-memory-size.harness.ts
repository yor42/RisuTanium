/**
 * What the memory copies of kept rerolls cost, and what storing each summary once costs (#2961). Diagnostic apparatus,
 * not a regression test.
 *
 * Each departure parks a copy of the chat's memory and script fields on the departed record (`mem`). A synthetic chat is
 * grown turn by turn with the app's own `detachTail` for every reroll, so a copy holds the memory as it was at that turn.
 * Every generation, a reroll included, also writes the summaries it picked into the memory (`metrics`), as HypaV3 does.
 * The chat goes through the real store2 encoder, `.rtb` writer and `.bin` encoder in two forms:
 *   copies  as the app writes it: each shared summary list in the shared-memory form
 *   none    no `mem` at all: the floor no format can go below
 * `Agents/stages/2961/measure.json` holds the rows recorded before that form had a writer; `none` must still equal its
 * row, which proves the chats are the same, and the size limits are judged against its `copies` and `none` rows. The
 * HypaV2 rows have no recorded figures, so their baseline is today's form (`{ v: 1 }` units) of the same chat.
 *
 * Run (repository root):
 *   node node_modules/vitest/vitest.mjs run --config Agents/Tools/vitest.harness.config.ts Agents/Tools/save-gen/reroll-memory-size.harness.ts
 * REROLL_MEM_PART picks one independent part (`size:0` to `size:3`, `hypav2:0` to `hypav2:3`, `time:encode`, `time:ids`,
 * `time:item`, `time:memo`, `time:slot`, `time:putback`, `time:recorded`); without it every `size` and `hypav2` part runs. REROLL_MEM_OUT
 * names a file that receives the numbers as JSON. The `time` parts also run on a build that reads the shared form but does
 * not write it, where the converted rows are absent. All content is seeded synthetic text.
 */
import * as fs from 'node:fs'
import { deflateSync } from 'fflate'
import { describe, expect, test, vi } from 'vitest'

// msgpackr decides once, when it is evaluated, whether to use Node's Buffer, and its Buffer path fails on this Node version.
// The app runs it without one, so it is loaded here without one.
await vi.hoisted(async () => {
    const holder = globalThis as { Buffer?: typeof Buffer }
    const kept = holder.Buffer
    delete holder.Buffer
    try {
        await import('msgpackr/index-no-eval')
    } finally {
        holder.Buffer = kept
    }
})

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/globalApi.svelte', () => ({ forageStorage: {} }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no store in this harness') } }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => ({}), presetTemplate: { name: 'test' }, appVer: '0.0.0-test' }))
vi.mock('src/ts/alert', () => ({ alertClear: vi.fn(), alertWait: vi.fn(), alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable(null), DBState: { db: {} } }
})
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: true, isIOS: () => false }))

import type { Chat, ChatAlt, Database, Message, character } from 'src/ts/storage/database.svelte'
import { BRANCH_FIELD_KEYS, detachTail, siblingsAt, switchTo } from 'src/ts/process/chatTree'
import { expandBranchChats } from 'src/ts/drive/exportBranches'
import { withoutForkOnlyChatData } from 'src/ts/drive/exportAlternatives'
import { writeRtb } from 'src/ts/drive/rtb/rtbWriter'
import { encodeRisuSaveStreamed } from 'src/ts/storage/risuSave'
import {
    acknowledgedBytesOf, assembleDatabase, poolOf, previousEntryOf, previousFrom, sealChunks, unitsToWrite,
    type EncodedTree, type PreviousEncoding,
} from 'src/ts/storage/store2/codec'
import { ChunkMemo } from 'src/ts/storage/store2/codec/chunkMemo'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { createKeyMint } from 'src/ts/storage/store2/commit'
import { encodeUnit, isPoolItem, UNIT_TYPE, type ChatAltBody } from 'src/ts/storage/store2/format'
import { createListDerivation } from 'src/ts/storage/store2/lists/derive'
import { previousOfTree } from 'src/ts/storage/store2/previousOfTree'
import { createSaveEncoder, type SaveEncoder } from 'src/ts/storage/store2/saveEncoder'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import { createClock, seedTree, testEnv } from 'src/ts/storage/tests/store2SaveKit'
import { installAlt, plainUnit } from 'src/ts/storage/tests/store2/sharedAltFixture'
import { bodyOf, bytesOf, dbWithCharacters, encodeWith, mulberry32, prosePool, seededEnv, sparseCharacter, uuidLike, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'

interface Tier { name: string, messages: number, rerolls: number, user: number, reply: number, summary: number, vars: number, burst: number }
type MemoryShape = 'hypaV3' | 'hypaV2'

/** Default HypaV3 settings: one summary per 6 messages. The first is made once the chat has outgrown the context (here 40 messages). */
const PER_SUMMARY = 6
const RAW_TAIL = 40
/** The share of the bytes above the floor that the shared form must remove, per tier. Never lower one. */
const LIMITS: readonly number[] = [0.75, 0.9, 0.9, 0.9]
/** The recorded rows of the same chats, written before the shared form had a writer. */
const RECORDED = JSON.parse(fs.readFileSync('Agents/stages/2961/measure.json', 'utf8')) as Obj[]
const TIERS: readonly Tier[] = [
    { name: 'small', messages: 200, rerolls: 20, user: 200, reply: 1200, summary: 700, vars: 10, burst: 1 },
    { name: 'heavy', messages: 1000, rerolls: 150, user: 250, reply: 1800, summary: 900, vars: 50, burst: 1 },
    { name: 'heavy, rerolls in bursts of 5', messages: 1000, rerolls: 150, user: 250, reply: 1800, summary: 900, vars: 50, burst: 5 },
    { name: 'extreme', messages: 2000, rerolls: 400, user: 300, reply: 2500, summary: 1200, vars: 200, burst: 1 },
]

/** Prose-like text: a skewed draw from 6000 made-up words, so deflate finds no more than it does in real text. */
function writerOf(rng: () => number): (bytes: number) => string {
    const syllables = ['ka', 'ren', 'to', 'mil', 'sha', 'vor', 'el', 'ni', 'dus', 'pra', 'gen', 'ou', 'lith', 'bex', 'yar', 'um', 'cho', 'fen', 'ri', 'sta']
    const words = Array.from({ length: 6000 }, () => Array.from({ length: 1 + Math.floor(rng() * 3) }, () => syllables[Math.floor(rng() * syllables.length)]).join(''))
    return (bytes) => {
        const parts: string[] = []
        for (let length = 0; length < bytes;) {
            const word = words[Math.floor(rng() ** 2.5 * words.length)]
            parts.push(word)
            length += word.length + 1
        }
        return parts.join(' ').slice(0, bytes)
    }
}

interface Built { chat: Chat, rng: () => number, text: (bytes: number) => string, shape: MemoryShape }

function message(built: Built, role: 'user' | 'char', bytes: number): Message {
    const size = Math.round(bytes * (0.5 + built.rng()))
    return { role, data: built.text(size), time: 1_700_000_000_000 + built.chat.message.length * 60_000, chatId: uuidLike(built.rng) } as Message
}

/** What a send does to the memory before the reply: a summary when one is due, then the picks of this turn. */
function remember(built: Built, tier: Tier): void {
    const { chat, rng } = built
    if (built.shape === 'hypaV2') {
        rememberV2(built, tier)
        return
    }
    const data = chat.hypaV3Data ??= { summaries: [], categories: [{ id: '', name: 'Unclassified' }] }
    while ((data.summaries.length + 1) * PER_SUMMARY + RAW_TAIL <= chat.message.length) {
        const from = data.summaries.length * PER_SUMMARY
        data.summaries.push({
            text: built.text(Math.round(tier.summary * (0.7 + 0.6 * rng()))),
            chatMemos: chat.message.slice(from, from + PER_SUMMARY).map((m) => m.chatId ?? ''),
            isImportant: false,
            createdAt: 1_700_000_000_000 + chat.message.length * 60_000,
        })
    }
    // The recent and similar picks follow from the chat, so a reroll repeats them; the random ones are drawn again.
    const count = data.summaries.length
    const picks = (n: number, from: () => number) => Array.from({ length: Math.min(n, count) }, () => Math.floor(from() * count))
    data.metrics = {
        lastImportantSummaries: [],
        lastRecentSummaries: Array.from({ length: Math.min(6, count) }, (_, i) => count - 1 - i),
        lastSimilarSummaries: picks(6, mulberry32(chat.message.length)),
        lastRandomSummaries: picks(3, rng),
    }
}

/** HypaV2: a main chunk per summary and its text again as three paragraph chunks. */
function rememberV2(built: Built, tier: Tier): void {
    const { chat, rng } = built
    const data = chat.hypaV2Data ??= { chunks: [], mainChunks: [], lastMainChunkID: 0 }
    while ((data.mainChunks.length + 1) * PER_SUMMARY + RAW_TAIL <= chat.message.length) {
        const id = data.mainChunks.length
        const summary = built.text(Math.round(tier.summary * (0.7 + 0.6 * rng())))
        const chatMemos = chat.message.slice(id * PER_SUMMARY, id * PER_SUMMARY + PER_SUMMARY).map((m) => m.chatId ?? '')
        data.mainChunks.push({ id, text: summary, chatMemos, lastChatMemo: chatMemos.at(-1) ?? '' } as never)
        const part = Math.ceil(summary.length / 3)
        for (let n = 0; n < 3; n++) {
            data.chunks.push({ mainChunkID: id, text: summary.slice(n * part, (n + 1) * part) } as never)
        }
        data.lastMainChunkID = id
    }
}

function reply(built: Built, tier: Tier): void {
    const { chat, rng } = built
    chat.message.push(message(built, 'char', tier.reply))
    const state = chat.scriptstate ??= {}
    for (let i = 0; i < 3; i++) {
        state[`$variable_${Math.floor(rng() * tier.vars)}`] = built.text(20)
    }
}

function build(tier: Tier, shape: MemoryShape = 'hypaV3', seed = 2961): Built {
    const rng = mulberry32(seed)
    const chat = { message: [], note: '', name: 'Chat 1', localLore: [], id: uuidLike(rng), scriptstate: {} } as unknown as Chat
    const built: Built = { chat, rng, text: writerOf(rng), shape }
    for (let i = 0; i < tier.vars; i++) {
        chat.scriptstate![`$variable_${i}`] = built.text(20)
    }
    const replies = tier.messages / 2
    const wanted = Array.from({ length: replies }, () => 0)
    for (let n = 0; n < tier.rerolls; n += tier.burst) {
        wanted[Math.floor(rng() * replies)] += tier.burst
    }
    for (let turn = 0; turn < replies; turn++) {
        chat.message.push(message(built, 'user', tier.user))
        remember(built, tier)
        reply(built, tier)
        for (let n = 0; n < wanted[turn]; n++) {
            detachTail(chat, chat.message.length - 1)
            remember(built, tier)
            reply(built, tier)
        }
    }
    return built
}

/** A chat the tree operations can change without touching `chat`; texts stay shared. */
function fork(chat: Chat): Chat {
    return { ...chat, message: [...chat.message], alt: (chat.alt ?? []).map((record) => ({ ...record })) }
}

type Form = 'copies' | 'none'
const FORMS: readonly Form[] = ['copies', 'none']

function inForm(chat: Chat, form: Form): Chat {
    if (form === 'copies' || chat.alt === undefined) {
        return chat
    }
    return {
        ...chat,
        alt: chat.alt.map((record): ChatAlt => {
            const { mem: _mem, ...bare } = record
            return bare
        }),
    }
}

function databaseOf(...chats: Chat[]) {
    const rng = mulberry32(5)
    return dbWithCharacters([sparseCharacter(rng, prosePool(rng, 5, 10, 40), 'holder', 'Holder', chats as unknown as Obj[], [])])
}

const total = (sizes: number[]) => sizes.reduce((sum, size) => sum + size, 0)

async function rtbBytes(tree: EncodedTree): Promise<number> {
    let length = 0
    const root = tree.units.find((unit) => unit.type === UNIT_TYPE.manifest)
    if (root === undefined) {
        throw new Error('no manifest unit')
    }
    async function* units() {
        for (const unit of tree.units) {
            yield { tail: unit.ref[0], frame: bytesOf(unit) }
        }
    }
    const result = await writeRtb({
        sink: { write: async (piece: Uint8Array) => { length += piece.length } },
        writer: { app: 'harness', version: '0', build: '0' },
        source: { device: { label: 'harness', platform: 'node' }, committedAt: 0, unsavedExcluded: false },
        store2: { units: units(), root: [root.ref[0], root.ref[1], root.ref[2]], req: tree.manifest.req, refs: [] },
    })
    expect(result.length).toBe(length)
    return length
}

function binBytes(chat: Chat): number {
    const database = databaseOf(chat) as unknown as { characters: { chats: Chat[] }[] }
    let n = 0
    const characters = database.characters.map((slot) => withoutForkOnlyChatData(expandBranchChats(slot, () => true, () => `new-${n++}`).character))
    expect(characters[0].chats[0]).not.toHaveProperty('alt')
    return encodeRisuSaveStreamed({ ...database, characters }).length
}

/** The actions after which a save runs, each applied to the chat as the tier built it. */
const ACTIONS: Record<string, (built: Built, tier: Tier) => void> = {
    'one reply added': (built, tier) => {
        built.chat.message.push(message(built, 'user', tier.user))
        remember(built, tier)
        reply(built, tier)
    },
    'last reply rerolled': (built, tier) => {
        detachTail(built.chat, built.chat.message.length - 1)
        remember(built, tier)
        reply(built, tier)
    },
    'older kept answer shown': ({ chat }) => {
        // The first reply past a tenth of the chat that has a kept answer, as the arrows on that row do it.
        for (let i = Math.floor(chat.message.length / 10); i < chat.message.length; i++) {
            const other = siblingsAt(chat, i).find((m) => m.chatId !== chat.message[i].chatId)
            if (other?.chatId) {
                expect(switchTo(chat, i, other.chatId)).toBe(true)
                return
            }
        }
        throw new Error('no kept answer found')
    },
    'live summary edited': ({ chat }) => {
        editLive(chat, (item, text) => ({ ...item, text: `${text.slice(0, -6)} edit.` }))
    },
    'live summary replaced': ({ chat, text }, tier) => {
        editLive(chat, (item) => ({ ...item, text: text(tier.summary) }))
    },
    'kept reroll removed from the middle': ({ chat }) => {
        const alt = chat.alt ?? []
        const parents = new Set(alt.map((record) => record.p))
        for (let k = Math.floor(alt.length / 2); k < alt.length; k++) {
            if (!parents.has(alt[k].m.chatId ?? null)) {
                chat.alt = alt.filter((_record, at) => at !== k)
                return
            }
        }
        throw new Error('no kept reroll without a child')
    },
}

/** Replaces one summary of the live memory, halfway down its list, with a new object. */
function editLive(chat: Chat, change: (item: Obj, text: string) => Obj): void {
    const list = (chat.hypaV3Data ? chat.hypaV3Data.summaries : chat.hypaV2Data?.mainChunks) as unknown as Obj[]
    const at = Math.floor(list.length / 2)
    list[at] = change(list[at], list[at].text as string)
}

/** A copy of `chat` an action can change, with its own lists of the live memory. */
function working(chat: Chat): Chat {
    const { hypaV3Data: v3, hypaV2Data: v2 } = chat
    return {
        ...fork(chat), scriptstate: { ...chat.scriptstate },
        hypaV3Data: v3 && { ...v3, summaries: [...v3.summaries] },
        hypaV2Data: v2 && { ...v2, chunks: [...v2.chunks], mainChunks: [...v2.mainChunks] },
    }
}

/** The bytes of the alternatives of `chat` as today's form writes them. */
function todayAltBytes(chat: Chat): { bytes: number, units: number } {
    const groups = sealChunks((chat.alt ?? []) as unknown as Obj[] as never)
    return { bytes: total(groups.map((recs) => encodeUnit(UNIT_TYPE.chatAlt, { v: 1, recs } as never).length)), units: groups.length }
}

function writtenOf(next: EncodedTree) {
    const units = unitsToWrite(next)
    const alt = units.filter((unit) => unit.type === UNIT_TYPE.chatAlt)
    return { bytes: total(units.map((unit) => unit.bytes.length)), units: units.length, altBytes: total(alt.map((unit) => unit.bytes.length)), altUnits: alt.length }
}

interface Today { db: Database, previous: PreviousEncoding }

/** A store whose kept rerolls are in today's form, as an earlier release leaves it, opened. */
async function bootToday(chat: Chat): Promise<Today> {
    const memory = createMemoryBackend()
    const bare = { ...chat, alt: chat.alt?.map((record) => ({ m: record.m, p: record.p, a: record.a })) }
    const seeded = await seedTree(memory, JSON.parse(JSON.stringify(databaseOf(bare as Chat))) as Database, testEnv(createClock(), 4242), createListDerivation())
    const records = JSON.parse(JSON.stringify(chat.alt ?? [])) as Obj[]
    installAlt(memory, seeded.manifestKey, chat.id as string, sealChunks(records as never).map(plainUnit))
    const read = await readTreeBytes(memory, seeded.manifestKey)
    if (read.status !== 'ok' || read.flagged.length > 0) {
        throw new Error('the store of today did not read clean')
    }
    return { db: assembleDatabase(read.tree.manifest, read.tree.source), previous: previousOfTree(read.tree) }
}

const chatIn = (db: Database, at = 0) => (db.characters[0] as unknown as { chats: Chat[] }).chats[at]

/** One save of a store in today's form after `act`, which converts it where the build writes the shared form. */
async function converting(chat: Chat, tier: Tier, shape: MemoryShape, act: (built: Built, tier: Tier) => void) {
    const today = await bootToday(chat)
    const unchanged = writtenOf(encodeWith(today.db, { previous: today.previous, env: seededEnv(2), seq: 2, lists: createListDerivation() }))
    const rng = mulberry32(77)
    act({ chat: chatIn(today.db), rng, text: writerOf(rng), shape }, tier)
    const next = encodeWith(today.db, { previous: today.previous, env: seededEnv(3), seq: 3, lists: createListDerivation() })
    return { unchangedSave: unchanged, ...writtenOf(next), token: next.manifest.req.includes('chat-alt-shared') }
}

const PART = process.env.REROLL_MEM_PART
const report: Obj = {}

function keep(name: string, value: unknown): void {
    report[name] = value
    console.log(name, JSON.stringify(value))
    if (process.env.REROLL_MEM_OUT) {
        fs.writeFileSync(process.env.REROLL_MEM_OUT, JSON.stringify(report, null, 1))
    }
}

const runs = (part: string) => PART === part || (PART === undefined && !part.startsWith('time:'))

async function measure(tier: Tier, at: number, shape: MemoryShape): Promise<void> {
    const built = build(tier, shape)
    const { chat } = built
    const alt = chat.alt ?? []
    expect(chat.message).toHaveLength(tier.messages)
    expect(alt).toHaveLength(tier.rerolls)
    expect(alt.every((record) => record.mem !== undefined)).toBe(true)
    const json = (value: unknown) => Buffer.byteLength(JSON.stringify(value) ?? '')
    const sample = Buffer.from(chat.message.slice(0, 200).map((m) => m.data).join('\n'))
    const memory = shape === 'hypaV3' ? chat.hypaV3Data : chat.hypaV2Data
    const row: Obj = {
        tier,
        summaries: chat.hypaV3Data?.summaries.length ?? chat.hypaV2Data?.mainChunks.length,
        liveMemory: json(memory),
        liveScriptState: json(chat.scriptstate),
        messages: json(chat.message),
        copyBytes: total(alt.map((record) => json(record.mem))),
        copyFields: Object.fromEntries(BRANCH_FIELD_KEYS.map((key) => [key, total(alt.map((record) => json(record.mem?.[key] ?? null)))])),
        textRatio: deflateSync(sample).length / sample.length,
    }
    for (const form of FORMS) {
        const base = inForm(chat, form)
        const tree = encodeWith(databaseOf(base))
        const altUnits = tree.units.filter((unit) => unit.type === UNIT_TYPE.chatAlt)
        const out: Obj = {
            disk: total(tree.units.map((unit) => unit.ref[1])),
            altUnits: altUnits.length,
            altDisk: total(altUnits.map((unit) => unit.ref[1])),
            rtb: await rtbBytes(tree),
            bin: binBytes(base),
            shared: tree.manifest.req.includes('chat-alt-shared'),
        }
        const previous = previousFrom(tree)
        const written: Obj = {}
        for (const [name, act] of Object.entries(ACTIONS)) {
            // The random source is the action's own, so every form sees the same new texts.
            const rng = mulberry32(77)
            const after: Built = { chat: working(chat), rng, text: writerOf(rng), shape }
            act(after, tier)
            written[name] = writtenOf(encodeWith(databaseOf(inForm(after.chat, form)), { previous, env: seededEnv(2), seq: 2 }))
        }
        out.written = written
        row[form] = out
    }
    row.firstConversion = await converting(chat, tier, shape, ACTIONS['last reply rerolled'])

    const copies = row.copies as Obj
    const none = row.none as Obj
    const today = todayAltBytes(chat)
    const todayDisk = (copies.disk as number) - (copies.altDisk as number) + today.bytes
    row.today = { altDisk: today.bytes, altUnits: today.units, disk: todayDisk }
    let before = todayDisk
    let floor = none.disk as number
    if (shape === 'hypaV3') {
        const recorded = RECORDED[at] as Obj
        const was = recorded.none as Obj
        for (const key of ['disk', 'altUnits', 'altDisk', 'bin']) {
            expect(none[key], `none.${key}`).toBe(was[key])
        }
        // The `.rtb` holds its creation time and a random snapshot id, so its compressed length moves by a few bytes per run.
        expect(Math.abs((none.rtb as number) - (was.rtb as number)), 'none.rtb').toBeLessThanOrEqual(32)
        for (const [name, values] of Object.entries(was.written as Record<string, Obj>)) {
            for (const key of ['bytes', 'units', 'altBytes']) {
                expect((none.written as Record<string, Obj>)[name][key], `none ${name} ${key}`).toBe(values[key])
            }
        }
        const old = recorded.copies as Obj
        // Today's form computed here is the recorded one, so the HypaV2 baselines are computed the same way.
        expect(today.bytes).toBe(old.altDisk)
        before = old.disk as number
        floor = was.disk as number
    }
    row.extraRemoved = (before - (copies.disk as number)) / (before - floor)
    row.limit = LIMITS[at]
    keep(`${shape === 'hypaV3' ? 'size' : 'hypav2'}:${at}`, row)
    expect(row.extraRemoved as number).toBeGreaterThanOrEqual(LIMITS[at])
    expect(copies.shared).toBe(true)
}

TIERS.forEach((tier, at) => {
    test.runIf(runs(`size:${at}`))(`size: ${tier.name}`, { timeout: 600_000 }, () => measure(tier, at, 'hypaV3'))
    test.runIf(runs(`hypav2:${at}`))(`HypaV2: ${tier.name}`, { timeout: 600_000 }, () => measure(tier, at, 'hypaV2'))
})

// ---- times ----

const HEAVY = TIERS[1]
const EXTREME = TIERS[3]
/** A character whose converted form is just under 1 MiB stored: many rerolls of short replies over a long memory. */
const UNDER_ONE_MIB: Tier = { name: 'just under 1 MiB converted', messages: 300, rerolls: 420, user: 100, reply: 200, summary: 1200, vars: 10, burst: 1 }
const NOW = 1_700_000_000_000

/** `samples` timed runs after one untimed one, in milliseconds. */
function timed(samples: number, run: () => void): number[] {
    run()
    return Array.from({ length: samples }, () => {
        const started = performance.now()
        run()
        return performance.now() - started
    })
}

/** Each record holds its own strings and objects, as after a load. */
const loaded = (db: Database) => JSON.parse(JSON.stringify(db)) as Database

/** The store this build writes for `chats`, as the page holds it: its own tree and the encoding it is judged against. */
function written(...chats: Chat[]) {
    const lists = createListDerivation()
    const tree = encodeWith(databaseOf(...chats), { lists })
    return { db: loaded(databaseOf(...chats)), previous: previousFrom(tree), lists, tree, shared: tree.manifest.req.includes('chat-alt-shared') }
}

const altBodies = (tree: EncodedTree) => tree.units.filter((unit) => unit.type === UNIT_TYPE.chatAlt).map((unit) => bodyOf(unit) as unknown as ChatAltBody)

function textUnits(value: unknown): number {
    if (typeof value === 'string') {
        return value.length
    }
    return typeof value === 'object' && value !== null ? Object.values(value).reduce((sum: number, child) => sum + textUnits(child), 0) : 0
}

describe('times', () => {
    test.runIf(runs('time:encode'))('encode after one reply', { timeout: 600_000 }, async () => {
        const out: Obj = {}
        for (const tier of [HEAVY, EXTREME]) {
            const { chat } = build(tier)
            const rng = mulberry32(77)
            const answer = (db: Database) => ACTIONS['one reply added']({ chat: chatIn(db), rng, text: writerOf(rng), shape: 'hypaV3' }, tier)
            const today = await bootToday(chat)
            answer(today.db)
            let tree: EncodedTree | undefined
            const unconverted = timed(5, () => { tree = encodeWith(today.db, { previous: today.previous, env: seededEnv(2), seq: 2, lists: createListDerivation() }) })
            expect(tree?.manifest.req.includes('chat-alt-shared')).toBe(false)
            const row: Obj = { unconverted }
            const made = written(chat)
            if (made.shared) {
                answer(made.db)
                let next: EncodedTree | undefined
                row.converted = timed(5, () => { next = encodeWith(made.db, { previous: made.previous, env: seededEnv(2), seq: 2, lists: made.lists }) })
                expect(writtenOf(next!).altUnits).toBe(0)
            }
            out[tier.name] = row
            keep('time:encode', out)
        }
    })

    // `measure.json`'s own timing method: the chat as the tier built it, against the encoding this build made of it.
    test.runIf(runs('time:recorded'))('encode after one reply, as measure.json timed it', { timeout: 600_000 }, () => {
        const out: Obj = {}
        for (const tier of [HEAVY, EXTREME]) {
            const { chat } = build(tier)
            const previous = previousFrom(encodeWith(databaseOf(chat)))
            const rng = mulberry32(77)
            const after: Built = { chat: working(chat), rng, text: writerOf(rng), shape: 'hypaV3' }
            ACTIONS['one reply added'](after, tier)
            const database = databaseOf(after.chat)
            out[tier.name] = timed(5, () => { encodeWith(database, { previous, env: seededEnv(2), seq: 2 }) })
            keep('time:recorded', out)
        }
    })

    test.runIf(runs('time:ids'))('ids of the pool', { timeout: 600_000 }, () => {
        const out: Obj = {}
        for (const tier of TIERS) {
            const made = written(build(tier).chat)
            if (!made.shared) {
                continue
            }
            const bodies = altBodies(made.tree)
            let size = 0
            const ms = timed(7, () => { size = poolOf(bodies).size })
            out[tier.name] = { items: size, ms }
        }
        keep('time:ids', out)
    })

    test.runIf(runs('time:item'))('the item rule over every occurrence the writer checks', { timeout: 600_000 }, () => {
        const out: Obj = {}
        for (const tier of TIERS) {
            const lists = (build(tier).chat.alt ?? []).map((record) => record.mem?.hypaV3Data?.summaries ?? [])
            let checked = 0
            const ms = timed(7, () => {
                checked = 0
                for (const list of lists) {
                    expect.soft(list.every((item) => isPoolItem(item))).toBe(true)
                    checked += list.length
                }
            })
            out[tier.name] = { occurrences: checked, ms }
        }
        keep('time:item', out)
    })

    test.runIf(runs('time:memo'))('chunk memo hits for messages', { timeout: 600_000 }, async () => {
        const out: Obj = {}
        for (const tier of [HEAVY, EXTREME]) {
            const { chat } = build(tier)
            const forms: [string, { db: Database, previous: PreviousEncoding }][] = [['unconverted', await bootToday(chat)]]
            const made = written(chat)
            if (made.shared) {
                forms.push(['converted', made])
            }
            const row: Obj = {}
            for (const [name, world] of forms) {
                const rng = mulberry32(77)
                const encoder = createSaveEncoder({ previous: world.previous, lists: createListDerivation(), env: seededEnv(77), now: () => NOW })
                const chaId = String((world.db.characters[0] as character).chaId)
                const counts = { lookups: 0, hits: 0, altLookups: 0 }
                const original = ChunkMemo.prototype.digestOf
                const spy = vi.spyOn(ChunkMemo.prototype, 'digestOf').mockImplementation(function (this: ChunkMemo, identity, type, payload) {
                    const found = original.call(this, identity, type, payload)
                    if (identity.includes(':chunk:')) {
                        counts.lookups++
                        counts.hits += found === undefined ? 0 : 1
                    } else if (identity.includes(':alt:')) {
                        counts.altLookups++
                    }
                    return found
                })
                const passes: Obj[] = []
                for (let seq = 2; seq < 5; seq++) {
                    ACTIONS['one reply added']({ chat: chatIn(world.db), rng, text: writerOf(rng), shape: 'hypaV3' }, tier)
                    Object.assign(counts, { lookups: 0, hits: 0, altLookups: 0 })
                    const plan = await encoder.plan(world.db, { marked: new Set([chaId]), modules: false, whole: false })
                    const { mint } = createKeyMint(seededEnv(900 + seq), null)
                    await plan.commitRequest().build({ mint, seq, now: NOW })
                    plan.acknowledge()
                    passes.push({ ...counts, ...encoder.chunkMemoStats() })
                }
                spy.mockRestore()
                row[name] = passes
            }
            out[tier.name] = row
            keep('time:memo', out)
        }
    })

    /** Runs one verdict through `run` and returns its stretches: the times between the places where it hands control back. */
    async function stretchesOf<T>(run: (pause: () => Promise<void>) => Promise<T>): Promise<{ result: T, stretches: number[] }> {
        const stretches: number[] = []
        let since = performance.now()
        const result = await run(async () => {
            stretches.push(performance.now() - since)
            await new Promise<void>((resolve) => setTimeout(resolve, 0))
            since = performance.now()
        })
        stretches.push(performance.now() - since)
        return { result, stretches }
    }

    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

    function encoderFor(world: { previous: PreviousEncoding, lists: ReturnType<typeof createListDerivation> }): SaveEncoder {
        return createSaveEncoder({ previous: world.previous, lists: world.lists, env: seededEnv(5), now: () => NOW })
    }

    /** Whole verdicts with nothing remembered, then the slots of full sweeps of a character refused a shadow. */
    async function idleCheck(world: ReturnType<typeof written>, sweeps: number): Promise<Obj> {
        const slot = world.db.characters[0] as character
        const stored = acknowledgedBytesOf(world.previous, previousEntryOf(world.previous, world.previous.entities.get(`${String(slot.chaId)}#0`)!)!)
        const whole: number[] = []
        const yielding: { total: number, longest: number }[] = []
        let admitted = 0
        for (let n = 0; n <= 5; n++) {
            const encoder = encoderFor(world)
            const started = performance.now()
            expect(encoder.verdictOf(slot)).toBe('clean')
            if (n > 0) {
                whole.push(performance.now() - started)
            }
            admitted = encoder.shadowStats().charged
            const staged = await stretchesOf((pause) => encoderFor(world).verdictOfYielding(slot, pause))
            expect(staged.result).toBe('clean')
            if (n > 0) {
                yielding.push({ total: sum(staged.stretches), longest: Math.max(...staged.stretches) })
            }
        }
        const encoder = encoderFor(world)
        expect(await encoder.verdictOfYielding(slot, async () => {})).toBe('clean')
        const status = encoder.sliceStatus?.(String(slot.chaId), 0, 0)
        const slots: { longestSlot: number, longestStretch: number, slots: number, total: number }[] = []
        if (status === 'slice') {
            let at = 100
            for (let sweep = 0; sweep <= sweeps; sweep++) {
                const times: number[] = []
                let longest = 0
                for (let done = false; !done; at += 100) {
                    const one = await stretchesOf((pause) => encoder.sliceVerdictOf!(slot, pause, { at, windowMs: 0 }))
                    expect(one.result.verdict).toBe('clean')
                    times.push(sum(one.stretches))
                    longest = Math.max(longest, ...one.stretches)
                    done = one.result.cleanSince !== null
                }
                if (sweep > 0) {
                    slots.push({ longestSlot: Math.max(...times), longestStretch: longest, slots: times.length, total: sum(times) })
                }
            }
        }
        return { shared: world.shared, stored, textUnits: textUnits(slot), shadowCharged: admitted, sliceStatus: status, whole, yielding, slots }
    }

    test.runIf(runs('time:slot'))('the idle check of large characters', { timeout: 600_000 }, async () => {
        const several = [2961, 2962, 2963, 2964].map((seed) => {
            const { chat } = build(HEAVY, 'hypaV3', seed)
            chat.id = `chat-${seed}`
            return chat
        })
        const out: Obj = {}
        out['four heavy chats'] = await idleCheck(written(...several), 5)
        keep('time:slot', out)
        out['one extreme chat'] = await idleCheck(written(build(EXTREME).chat), 5)
        keep('time:slot', out)
    })

    test.runIf(runs('time:putback'))('one put-back check of a character just under 1 MiB converted', { timeout: 600_000 }, async () => {
        const out: Obj = {}
        out[UNDER_ONE_MIB.name] = await idleCheck(written(build(UNDER_ONE_MIB).chat), 5)
        keep('time:putback', out)
    })
})

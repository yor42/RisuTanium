/**
 * What the memory copies of kept rerolls cost (#2961). Diagnostic apparatus, not a regression test.
 *
 * Each departure parks a copy of the chat's memory and script fields on the departed record (`mem`). A synthetic chat is
 * grown turn by turn with the app's own `detachTail` for every reroll, so a copy holds the memory as it was at that turn.
 * Every generation, a reroll included, also writes the summaries it picked into the memory (`metrics`), as HypaV3 does.
 * The chat then goes through the real store2 encoder, `.rtb` writer and `.bin` encoder in five forms:
 *   copies  as the app writes it today
 *   once    every field value equal to an earlier copy's (or to the live one) is replaced by a short reference
 *   list    as `once`, and the summary list inside the memory counts as a field of its own, apart from `metrics`
 *   shared  as `once`, and inside the memory each summary equal to one already seen is replaced by its number
 *   none    no `mem` at all: the floor no format can go below
 * All but `copies` are size models only; the app cannot read them back as the same chat.
 *
 * Run (repository root):
 *   node node_modules/vitest/vitest.mjs run --config Agents/Tools/vitest.harness.config.ts Agents/Tools/save-gen/reroll-memory-size.harness.ts
 * REROLL_MEM_OUT names a file that receives the numbers as JSON. All content is seeded synthetic text.
 */
import * as fs from 'node:fs'
import { deflateSync } from 'fflate'
import { expect, test, vi } from 'vitest'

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

import type { Chat, ChatAlt, ChatAltMemory, Message } from 'src/ts/storage/database.svelte'
import { BRANCH_FIELD_KEYS, detachTail, siblingsAt, switchTo } from 'src/ts/process/chatTree'
import { expandBranchChats } from 'src/ts/drive/exportBranches'
import { withoutForkOnlyChatData } from 'src/ts/drive/exportAlternatives'
import { writeRtb } from 'src/ts/drive/rtb/rtbWriter'
import { encodeRisuSaveStreamed } from 'src/ts/storage/risuSave'
import { previousFrom, unitsToWrite, type EncodedTree } from 'src/ts/storage/store2/codec'
import { UNIT_TYPE } from 'src/ts/storage/store2/format'
import { bytesOf, dbWithCharacters, encodeWith, mulberry32, prosePool, seededEnv, sparseCharacter, uuidLike, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'

interface Tier { name: string, messages: number, rerolls: number, user: number, reply: number, summary: number, vars: number, burst: number }

/** Default HypaV3 settings: one summary per 6 messages. The first is made once the chat has outgrown the context (here 40 messages). */
const PER_SUMMARY = 6
const RAW_TAIL = 40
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

interface Built { chat: Chat, rng: () => number, text: (bytes: number) => string }

function message(built: Built, role: 'user' | 'char', bytes: number): Message {
    const size = Math.round(bytes * (0.5 + built.rng()))
    return { role, data: built.text(size), time: 1_700_000_000_000 + built.chat.message.length * 60_000, chatId: uuidLike(built.rng) } as Message
}

/** What a send does to the memory before the reply: a summary when one is due, then the picks of this turn. */
function remember(built: Built, tier: Tier): void {
    const { chat, rng } = built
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

function reply(built: Built, tier: Tier): void {
    const { chat, rng } = built
    chat.message.push(message(built, 'char', tier.reply))
    const state = chat.scriptstate ??= {}
    for (let i = 0; i < 3; i++) {
        state[`$variable_${Math.floor(rng() * tier.vars)}`] = built.text(20)
    }
}

function build(tier: Tier): Built {
    const rng = mulberry32(2961)
    const chat = { message: [], note: '', name: 'Chat 1', localLore: [], id: uuidLike(rng), scriptstate: {} } as unknown as Chat
    const built: Built = { chat, rng, text: writerOf(rng) }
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

type Form = 'copies' | 'once' | 'list' | 'shared' | 'none'
const FORMS: readonly Form[] = ['copies', 'once', 'list', 'shared', 'none']

function inForm(chat: Chat, form: Form): Chat {
    if (form === 'copies' || chat.alt === undefined) {
        return chat
    }
    const numbers = new Map<string, number>((chat.hypaV3Data?.summaries ?? []).map((summary, n) => [JSON.stringify(summary), n]))
    const numbered = (data: ChatAltMemory['hypaV3Data']): Obj | null | undefined => data && {
        ...data,
        summaries: data.summaries.map((summary) => {
            const text = JSON.stringify(summary)
            const known = numbers.get(text)
            if (known === undefined) {
                numbers.set(text, numbers.size)
            }
            return known ?? summary
        }),
    }
    const lists = new Set<string>([JSON.stringify(chat.hypaV3Data?.summaries ?? null)])
    const listed = (data: ChatAltMemory['hypaV3Data']): Obj | null | undefined => {
        const text = JSON.stringify(data?.summaries ?? null)
        const known = lists.has(text) && text.length > 60
        lists.add(text)
        return data && known ? { ...data, summaries: { same: '0123456789abcdef' } } : data as Obj | null | undefined
    }
    const inner: Partial<Record<Form, typeof listed>> = { list: listed, shared: numbered }
    const seen = new Set<string>(BRANCH_FIELD_KEYS.map((key) => key + JSON.stringify(chat[key] ?? null)))
    const alt = chat.alt.map((record): ChatAlt => {
        const { mem, ...bare } = record
        if (form === 'none' || mem === undefined) {
            return bare
        }
        const kept: Obj = {}
        for (const key of BRANCH_FIELD_KEYS) {
            const text = key + JSON.stringify(mem[key] ?? null)
            kept[key] = seen.has(text) && text.length > 60 ? { same: '0123456789abcdef' } : key === 'hypaV3Data' && inner[form] ? inner[form](mem.hypaV3Data) : mem[key]
            seen.add(text)
        }
        return { ...bare, mem: kept as ChatAltMemory }
    })
    return { ...chat, alt }
}

function databaseOf(chat: Chat) {
    const rng = mulberry32(5)
    return dbWithCharacters([sparseCharacter(rng, prosePool(rng, 5, 10, 40), 'holder', 'Holder', [chat as unknown as Obj], [])])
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
}

const report: Obj[] = []

test.each(TIERS)('$name', { timeout: 300_000 }, async (tier) => {
    const built = build(tier)
    const { chat } = built
    const alt = chat.alt ?? []
    expect(chat.message).toHaveLength(tier.messages)
    expect(alt).toHaveLength(tier.rerolls)
    expect(alt.every((record) => record.mem !== undefined)).toBe(true)
    const json = (value: unknown) => Buffer.byteLength(JSON.stringify(value) ?? '')
    const sample = Buffer.from(chat.message.slice(0, 200).map((m) => m.data).join('\n'))
    const row: Obj = {
        tier,
        summaries: chat.hypaV3Data?.summaries.length,
        liveMemory: json(chat.hypaV3Data),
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
        }
        const previous = previousFrom(tree)
        const written: Obj = {}
        for (const [name, act] of Object.entries(ACTIONS)) {
            // The random source is the action's own, so every form sees the same new texts.
            const rng = mulberry32(77)
            const memory = chat.hypaV3Data
            const copy: Chat = { ...fork(chat), scriptstate: { ...chat.scriptstate }, hypaV3Data: memory && { ...memory, summaries: [...memory.summaries] } }
            const after: Built = { chat: copy, rng, text: writerOf(rng) }
            act(after, tier)
            const database = databaseOf(inForm(after.chat, form))
            const started = performance.now()
            const next = encodeWith(database, { previous, env: seededEnv(2), seq: 2 })
            const ms = Math.round(performance.now() - started)
            const units = unitsToWrite(next)
            written[name] = { bytes: total(units.map((unit) => unit.bytes.length)), units: units.length, altBytes: total(units.filter((unit) => unit.type === UNIT_TYPE.chatAlt).map((unit) => unit.bytes.length)), encodeMs: ms }
        }
        out.written = written
        row[form] = out
    }
    report.push(row)
    console.log(JSON.stringify(row, null, 1))
    if (process.env.REROLL_MEM_OUT) {
        fs.writeFileSync(process.env.REROLL_MEM_OUT, JSON.stringify(report, null, 1))
    }
})

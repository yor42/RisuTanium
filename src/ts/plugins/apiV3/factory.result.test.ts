// @vitest-environment jsdom

/**
 * Host side of the piece-wise result delivery in `factory.ts` (`SandboxHost`): a large private-copy result goes out as
 * RESULT_BEGIN, RESULT_PIECEs and RESULT_END, and everything else stays one RESPONSE. The iframe window is a cloning spy:
 * every posted message is run through the real `structuredClone`, so clone errors and the data a plugin would receive are
 * real. The choke point counters are the real `busyActions`.
 *
 * Labels: R = regression reproducer (fails on the pre-change bridge, where one RESPONSE carries every result), G* =
 * guard of the new rule (fails there only because the protocol is absent), G = compatibility guard (passes before and
 * after). Marks go through `markPlainResult`, which exists on both sides, so on the base both paths are one message.
 */
import v8 from 'node:v8'
import vm from 'node:vm'
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { chokePointInFlight } from 'src/ts/process/memory/busyActions'
import { SandboxHost } from './factory'
import { copyCharactersWithoutAlt, markPlainResult } from './pluginCopy.svelte'
import { estimatePayloadBytes } from './pluginWatchdog'
import { resetPluginWriteTurnsForTest, setPluginWriteYieldForTest } from '../pluginWriteTurns'

v8.setFlagsFromString('--expose-gc')
const gc = vm.runInNewContext('gc') as () => void

type Msg = Record<string, unknown>

const realStructuredClone = structuredClone
const RESULT_PIECE = 1024 * 1024

type Rig = {
    host: SandboxHost
    /** What the iframe received: each message after a real structured clone. */
    posted: Msg[]
    transfers: Transferable[][]
    dispatch: (data: Msg) => void
    /** Runs for each message before it is cloned and recorded; throwing makes that post fail. */
    onPost: ((message: Msg) => void) | null
    /** Runs after a message is recorded. */
    afterPost: ((message: Msg) => void) | null
}

const rigs: Rig[] = []
let counter = 0

function makeRig(api: Record<string, unknown>): Rig {
    const host = new SandboxHost(api)
    const container = document.createElement('div')
    document.body.appendChild(container)
    host.run(container, '')
    const iframe = container.querySelector('iframe') as HTMLIFrameElement
    const win = iframe.contentWindow as Window
    const rig: Rig = {
        host,
        posted: [],
        transfers: [],
        onPost: null,
        afterPost: null,
        dispatch: (data) => {
            const event = new MessageEvent('message', { data })
            Object.defineProperty(event, 'source', { value: win })
            window.dispatchEvent(event)
        },
    }
    vi.spyOn(win, 'postMessage').mockImplementation(((message: Msg, _target: string, transfer?: Transferable[]) => {
        rig.onPost?.(message)
        const copy = (transfer && transfer.length > 0 ? realStructuredClone(message, { transfer }) : realStructuredClone(message)) as Msg
        rig.posted.push(copy)
        rig.transfers.push(transfer ?? [])
        rig.afterPost?.(copy)
    }) as unknown as typeof win.postMessage)
    rigs.push(rig)
    return rig
}

// jsdom has no iframe `sandbox` token list; `run` only adds tokens to it.
if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', {
        configurable: true,
        get() { return { add() {} } },
    })
}

const yieldLog: string[] = []

beforeEach(() => {
    yieldLog.length = 0
    vi.stubGlobal('ImageBitmap', class {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    setPluginWriteYieldForTest({
        yieldFn: () => new Promise<void>((resolve) => { yieldLog.push('yield'); setTimeout(resolve, 0) }),
        skip: () => false,
    })
})

afterEach(() => {
    for (const rig of rigs.splice(0)) rig.host.terminate()
    resetPluginWriteTurnsForTest()
    setPluginWriteYieldForTest(null)
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

async function waitUntil(predicate: () => boolean, label: string): Promise<void> {
    for (let i = 0; i < 3000; i++) {
        if (predicate()) return
        await tick()
    }
    throw new Error('timed out waiting for ' + label)
}

const nextReq = () => `result_req_${++counter}`
const ofReq = (rig: Rig, reqId: string) => rig.posted.filter((m) => m.reqId === reqId)
const typesOf = (rig: Rig, reqId: string) => ofReq(rig, reqId).map((m) => m.type as string)
const finishedOf = (rig: Rig, reqId: string) => ofReq(rig, reqId).some((m) => m.type === 'RESULT_END' || m.type === 'RESPONSE')

/** Calls `method` as the iframe would and waits until the host has answered it completely. */
async function callAndWait(rig: Rig, method: string): Promise<string> {
    const reqId = nextReq()
    rig.dispatch({ type: 'CALL_ROOT', method, args: [], reqId })
    await waitUntil(() => finishedOf(rig, reqId), method)
    return reqId
}

//#region fixtures, built like the real producer: characters through copyCharactersWithoutAlt, other keys through structuredClone

const makeMessage = (i: number, len: number) => ({
    role: i % 2 === 0 ? 'char' : 'user',
    data: String(i).padStart(5, '0') + ' ' + 'x'.repeat(len - 6),
    time: 1_700_000_000_000 + i,
})

const makeChat = (id: number, count: number, len: number) => ({
    id: 'chat' + id,
    name: 'Chat ' + id,
    message: Array.from({ length: count }, (_, i) => makeMessage(i, len)),
    localLore: [] as unknown[],
    note: '',
})

function makeCharacter(i: number, chats: ReturnType<typeof makeChat>[]): Record<string, unknown> {
    const scalars: Record<string, unknown> = {}
    for (let k = 0; k < 60; k++) scalars['k' + k] = k % 3 === 0 ? 'value' + k : k
    return { chaId: 'c' + i, name: 'Character ' + i, ...scalars, tags: ['a', 'b'], chats }
}

/** The result of `getDatabase`: the character list copied without alt, the other keys structured-cloned. */
function makeCopy(characters: Record<string, unknown>[]): Record<string, unknown> {
    const source: Record<string, unknown> = {
        characters,
        modules: [{ id: 'm1', name: 'one' }, { id: 'm2', name: 'two' }, { id: 'm3', name: 'three' }],
        emptyList: [],
        lineHeight: 1.5,
    }
    const copy: Record<string, unknown> = {}
    for (const key of Object.keys(source)) copy[key] = key === 'characters' ? copyCharactersWithoutAlt(source[key]) : structuredClone(source[key])
    return copy
}

/** F: about 120 characters of 2 chats of 20 messages, three to four MiB in all. */
const makeF = () => makeCopy(Array.from({ length: 120 }, (_, i) => makeCharacter(i, [makeChat(0, 20, 600), makeChat(1, 20, 600)])))

const BIG = 7

/** F-skew: character 7 holds one chat of 6,000 messages of 600 characters; the other characters are small. */
const makeSkew = () => makeCopy(Array.from({ length: 60 }, (_, i) => makeCharacter(i, i === BIG ? [makeChat(0, 6000, 600)] : [makeChat(0, 20, 600), makeChat(1, 20, 600)])))

const characterOf = (copy: Record<string, unknown>, i: number) => (copy.characters as Record<string, unknown>[])[i]
const bigChat = (copy: Record<string, unknown>) => (characterOf(copy, BIG).chats as ReturnType<typeof makeChat>[])[0]

/** The BEGIN of a request; a result sent as one RESPONSE fails here, on the assertion, not on a missing object. */
const beginOf = (rig: Rig, reqId: string): Msg => {
    const begin = ofReq(rig, reqId).find((m) => m.type === 'RESULT_BEGIN')
    expect(typesOf(rig, reqId)[0]).toBe('RESULT_BEGIN')
    return begin as Msg
}
const piecesOf = (rig: Rig, reqId: string) => ofReq(rig, reqId).filter((m) => m.type === 'RESULT_PIECE')
const slotPaths = (begin: Msg) => (begin.slots as { path: (string | number)[] }[]).map((s) => JSON.stringify(s.path))
const hasPath = (begin: Msg, path: (string | number)[]) => slotPaths(begin).includes(JSON.stringify(path))
const itemsOf = (piece: Msg) => piece.items as unknown[]

/** Every piece is within the cap, or carries a single item (which is as small as that item gets). */
function expectWithinCap(pieces: Msg[]) {
    for (const piece of pieces) {
        const items = itemsOf(piece)
        expect(items.length === 1 || estimatePayloadBytes(items, Infinity) <= RESULT_PIECE + 16).toBe(true)
    }
}

//#endregion

describe('piece-wise result delivery, host side', () => {
    test('T1 (R): a uniform large marked result goes out as BEGIN, PIECEs and END, every piece within the cap, and no RESPONSE', async () => {
        const rig = makeRig({ getDatabase: () => markPlainResult(makeF()) })

        const reqId = await callAndWait(rig, 'getDatabase')

        const types = typesOf(rig, reqId)
        expect(types[0]).toBe('RESULT_BEGIN')
        expect(types[types.length - 1]).toBe('RESULT_END')
        expect(types.slice(1, -1).every((t) => t === 'RESULT_PIECE')).toBe(true)
        expect(types.length).toBeGreaterThan(3)
        expect(types).not.toContain('RESPONSE')
        const pieces = piecesOf(rig, reqId)
        expectWithinCap(pieces)
        expect(pieces.map((p) => p.seq)).toEqual(pieces.map((_, i) => i))
        expect(beginOf(rig, reqId).pieces).toBe(pieces.length)
    })

    test('T1s (R): a skewed result opens character then chat, and no piece goes over the cap', async () => {
        const rig = makeRig({ getDatabase: () => markPlainResult(makeSkew()) })

        const reqId = await callAndWait(rig, 'getDatabase')

        const begin = beginOf(rig, reqId)
        expect(begin.type).toBe('RESULT_BEGIN')
        expect(hasPath(begin, ['characters', BIG, 'chats', 0, 'message'])).toBe(true)
        expectWithinCap(piecesOf(rig, reqId))
    })

    test('T1d (G*): an oversize item three levels below the root travels whole, alone in its piece', async () => {
        const copy = makeSkew()
        ;(bigChat(copy).message[100] as Record<string, unknown>).extra = Array.from({ length: 150_000 }, () => 'xxxxxxxxxx')
        const rig = makeRig({ getDatabase: () => markPlainResult(copy) })

        const reqId = await callAndWait(rig, 'getDatabase')

        const begin = beginOf(rig, reqId)
        expect(begin.type).toBe('RESULT_BEGIN')
        expect(Math.max(...(begin.slots as { path: unknown[] }[]).map((s) => s.path.length))).toBeLessThanOrEqual(5)
        const holder = piecesOf(rig, reqId).find((p) => itemsOf(p).some((m) => Array.isArray((m as Record<string, unknown>).extra)))
        expect(holder).toBeDefined()
        expect(itemsOf(holder!)).toHaveLength(1)
    })

    describe('one RESPONSE for everything that cannot be split safely', () => {
        const expectOneResponse = async (copy: Record<string, unknown>) => {
            const rig = makeRig({ getDatabase: () => markPlainResult(copy) })
            const reqId = await callAndWait(rig, 'getDatabase')
            const types = typesOf(rig, reqId)
            expect(types).toEqual(['RESPONSE'])
            return { rig, reqId, response: ofReq(rig, reqId)[0] }
        }

        test('T3 (G): an object shared by two characters', async () => {
            const copy = makeF()
            const shared = { a: 1 }
            characterOf(copy, 0).s = shared
            characterOf(copy, 9).s = shared

            const { response } = await expectOneResponse(copy)

            const result = response.result as { characters: { s: unknown }[] }
            expect(result.characters[0].s).toBe(result.characters[9].s)
        })

        test('T3-date (G): one Date in two characters', async () => {
            const copy = makeF()
            const stamp = new Date(1_700_000_000_000)
            characterOf(copy, 2).at = stamp
            characterOf(copy, 90).at = stamp

            const { response } = await expectOneResponse(copy)

            const result = response.result as { characters: { at: Date }[] }
            expect(result.characters[2].at).toBe(result.characters[90].at)
        })

        test('T3b-0 (G): a top-level object that shares with the first item the root plan registers', async () => {
            const copy = makeF()
            expect(Object.keys(copy)[0]).toBe('characters')
            copy.extra = { ref: characterOf(copy, 0) }

            const { response } = await expectOneResponse(copy)

            const result = response.result as { characters: unknown[], extra: { ref: unknown } }
            expect(result.extra.ref).toBe(result.characters[0])
        })

        test('T3b-3 (G): a top-level object that shares with the fourth item', async () => {
            const copy = makeF()
            copy.extra = { ref: characterOf(copy, 3) }

            const { response } = await expectOneResponse(copy)

            const result = response.result as { characters: unknown[], extra: { ref: unknown } }
            expect(result.extra.ref).toBe(result.characters[3])
        })

        test('T3d-c (G): one empty array under two root keys', async () => {
            const copy = makeF()
            copy.emptyA = []
            copy.emptyB = copy.emptyA

            const { response } = await expectOneResponse(copy)

            const result = response.result as { emptyA: unknown, emptyB: unknown }
            expect(result.emptyA).toBe(result.emptyB)
        })

        test('T3d-c (G), primitive variant: one array of strings under two root keys', async () => {
            const copy = makeF()
            copy.tagsA = ['p', 'q']
            copy.tagsB = copy.tagsA

            const { response } = await expectOneResponse(copy)

            const result = response.result as { tagsA: unknown, tagsB: unknown }
            expect(result.tagsA).toBe(result.tagsB)
        })

        test('T2v-a (G): a top-level sparse array keeps its hole, even when an extra property makes the key count match', async () => {
            const copy = makeF()
            // The extra key brings Object.keys to the length, so only the per-index check sees the hole.
            // eslint-disable-next-line no-sparse-arrays
            const sparse = [1, , 3] as number[] & { x?: number }
            sparse.x = 1
            copy.sparse = sparse

            const { response } = await expectOneResponse(copy)

            const result = response.result as { sparse: number[] & { x?: number } }
            expect(1 in result.sparse).toBe(false)
            expect(result.sparse.x).toBe(1)
        })

        test('T2v-b (G): a top-level array with an extra property keeps it', async () => {
            const copy = makeF()
            const extra = [1, 2, 3] as number[] & { y?: number }
            extra.y = 2
            copy.extra = extra

            const { response } = await expectOneResponse(copy)

            expect((response.result as { extra: { y?: number } }).extra.y).toBe(2)
        })
    })

    test('T3d-a (G*): one message at two indices of the opened chat leaves the chat whole, and the character still opens', async () => {
        const copy = makeSkew()
        const chat = bigChat(copy)
        chat.message[10] = chat.message[4]
        const rig = makeRig({ getDatabase: () => markPlainResult(copy) })

        const reqId = await callAndWait(rig, 'getDatabase')

        const begin = beginOf(rig, reqId)
        expect(begin.type).toBe('RESULT_BEGIN')
        expect(hasPath(begin, ['characters', BIG, 'chats'])).toBe(true)
        expect(hasPath(begin, ['characters', BIG, 'chats', 0, 'message'])).toBe(false)
        const holder = piecesOf(rig, reqId).find((p) => itemsOf(p).some((c) => (c as Record<string, unknown>).id === 'chat0' && Array.isArray((c as Record<string, unknown>).message)))
        expect(holder).toBeDefined()
        expect(itemsOf(holder!)).toHaveLength(1)
    })

    test('T3d-b (G*): one message in two slots of the opened chat leaves the chat whole', async () => {
        const copy = makeSkew()
        const chat = bigChat(copy)
        chat.localLore[0] = chat.message[4]
        const rig = makeRig({ getDatabase: () => markPlainResult(copy) })

        const reqId = await callAndWait(rig, 'getDatabase')

        const begin = beginOf(rig, reqId)
        expect(begin.type).toBe('RESULT_BEGIN')
        expect(hasPath(begin, ['characters', BIG, 'chats'])).toBe(true)
        expect(hasPath(begin, ['characters', BIG, 'chats', 0, 'message'])).toBe(false)
        const holder = piecesOf(rig, reqId).find((p) => itemsOf(p).some((c) => Array.isArray((c as Record<string, unknown>).localLore) && ((c as Record<string, unknown>).localLore as unknown[]).length === 1))
        expect(holder).toBeDefined()
        expect(itemsOf(holder!)).toHaveLength(1)
    })

    test('T3i (G*): two messages of the big chat share an object: the chat stays whole and the outer split still happens', async () => {
        const copy = makeSkew()
        const chat = bigChat(copy)
        const shared = { x: 1 }
        ;(chat.message[3] as Record<string, unknown>).ref = shared
        ;(chat.message[8] as Record<string, unknown>).ref = shared
        const rig = makeRig({ getDatabase: () => markPlainResult(copy) })

        const reqId = await callAndWait(rig, 'getDatabase')

        const begin = beginOf(rig, reqId)
        expect(begin.type).toBe('RESULT_BEGIN')
        expect(hasPath(begin, ['characters', BIG, 'chats'])).toBe(true)
        expect(hasPath(begin, ['characters', BIG, 'chats', 0, 'message'])).toBe(false)
        const holder = piecesOf(rig, reqId).find((p) => itemsOf(p).some((c) => (c as Record<string, unknown>).id === 'chat0' && Array.isArray((c as Record<string, unknown>).message)))
        expect(holder).toBeDefined()
        expect(itemsOf(holder!)).toHaveLength(1)
        const wholeChat = itemsOf(holder!)[0] as { message: { ref?: unknown }[] }
        expect(wholeChat.message[3].ref).toBe(wholeChat.message[8].ref)
    })

    test('T3c (G*, guard only): an oversize character that holds itself is not opened', async () => {
        const copy = makeSkew()
        const big = characterOf(copy, BIG)
        big.self = big
        const rig = makeRig({ getDatabase: () => markPlainResult(copy) })

        const reqId = await callAndWait(rig, 'getDatabase')

        const begin = beginOf(rig, reqId)
        expect(begin.type).toBe('RESULT_BEGIN')
        expect(hasPath(begin, ['characters'])).toBe(true)
        expect(slotPaths(begin).some((p) => p.startsWith('["characters",' + BIG))).toBe(false)
        const holder = piecesOf(rig, reqId).find((p) => itemsOf(p).some((c) => (c as Record<string, unknown>).chaId === 'c' + BIG))
        const whole = itemsOf(holder!).find((c) => (c as Record<string, unknown>).chaId === 'c' + BIG) as Record<string, unknown>
        expect(whole.self).toBe(whole)
    })

    test('T4 (G): a function inside an item keeps today\'s error', async () => {
        const copy = makeF()
        characterOf(copy, 5).fn = () => 1
        const rig = makeRig({ getDatabase: () => markPlainResult(copy) })

        const reqId = await callAndWait(rig, 'getDatabase')

        const posts = ofReq(rig, reqId)
        expect(posts).toHaveLength(1)
        expect(posts[0].type).toBe('RESPONSE')
        expect(String(posts[0].error)).toMatch(/^Failed to post message to iframe:/)
    })

    test('T5 (G): small and unmarked results stay one RESPONSE', async () => {
        const walk = vi.spyOn(
            SandboxHost.prototype as unknown as { collectTransferables: (obj: unknown, into?: Transferable[]) => Transferable[] },
            'collectTransferables',
        )
        const rig = makeRig({
            tiny: () => markPlainResult({ list: [{ text: 'x'.repeat(10_000) }] }),
            // 1.5 MiB in 150 items of 10 KB: over one piece, under the threshold.
            mid: () => markPlainResult({ list: Array.from({ length: 150 }, () => ({ text: 'x'.repeat(10_000) })) }),
            plain: () => makeF(),
        })

        const tiny = await callAndWait(rig, 'tiny')
        const mid = await callAndWait(rig, 'mid')
        expect(walk).not.toHaveBeenCalled()
        const plain = await callAndWait(rig, 'plain')

        expect(typesOf(rig, tiny)).toEqual(['RESPONSE'])
        expect(typesOf(rig, mid)).toEqual(['RESPONSE'])
        expect(typesOf(rig, plain)).toEqual(['RESPONSE'])
        expect(walk).toHaveBeenCalled()
    })

    test('T6 (G): a marked large result with a top-level stream stays one RESPONSE with its port', async () => {
        const copy = makeF()
        copy.stream = new ReadableStream()
        const rig = makeRig({ getDatabase: () => markPlainResult(copy) })

        const reqId = await callAndWait(rig, 'getDatabase')

        expect(typesOf(rig, reqId)).toEqual(['RESPONSE'])
        const at = rig.posted.findIndex((m) => m.reqId === reqId)
        expect(rig.transfers[at]).toHaveLength(1)
    })

    test('T7 (G*): a yield sits between every two consecutive posts', async () => {
        const rig = makeRig({ getDatabase: () => markPlainResult(makeF()) })
        const log: string[] = []
        rig.afterPost = (message) => { log.push(String(message.type).replace('RESULT_', '')) }
        const yieldFn = () => new Promise<void>((resolve) => { log.push('yield'); setTimeout(resolve, 0) })
        setPluginWriteYieldForTest({ yieldFn, skip: () => false })

        await callAndWait(rig, 'getDatabase')

        expect(log.join(' ')).toMatch(/^BEGIN( yield PIECE)+ yield END$/)
    })

    test('T7b (G*): a small call dispatched after the first piece resolves before the second piece (MC-11272)', async () => {
        const rig = makeRig({ getDatabase: () => markPlainResult(makeF()), small: () => 1 })
        const smallId = nextReq()
        rig.afterPost = (message) => {
            if (message.type === 'RESULT_PIECE' && message.seq === 0) rig.dispatch({ type: 'CALL_ROOT', method: 'small', args: [], reqId: smallId })
        }

        const reqId = await callAndWait(rig, 'getDatabase')

        const order = rig.posted.map((m) => (m.reqId === smallId ? 'small' : m.type === 'RESULT_PIECE' ? 'piece' + m.seq : String(m.type)))
        expect(order.indexOf('small')).toBeGreaterThan(-1)
        expect(order.indexOf('small')).toBeLessThan(order.indexOf('piece1'))
        expect(order.indexOf('piece0')).toBeLessThan(order.indexOf('small'))
        expect(typesOf(rig, reqId)).toContain('RESULT_END')
    })

    test('T10 (G*): a post failure on the second piece answers an error RESPONSE and stops posting', async () => {
        const rig = makeRig({ getDatabase: () => markPlainResult(makeF()) })
        vi.spyOn(console, 'error').mockImplementation(() => {})
        rig.onPost = (message) => {
            if (message.type === 'RESULT_PIECE' && message.seq === 1) throw new Error('boom')
        }

        const reqId = nextReq()
        rig.dispatch({ type: 'CALL_ROOT', method: 'getDatabase', args: [], reqId })
        await waitUntil(() => ofReq(rig, reqId).some((m) => m.type === 'RESPONSE'), 'the error RESPONSE')
        for (let i = 0; i < 20; i++) await tick()

        const types = typesOf(rig, reqId)
        expect(types).toEqual(['RESULT_BEGIN', 'RESULT_PIECE', 'RESPONSE'])
        expect(ofReq(rig, reqId)[2].error).toBe('Failed to post message to iframe: boom')
    })

    test('T13 (G): RESULT_* messages from the frame are ignored by the host', async () => {
        const getDatabase = vi.fn(() => 1)
        const rig = makeRig({ getDatabase })
        const reqId = nextReq()

        rig.dispatch({ type: 'RESULT_BEGIN', reqId, pieces: 1, root: {}, slots: [] })
        rig.dispatch({ type: 'RESULT_PIECE', reqId, seq: 0, slot: 0, items: [] })
        rig.dispatch({ type: 'RESULT_END', reqId })
        for (let i = 0; i < 10; i++) await tick()

        expect(getDatabase).not.toHaveBeenCalled()
        expect(rig.posted).toEqual([])
    })

    test('T14 (G): the choke point has ended at the first post', async () => {
        const rig = makeRig({ getDatabase: () => markPlainResult(makeF()) })
        const seen: number[] = []
        rig.onPost = () => {
            if (seen.length === 0) seen.push(chokePointInFlight('pluginBridge'))
        }

        await callAndWait(rig, 'getDatabase')

        expect(seen).toEqual([0])
        expect(chokePointInFlight('pluginBridge')).toBe(0)
    })

    test('T16 (G*): a hidden page posts every piece without a yield', async () => {
        const yieldFn = vi.fn(() => Promise.resolve())
        setPluginWriteYieldForTest({ yieldFn, skip: () => true })
        const rig = makeRig({ getDatabase: () => markPlainResult(makeF()) })
        const reqId = nextReq()

        rig.dispatch({ type: 'CALL_ROOT', method: 'getDatabase', args: [], reqId })
        // Microtasks only: a yield that waited for a timer would not have finished.
        for (let i = 0; i < 200 && !finishedOf(rig, reqId); i++) await Promise.resolve()

        const types = typesOf(rig, reqId)
        expect(types[0]).toBe('RESULT_BEGIN')
        expect(types[types.length - 1]).toBe('RESULT_END')
        expect(yieldFn).not.toHaveBeenCalled()
    })

    test('T17 (R): after a piece is posted and before END, the host holds none of the items of that piece', async () => {
        let release: (() => void) | null = null
        let yields = 0
        setPluginWriteYieldForTest({
            yieldFn: () => new Promise<void>((resolve) => { yields += 1; if (yields === 2) release = resolve; else setTimeout(resolve, 0) }),
            skip: () => false,
        })
        const refs: { firstItem: WeakRef<object>, list: WeakRef<object>, control: WeakRef<object> }[] = []
        const rig = makeRig({
            getDatabase: () => {
                const copy = makeF()
                const characters = copy.characters as object[]
                refs.push({ firstItem: new WeakRef(characters[0]), list: new WeakRef(characters), control: new WeakRef({ unreferenced: true }) })
                return markPlainResult(copy)
            },
        })
        const win = (document.querySelector('iframe') as HTMLIFrameElement).contentWindow as Window
        const reqId = nextReq()

        rig.dispatch({ type: 'CALL_ROOT', method: 'getDatabase', args: [], reqId })
        await waitUntil(() => release !== null, 'the held second yield')
        expect(typesOf(rig, reqId)).toEqual(['RESULT_BEGIN', 'RESULT_PIECE'])
        // The spy keeps the message it was called with; the clone in `rig.posted` is not the host's own copy.
        vi.mocked(win.postMessage).mockClear()
        for (let i = 0; i < 5; i++) { gc(); await tick() }

        expect(refs[0].control.deref()).toBeUndefined()
        expect(refs[0].firstItem.deref()).toBeUndefined()
        expect(refs[0].list.deref()).toBeUndefined()
        ;(release as (() => void) | null)?.()
        await waitUntil(() => finishedOf(rig, reqId), 'END')
    })
})

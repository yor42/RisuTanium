/**
 * The image writers (`setAssistantIcon`, `setAssistantStateImage`, `duplicateAssistant` is in assistantPersona), the pick
 * ordering under races, and the preparation of a picked file (`prepareAssistantImage`). Records come from `createAssistant`;
 * image fixtures come from `imageHeader.testKit.ts`. The decoder, the canvas and the asset store are fakes, so a pass here says
 * nothing about a WebView decoder or the native store. All of this is new API: there is no pre-fix base to fail on.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../translator/translator', () => ({}))
vi.mock('../../../../parser/parser.svelte', () => ({ risuChatParser: vi.fn() }))
vi.mock('../../../modules', () => ({ moduleUpdate: vi.fn() }))

import type { Decoded } from '../../../../chatCardImage'
import { assetKeyFor } from '../../../../globalApi.svelte'
import { CHAR_META_ASSET_PATH } from '../../../../characterMetaRefs'
import { animatedWebp, ascii, be32, bytesOf, gif, png, pngChunk, PNG_SIGNATURE, riffChunk, riffWebp, vp8x } from '../../../../media/imageHeader.testKit'
import type { Database } from '../../../../storage/database.svelte'
import { DBState } from '../../../../stores.svelte'
import { clearAssistantDeleting, findAssistant, isAssistantImageKey, markAssistantDeleting, MAX_ASSISTANT_STATE_IMAGES } from '../assistantModel'
import {
    ANIMATED_ICON_MAX_BYTES,
    ICON_MAX_BYTES,
    ICON_MAX_SIDE,
    prepareAssistantImage,
    pickAssistantIcon,
    pickAssistantStateImage,
    SOURCE_MAX_BYTES,
    STATE_MAX_BYTES,
    type AssistantImageDeps,
    type AssistantImageExt,
    type DrawnImage,
} from '../assistantImages'
import { createAssistant, renameAssistant, setAssistantIcon, setAssistantStateImage } from '../assistantStore'

const KEY = (letter: string, ext = 'png') => `assets/${letter.repeat(64)}.${ext}`

function page(extra: Record<string, unknown> = {}): void {
    DBState.db = { taskPresets: [{ id: 'p-1', name: 'One', instructions: 'x', model: 'm' }], ...extra } as unknown as Database
}

function make(): string {
    const made = createAssistant({ presetId: 'p-1' })
    expect(made.ok).toBe(true)
    return (made as { id: string }).id
}

function stored(id: string): Record<string, unknown> {
    return (DBState.db.utilityAssistants as unknown as Array<Record<string, unknown>>).find((entry) => entry.id === id)!
}

beforeEach(() => page())
afterEach(() => {
    DBState.db = {} as unknown as Database
})

describe('T14: the image setters', () => {
    test('set, replace and clear an icon; every other key stays, an unknown one included', () => {
        const id = make()
        stored(id).future = { keep: [1] }
        expect(setAssistantIcon(id, KEY('a'))).toEqual({ ok: true, id })
        expect(stored(id)).toMatchObject({ icon: KEY('a'), presetId: 'p-1', future: { keep: [1] } })
        expect(setAssistantIcon(id, KEY('b', 'gif')).ok).toBe(true)
        expect(stored(id).icon).toBe(KEY('b', 'gif'))
        expect(setAssistantIcon(id, null).ok).toBe(true)
        expect(Object.hasOwn(stored(id), 'icon')).toBe(false)
        expect(stored(id).future).toEqual({ keep: [1] })
    })

    test('a state image is stored under its name and an emptied states object is removed', () => {
        const id = make()
        stored(id).future = true
        expect(setAssistantStateImage(id, 'idle', KEY('a')).ok).toBe(true)
        expect(setAssistantStateImage(id, 'done', KEY('b', 'webp')).ok).toBe(true)
        expect(stored(id)).toMatchObject({ states: { idle: KEY('a'), done: KEY('b', 'webp') }, future: true })
        expect(setAssistantStateImage(id, 'idle', null).ok).toBe(true)
        expect(stored(id).states).toEqual({ done: KEY('b', 'webp') })
        expect(setAssistantStateImage(id, 'done', null).ok).toBe(true)
        expect(Object.hasOwn(stored(id), 'states')).toBe(false)
    })

    test('clearing something absent is ok and assigns nothing', () => {
        const id = make()
        const before = DBState.db.utilityAssistants
        expect(setAssistantIcon(id, null)).toEqual({ ok: true, id })
        expect(setAssistantStateImage(id, 'idle', null)).toEqual({ ok: true, id })
        expect(DBState.db.utilityAssistants).toBe(before)
    })

    test('a key that is not an asset path and a name that is not a state name are refused', () => {
        const id = make()
        for (const bad of ['', 'assets/x', 'https://a/b.png', '../assets/a.png']) {
            expect(setAssistantIcon(id, bad)).toEqual({ ok: false, reason: 'bad-key' })
            expect(setAssistantStateImage(id, 'idle', bad)).toEqual({ ok: false, reason: 'bad-key' })
        }
        for (const bad of ['', ' idle', 'idle ', 'a\nb', 'x'.repeat(65), '__proto__', 'constructor', 'prototype']) {
            expect(setAssistantStateImage(id, bad, KEY('a'))).toEqual({ ok: false, reason: 'bad-name' })
        }
        expect(Object.hasOwn(stored(id), 'icon')).toBe(false)
        expect(Object.hasOwn(stored(id), 'states')).toBe(false)
    })

    test('a stored icon, states object or entry that is not readable is refused and kept as stored', () => {
        const id = make()
        for (const bad of [3, null, { x: 1 }, ['assets/a.png'], 'nope']) {
            stored(id).icon = bad
            expect(setAssistantIcon(id, KEY('a'))).toEqual({ ok: false, reason: 'unreadable' })
            expect(setAssistantIcon(id, null)).toEqual({ ok: false, reason: 'unreadable' })
            expect(stored(id).icon).toEqual(bad)
        }
        delete stored(id).icon
        for (const bad of [3, null, 'x', [KEY('a')]]) {
            stored(id).states = bad
            expect(setAssistantStateImage(id, 'idle', KEY('a'))).toEqual({ ok: false, reason: 'unreadable' })
            expect(stored(id).states).toEqual(bad)
        }
        stored(id).states = { idle: 5, other: KEY('o') }
        expect(setAssistantStateImage(id, 'idle', KEY('a'))).toEqual({ ok: false, reason: 'unreadable' })
        expect(setAssistantStateImage(id, 'idle', null)).toEqual({ ok: false, reason: 'unreadable' })
        expect(stored(id).states).toEqual({ idle: 5, other: KEY('o') })
        expect(setAssistantStateImage(id, 'fresh', KEY('f')).ok).toBe(true)
        expect(stored(id).states).toEqual({ idle: 5, other: KEY('o'), fresh: KEY('f') })
    })

    test('an empty-string icon counts as absent and may be replaced', () => {
        const id = make()
        stored(id).icon = ''
        expect(setAssistantIcon(id, KEY('a')).ok).toBe(true)
    })

    test('a new name is refused at the limit; replacing or clearing one is allowed', () => {
        const id = make()
        for (let at = 0; at < MAX_ASSISTANT_STATE_IMAGES; at++) {
            expect(setAssistantStateImage(id, `state-${at}`, KEY('a')).ok).toBe(true)
        }
        expect(setAssistantStateImage(id, 'one-too-many', KEY('a'))).toEqual({ ok: false, reason: 'state-limit' })
        expect(setAssistantStateImage(id, 'state-3', KEY('b')).ok).toBe(true)
        expect(setAssistantStateImage(id, 'state-4', null).ok).toBe(true)
        expect(setAssistantStateImage(id, 'one-too-many', KEY('a')).ok).toBe(true)
        expect(Object.keys(stored(id).states as object)).toHaveLength(MAX_ASSISTANT_STATE_IMAGES)
    })

    test('a deleting, an absent and an unreadable assistant and a foreign container are refused', () => {
        const id = make()
        markAssistantDeleting(id)
        expect(setAssistantIcon(id, KEY('a'))).toEqual({ ok: false, reason: 'deleting' })
        expect(setAssistantStateImage(id, 'idle', KEY('a'))).toEqual({ ok: false, reason: 'deleting' })
        clearAssistantDeleting(id)
        expect(setAssistantIcon('nobody', KEY('a'))).toEqual({ ok: false, reason: 'absent' })
        const container = { v: 9 }
        page({ utilityAssistants: container })
        expect(setAssistantIcon(id, KEY('a'))).toEqual({ ok: false, reason: 'container' })
        expect(DBState.db.utilityAssistants as unknown).toEqual(container)
        page({ utilityAssistants: [{ v: 2, id: 'future', presetId: 'p-1' }] })
        expect(setAssistantIcon('future', KEY('a'))).toEqual({ ok: false, reason: 'unreadable' })
    })
})

interface Harness {
    deps: AssistantImageDeps
    decode: ReturnType<typeof vi.fn>
    draw: ReturnType<typeof vi.fn>
    save: ReturnType<typeof vi.fn>
    releases: { decoded: ReturnType<typeof vi.fn>, drawn: ReturnType<typeof vi.fn> }
    encodes: Array<{ type: string, quality?: number, width: number, height: number }>
}

interface HarnessOptions {
    decoded?: { width: number, height: number } | null | 'throw'
    opaque?: boolean
    /** The byte length each encode returns, by call number. */
    encodedLength?: (call: number) => number
    drawFails?: boolean
}

function harness(options: HarnessOptions = {}): Harness {
    const releases = { decoded: vi.fn(), drawn: vi.fn() }
    const encodes: Harness['encodes'] = []
    const decode = vi.fn(async (): Promise<Decoded | null> => {
        const size = options.decoded === undefined ? { width: 100, height: 50 } : options.decoded
        if (size === 'throw') {
            throw new Error('decode failed')
        }
        return size === null ? null : { source: {} as CanvasImageSource, width: size.width, height: size.height, release: releases.decoded }
    })
    let calls = 0
    const draw = vi.fn((_source: CanvasImageSource, width: number, height: number): DrawnImage | null => {
        if (options.drawFails === true) {
            return null
        }
        return {
            opaque: options.opaque ?? true,
            encode: (type, quality) => {
                encodes.push({ type, quality, width, height })
                calls += 1
                return new Uint8Array((options.encodedLength ?? (() => 100))(calls))
            },
            release: releases.drawn,
        }
    })
    const save = vi.fn(async (_bytes: Uint8Array, ext: AssistantImageExt) => KEY('s', ext))
    return { deps: { decode, draw, save }, decode, draw, save, releases, encodes }
}

function blobOf(bytes: Uint8Array): Blob {
    return new Blob([bytes as Uint8Array<ArrayBuffer>])
}

const signal = () => new AbortController().signal

describe('T16: preparing a still source', () => {
    test('a file over the source byte cap is refused before anything is read', async () => {
        const slice = vi.fn()
        const arrayBuffer = vi.fn()
        const huge = { size: SOURCE_MAX_BYTES + 1, slice, arrayBuffer } as unknown as Blob
        const h = harness()
        expect(await prepareAssistantImage(huge, 'icon', h.deps, signal())).toEqual({ ok: false, reason: 'source-too-large' })
        expect(slice).not.toHaveBeenCalled()
        expect(arrayBuffer).not.toHaveBeenCalled()
        expect(h.decode).not.toHaveBeenCalled()
    })

    test('a header over the pixel cap is refused and decode is never called', async () => {
        const h = harness()
        const result = await prepareAssistantImage(blobOf(png({ width: 5000, height: 4000 })), 'icon', h.deps, signal())
        expect(result).toEqual({ ok: false, reason: 'too-many-pixels' })
        expect(h.decode).not.toHaveBeenCalled()
    })

    test('a source the header reader cannot size is unsupported and not decoded', async () => {
        const h = harness()
        expect(await prepareAssistantImage(blobOf(bytesOf(ascii('BM'), new Array<number>(64).fill(1))), 'icon', h.deps, signal())).toEqual({ ok: false, reason: 'unsupported' })
        expect(h.decode).not.toHaveBeenCalled()
    })

    test('a decoded size over the pixel cap is refused even when the header said less', async () => {
        const h = harness({ decoded: { width: 5000, height: 5000 } })
        expect(await prepareAssistantImage(blobOf(png({ width: 100, height: 100 })), 'icon', h.deps, signal())).toEqual({ ok: false, reason: 'too-many-pixels' })
        expect(h.draw).not.toHaveBeenCalled()
        expect(h.releases.decoded).toHaveBeenCalledTimes(1)
    })

    test('an opaque source becomes a JPEG fitted to the icon side', async () => {
        const h = harness({ decoded: { width: 1000, height: 500 }, opaque: true })
        const result = await prepareAssistantImage(blobOf(png({ width: 1000, height: 500 })), 'icon', h.deps, signal())
        expect(result).toMatchObject({ ok: true, ext: 'jpg', animated: false })
        expect(h.draw).toHaveBeenCalledWith(expect.anything(), ICON_MAX_SIDE, 128)
        expect(h.encodes).toEqual([{ type: 'image/jpeg', quality: 0.86, width: ICON_MAX_SIDE, height: 128 }])
        expect(h.releases.drawn).toHaveBeenCalledTimes(1)
        expect(h.releases.decoded).toHaveBeenCalledTimes(1)
    })

    test('an image with transparency becomes a PNG, never a JPEG', async () => {
        const h = harness({ opaque: false })
        const result = await prepareAssistantImage(blobOf(png({ width: 100, height: 50 })), 'icon', h.deps, signal())
        expect(result).toMatchObject({ ok: true, ext: 'png' })
        expect(h.encodes.map((encode) => encode.type)).toEqual(['image/png'])
    })

    test('an image that already fits keeps its size', async () => {
        const h = harness({ decoded: { width: 100, height: 50 } })
        await prepareAssistantImage(blobOf(png({ width: 100, height: 50 })), 'icon', h.deps, signal())
        expect(h.draw).toHaveBeenCalledWith(expect.anything(), 100, 50)
    })

    test('the byte cap is inclusive: the cap itself passes, one byte more takes the next rung', async () => {
        const at = harness({ encodedLength: () => ICON_MAX_BYTES })
        expect((await prepareAssistantImage(blobOf(png({ width: 100, height: 50 })), 'icon', at.deps, signal())).ok).toBe(true)
        const over = harness({ encodedLength: (call) => (call === 1 ? ICON_MAX_BYTES + 1 : 10) })
        await prepareAssistantImage(blobOf(png({ width: 100, height: 50 })), 'icon', over.deps, signal())
        expect(over.encodes.map((encode) => encode.quality)).toEqual([0.86, 0.76])
        const state = harness({ encodedLength: () => STATE_MAX_BYTES })
        expect((await prepareAssistantImage(blobOf(png({ width: 100, height: 50 })), 'state', state.deps, signal())).ok).toBe(true)
    })

    test('the ladder tries three JPEG qualities, then one quality at 0.75 and 0.5, then gives up', async () => {
        const h = harness({ decoded: { width: 200, height: 100 }, encodedLength: () => ICON_MAX_BYTES + 1 })
        const result = await prepareAssistantImage(blobOf(png({ width: 200, height: 100 })), 'icon', h.deps, signal())
        expect(result).toEqual({ ok: false, reason: 'undecodable' })
        expect(h.encodes).toEqual([
            { type: 'image/jpeg', quality: 0.86, width: 200, height: 100 },
            { type: 'image/jpeg', quality: 0.76, width: 200, height: 100 },
            { type: 'image/jpeg', quality: 0.66, width: 200, height: 100 },
            { type: 'image/jpeg', quality: 0.66, width: 150, height: 75 },
            { type: 'image/jpeg', quality: 0.66, width: 100, height: 50 },
        ])
        expect(h.releases.drawn).toHaveBeenCalledTimes(3)
        expect(h.releases.decoded).toHaveBeenCalledTimes(1)
    })

    test('a transparent image tries PNG at each scale', async () => {
        const h = harness({ decoded: { width: 200, height: 100 }, opaque: false, encodedLength: () => ICON_MAX_BYTES + 1 })
        await prepareAssistantImage(blobOf(png({ width: 200, height: 100 })), 'icon', h.deps, signal())
        expect(h.encodes.map((encode) => [encode.type, encode.width])).toEqual([['image/png', 200], ['image/png', 150], ['image/png', 100]])
    })

    test('a decode that returns nothing, throws, or a draw that fails is a refusal and releases what it holds', async () => {
        expect(await prepareAssistantImage(blobOf(png({ width: 10, height: 10 })), 'icon', harness({ decoded: null }).deps, signal())).toEqual({ ok: false, reason: 'undecodable' })
        expect(await prepareAssistantImage(blobOf(png({ width: 10, height: 10 })), 'icon', harness({ decoded: 'throw' }).deps, signal())).toEqual({ ok: false, reason: 'undecodable' })
        const failing = harness({ drawFails: true })
        expect(await prepareAssistantImage(blobOf(png({ width: 10, height: 10 })), 'icon', failing.deps, signal())).toEqual({ ok: false, reason: 'undecodable' })
        expect(failing.releases.decoded).toHaveBeenCalledTimes(1)
    })

    test('an aborted signal is refused as aborted', async () => {
        const controller = new AbortController()
        controller.abort()
        expect(await prepareAssistantImage(blobOf(png({ width: 10, height: 10 })), 'icon', harness().deps, controller.signal)).toEqual({ ok: false, reason: 'aborted' })
    })

    test('two preps never overlap, a still and an animated one included', async () => {
        const order: string[] = []
        let finishFirst: () => void = () => {}
        const gate = new Promise<void>((resolve) => { finishFirst = resolve })
        const decode = vi.fn(async (blob: Blob): Promise<Decoded | null> => {
            const tag = blob.size > 200 ? 'second' : 'first'
            order.push(`start ${tag}`)
            if (tag === 'first') {
                await gate
            }
            order.push(`end ${tag}`)
            return { source: {} as CanvasImageSource, width: 64, height: 64, release: () => {} }
        })
        const h = harness()
        const deps: AssistantImageDeps = { ...h.deps, decode }
        const still = blobOf(png({ width: 64, height: 64 }))
        const animated = blobOf(animatedWebp(64, 64, [200]))
        expect(still.size).toBeLessThanOrEqual(200)
        expect(animated.size).toBeGreaterThan(200)
        const first = prepareAssistantImage(still, 'icon', deps, signal())
        const second = prepareAssistantImage(animated, 'icon', deps, signal())
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(order).toEqual(['start first'])
        finishFirst()
        await Promise.all([first, second])
        expect(order).toEqual(['start first', 'end first', 'start second', 'end second'])
    })

    test('a prep whose read rejects is a refusal and the next prep still runs', async () => {
        const broken = { size: 100, slice: () => ({ arrayBuffer: () => Promise.reject(new Error('revoked')) }), arrayBuffer: () => Promise.reject(new Error('revoked')) } as unknown as Blob
        const h = harness()
        const first = prepareAssistantImage(broken, 'icon', h.deps, signal())
        const second = prepareAssistantImage(blobOf(png({ width: 100, height: 50 })), 'icon', h.deps, signal())
        expect(await first).toEqual({ ok: false, reason: 'undecodable' })
        expect(await second).toMatchObject({ ok: true })
    })
})

/** `file` as a Blob that counts how much of it was read whole. */
function watched(bytes: Uint8Array): { file: Blob, wholeReads: () => number } {
    const real = blobOf(bytes)
    let whole = 0
    const file = {
        size: real.size,
        slice: (start?: number, end?: number) => real.slice(start, end),
        arrayBuffer: () => {
            whole += 1
            return real.arrayBuffer()
        },
    } as unknown as Blob
    return { file, wholeReads: () => whole }
}

function paddedGif(bytes: Uint8Array, padding: number): Uint8Array {
    const comment: number[] = [0x21, 0xfe]
    for (let left = padding; left > 0; left -= 255) {
        const size = Math.min(255, left)
        comment.push(size, ...new Array<number>(size).fill(0x41))
    }
    comment.push(0)
    return bytesOf(bytes.subarray(0, bytes.length - 1), comment, [0x3b])
}

const FRAME = (width: number, height: number) => ({ left: 0, top: 0, width, height })
const apng = (side: number, frames: number) => png({ width: side, height: side, declared: frames, controls: frames })

describe('T20: an animated source within the caps is stored as its original bytes', () => {
    const cases: Array<[string, Uint8Array, AssistantImageExt]> = [
        ['animated WebP', animatedWebp(64, 64, [10, 11]), 'webp'],
        ['APNG', apng(64, 3), 'png'],
        ['GIF', gif(64, 64, [FRAME(64, 64), FRAME(64, 64)]), 'gif'],
    ]

    test.each(cases)('%s: bytes equal the file, the extension follows the container, decode once, no draw', async (_name, bytes, ext) => {
        const h = harness({ decoded: { width: 64, height: 64 } })
        const result = await prepareAssistantImage(blobOf(bytes), 'icon', h.deps, signal())
        expect(result.ok).toBe(true)
        if (!result.ok) return
        expect(result.animated).toBe(true)
        expect(result.ext).toBe(ext)
        expect(Array.from(result.bytes)).toEqual(Array.from(bytes))
        expect(h.decode).toHaveBeenCalledTimes(1)
        expect(h.releases.decoded).toHaveBeenCalledTimes(1)
        expect(h.draw).not.toHaveBeenCalled()
    })

    test.each(cases)('%s: a pick hands the original bytes and extension to save and the stored key ends in it', async (_name, bytes, ext) => {
        const id = make()
        const h = harness({ decoded: { width: 64, height: 64 } })
        expect(await pickAssistantIcon(id, blobOf(bytes), h.deps)).toEqual({ ok: true, id })
        expect(h.save).toHaveBeenCalledTimes(1)
        const [savedBytes, savedExt] = h.save.mock.calls[0] as [Uint8Array, AssistantImageExt]
        expect(savedExt).toBe(ext)
        expect(Array.from(savedBytes)).toEqual(Array.from(bytes))
        const key = findAssistant(id)!.icon!
        expect(key.endsWith(`.${ext}`)).toBe(true)
        expect(isAssistantImageKey(key)).toBe(true)
    })
})

describe('T21: an oversized animated WebP or APNG is refused before it is decoded', () => {
    const big = (side: number) => [
        ['animated WebP', animatedWebp(side, side, [10])],
        ['APNG', apng(side, 2)],
    ] as const

    test.each(big(ICON_MAX_SIDE + 1))('%s over the side cap: refused, only the head read', async (_name, bytes) => {
        const { file, wholeReads } = watched(bytes)
        const h = harness()
        expect(await prepareAssistantImage(file, 'icon', h.deps, signal())).toEqual({ ok: false, reason: 'animated-too-large' })
        expect(h.decode).not.toHaveBeenCalled()
        expect(wholeReads()).toBe(0)
    })

    test('animated WebP over the byte cap is refused without a whole read; exactly the cap is accepted', async () => {
        const exact = animatedWebp(8, 8, [ANIMATED_ICON_MAX_BYTES - 68])
        expect(exact.length).toBe(ANIMATED_ICON_MAX_BYTES)
        const accepted = harness({ decoded: { width: 8, height: 8 } })
        expect((await prepareAssistantImage(blobOf(exact), 'icon', accepted.deps, signal())).ok).toBe(true)
        const over = watched(animatedWebp(8, 8, [ANIMATED_ICON_MAX_BYTES - 66]))
        const refused = harness()
        expect(await prepareAssistantImage(over.file, 'icon', refused.deps, signal())).toEqual({ ok: false, reason: 'animated-too-large' })
        expect(over.wholeReads()).toBe(0)
        expect(refused.decode).not.toHaveBeenCalled()
    })

    test('the side cap is inclusive', async () => {
        const h = harness({ decoded: { width: ICON_MAX_SIDE, height: ICON_MAX_SIDE } })
        expect((await prepareAssistantImage(blobOf(animatedWebp(ICON_MAX_SIDE, ICON_MAX_SIDE, [10])), 'icon', h.deps, signal())).ok).toBe(true)
    })

    test.each([
        ['animated WebP', (frames: number) => animatedWebp(256, 256, new Array<number>(frames).fill(2))],
        ['APNG', (frames: number) => apng(256, frames)],
    ] as const)('%s over the frame-pixel cap is refused and exactly the cap is accepted', async (_name, build) => {
        const atCap = harness({ decoded: { width: 256, height: 256 } })
        expect((await prepareAssistantImage(blobOf(build(64)), 'icon', atCap.deps, signal())).ok).toBe(true)
        const over = harness()
        expect(await prepareAssistantImage(blobOf(build(65)), 'icon', over.deps, signal())).toEqual({ ok: false, reason: 'animated-too-large' })
        expect(over.decode).not.toHaveBeenCalled()
    })

    test('the state slot allows 1024 pixels a side and 16 frames of that size', async () => {
        const atCap = harness({ decoded: { width: 1024, height: 1024 } })
        expect((await prepareAssistantImage(blobOf(animatedWebp(1024, 1024, new Array<number>(16).fill(2))), 'state', atCap.deps, signal())).ok).toBe(true)
        const over = harness()
        expect(await prepareAssistantImage(blobOf(animatedWebp(1024, 1024, new Array<number>(17).fill(2))), 'state', over.deps, signal())).toEqual({ ok: false, reason: 'animated-too-large' })
    })

    test('a file whose frames cannot be walked is refused', async () => {
        const whole = animatedWebp(8, 8, [10, 10])
        const h = harness()
        expect(await prepareAssistantImage(blobOf(whole.subarray(0, whole.length - 3)), 'icon', h.deps, signal())).toEqual({ ok: false, reason: 'animated-too-large' })
        expect(h.decode).not.toHaveBeenCalled()
    })
})

describe('T22: an oversized or unwalkable GIF is stored as a re-encoded still', () => {
    const still = async (bytes: Uint8Array, decoded: { width: number, height: number }) => {
        const h = harness({ decoded })
        const result = await prepareAssistantImage(blobOf(bytes), 'icon', h.deps, signal())
        return { h, result }
    }

    test('over the side cap', async () => {
        const { h, result } = await still(gif(300, 300, [FRAME(300, 300), FRAME(300, 300)]), { width: 300, height: 300 })
        expect(result).toMatchObject({ ok: true, ext: 'jpg', animated: false })
        expect(h.draw).toHaveBeenCalledWith(expect.anything(), ICON_MAX_SIDE, ICON_MAX_SIDE)
        expect(h.encodes).toHaveLength(1)
    })

    test('over the byte cap', async () => {
        const { h, result } = await still(paddedGif(gif(16, 16, [FRAME(16, 16)]), ANIMATED_ICON_MAX_BYTES), { width: 16, height: 16 })
        expect(result).toMatchObject({ ok: true, animated: false })
        expect(h.draw).toHaveBeenCalledTimes(1)
    })

    test('over the frame-pixel cap', async () => {
        const { h, result } = await still(gif(256, 256, new Array(65).fill(FRAME(256, 256))), { width: 256, height: 256 })
        expect(result).toMatchObject({ ok: true, animated: false })
        expect(h.draw).toHaveBeenCalledTimes(1)
    })

    test('a frame past the logical screen, and an alpha first frame as PNG', async () => {
        const bytes = gif(16, 16, [{ left: 8, top: 0, width: 16, height: 16 }])
        const h = harness({ decoded: { width: 16, height: 16 }, opaque: false })
        const result = await prepareAssistantImage(blobOf(bytes), 'icon', h.deps, signal())
        expect(result).toMatchObject({ ok: true, ext: 'png', animated: false })
    })

    test('a first frame larger than the logical screen is refused on its own pixels before any decode', async () => {
        const cases = [
            gif(16, 16, [{ left: 0, top: 0, width: 6000, height: 6000 }]),
            gif(16, 16, [{ left: 40000, top: 0, width: 20000, height: 500 }, { left: 0, top: 0, width: 16, height: 16 }]),
            // Each of these cases is over the cap only when its own operand counts: the top offset, the wide screen with
            // a tall frame, and the tall screen with a wide frame.
            gif(16, 16, [{ left: 0, top: 3000, width: 4000, height: 2000 }]),
            gif(6000, 16, [{ left: 0, top: 0, width: 16, height: 6000 }]),
            gif(16, 6000, [{ left: 0, top: 0, width: 6000, height: 16 }]),
        ]
        for (const bytes of cases) {
            const h = harness({ decoded: { width: 16, height: 16 } })
            expect(await prepareAssistantImage(blobOf(bytes), 'icon', h.deps, signal())).toEqual({ ok: false, reason: 'too-many-pixels' })
            expect(h.decode).not.toHaveBeenCalled()
        }
    })

    test('a first frame that overruns the screen but stays within the pixel cap still takes the still path', async () => {
        const h = harness({ decoded: { width: 100, height: 16 } })
        const result = await prepareAssistantImage(blobOf(gif(16, 16, [{ left: 0, top: 0, width: 100, height: 16 }])), 'icon', h.deps, signal())
        expect(result).toMatchObject({ ok: true, animated: false })
        expect(h.decode).toHaveBeenCalledTimes(1)
    })

    test('a first frame that overruns the screen vertically within the pixel cap takes the still path', async () => {
        const h = harness({ decoded: { width: 16, height: 100 } })
        const result = await prepareAssistantImage(blobOf(gif(16, 16, [{ left: 0, top: 0, width: 16, height: 100 }])), 'icon', h.deps, signal())
        expect(result).toMatchObject({ ok: true, animated: false })
        expect(h.decode).toHaveBeenCalledTimes(1)
    })

    test.each([
        ['below the screen', { left: 0, top: 10, width: 16, height: 16 }],
        ['right of the screen', { left: 10, top: 0, width: 16, height: 16 }],
    ])('a later frame %s takes the still path, not the stored original', async (_name, later) => {
        const { h, result } = await still(gif(16, 16, [FRAME(16, 16), later]), { width: 16, height: 16 })
        expect(result).toMatchObject({ ok: true, animated: false })
        expect(h.draw).toHaveBeenCalledTimes(1)
    })

    test('a GIF with no image descriptor in its header is unsupported and never decoded', async () => {
        const h = harness()
        expect(await prepareAssistantImage(blobOf(gif(16, 16, [])), 'icon', h.deps, signal())).toEqual({ ok: false, reason: 'unsupported' })
        expect(h.decode).not.toHaveBeenCalled()
    })

    test('a first frame over the pixel cap is refused when the screen is over the side cap too', async () => {
        const h = harness()
        expect(await prepareAssistantImage(blobOf(gif(300, 300, [{ left: 0, top: 0, width: 6000, height: 6000 }])), 'icon', h.deps, signal())).toEqual({ ok: false, reason: 'too-many-pixels' })
        expect(h.decode).not.toHaveBeenCalled()
    })
})

describe('T23: a still file takes the still path', () => {
    test('a WebP whose VP8X flag is clear, a plain PNG', async () => {
        for (const bytes of [riffWebp(vp8x(40, 30, false), riffChunk('VP8 ', [0, 0, 0])), png({ width: 40, height: 30 })]) {
            const h = harness({ decoded: { width: 40, height: 30 } })
            expect(await prepareAssistantImage(blobOf(bytes), 'icon', h.deps, signal())).toMatchObject({ ok: true, animated: false })
            expect(h.draw).toHaveBeenCalledTimes(1)
        }
    })

    test('an APNG whose acTL lies past the first MiB cannot be told apart from a prefix and takes the still path', async () => {
        const bytes = bytesOf(
            PNG_SIGNATURE,
            pngChunk('IHDR', [...be32(40), ...be32(30), 8, 6, 0, 0, 0]),
            pngChunk('tEXt', new Array<number>(1024 * 1024 + 16).fill(0x41)),
            pngChunk('acTL', [...be32(2), ...be32(0)]),
            pngChunk('IDAT', [0x78, 0x01, 0x01, 0, 0, 0xff, 0xff]),
            pngChunk('IEND', []),
        )
        const h = harness({ decoded: { width: 40, height: 30 } })
        expect(await prepareAssistantImage(blobOf(bytes), 'icon', h.deps, signal())).toMatchObject({ ok: true, animated: false })
        expect(h.draw).toHaveBeenCalledTimes(1)
    })
})

describe('T24: the passthrough verifies the first frame decodes at the size the header named', () => {
    const bytes = animatedWebp(64, 32, [10, 10])

    test('a decode that returns nothing or throws is undecodable and nothing is saved', async () => {
        for (const decoded of [null, 'throw'] as const) {
            const id = make()
            const h = harness({ decoded })
            expect(await pickAssistantIcon(id, blobOf(bytes), h.deps)).toEqual({ ok: false, reason: 'undecodable' })
            expect(h.save).not.toHaveBeenCalled()
            expect(Object.hasOwn(stored(id), 'icon')).toBe(false)
        }
    })

    test('a decoded size that differs from the header is undecodable; a swapped one is accepted', async () => {
        const wrong = harness({ decoded: { width: 64, height: 31 } })
        expect(await prepareAssistantImage(blobOf(bytes), 'icon', wrong.deps, signal())).toEqual({ ok: false, reason: 'undecodable' })
        expect(wrong.releases.decoded).toHaveBeenCalledTimes(1)
        const swapped = harness({ decoded: { width: 32, height: 64 } })
        expect((await prepareAssistantImage(blobOf(bytes), 'icon', swapped.deps, signal())).ok).toBe(true)
    })
})

describe('T25 (guard, passes before and after): the key the store makes for each extension is an asset path', () => {
    test.each(['png', 'jpg', 'gif', 'webp'] as const)('%s', (ext) => {
        const key = assetKeyFor('d'.repeat(64), `assistant.${ext}`)
        expect(CHAR_META_ASSET_PATH.test(key)).toBe(true)
        expect(key.endsWith(`.${ext}`)).toBe(true)
        expect(isAssistantImageKey(key)).toBe(true)
    })
})

describe('T15: pick ordering under races', () => {
    function pending(): { save: AssistantImageDeps['save'], resolve: (key: string) => void, reject: (error: Error) => void, started: Promise<void> } {
        let resolve: (key: string) => void = () => {}
        let reject: (error: Error) => void = () => {}
        let begun: () => void = () => {}
        const started = new Promise<void>((done) => { begun = done })
        const promise = new Promise<string>((ok, fail) => { resolve = ok; reject = fail })
        return { save: () => { begun(); return promise }, resolve, reject, started }
    }

    const file = () => blobOf(png({ width: 100, height: 50 }))

    test('a rejecting save writes nothing and reports save-failed', async () => {
        const id = make()
        const before = DBState.db.utilityAssistants
        const gate = pending()
        const h = harness()
        const picked = pickAssistantIcon(id, file(), { ...h.deps, save: gate.save })
        await gate.started
        gate.reject(new Error('disk full'))
        expect(await picked).toMatchObject({ ok: false, reason: 'save-failed' })
        expect(DBState.db.utilityAssistants).toBe(before)
        expect(Object.hasOwn(stored(id), 'icon')).toBe(false)
    })

    test('nothing is assigned before the save settles', async () => {
        const id = make()
        const gate = pending()
        const h = harness()
        const picked = pickAssistantStateImage(id, 'idle', file(), { ...h.deps, save: gate.save })
        await gate.started
        expect(Object.hasOwn(stored(id), 'states')).toBe(false)
        gate.resolve(KEY('k'))
        expect(await picked).toEqual({ ok: true, id })
        expect(stored(id).states).toEqual({ idle: KEY('k') })
    })

    test('a rename made while the save runs survives the assign', async () => {
        const id = make()
        const gate = pending()
        const h = harness()
        const picked = pickAssistantIcon(id, file(), { ...h.deps, save: gate.save })
        await gate.started
        expect(renameAssistant(id, 'Renamed').ok).toBe(true)
        gate.resolve(KEY('k'))
        expect(await picked).toEqual({ ok: true, id })
        expect(stored(id)).toMatchObject({ name: 'Renamed', icon: KEY('k') })
    })

    test('an assistant whose deletion begins during the save is refused and keeps no image', async () => {
        const id = make()
        const gate = pending()
        const h = harness()
        const picked = pickAssistantIcon(id, file(), { ...h.deps, save: gate.save })
        await gate.started
        markAssistantDeleting(id)
        gate.resolve(KEY('k'))
        expect(await picked).toEqual({ ok: false, reason: 'deleting' })
        clearAssistantDeleting(id)
        expect(Object.hasOwn(stored(id), 'icon')).toBe(false)
    })

    test('an abort that fires during the save assigns nothing and reports aborted', async () => {
        const id = make()
        const before = DBState.db.utilityAssistants
        const gate = pending()
        const h = harness()
        const controller = new AbortController()
        const picked = pickAssistantIcon(id, file(), { ...h.deps, save: gate.save }, controller.signal)
        await gate.started
        controller.abort()
        gate.resolve(KEY('k'))
        expect(await picked).toEqual({ ok: false, reason: 'aborted' })
        expect(DBState.db.utilityAssistants).toBe(before)
    })

    test('a refusal known up front writes and saves nothing', async () => {
        const id = make()
        for (let at = 0; at < MAX_ASSISTANT_STATE_IMAGES; at++) {
            setAssistantStateImage(id, `s${at}`, KEY('a'))
        }
        const h = harness()
        expect(await pickAssistantStateImage(id, 'extra', file(), h.deps)).toEqual({ ok: false, reason: 'state-limit' })
        expect(await pickAssistantStateImage(id, '__proto__', file(), h.deps)).toEqual({ ok: false, reason: 'bad-name' })
        expect(await pickAssistantIcon('nobody', file(), h.deps)).toEqual({ ok: false, reason: 'absent' })
        expect(h.decode).not.toHaveBeenCalled()
        expect(h.save).not.toHaveBeenCalled()
    })
})

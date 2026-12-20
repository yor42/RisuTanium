// @vitest-environment jsdom

/**
 * The shared assistant image: what renders for each key and mode, which image may animate, and the accessible name.
 *
 * MOCKED: `getFileSrc` (a data URL per key, `''` for a key with no source) and the still-frame seam (records its calls).
 * The component, the claim list and the motion preferences are real. Keys have the form `saveAsset` makes.
 * Label: all cases are diagnostics of new behaviour.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    sources: new Map<string, string>(),
    draw: vi.fn(async (_src: string, _canvas: HTMLCanvasElement, _box: number, _signal: AbortSignal): Promise<boolean> => true),
}))
vi.mock('src/ts/globalApi.svelte', () => ({ getFileSrc: async (key: string) => h.sources.get(key) ?? '' }))
vi.mock('./assistantImageStill', () => ({ drawStillFrame: h.draw }))

import AssistantImage from './AssistantImage.svelte'
import { setLowPower, setReducedMotion } from '../../ts/chatShell/motionPrefs.svelte'

const HEX = 'a'.repeat(64)
const GIF = `assets/${HEX}.gif`
const GIF2 = `assets/${'b'.repeat(64)}.gif`
const JPG = `assets/${'c'.repeat(64)}.jpg`
const DATA = 'data:image/png;base64,AAAA'
const mounted: Array<ReturnType<typeof mount>> = []

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

type Props = { imageKey: string | null, mode: 'live' | 'preview' | 'still', active?: boolean, tier?: 1 | 2 | 3, size?: number, alt?: string, fade?: boolean }

async function render(props: Props): Promise<{ root: HTMLElement, availableNow: () => boolean }> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    let available = true
    mounted.push(mount(AssistantImage, {
        target,
        props: {
            size: 64, alt: '',
            ...props,
            get available() { return available },
            set available(value: boolean) { available = value },
        },
    }))
    await settle()
    return { root: target, availableNow: () => available }
}

beforeEach(() => {
    // jsdom has no Web Animations: a transition ends at once.
    Object.defineProperty(Element.prototype, 'animate', {
        configurable: true,
        value() {
            const animation = { onfinish: null as null | (() => void), cancel() { }, finish() { animation.onfinish?.() } }
            queueMicrotask(() => animation.onfinish?.())
            return animation
        },
    })
    h.sources.clear()
    h.sources.set(GIF, DATA)
    h.sources.set(GIF2, DATA)
    h.sources.set(JPG, DATA)
    h.draw.mockReset()
    h.draw.mockResolvedValue(true)
    setLowPower(false)
    setReducedMotion('off')
})

afterEach(() => {
    while (mounted.length > 0) {
        unmount(mounted.pop()!)
    }
    document.body.innerHTML = ''
})

describe('AssistantImage', () => {
    test('a key with no source renders nothing and is unavailable', async () => {
        const { root, availableNow } = await render({ imageKey: 'assets/missing.gif', mode: 'live' })
        expect(root.querySelector('img, canvas')).toBeNull()
        expect(availableNow()).toBe(false)
    })

    test('a null key renders nothing and is unavailable', async () => {
        const { root, availableNow } = await render({ imageKey: null, mode: 'live' })
        expect(root.querySelector('img, canvas')).toBeNull()
        expect(availableNow()).toBe(false)
    })

    test('a load error renders nothing and is unavailable', async () => {
        const { root, availableNow } = await render({ imageKey: GIF, mode: 'live' })
        root.querySelector('img')!.dispatchEvent(new Event('error'))
        await settle()
        expect(root.querySelector('img, canvas')).toBeNull()
        expect(availableNow()).toBe(false)
    })

    test('a jpg key in still mode is a plain img', async () => {
        const { root } = await render({ imageKey: JPG, mode: 'still' })
        expect(root.querySelector('img')).not.toBeNull()
        expect(root.querySelector('canvas')).toBeNull()
    })

    test('a gif key in still mode is a canvas drawn by the still seam, with no img', async () => {
        const { root } = await render({ imageKey: GIF, mode: 'still' })
        expect(root.querySelector('img')).toBeNull()
        expect(root.querySelector('canvas')).not.toBeNull()
        expect(h.draw).toHaveBeenCalledTimes(1)
        expect(h.draw.mock.calls[0][0]).toBe(DATA)
    })

    test('a still draw that fails hides the image and marks it unavailable', async () => {
        h.draw.mockResolvedValue(false)
        const { availableNow } = await render({ imageKey: GIF, mode: 'still' })
        expect(availableNow()).toBe(false)
    })

    test('a live image with the live claim renders an img', async () => {
        const { root } = await render({ imageKey: GIF, mode: 'live', tier: 1 })
        expect(root.querySelector('img')).not.toBeNull()
        expect(root.querySelector('canvas')).toBeNull()
    })

    test('live under reduced motion renders no img', async () => {
        setReducedMotion('on')
        const { root } = await render({ imageKey: GIF, mode: 'live' })
        expect(root.querySelector('img')).toBeNull()
        expect(root.querySelector('canvas')).not.toBeNull()
    })

    test('two live instances render one img', async () => {
        const first = await render({ imageKey: GIF, mode: 'live', tier: 1 })
        const second = await render({ imageKey: GIF2, mode: 'live', tier: 1 })
        const total = first.root.querySelectorAll('img').length + second.root.querySelectorAll('img').length
        expect(total).toBe(1)
        expect(second.root.querySelector('img')).not.toBeNull()
    })

    test('an inactive preview is a still canvas', async () => {
        const { root } = await render({ imageKey: GIF, mode: 'preview', active: false })
        expect(root.querySelector('img')).toBeNull()
        expect(root.querySelector('canvas')).not.toBeNull()
    })

    test('the box has role img and the label; no inner element carries a name', async () => {
        const { root } = await render({ imageKey: GIF, mode: 'live', alt: 'Thinking' })
        const box = root.querySelector('[role="img"]')!
        expect(box.getAttribute('aria-label')).toBe('Thinking')
        for (const inner of box.querySelectorAll('img, canvas')) {
            expect(inner.getAttribute('alt') ?? '').toBe('')
            expect(inner.getAttribute('aria-label')).toBeNull()
        }
    })

    test('an empty alt makes the box decorative', async () => {
        const { root } = await render({ imageKey: GIF, mode: 'live', alt: '' })
        expect(root.querySelector('[role="img"]')).toBeNull()
        expect(root.firstElementChild!.getAttribute('aria-hidden')).toBe('true')
    })

    test('a changed key never shows two img elements, with fade on', async () => {
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = $state<Props & { size: number, alt: string }>({ imageKey: GIF, mode: 'live', tier: 1, size: 64, alt: 'x', fade: true })
        mounted.push(mount(AssistantImage, { target, props }))
        await settle()
        props.imageKey = GIF2
        await settle()
        expect(target.querySelectorAll('img').length).toBeLessThanOrEqual(1)
        expect(target.querySelectorAll('img').length).toBe(1)
    })
})

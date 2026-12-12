// @vitest-environment happy-dom

/**
 * The framed emotion box exists only while there is an image to show: `getEmotion` leads with a style
 * marker, so a result of one entry (or none) means no image and no frame.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

const getEmotion = vi.hoisted(() => vi.fn())
vi.mock('../../ts/util', () => ({ getEmotion }))
vi.mock('../../ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        CharEmotion: writable({}),
        ViewBoxsize: writable({ width: 192, height: 192 }),
    }
})
vi.mock('../../ts/media/charImageLookups', () => ({ useCharImageLookups: () => ({}) }))
vi.mock('./TransitionImage.svelte', () => ({ default: () => ({}) }))

import ResizeBox from './ResizeBox.svelte'

const instances: Record<string, unknown>[] = []
const targets: HTMLElement[] = []

async function render(result: string[]): Promise<HTMLElement> {
    getEmotion.mockResolvedValue(result)
    const target = document.createElement('div')
    document.body.appendChild(target)
    targets.push(target)
    instances.push(mount(ResizeBox, { target }))
    for (let i = 0; i < 6; i++) {
        await Promise.resolve()
    }
    flushSync()
    return target
}

afterEach(() => {
    for (const instance of instances.splice(0)) {
        unmount(instance)
    }
    for (const target of targets.splice(0)) {
        target.remove()
    }
})

describe('ResizeBox frame', () => {
    test('RB1 a marker with no image renders no frame and no resize handle', async () => {
        const target = await render(['normal'])
        expect(target.querySelector('.box')).toBeNull()
        expect(target.querySelector('.resize-handle')).toBeNull()
    })

    test('RB2 an empty result renders no frame', async () => {
        const target = await render([])
        expect(target.querySelector('.box')).toBeNull()
    })

    test('RB4 a marker with only empty image entries renders no frame', async () => {
        const target = await render(['normal', ''])
        expect(target.querySelector('.box')).toBeNull()
    })

    test('RB3 a marker with an image renders the frame', async () => {
        const target = await render(['normal', 'asset://a.png'])
        expect(target.querySelector('.box')).not.toBeNull()
        expect(target.querySelector('.resize-handle')).not.toBeNull()
    })
})

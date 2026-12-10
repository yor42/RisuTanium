// @vitest-environment happy-dom

/**
 * `CharListAvatar.svelte` with a library thumbnail (U-8, F1, F6). The lookup asks the thumbnail location first and falls
 * back to the avatar location when it resolves to no picture. (N) = new rule with a mutant that makes the row fail; (G) =
 * guard that may pass before and after.
 *
 * MOCKED: `getCharImage` answers per location with the real result shapes: a good `background: url(...)` style, a style with
 * an empty URL (what a failed file lookup returns), null, and the empty style of hide-all-images. `DBState` is a constant
 * object. A real asset store is not read; a device decides what a deleted asset shows.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const { getCharImageMock } = vi.hoisted(() => ({ getCharImageMock: vi.fn() }))

vi.mock('src/ts/characters', () => ({ getCharImage: getCharImageMock }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: { hideAllImages: false } } }))

import { DBState } from 'src/ts/stores.svelte'
import CharListAvatar, { resetCharListAvatarCacheForTest } from './CharListAvatar.svelte'

const goodStyle = (loc: string) => `background: url("img:${loc}");`
const failedStyle = 'background: url("");'
const THUMB = 'assets/thumb1.jpg'
const AVATAR = 'assets/avatar1.png'

/** What each location resolves to; a location not listed resolves to its good style. */
let answers: Record<string, string | null> = {}

interface Props { src: string, thumb?: string, fallbackStyle?: string, label?: string, onclick?: () => void }

let mounted: { app: Record<string, unknown>, target: HTMLElement } | null = null

function mountAvatar(props: Props): { target: HTMLElement, props: Props } {
    const reactive = $state(props)
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted = { app: mount(CharListAvatar, { target, props: reactive as never }) as Record<string, unknown>, target }
    flushSync()
    return { target, props: reactive }
}

async function settle(): Promise<void> {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve()
        flushSync()
    }
}

const askedLocations = (): string[] => getCharImageMock.mock.calls.map((call) => call[0] as string)
const styleOf = (target: HTMLElement): string => target.firstElementChild?.getAttribute('style') ?? ''

beforeEach(() => {
    resetCharListAvatarCacheForTest()
    answers = {}
    DBState.db.hideAllImages = false
    getCharImageMock.mockReset()
    getCharImageMock.mockImplementation(async (loc: string) => (loc in answers ? answers[loc] : goodStyle(loc)))
})

afterEach(async () => {
    if (mounted) {
        await unmount(mounted.app as never)
        mounted.target.remove()
        mounted = null
    }
})

describe('CharListAvatar with a library thumbnail', () => {
    test('(N) U-8 an asset-path thumbnail is the location asked, and the avatar location is not', async () => {
        const { target } = mountAvatar({ src: AVATAR, thumb: THUMB })
        await settle()
        expect(askedLocations()).toEqual([THUMB])
        expect(styleOf(target)).toBe(goodStyle(THUMB))
    })

    test('(N) U-8 a thumbnail that is not an asset path is treated as absent: the avatar location is asked', async () => {
        for (const thumb of ['data:image/jpeg;base64,AAAA', 'blob:abc', 'https://example.invalid/a.jpg', 'assets/dir/a.jpg', '../assets/a.jpg', '']) {
            getCharImageMock.mockClear()
            resetCharListAvatarCacheForTest()
            const { target } = mountAvatar({ src: AVATAR, thumb })
            await settle()
            expect(askedLocations(), thumb).toEqual([AVATAR])
            expect(styleOf(target)).toBe(goodStyle(AVATAR))
            await unmount(mounted!.app as never)
            mounted!.target.remove()
            mounted = null
        }
    })

    test('(N) U-8 F1 a thumbnail lookup that resolves to a style with an empty URL falls back to the avatar', async () => {
        answers[THUMB] = failedStyle
        const { target } = mountAvatar({ src: AVATAR, thumb: THUMB })
        await settle()
        expect(askedLocations()).toEqual([THUMB, AVATAR])
        expect(styleOf(target)).toBe(goodStyle(AVATAR))
    })

    test('(N) U-8 F1 a thumbnail lookup that resolves to null or an empty style falls back to the avatar', async () => {
        for (const miss of [null, '']) {
            getCharImageMock.mockClear()
            resetCharListAvatarCacheForTest()
            answers[THUMB] = miss
            const { target } = mountAvatar({ src: AVATAR, thumb: THUMB })
            await settle()
            expect(askedLocations()).toEqual([THUMB, AVATAR])
            expect(styleOf(target)).toBe(goodStyle(AVATAR))
            await unmount(mounted!.app as never)
            mounted!.target.remove()
            mounted = null
        }
    })

    test('(N) F1 a thumbnail with no avatar to fall back to leaves the fallback style', async () => {
        answers[THUMB] = failedStyle
        const { target } = mountAvatar({ src: '', thumb: THUMB, fallbackStyle: 'background:var(--color-selected)' })
        await settle()
        expect(askedLocations()).toEqual([THUMB])
        expect(styleOf(target)).toContain('var(--color-selected)')
    })

    test('(G) hide-all-images needs no fallback: one lookup, an empty style', async () => {
        DBState.db.hideAllImages = true
        answers[THUMB] = ''
        const { target } = mountAvatar({ src: AVATAR, thumb: THUMB })
        await settle()
        expect(askedLocations()).toEqual([THUMB])
        expect(styleOf(target)).toBe('')
    })

    test('(G) without a thumbnail the behaviour is unchanged: only the avatar location is asked', async () => {
        const { target } = mountAvatar({ src: AVATAR })
        await settle()
        expect(askedLocations()).toEqual([AVATAR])
        expect(styleOf(target)).toBe(goodStyle(AVATAR))
    })

    test('(N) F6 a thumbnail set after the avatar rendered runs the lookup again, and clearing it returns to the avatar', async () => {
        const { target, props } = mountAvatar({ src: AVATAR })
        await settle()
        expect(styleOf(target)).toBe(goodStyle(AVATAR))

        props.thumb = THUMB
        await settle()
        expect(askedLocations()).toContain(THUMB)
        expect(styleOf(target)).toBe(goodStyle(THUMB))

        props.thumb = undefined
        await settle()
        expect(styleOf(target)).toBe(goodStyle(AVATAR))
    })

    test('(N) F6 a changed thumbnail asks the new location', async () => {
        const { target, props } = mountAvatar({ src: AVATAR, thumb: THUMB })
        await settle()
        props.thumb = 'assets/thumb2.jpg'
        await settle()
        expect(askedLocations()).toEqual([THUMB, 'assets/thumb2.jpg'])
        expect(styleOf(target)).toBe(goodStyle('assets/thumb2.jpg'))
    })
})

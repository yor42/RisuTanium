// @vitest-environment jsdom

/**
 * The keep-alive tone of a backup load that copies files inside the page (`playToneForPageCopy`), against a fake audio
 * element and a fake platform. A passing test says nothing about the WebView keeping a hidden page alive or about the tone
 * being inaudible.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { inFlightKinds, resetInFlightForTest } from '../inFlightWork'
import { beginBusy, playToneForPageCopy, resetBusyActionsForTest, withBusy, type BusyHandle, type BusyKind } from './busyActions'
import { resetRestoreToneForTest } from '../../android/restoreTone'

class FakeAudio extends EventTarget {
    loop = true
    volume = 1
    muted = false
    play = vi.fn<() => Promise<void> | undefined>(() => Promise.resolve())
    pause = vi.fn()
}

const box = vi.hoisted(() => ({ android: true, audio: null as unknown, createThrows: false }))
const screen = vi.hoisted(() => ({ hold: vi.fn(), release: vi.fn() }))
const create = vi.hoisted(() => vi.fn())

vi.mock('../../storage/tauriByteTransport', () => ({ isAndroidTransport: () => box.android }))
vi.mock('../../keepAliveAudio', () => ({ createKeepAliveAudio: create }))
vi.mock('../../android/keepScreenOn', () => ({
    holdKeepScreenOn: () => {
        screen.hold()
        return screen.release
    },
}))

let audio: FakeAudio

beforeEach(() => {
    audio = new FakeAudio()
    box.android = true
    box.createThrows = false
    screen.hold.mockClear()
    screen.release.mockClear()
    create.mockReset()
    create.mockImplementation(() => {
        if (box.createThrows) {
            throw new Error('no Audio')
        }
        return audio
    })
    resetBusyActionsForTest()
    resetInFlightForTest()
    resetRestoreToneForTest()
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    resetBusyActionsForTest()
    resetInFlightForTest()
    resetRestoreToneForTest()
    vi.restoreAllMocks()
})

/** A backup load that is about to copy files inside the page. */
function beginPageCopyLoad(): BusyHandle {
    const handle = beginBusy('backupLoad')
    playToneForPageCopy(handle)
    return handle
}

describe('the tone of a backup load', () => {
    // Regression reproducer: the base played the tone as soon as the entry began, taking audio focus for a native copy too.
    test('a backup load alone creates and plays nothing', () => {
        const handle = beginBusy('backupLoad')
        expect(create).not.toHaveBeenCalled()
        expect(audio.play).not.toHaveBeenCalled()
        expect(screen.hold).toHaveBeenCalledTimes(1)
        expect(inFlightKinds()).toEqual(['restore'])
        handle.end()
        expect(audio.pause).not.toHaveBeenCalled()
    })

    // Compatibility guard: the page copy still gets the tone, released with the entry.
    test('plays once when the page copy starts and pauses once when the load ends', () => {
        const handle = beginPageCopyLoad()
        expect(create).toHaveBeenCalledTimes(1)
        expect(audio.play).toHaveBeenCalledTimes(1)
        expect(audio.pause).not.toHaveBeenCalled()

        handle.end()
        expect(audio.pause).toHaveBeenCalledTimes(1)
        handle.end()
        expect(audio.pause).toHaveBeenCalledTimes(1)
    })

    // Compatibility guard: a second call adds no hold, so one end() is enough.
    test('a second call for the same handle does not add a hold', () => {
        const handle = beginPageCopyLoad()
        playToneForPageCopy(handle)
        expect(audio.play).toHaveBeenCalledTimes(1)
        handle.end()
        expect(audio.pause).toHaveBeenCalledTimes(1)
    })

    // Compatibility guard: only a live backup-load entry takes the tone.
    test('an ended handle and an unregistered object take no hold', () => {
        const ended = beginBusy('backupLoad')
        ended.end()
        playToneForPageCopy(ended)
        playToneForPageCopy({ kind: 'backupLoad', end: () => { } })
        expect(create).not.toHaveBeenCalled()
        expect(audio.play).not.toHaveBeenCalled()
    })

    // Compatibility guard: the entry must end on a failing path too.
    test('pauses when the work throws', async () => {
        await expect(withBusy('backupLoad', async (handle) => {
            playToneForPageCopy(handle)
            throw new Error('restore failed')
        })).rejects.toThrow('restore failed')
        expect(audio.play).toHaveBeenCalledTimes(1)
        expect(audio.pause).toHaveBeenCalledTimes(1)
    })

    // Compatibility guard that also kills a mutant dropping the kind condition.
    test.each<BusyKind>(['charImage', 'charEmotion', 'groupImage', 'assetAdd', 'imageAdd', 'import', 'export', 'backupSave', 'cleanup', 'hypaBulk', 'mcpWrite', 'themePack', 'skillLibrary', 'sync'])('%s never plays', (kind) => {
        const handle = beginBusy(kind)
        playToneForPageCopy(handle)
        handle.end()
        expect(create).not.toHaveBeenCalled()
        expect(audio.play).not.toHaveBeenCalled()
    })

    // Compatibility guard that also kills a mutant dropping the platform gate.
    test('off Android nothing is created or played', () => {
        box.android = false
        beginPageCopyLoad().end()
        expect(create).not.toHaveBeenCalled()
        expect(audio.play).not.toHaveBeenCalled()
    })

    test('overlapping loads play once and pause after the last one', () => {
        const first = beginPageCopyLoad()
        const second = beginPageCopyLoad()
        expect(audio.play).toHaveBeenCalledTimes(1)
        first.end()
        expect(audio.pause).not.toHaveBeenCalled()
        second.end()
        expect(audio.pause).toHaveBeenCalledTimes(1)
    })

    // Compatibility guard: a refused tone leaves the entry, its restore token and its screen hold intact.
    test('a rejected play does not touch the entry, the token or the screen hold', async () => {
        const rejected = Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }))
        const caught = vi.spyOn(rejected, 'catch')
        audio.play.mockReturnValue(rejected)
        const handle = beginPageCopyLoad()
        expect(caught).toHaveBeenCalledTimes(1)
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(inFlightKinds()).toEqual(['restore'])
        expect(screen.hold).toHaveBeenCalledTimes(1)
        expect(console.warn).toHaveBeenCalledTimes(1)
        handle.end()
        expect(inFlightKinds()).toEqual([])
        expect(screen.release).toHaveBeenCalledTimes(1)
    })

    test('an abort from our own pause is silent', async () => {
        audio.play.mockReturnValue(Promise.reject(Object.assign(new Error('interrupted'), { name: 'AbortError' })))
        beginPageCopyLoad().end()
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(console.warn).not.toHaveBeenCalled()
    })

    test.each([
        ['play returns nothing', () => audio.play.mockReturnValue(undefined)],
        ['play throws', () => audio.play.mockImplementation(() => { throw new Error('sync') })],
        ['the element cannot be created', () => { box.createThrows = true }],
    ])('%s: the entry, token and screen hold survive', (_name, arrange) => {
        arrange()
        const handle = beginPageCopyLoad()
        expect(inFlightKinds()).toEqual(['restore'])
        expect(screen.hold).toHaveBeenCalledTimes(1)
        handle.end()
        expect(inFlightKinds()).toEqual([])
        expect(screen.release).toHaveBeenCalledTimes(1)
    })

    test('a failed creation is retried by the next load', () => {
        box.createThrows = true
        beginPageCopyLoad().end()
        box.createThrows = false
        beginPageCopyLoad().end()
        expect(audio.play).toHaveBeenCalledTimes(1)
    })

    test('one element serves every load, and an OS pause is not answered with a new play', () => {
        beginPageCopyLoad().end()
        const handle = beginPageCopyLoad()
        expect(create).toHaveBeenCalledTimes(1)
        expect(audio.play).toHaveBeenCalledTimes(2)
        audio.dispatchEvent(new Event('pause'))
        expect(audio.play).toHaveBeenCalledTimes(2)
        handle.end()
    })

    test('the page ending pauses once and a late end cannot unbalance the next load', () => {
        const handle = beginPageCopyLoad()
        window.dispatchEvent(new Event('pagehide'))
        expect(audio.pause).toHaveBeenCalledTimes(1)
        handle.end()
        expect(audio.pause).toHaveBeenCalledTimes(1)
        beginPageCopyLoad().end()
        expect(audio.play).toHaveBeenCalledTimes(2)
    })

    test('volume and muting are left as the factory made them', () => {
        const handle = beginPageCopyLoad()
        expect(audio.volume).toBe(1)
        expect(audio.muted).toBe(false)
        expect(audio.loop).toBe(true)
        handle.end()
    })
})

// @vitest-environment jsdom

/** The real keep-alive element is what the restore tone plays; only the platform and the browser constructor are faked. */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { holdRestoreTone, resetRestoreToneForTest } from './restoreTone'

vi.mock('../storage/tauriByteTransport', () => ({ isAndroidTransport: () => true }))

const played: { src: string, loop: boolean }[] = []
let pauses = 0

beforeEach(() => {
    resetRestoreToneForTest()
    played.length = 0
    pauses = 0
    vi.stubGlobal('Audio', class {
        loop = false
        constructor(public src: string) { }
        play() {
            played.push({ src: this.src, loop: this.loop })
            return Promise.resolve()
        }
        pause() {
            pauses += 1
        }
    })
    URL.createObjectURL = vi.fn(() => 'blob:keep-alive')
})

afterEach(() => {
    resetRestoreToneForTest()
    vi.unstubAllGlobals()
})

test('the tone is the looping keep-alive clip', () => {
    holdRestoreTone()()
    expect(played).toEqual([{ src: 'blob:keep-alive', loop: true }])
})

test('a release counts once: a second call of the same release leaves another hold playing', () => {
    const first = holdRestoreTone()
    const second = holdRestoreTone()
    first()
    first()
    expect(pauses).toBe(0)
    second()
    expect(pauses).toBe(1)
})

// The lorebook find and replace core and its worker client. The worker is a double at its seam: nothing here runs a
// catastrophic pattern, and a fake timer stands in for the deadline, so no result proves real worker timing.
import { describe, expect, test, vi } from 'vitest'
import { createLoreRegexHandler, type LoreRegexReply, type LoreRegexRequest } from '../loreRegex.worker'
import { runLoreRegex, type LoreRegexPort } from '../loreRegexClient'
import { compileLoreRegex, replaceInTexts } from '../loreRegexCore'

export interface FakePort extends LoreRegexPort {
    terminated: number
    posted: LoreRegexRequest[]
}

/** A port that answers every post through the real worker handler, one microtask later. */
export function answeringPort(): FakePort {
    let onReply: ((reply: LoreRegexReply) => void) | null = null
    const handle = createLoreRegexHandler((reply) => onReply?.(reply))
    const port: FakePort = {
        terminated: 0,
        posted: [],
        post: (request) => {
            port.posted.push(request)
            queueMicrotask(() => handle(request))
        },
        listen: (reply) => {
            onReply = reply
        },
        terminate: () => {
            port.terminated++
        },
    }
    return port
}

/** A port that never answers, like a worker stuck in a backtracking pattern. */
export function silentPort(): FakePort {
    const port: FakePort = {
        terminated: 0,
        posted: [],
        post: (request) => {
            port.posted.push(request)
        },
        listen: () => {},
        terminate: () => {
            port.terminated++
        },
    }
    return port
}

export function fakeTimer(): { schedule: (ms: number, fire: () => void) => () => void; fire: () => void; ms: () => number | null; cancelled: () => boolean } {
    let pending: (() => void) | null = null
    let last: number | null = null
    let cancelled = false
    return {
        schedule: (ms, fire) => {
            pending = fire
            last = ms
            return () => {
                cancelled = true
            }
        },
        fire: () => pending?.(),
        ms: () => last,
        cancelled: () => cancelled,
    }
}

describe('replaceInTexts', () => {
    const spec = (pattern: string, replacement = '', flags = '') => ({ pattern, flags, replacement })

    test('replaces every match (g is forced) and counts them', () => {
        expect(replaceInTexts(['a-a-a', 'b'], spec('a', 'x'))).toEqual({ results: ['x-x-x', 'b'], matchCount: 3 })
    })

    test('the i flag and a $1 reference behave as String.prototype.replace', () => {
        expect(replaceInTexts(['Hello World'], spec('(hello) (world)', '$2 $1', 'i'))).toEqual({ results: ['World Hello'], matchCount: 1 })
    })

    test('m anchors every line, s lets a dot cross lines, u reads code points', () => {
        expect(replaceInTexts(['a\nb'], spec('^', '> ', 'm'))).toEqual({ results: ['> a\n> b'], matchCount: 2 })
        expect(replaceInTexts(['a\nb'], spec('a.b', 'X', 's'))).toEqual({ results: ['X'], matchCount: 1 })
        expect(replaceInTexts(['\u{1F600}'], spec('^.$', 'X', 'u'))).toEqual({ results: ['X'], matchCount: 1 })
    })

    test('an empty pattern and a flag outside g i m s u are refused', () => {
        expect(replaceInTexts(['a'], spec(''))).toEqual({ invalid: 'empty' })
        // Mutant killed: accepting the sticky flag, which would make a replace match only at the start.
        expect(replaceInTexts(['a'], spec('a', 'x', 'y'))).toEqual({ invalid: 'flags' })
    })

    test('a pattern that does not compile is refused with the engine message', () => {
        const out = replaceInTexts(['a'], spec('(', 'x'))
        expect('invalid' in out && out.invalid.length > 0).toBe(true)
        expect(compileLoreRegex('(', '')).toHaveProperty('invalid')
    })

    test('no match returns the same strings and a zero count', () => {
        expect(replaceInTexts(['abc', ''], spec('z', 'x'))).toEqual({ results: ['abc', ''], matchCount: 0 })
    })
})

describe('runLoreRegex', () => {
    const pattern = { pattern: 'a', flags: '', replacement: 'b' }

    test('an answered job returns the results and terminates its worker', async () => {
        const port = answeringPort()
        const out = await runLoreRegex(['aa', 'c'], pattern, { spawn: () => port })
        expect(out).toEqual({ results: ['bb', 'c'], matchCount: 2 })
        expect(port.terminated).toBe(1)
    })

    test('T7a-N3: an invalid pattern is refused and no worker is spawned', async () => {
        const spawn = vi.fn(() => answeringPort())
        // Mutant killed: spawning first and letting the worker report the bad pattern.
        expect(await runLoreRegex(['a'], { pattern: '(', flags: '', replacement: '' }, { spawn })).toHaveProperty('invalid')
        expect(await runLoreRegex(['a'], { pattern: '', flags: '', replacement: '' }, { spawn })).toEqual({ invalid: 'empty' })
        expect(spawn).not.toHaveBeenCalled()
    })

    test('T7a-N3: a worker that never answers is cancelled at the deadline and terminated', async () => {
        const port = silentPort()
        const timer = fakeTimer()
        const running = runLoreRegex(['a'.repeat(40) + '!'], { pattern: '(a+)+$', flags: '', replacement: 'x' }, { spawn: () => port, schedule: timer.schedule })
        expect(timer.ms()).toBe(2000)
        timer.fire()
        // Mutant killed: returning after the deadline without terminating, or running the core in the page thread.
        expect(await running).toEqual({ cancelled: 'timeout' })
        expect(port.terminated).toBe(1)
        expect(port.posted).toHaveLength(1)
    })

    test('a late reply after the deadline changes nothing', async () => {
        const port = silentPort()
        let reply: ((r: LoreRegexReply) => void) | null = null
        port.listen = (onReply) => {
            reply = onReply
        }
        const timer = fakeTimer()
        const running = runLoreRegex(['a'], pattern, { spawn: () => port, schedule: timer.schedule })
        timer.fire()
        reply!({ id: port.posted[0].id, kind: 'done', results: ['b'], matchCount: 1 })
        expect(await running).toEqual({ cancelled: 'timeout' })
        expect(port.terminated).toBe(1)
    })

    test('an abort cancels the job and terminates the worker; an already aborted signal spawns nothing', async () => {
        const port = silentPort()
        const controller = new AbortController()
        const running = runLoreRegex(['a'], pattern, { spawn: () => port, signal: controller.signal, schedule: fakeTimer().schedule })
        controller.abort()
        expect(await running).toEqual({ cancelled: 'abort' })
        expect(port.terminated).toBe(1)
        const spawn = vi.fn(() => silentPort())
        expect(await runLoreRegex(['a'], pattern, { spawn, signal: controller.signal })).toEqual({ cancelled: 'abort' })
        expect(spawn).not.toHaveBeenCalled()
    })

    test('a page without workers fails as unavailable instead of running in-thread', async () => {
        expect(await runLoreRegex(['a'], pattern, { spawn: () => null })).toEqual({ failed: 'unavailable' })
    })

    test('a worker error fails the job and terminates the worker', async () => {
        const port = silentPort()
        let fail: (() => void) | null = null
        port.listen = (_reply, onFailure) => {
            fail = onFailure
        }
        const running = runLoreRegex(['a'], pattern, { spawn: () => port, schedule: fakeTimer().schedule })
        fail!()
        expect(await running).toEqual({ failed: 'worker' })
        expect(port.terminated).toBe(1)
    })
})

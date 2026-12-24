// T35, display half (the prompt-time `runVar` half belongs to the next stage, MC-15820): a synthetic card first message
// shaped like the heaviest real card census, built by the same steps a card author uses (braces assembled by
// `unicodedecode` into temp vars, computed `#each` headers, `#when` and `range`, many temp-var reads and writes of
// prompt-style variables). It must take the engine path with no refusal and equal the fork; the format re-read case
// `{{date::YYYY MMMM}}` in April is refused.
// REAL: the wasm, loader, engine, host, router and the fork parser. MOCKED: the database, the stores and the asset URL.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { bootRealEngine, displayOptions, pinClock, resetWorld, unpinClock, world, type RealEngine } from 'src/ts/parser/rcbs/tests/realEngine.test-helpers'

vi.mock('@panpka/rapidcbs/rcbs.wasm?url', async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.wasmUrl())
vi.mock(import('src/ts/storage/database.svelte'), async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.database() as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/globalApi.svelte'), async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.globalApi())
vi.mock(import('src/ts/stores.svelte'), async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.stores() as unknown as typeof import('src/ts/stores.svelte'))

let rt: RealEngine

beforeAll(async () => {
    pinClock()
    rt = await bootRealEngine()
}, 60_000)

afterAll(() => {
    rt.loader.sync(undefined)
    unpinClock()
})

beforeEach(() => {
    resetWorld()
    rt.cache.clearCache()
    rt.breaker.resetBreaker()
})

afterEach(() => {
    expect(rt.loader.rcbsLoaderState()).toBe('ready')
})

const BRACE_OPEN = '{{unicodedecode::123}}'
const BRACE_CLOSE = '{{unicodedecode::125}}'

// The card's first message, assembled from the parts the real card has: a block that defines two assembled brace temp
// vars, a state section of prompt variables (written with `setvar`, which a display parse removes), a computed `#each`
// over a `range`, `#when` rows over the chat index, many temp-var reads, and a status panel that prints single braces.
function grayhallShapedFirstMessage(rows: number): string {
    const parts: string[] = []
    parts.push(`{{settempvar::lb::${BRACE_OPEN}}}{{settempvar::rb::${BRACE_CLOSE}}}`)
    // Single braces only: two glued ones would be an opener, and the card's output holds none.
    parts.push('{{setvar::fs_head::1}}{{setvar::fs_prev_p1::{{getvar::fs_head}}}}')
    for (let i = 0; i < rows; i++) {
        parts.push(`{{settempvar::row${i}::${i}}}`)
        parts.push(`{{setvar::fs_p${i}_$ammo::{{? {{tempvar::row${i}}}+8}}}}`)
    }
    parts.push('{{#each {{range::[4]}} as i}}[{{slot::i}}:{{#when::{{slot::i}}::>::1}}hi{{:else}}lo{{/when}}]{{/each}}')
    parts.push('{{#when::{{chatindex}}::>::-1}}idx{{/when}}')
    parts.push('{{#when::{{getvar::fs_head}}::is::null}}fresh{{:else}}cont{{/when}}')
    parts.push('{{max::2::{{tempvar::row1}}}} {{trim::  padded  }} {{lastusermessage}}')
    for (let i = 0; i < rows; i++) {
        parts.push(`{{tempvar::row${i}}}${rows > 1 ? ',' : ''}`)
    }
    parts.push('{{tempvar::lb}}x{{tempvar::rb}}')
    parts.push('<div style="color:red">{{user}} / {{char}}</div>')
    return parts.join('\n')
}

// The card as stored: the first message is a string field of the character, read back as the chat's first message.
function storedFirstMessage(rows: number): string {
    world.char.firstMessage = grayhallShapedFirstMessage(rows)
    return world.char.firstMessage
}

describe('T35 the Grayhall-shaped display', () => {
    // Regression reproducer for M63 (a superseded row reinstated sends the fixture to the fork, so there is no engine
    // attempt) and M-S4g (the options row tests the incremented depth, so every first-level parse is refused).
    test('the fixture takes the engine path with no refusal and equals the fork', () => {
        const message = storedFirstMessage(60)
        const options = displayOptions({ chara: world.char as never, cbsConditions: { firstmsg: true, chatRole: null } })
        const fork = rt.fork(message, options)
        const { out, attempt } = rt.attemptOf(message, options)
        expect(attempt).toEqual({ ok: true, out })
        expect(out).toBe(fork)
        expect(out).not.toContain('{{')
        // The computed #each, the #when rows and the single braces assembled by unicodedecode are all rendered.
        expect(out).toContain('[0:lo][1:lo][2:hi][3:hi]')
        expect(out).toContain('fresh')
        expect(out).toContain('{x}')
    })

    test('a chain of larger sizes stays on the engine path and equal', () => {
        for (const rows of [1, 10, 120]) {
            const message = storedFirstMessage(rows)
            const options = displayOptions({ chara: world.char as never })
            const fork = rt.fork(message, options)
            const { out, attempt } = rt.attemptOf(message, options)
            expect(attempt?.ok, `rows ${rows}`).toBe(true)
            expect(out).toBe(fork)
        }
    })

    test('the engine path never wrote a chat variable (a display parse removes the writes)', () => {
        const message = storedFirstMessage(20)
        rt.attemptOf(message, displayOptions({ chara: world.char as never }))
        expect(Object.keys(world.char.chats[0].scriptstate)).toEqual([])
    })

    // Regression reproducer for M64 (the date pre-route and the tap removed together): the engine would re-read the
    // format and print `2026 PMpril`; the router refuses the template and the fork prints the month name.
    test('{{date::YYYY MMMM}} in an April clock is refused and equals the fork', () => {
        const options = displayOptions({ chara: world.char as never })
        const fork = rt.fork('{{date::YYYY MMMM}}', options)
        expect(fork).toBe('2026 April')
        const { out, attempt } = rt.attemptOf('{{date::YYYY MMMM}}', options)
        expect(attempt).toEqual({ ok: false, kind: 'host-text', stage: 'template' })
        expect(out).toBe('2026 April')
    })

    test('the same format inside the fixture sends the whole message to the fork', () => {
        const message = storedFirstMessage(10) + '\n{{date::YYYY MMMM}}'
        const options = displayOptions({ chara: world.char as never })
        const { out, attempt } = rt.attemptOf(message, options)
        expect(attempt).toEqual({ ok: false, kind: 'host-text', stage: 'template' })
        expect(out).toBe(rt.fork(message, options))
        expect(out).toContain('2026 April')
    })
})

// @vitest-environment jsdom
/**
 * The `slotAllowed` prop: `{{slot}}` is valid in a prompt item's inner format and still warned about in every other field.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
import type { LongTextWritePort } from '../../ts/studio/longText/fieldWrite'
import { createMacroIndex, type MacroEntry } from '../../ts/studio/longText/macroIndex'
import { setMacroIndexForTests } from '../../ts/studio/longText/macroIndexService'
import { setTokenCounterForTests } from '../../ts/studio/longText/tokenService'
import LongTextField from './LongTextField.svelte'

// A language table that answers every key with the key, so the real locale and what it imports stay out of the test.
vi.mock('../../lang', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    const base = helpers.studioLanguageMock()
    const withArguments = (key: string) => (...args: (string | number)[]) => `${key}(${args.join(',')})`
    const own: Record<string, unknown> = {}
    for (const key of ['ltTokens', 'ltTokensEst', 'ltTokEstOnline', 'ltTokEstUnavailable', 'ltTokEstError', 'ltProblemCount', 'ltProblemsShowAll', 'ltProblemLine', 'ltProblemFix', 'cbsUnclosed', 'cbsStrayBlockClose', 'cbsNotABlock', 'ltMacroMatches', 'ltTokensVaries']) own[key] = withArguments(key)
    own.ltMacroRows = new Proxy({}, { get: (_target, id) => typeof id === 'string' ? `row:${id}` : undefined })
    return { language: new Proxy(base, { get: (target, key) => typeof key === 'string' && key in own ? own[key] : Reflect.get(target, key) }) }
})
vi.mock('../../ts/stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('../../ts/studio/studioScreen.svelte', () => ({ studioScreen: { layout: 'wide' }, setStudioNotice: vi.fn() }))
vi.mock('../../ts/studio/studioBack.svelte', () => ({ registerStudioBackLayer: () => {} }))

interface Fixture {
    owner: { value: string }
    writes: string[]
    results: (StudioResult | null)[]
    port: LongTextWritePort
}

function fixture(stored: string): Fixture {
    const owner = $state({ value: stored })
    const writes: string[] = []
    return {
        owner,
        writes,
        results: [],
        port: {
            read: () => owner.value,
            write: (value) => {
                writes.push(value)
                owner.value = value
                return { ok: true }
            },
            closeStep: () => {},
        },
    }
}

let mounted: ReturnType<typeof mount>[] = []
let hosts: HTMLElement[] = []

// `slotAllowed` is left out of the props when the cell is about the default.
function mountField(fix: Fixture, slotAllowed?: boolean): { area: HTMLTextAreaElement, host: HTMLElement } {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = mount(LongTextField, {
        target: host,
        props: {
            port: fix.port,
            part: 'studio-lt-test-field',
            label: 'Field',
            kind: 'advanced',
            mode: 'cbs',
            editable: true,
            busy: false,
            fieldClass: 'w-full',
            ...(slotAllowed === undefined ? {} : { slotAllowed }),
            onresult: (result: StudioResult | null) => fix.results.push(result),
        },
    })
    mounted.push(app)
    hosts.push(host)
    flushSync()
    return { area: host.querySelector('textarea[data-part="studio-lt-test-field"]') as HTMLTextAreaElement, host }
}


beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    setMacroIndexForTests(createMacroIndex(['char', 'user', 'slot'].map(macroEntry)))
    setTokenCounterForTests({ request: async (_key, text) => ({ kind: 'app-count', count: text.length, tokenizer: 'o200k_base', model: 'M' }) })
})

afterEach(async () => {
    setTokenCounterForTests(null)
    setMacroIndexForTests(null)
    for (const app of mounted.splice(0)) await unmount(app)
    for (const host of hosts.splice(0)) host.remove()
    vi.useRealTimers()
})

function macroEntry(name: string): MacroEntry {
    return { name, aliases: [], summary: name, usage: null, docOnly: false, internalOnly: false, blockSyntax: false, deprecated: null }
}

async function problemsAfterCheck(slotAllowed?: boolean): Promise<string | undefined> {
    const { host } = mountField(fixture('{{slot}}'), slotAllowed)
    for (let step = 0; step < 8; step += 1) {
        vi.advanceTimersByTime(250)
        for (let turn = 0; turn < 6; turn += 1) await Promise.resolve()
        flushSync()
    }
    return host.querySelector('[data-part="studio-lt-problem-count"]')?.textContent ?? undefined
}

describe('slotAllowed', () => {
    test('a field that allows slots shows no warning for {{slot}}', async () => {
        expect(await problemsAfterCheck(true)).toBeUndefined()
    })
    test('the default field still warns about {{slot}}', async () => {
        expect(await problemsAfterCheck()).toBe('ltProblemCount(1)')
        expect(await problemsAfterCheck(false)).toBe('ltProblemCount(1)')
    })
})

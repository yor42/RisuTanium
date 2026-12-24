// @vitest-environment jsdom
/**
 * I10: classifying a proposed background and mounting the list loads nothing that could run the text: not the parser,
 * CBS, scripts, inlays or the stores. The CBS identity check is the shared leaf predicate and receives the raw text.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

const loaded = vi.hoisted(() => ({ names: [] as string[] }))

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/parser/parser.svelte', () => { loaded.names.push('parser.svelte'); return {} })
vi.mock('src/ts/cbs', () => { loaded.names.push('cbs'); return {} })
vi.mock('src/ts/process/scripts', () => { loaded.names.push('process/scripts'); return {} })
vi.mock('src/ts/process/files/inlays', () => { loaded.names.push('process/files/inlays'); return {} })
vi.mock('src/ts/stores.svelte', () => { loaded.names.push('stores.svelte'); return {} })
vi.mock('src/ts/parser/cbsIdentity', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/parser/cbsIdentity')>()
    return { isCbsIdentityText: vi.fn(actual.isCbsIdentityText) }
})

import IrisMarkupList from 'src/lib/Others/IrisMarkupList.svelte'
import { isCbsIdentityText } from 'src/ts/parser/cbsIdentity'
import { classifyBackground } from '../irisMarkup'

const HEX = (text: string): string => Buffer.from(text).toString('hex')

const FIXTURES = [
    '<script>x</script><iframe></iframe><form></form><style></style><img src="https://h.invalid/a.png"><risu-style>00</risu-style>',
    '{{user}} {#if 1}x{/if} <user>',
    '<risu-style>' + HEX('.a::after{content:"{{user}}"}') + '</risu-style>',
    '<a href="java\u000Cscript:x()">y</a>',
    '<tool_call>$&</tool_call>',
    '<div>plain</div>',
]

const mounted: object[] = []

afterEach(async () => {
    for (const instance of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.innerHTML = ''
})

describe('T13 the classifier and the list load nothing that runs text', () => {
    test('(a) no parser, CBS, script, inlay or store module loads while every fixture is classified and the list is mounted', () => {
        for (const text of FIXTURES) {
            classifyBackground(text)
            for (const kind of ['character', 'module'] as const) {
                const target = document.createElement('div')
                document.body.appendChild(target)
                mounted.push(mount(IrisMarkupList, { target, props: { text, kind } }))
                flushSync()
            }
        }
        expect(loaded.names).toEqual([])
    })

    test('(b) the shared leaf predicate is called with the raw text', () => {
        const raw = '<a href="java\u000Cscript:x()">{{user}}</a>'
        vi.mocked(isCbsIdentityText).mockClear()
        classifyBackground(raw)
        expect(vi.mocked(isCbsIdentityText)).toHaveBeenCalledWith(raw)
    })

    test('control: the recorders do fire when a forbidden module is imported', async () => {
        await import('src/ts/cbs')
        expect(loaded.names).toEqual(['cbs'])
    })
})

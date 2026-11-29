// @vitest-environment happy-dom

/**
 * `OobaSettings.svelte` mounts the chat format block exactly once in instruction mode and not at all otherwise.
 * Compatibility guard for the classic placement: it passes on the base and after the predicates move to
 * `providerPlacement.ts`. MOCKED: the page store and the chat format block, which counts its mounts.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({ chatFormat: 0 }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/lib/UI/Accordion.svelte', () => ({ default: (anchor: unknown, props: { children?: (anchor: unknown) => void }) => { props.children?.(anchor) } }))
vi.mock('./ChatFormatSettings.svelte', () => ({ default: () => { h.chatFormat += 1 } }))

import { DBState } from 'src/ts/stores.svelte'
import OobaSettings from './OobaSettings.svelte'

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

function mountBlock(instructionMode: boolean): void {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(OobaSettings, { target, props: { instructionMode } }) as unknown as Record<string, unknown>
    mounted.push({ app, target })
    flushSync()
}

beforeEach(() => {
    h.chatFormat = 0
    DBState.db = { reverseProxyOobaArgs: { mode: 'instruct' } } as unknown as Database
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

describe('the Ooba block and the chat format block', () => {
    test('instruction mode mounts the chat format block once', () => {
        mountBlock(true)
        expect(h.chatFormat).toBe(1)
    })

    test('the proxy mode mounts none', () => {
        mountBlock(false)
        expect(h.chatFormat).toBe(0)
    })
})

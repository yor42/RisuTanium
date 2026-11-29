// @vitest-environment happy-dom

/**
 * `OpenrouterSettings.svelte` mounts the chat format block once while the instruct prompt is on and not at all while it
 * is off. Compatibility guard for the classic placement: it passes on the base and after the predicates move to
 * `providerPlacement.ts`. MOCKED: the page store, the provider list fetch, the provider list picker and the chat format
 * block, which counts its mounts.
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
vi.mock(import('src/ts/model/openrouter'), () => ({
    getOpenRouterProviders: vi.fn(async () => []),
}) as unknown as typeof import('src/ts/model/openrouter'))
vi.mock('src/lib/UI/OpenrouterProviderList.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/Accordion.svelte', () => ({ default: (anchor: unknown, props: { children?: (anchor: unknown) => void }) => { props.children?.(anchor) } }))
vi.mock('./ChatFormatSettings.svelte', () => ({ default: () => { h.chatFormat += 1 } }))

import { DBState } from 'src/ts/stores.svelte'
import OpenrouterSettings from './OpenrouterSettings.svelte'

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

function mountBlock(useInstructPrompt: boolean): void {
    DBState.db = {
        useInstructPrompt,
        openrouterFallback: false,
        openrouterMiddleOut: false,
        openrouterProvider: { order: [], only: [], ignore: [] },
    } as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(OpenrouterSettings, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ app, target })
    flushSync()
}

beforeEach(() => {
    h.chatFormat = 0
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

describe('the OpenRouter block and the chat format block', () => {
    test('the instruct prompt on mounts the chat format block once', () => {
        mountBlock(true)
        expect(h.chatFormat).toBe(1)
    })

    test('the instruct prompt off mounts none', () => {
        mountBlock(false)
        expect(h.chatFormat).toBe(0)
    })
})

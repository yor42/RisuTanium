// @vitest-environment jsdom

/**
 * The Import button of the trigger editor in `TriggerV2List.svelte` picks its file through the shared single-file
 * picker (`selectSingleFile(['json'])`), not through a private file input. A picked array of well-formed triggers is
 * appended; a closed chooser changes nothing and logs nothing; an array with a malformed trigger appends nothing.
 * Mounts the REAL component; mocks follow `TriggerV2List.valueNames.svelte.test.ts`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const { selectSingleFileSpy } = vi.hoisted(() => ({
    selectSingleFileSpy: vi.fn<(extensions: string[]) => Promise<{ name: string, data: Uint8Array } | null>>(async () => null),
}))

vi.mock(import('src/ts/process/triggers'), () => ({
    displayAllowList: ['v2GetDisplayState', 'v2SetDisplayState'],
    requestAllowList: ['v2GetRequestState'],
}) as unknown as typeof import('src/ts/process/triggers'))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    const selId = $state({ selId: 0 })
    return {
        DBState: state,
        selIdState: selId,
        alertStore: writable({ type: 'none', msg: '' }),
        disableHighlight: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/alert'), () => ({
    alertMd: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/util'), () => ({
    sleep: vi.fn(async () => {}),
    selectSingleFile: selectSingleFileSpy,
}) as unknown as typeof import('src/ts/util'))

import { language } from 'src/lang'
import type { triggerscript } from 'src/ts/process/triggers'
import TriggerV2List from './TriggerV2List.svelte'

let mountedTargets: HTMLElement[] = []
let mountedInstances: unknown[] = []
let errorSpy: ReturnType<typeof vi.spyOn>

/** Mounts the list with a header and one trigger, opens the trigger editor and returns the list and its Import button. */
function show(): { value: triggerscript[], importButton: HTMLButtonElement } {
    const value: triggerscript[] = [
        { comment: 'header', type: 'manual', conditions: [], effect: [] },
        { comment: 'trigger', type: 'manual', conditions: [], effect: [] },
    ]
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedTargets.push(target)
    mountedInstances.push(mount(TriggerV2List, { target, props: { value } }))
    flushSync()
    target.querySelector<HTMLButtonElement>('button')!.click()
    flushSync()
    const importButton = document.body.querySelector<HTMLButtonElement>(`button[aria-label="${language.import}"]`)!
    return { value, importButton }
}

function jsonFile(payload: unknown): { name: string, data: Uint8Array } {
    return { name: 'triggers.json', data: new TextEncoder().encode(JSON.stringify(payload)) }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
    selectSingleFileSpy.mockReset()
    selectSingleFileSpy.mockResolvedValue(null)
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(async () => {
    errorSpy.mockRestore()
    for (const instance of mountedInstances) {
        await unmount(instance as never).catch(() => {})
    }
    mountedTargets.forEach((t) => t.remove())
    mountedInstances = []
    mountedTargets = []
    document.body.replaceChildren()
})

describe('TriggerV2List Import picks through the shared picker', () => {
    test('regression: the button asks the shared picker for json and appends a well-formed trigger', async () => {
        selectSingleFileSpy.mockResolvedValue(jsonFile([{ comment: 'imported', type: 'manual', conditions: [], effect: [] }]))
        const { value, importButton } = show()

        importButton.click()
        await settle()

        expect(selectSingleFileSpy).toHaveBeenCalledTimes(1)
        expect(selectSingleFileSpy).toHaveBeenCalledWith(['json'])
        expect(value.map((trigger) => trigger.comment)).toEqual(['header', 'trigger', 'imported'])
    })

    test('guard: a closed chooser changes nothing and logs nothing', async () => {
        selectSingleFileSpy.mockResolvedValue(null)
        const { value, importButton } = show()

        importButton.click()
        await settle()

        expect(selectSingleFileSpy).toHaveBeenCalledTimes(1)
        expect(value).toHaveLength(2)
        expect(errorSpy).not.toHaveBeenCalled()
    })

    test('guard: an array with a trigger that lacks effect appends nothing', async () => {
        selectSingleFileSpy.mockResolvedValue(jsonFile([
            { comment: 'ok', type: 'manual', conditions: [], effect: [] },
            { comment: 'bad', type: 'manual', conditions: [] },
        ]))
        const { value, importButton } = show()

        importButton.click()
        await settle()

        expect(selectSingleFileSpy).toHaveBeenCalledTimes(1)
        expect(value).toHaveLength(2)
    })
})

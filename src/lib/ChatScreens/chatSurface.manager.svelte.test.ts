// @vitest-environment jsdom

/**
 * T1.10 (unit, diagnostic): the chat surface follows the manager's flag like the Settings and Studio flags. It hides when
 * the manager opens over a visible chat, stays hidden while the manager and another cover overlap, and is released once,
 * after the flush, when the last cover closes.
 */
import { tick } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../ts/stores.svelte', () => ({
    settingsOpen: writable(false),
    MobileGUI: writable(false),
    ReloadGUIPointer: writable(0),
    ReloadChatPointer: writable({} as Record<number, number>),
}))
vi.mock('../../ts/storage/dbWriteVisit', () => ({ startDbWriteVisit: vi.fn(() => null) }))

import { closeManager, managerOpen } from '../../ts/manager/managerOpen'
import { settingsOpen } from '../../ts/stores.svelte'
import { resetTopLevelChangesForTests } from '../../ts/storage/topLevelChanges'
import { studioOpen } from '../../ts/studio/studioOpen'
import { chatSurface, installChatSurface, onSurfaceHiding, resetChatSurfaceForTests } from './chatSurface.svelte'

async function settle() {
    await tick()
    await tick()
}

beforeEach(() => {
    resetChatSurfaceForTests()
    resetTopLevelChangesForTests()
    settingsOpen.set(false)
    studioOpen.set(false)
    closeManager()
    installChatSurface()
})

afterEach(() => {
    resetChatSurfaceForTests()
    settingsOpen.set(false)
    studioOpen.set(false)
    closeManager()
})

describe('the manager as a cover', () => {
    test('T1.10: opening it hides the surface once, and closing it releases the surface after the flush', async () => {
        const hiding = vi.fn()
        onSurfaceHiding(hiding)

        managerOpen.set(true)
        expect(chatSurface.hidden).toBe(true)
        expect(hiding).toHaveBeenCalledTimes(1)
        expect(chatSurface.closeEpoch).toBe(1)

        managerOpen.set(false)
        expect(chatSurface.hidden).toBe(true)
        await settle()

        expect(chatSurface.hidden).toBe(false)
        expect(hiding).toHaveBeenCalledTimes(1)
    })

    test('T1.10: Settings opened and closed over the manager keeps the surface hidden until the manager closes', async () => {
        managerOpen.set(true)
        settingsOpen.set(true)
        await settle()
        settingsOpen.set(false)
        await settle()

        expect(chatSurface.hidden).toBe(true)

        managerOpen.set(false)
        await settle()
        expect(chatSurface.hidden).toBe(false)
    })

    test('T1.10: a reopen of the manager before the release keeps the surface hidden', async () => {
        managerOpen.set(true)
        managerOpen.set(false)
        managerOpen.set(true)
        await settle()

        expect(chatSurface.hidden).toBe(true)
    })
})

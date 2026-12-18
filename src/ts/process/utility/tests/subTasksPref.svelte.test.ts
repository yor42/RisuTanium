// @vitest-environment jsdom

/** The device switch of sub-tasks: one localStorage key, OFF when absent or unreadable, never in the database or a backup. */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { reloadSubTasksPref, setSubTasksEnabled, SUB_TASKS_KEY, subTasksEnabled } from '../subTasksPref.svelte'
import { UI_PREFS_KEYS } from '../../../drive/rtb/sideStoreConfig'

afterEach(() => {
    vi.restoreAllMocks()
    localStorage.removeItem(SUB_TASKS_KEY)
    reloadSubTasksPref()
})

describe('sub-tasks switch', () => {
    test('an absent key means off', () => {
        localStorage.removeItem(SUB_TASKS_KEY)
        reloadSubTasksPref()

        expect(subTasksEnabled()).toBe(false)
    })

    test('turning it on stores 1 and turning it off removes the key', () => {
        setSubTasksEnabled(true)
        expect(subTasksEnabled()).toBe(true)
        expect(localStorage.getItem(SUB_TASKS_KEY)).toBe('1')

        setSubTasksEnabled(false)
        expect(subTasksEnabled()).toBe(false)
        expect(localStorage.getItem(SUB_TASKS_KEY)).toBeNull()
    })

    test('only a stored 1 is on after a reload', () => {
        localStorage.setItem(SUB_TASKS_KEY, '1')
        reloadSubTasksPref()
        expect(subTasksEnabled()).toBe(true)

        localStorage.setItem(SUB_TASKS_KEY, '0')
        reloadSubTasksPref()
        expect(subTasksEnabled()).toBe(false)
    })

    test('unreadable storage counts as off', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })

        reloadSubTasksPref()

        expect(subTasksEnabled()).toBe(false)
    })

    test('a write that fails still holds for the session', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })

        setSubTasksEnabled(true)

        expect(subTasksEnabled()).toBe(true)
    })

    test('the key is not carried by the profile backup', () => {
        expect([...UI_PREFS_KEYS]).not.toContain(SUB_TASKS_KEY)
    })
})
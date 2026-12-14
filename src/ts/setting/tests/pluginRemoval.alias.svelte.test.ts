// @vitest-environment happy-dom
/**
 * Removing a plugin takes its display name with it and Undo puts it back, unless a name was set meanwhile. The label of the
 * Undo toast uses the alias carried in the removal record. Labels: feature (red evidence comes from the mutants named in each
 * title). The live database is a Svelte state proxy, as in production.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from 'src/ts/storage/database.svelte'
import type { RisuPlugin } from 'src/ts/plugins/plugins.svelte'

vi.mock('src/ts/alert', () => ({ alertNormal: vi.fn() }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
    } as unknown as typeof import('src/ts/stores.svelte')
})

import { DBState } from 'src/ts/stores.svelte'
import { setPluginAlias } from 'src/ts/plugins/pluginMeta'
import { pluginRemovalUndoAction, removePluginEntry } from '../pluginRemoval'

function entry(name: string, over: Partial<RisuPlugin> = {}): RisuPlugin {
    return {
        name, script: '', version: '3.0', arguments: {}, realArg: {}, customLink: [], argMeta: {}, enabled: false, ...over,
    }
}

function install(plugins: RisuPlugin[], meta?: unknown): void {
    DBState.db = { plugins, currentPluginProvider: '', risutaniumPluginMeta: meta } as unknown as Database
}

const aliasList = (): unknown => (DBState.db.risutaniumPluginMeta as { aliases: unknown[] } | undefined)?.aliases

beforeEach(() => {
    install([])
})

describe('removal and the display name', () => {
    test('M6: the removal takes the alias, returns it in the record and prunes nothing else that is live', () => {
        install([entry('a'), entry('b')])
        setPluginAlias(DBState.db, 'a', 'Alpha')
        setPluginAlias(DBState.db, 'b', 'Beta')

        const removed = removePluginEntry(DBState.db.plugins[0])

        expect(removed?.alias).toBe('Alpha')
        expect(aliasList()).toEqual([{ name: 'b', alias: 'Beta' }])
    })

    test('a plugin with no alias leaves the record without the field and the meta absent', () => {
        install([entry('a')])
        const removed = removePluginEntry(DBState.db.plugins[0])
        expect(removed && 'alias' in removed).toBe(false)
        expect(DBState.db.risutaniumPluginMeta).toBeUndefined()
    })

    test('C7(a): the alias stays while a remaining live entry carries the same name', () => {
        install([entry('dup'), entry('dup', { script: 'second' })])
        setPluginAlias(DBState.db, 'dup', 'Twin')

        const removed = removePluginEntry(DBState.db.plugins[0])

        expect(removed?.alias).toBeUndefined()
        expect(aliasList()).toEqual([{ name: 'dup', alias: 'Twin' }])

        const last = removePluginEntry(DBState.db.plugins[0])
        expect(last?.alias).toBe('Twin')
        expect(aliasList()).toEqual([])
    })

    test('an unreadable value is left as it is and no alias is carried', () => {
        const stored = { v: 7, aliases: 'unknown shape' }
        install([entry('a')], stored)
        const removed = removePluginEntry(DBState.db.plugins[0])
        expect(removed?.alias).toBeUndefined()
        expect(JSON.stringify(DBState.db.risutaniumPluginMeta)).toBe(JSON.stringify(stored))
    })
})

describe('Undo of a removal and the display name', () => {
    test('the alias comes back with the entry', async () => {
        install([entry('a'), entry('b')])
        setPluginAlias(DBState.db, 'a', 'Alpha')
        const removed = removePluginEntry(DBState.db.plugins[0])!

        const outcome = await pluginRemovalUndoAction(removed, async () => { }).run()

        expect(outcome.ok).toBe(true)
        expect(DBState.db.plugins.map((plugin) => plugin.name)).toEqual(['a', 'b'])
        expect(aliasList()).toEqual([{ name: 'a', alias: 'Alpha' }])
    })

    test('C7(c): the restored message names the alias carried in the record', async () => {
        install([entry('a', { displayName: 'Own display name' })])
        setPluginAlias(DBState.db, 'a', 'Alpha')
        const removed = removePluginEntry(DBState.db.plugins[0])!

        const outcome = await pluginRemovalUndoAction(removed, async () => { }).run()

        expect(outcome.text).toContain('Alpha')
        expect(outcome.text).not.toContain('Own display name')
    })

    test('M6b: an alias set while the entry was out of the list is not overwritten by the Undo', async () => {
        install([entry('a'), entry('keeper')])
        setPluginAlias(DBState.db, 'a', 'Alpha')
        const removed = removePluginEntry(DBState.db.plugins[0])!
        // A reinstalled plugin of the same name was given its own alias and removed again before the Undo ran.
        DBState.db.plugins = [entry('keeper'), entry('a', { script: 'reinstalled' })]
        setPluginAlias(DBState.db, 'a', 'Newer')
        DBState.db.plugins = [entry('keeper')]

        const outcome = await pluginRemovalUndoAction(removed, async () => { }).run()

        expect(outcome.ok).toBe(true)
        expect(DBState.db.plugins.map((plugin) => plugin.name)).toEqual(['a', 'keeper'])
        expect(aliasList()).toEqual([{ name: 'a', alias: 'Newer' }])
    })
})

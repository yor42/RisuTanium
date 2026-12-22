// @vitest-environment happy-dom
/**
 * The plugin reorder moves the same entry objects inside the live list, re-finds its target by reference when it runs and
 * never reloads the plugins. Labels: feature (the function is new; red evidence comes from the mutants named in each title).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import type { Database } from 'src/ts/storage/database.svelte'
import type { RisuPlugin } from 'src/ts/plugins/plugins.svelte'

const reload = vi.hoisted(() => ({ loadPlugins: vi.fn(async () => { }), loadPluginsFromDb: vi.fn(async () => { }) }))
vi.mock('src/ts/plugins/plugins.svelte', () => reload)

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
    } as unknown as typeof import('src/ts/stores.svelte')
})

import { DBState } from 'src/ts/stores.svelte'
import { movePlugin, movePluginTo } from '../pluginOrder'

function entry(name: string, over: Partial<RisuPlugin> = {}): RisuPlugin {
    return {
        name, script: `// ${name}`, version: '3.0', arguments: { mode: ['a', 'b'], note: 'string' }, realArg: { mode: 'b', note: 'kept' },
        customLink: [], argMeta: { note: { name: 'Note' } }, enabled: true, ...over,
    }
}

function install(plugins: RisuPlugin[]): void {
    DBState.db = { plugins } as unknown as Database
}

const names = (): string[] => DBState.db.plugins.map((plugin) => plugin.name)

beforeEach(() => {
    reload.loadPlugins.mockClear()
    install([])
})

describe('movePlugin', () => {
    test('M7: moves the same objects, drops nothing and keeps disabled and 2.1 entries as they are', () => {
        install([entry('a'), entry('b', { enabled: false }), entry('c', { version: '2.1' }), entry('d')])
        const before = DBState.db.plugins.map((plugin) => plugin)
        const snapshot = JSON.stringify(DBState.db.plugins)

        expect(movePlugin(DBState.db.plugins[2], -1)).toBe('moved')

        expect(names()).toEqual(['a', 'c', 'b', 'd'])
        expect(DBState.db.plugins[1]).toBe(before[2])
        expect(DBState.db.plugins[2]).toBe(before[1])
        expect(DBState.db.plugins[0]).toBe(before[0])
        expect(DBState.db.plugins[3]).toBe(before[3])
        expect(DBState.db.plugins[2].enabled).toBe(false)
        expect(JSON.stringify([...DBState.db.plugins].sort((x, y) => x.name.localeCompare(y.name)))).toBe(JSON.stringify([...JSON.parse(snapshot) as RisuPlugin[]].sort((x, y) => x.name.localeCompare(y.name))))

        expect(movePlugin(DBState.db.plugins[1], 1)).toBe('moved')
        expect(names()).toEqual(['a', 'b', 'c', 'd'])
    })

    test('M7b: it never reloads the plugins', () => {
        install([entry('a'), entry('b')])
        movePlugin(DBState.db.plugins[1], -1)
        expect(reload.loadPlugins).not.toHaveBeenCalled()
        expect(reload.loadPluginsFromDb).not.toHaveBeenCalled()
    })

    test('the first entry cannot move up, the last cannot move down, and an entry that is not listed is not moved', () => {
        install([entry('a'), entry('b')])
        expect(movePlugin(DBState.db.plugins[0], -1)).toBe('unchanged')
        expect(movePlugin(DBState.db.plugins[1], 1)).toBe('unchanged')
        expect(movePlugin(entry('a'), 1)).toBe('unchanged')
        expect(names()).toEqual(['a', 'b'])
    })

    test('M7d: the target is re-found by reference when the click runs, so a list change since the render moves the clicked plugin', () => {
        install([entry('A'), entry('B'), entry('C')])
        const clicked = DBState.db.plugins[2]
        // A was removed after the row for C was drawn with "move up" bound to C.
        DBState.db.plugins = DBState.db.plugins.filter((plugin) => plugin.name !== 'A')

        expect(movePlugin(clicked, -1)).toBe('moved')

        expect(names()).toEqual(['C', 'B'])
    })

    test('the list is reassigned through the database object, so the change is observable', () => {
        install([entry('a'), entry('b')])
        const seen: string[][] = []
        const stop = $effect.root(() => {
            $effect(() => { seen.push(DBState.db.plugins.map((plugin) => plugin.name)) })
        })
        movePlugin(DBState.db.plugins[0], 1)
        flushSync()
        stop()
        expect(seen[seen.length - 1]).toEqual(['b', 'a'])
    })
})

describe('movePluginTo', () => {
    // Gap g is the line before row g: 0 is above the first row, the list length is below the last.
    test.each([
        ['first to the end', 0, 4, ['b', 'c', 'd', 'a']],
        ['last to the start', 3, 0, ['d', 'a', 'b', 'c']],
        ['a middle row down', 1, 3, ['a', 'c', 'b', 'd']],
        ['a middle row up', 2, 1, ['a', 'c', 'b', 'd']],
    ])('%s moves the same objects and drops nothing', (_label, from, gap, expected) => {
        install([entry('a'), entry('b'), entry('c'), entry('d')])
        const before = [...DBState.db.plugins]
        expect(movePluginTo(DBState.db.plugins[from], gap)).toBe('moved')
        expect(names()).toEqual(expected)
        expect(DBState.db.plugins.every((plugin) => before.includes(plugin))).toBe(true)
        expect(DBState.db.plugins).toHaveLength(4)
        expect(reload.loadPlugins).not.toHaveBeenCalled()
    })

    test.each([
        ['the gap above the row', 1, 1],
        ['the gap below the row', 1, 2],
        ['a gap past the end', 1, 5],
        ['a negative gap', 1, -1],
        ['a gap that is not a whole number', 1, 1.5],
    ])('%s leaves the list as it is', (_label, from, gap) => {
        install([entry('a'), entry('b'), entry('c'), entry('d')])
        const list = DBState.db.plugins
        expect(movePluginTo(DBState.db.plugins[from], gap)).toBe('unchanged')
        expect(DBState.db.plugins).toBe(list)
        expect(names()).toEqual(['a', 'b', 'c', 'd'])
    })

    test('an entry that is not listed is not moved', () => {
        install([entry('a'), entry('b')])
        expect(movePluginTo(entry('a'), 2)).toBe('unchanged')
        expect(names()).toEqual(['a', 'b'])
    })

    test('the list is reassigned through the database object, so the change is observable', () => {
        install([entry('a'), entry('b'), entry('c')])
        const seen: string[][] = []
        const stop = $effect.root(() => {
            $effect(() => { seen.push(DBState.db.plugins.map((plugin) => plugin.name)) })
        })
        movePluginTo(DBState.db.plugins[0], 3)
        flushSync()
        stop()
        expect(seen[seen.length - 1]).toEqual(['b', 'c', 'a'])
    })
})

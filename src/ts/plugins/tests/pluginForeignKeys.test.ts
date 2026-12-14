/**
 * An update of an installed plugin keeps every key of the stored entry that the app does not
 * own (the plugin manager's `alias`, `displayOrder`, `__pmPresets__`, `argDescriptions`), through
 * the shared `carrySavedValues` and two of its three callers: the plugin-list write
 * (`classifyPluginList` + `applyPluginChanges`) and the multi-file batch (`applyPluginBatch`); the
 * third, `importPlugin`, is covered in `importPluginUpdateTarget.svelte.test.ts`. The app-owned keys
 * always come from the header-derived entry, apart from the `realArg` and `enabled` carry.
 *
 * Fixtures are built like the real producers: the stored entry starts as the app's own
 * `pluginEntryFromHeader`, gets the plugin manager's own transforms in its own order, and then
 * goes through a JSON round trip as the `.bin` PLUGINS block delivers it. The shape of
 * `argDescriptions` is an assumption; no assertion depends on it.
 * Titles beginning "guard:" pass before and after the change; every other test is a regression
 * reproducer for the behaviour it names. The `importPlugin` caller is covered in
 * `importPluginUpdateTarget.svelte.test.ts`.
 */
import { describe, test, expect } from 'vitest'
import type { RisuPlugin } from '../plugins.svelte'
import { carrySavedValues, classifyPluginList, applyPluginChanges, parsePluginHeader, pluginEntryFromHeader } from '../pluginListMerge'
import { applyPluginBatch } from '../pluginBatch'

//#region fixtures

type Stored = RisuPlugin & Record<string, unknown>

const scriptV1 = ['//@name plug-pm', '//@display-name PM Plug', '//@api 3.0', '//@version 1.0.0', '//@arg key string', '//@arg gone int', '// body v1'].join('\n')
const scriptV11 = ['//@name plug-pm', '//@api 3.0', '//@version 1.1.0', '//@arg key string', '// body v1.1'].join('\n')
const scriptOther = ['//@name plug-other', '//@api 3.0', '//@version 1.0.0', '// body other'].join('\n')

function fromHeader(script: string): RisuPlugin {
    const header = parsePluginHeader(script)
    if ('error' in header) throw new Error(header.error)
    return pluginEntryFromHeader(script, header)
}

// Written out here, not imported, so a key dropped from the app's own list cannot hide itself.
const APP_KEYS_FROM_HEADER = ['name', 'displayName', 'script', 'arguments', 'version', 'customLink', 'argMeta', 'versionOfPlugin', 'updateURL', 'allowedIPC'] as const

const FOREIGN = ['alias', 'displayOrder', '__pmPresets__', 'argDescriptions'] as const

/** An entry as it sits in an upstream `.bin` after the plugin manager worked on it. The user switched it off. */
function pmTouched(script: string, saved: RisuPlugin['realArg'], position: number): Stored {
    let entry: Stored = { ...fromHeader(script), realArg: saved, enabled: false }
    entry = { ...entry, alias: '내 별칭' }
    entry = { ...entry, displayOrder: 100 * position }
    entry = { ...entry, __pmPresets__: { active: '기본', presets: { '기본': { ...entry.realArg }, 'alt': { ...entry.realArg, key: 'other' } } } }
    entry = { ...entry, argDescriptions: { key: '설명' } }
    return JSON.parse(JSON.stringify(entry)) as Stored
}

/** The shape the plugin manager's own backup restore writes: no argMeta, versionOfPlugin, updateURL or allowedIPC. */
function pmRestored(script: string, saved: RisuPlugin['realArg']): Stored {
    const full = pmTouched(script, saved, 2)
    return JSON.parse(JSON.stringify({
        name: full.name, displayName: full.displayName, alias: full.alias, script: full.script, version: full.version,
        arguments: full.arguments, realArg: full.realArg, customLink: full.customLink, displayOrder: full.displayOrder,
        enabled: full.enabled, __pmPresets__: full.__pmPresets__,
    })) as Stored
}

const SAVED = { key: 'secret', gone: 5 }

function foreignOf(entry: Stored): Record<string, unknown> {
    return Object.fromEntries(FOREIGN.map((key) => [key, entry[key]]))
}

//#endregion

describe('carrySavedValues keeps the keys the app does not own', () => {
    test('a plugin-manager-touched entry keeps its four foreign keys; the derived entry, the realArg carry and the live enabled decide the rest', () => {
        const live = pmTouched(scriptV1, SAVED, 3)
        const derived = fromHeader(scriptV11)

        const result = carrySavedValues(live, derived)

        expect(result).toEqual({ ...derived, realArg: { key: 'secret' }, enabled: false, ...foreignOf(live) })
        expect(result.enabled).toBe(false)
    })

    test('guard: app-owned keys come from the derived entry, undefined included, and the stale live values do not leak', () => {
        const live = pmTouched(scriptV1, SAVED, 0)
        live.updateURL = 'https://old.invalid/p.js'
        live.allowedIPC = ['x']
        live.customLink = [{ link: 'https://old.invalid/l', hoverText: 'old' }]
        live.argMeta = { gone: { checkbox: '1' } }
        const derived = fromHeader(scriptV11)

        const result = carrySavedValues(live, derived)

        // displayName is an own key holding undefined, as the header-derived entry has it.
        expect('displayName' in result && result.displayName === undefined).toBe(true)
        expect(result.updateURL).toBe('')
        expect(result.allowedIPC).toEqual([])
        expect(result.customLink).toEqual(derived.customLink)
        expect(result.argMeta).toEqual(derived.argMeta)
        expect(result.script).toBe(scriptV11)
    })

    test.each(APP_KEYS_FROM_HEADER)('an app-owned key missing from the derived entry (%s) is not taken from the live entry, and the foreign keys stay', (key) => {
        const live = pmTouched(scriptV1, SAVED, 1)
        const derived = { ...fromHeader(scriptV11) } as Stored
        delete derived[key]

        const result = carrySavedValues(live, derived) as Stored

        expect(key in result).toBe(false)
        expect(foreignOf(result)).toEqual(foreignOf(live))
    })

    test('realArg and enabled missing from the derived entry still carry from the live entry, and the foreign keys stay', () => {
        const live = pmTouched(scriptV1, SAVED, 1)
        const derived = { ...fromHeader(scriptV11) } as Partial<RisuPlugin> as RisuPlugin
        delete (derived as Partial<RisuPlugin>).realArg
        delete (derived as Partial<RisuPlugin>).enabled

        const result = carrySavedValues(live, derived) as Stored

        expect(result.enabled).toBe(live.enabled)
        expect(result.realArg).toEqual({ key: 'secret' })
        expect(foreignOf(result)).toEqual(foreignOf(live))
    })

    test('preset values that name an argument the update removed are kept verbatim, while realArg drops it', () => {
        const live = pmTouched(scriptV1, SAVED, 0)
        const presetsBefore = JSON.stringify(live.__pmPresets__)

        const result = carrySavedValues(live, fromHeader(scriptV11)) as Stored

        expect(JSON.stringify(result.__pmPresets__)).toBe(presetsBefore)
        expect((result.__pmPresets__ as { presets: Record<string, Record<string, unknown>> }).presets['기본'].gone).toBe(5)
        expect('gone' in result.realArg).toBe(false)
    })

    test('an own __proto__ key of a JSON-parsed entry stays an own data property and never becomes the prototype', () => {
        const base = JSON.stringify(pmTouched(scriptV1, SAVED, 0))
        const live = JSON.parse(base.replace(/^\{/, '{"__proto__":{"x":1},')) as Stored

        const result = carrySavedValues(live, fromHeader(scriptV11))

        const own = Object.getOwnPropertyDescriptor(result, '__proto__')
        expect(own?.enumerable).toBe(true)
        expect(own?.value).toEqual({ x: 1 })
        expect(Object.getPrototypeOf(result)).toBe(Object.prototype)
        expect((result as unknown as Record<string, unknown>).x).toBeUndefined()
    })

    test('guard: neither argument is changed', () => {
        const live = pmTouched(scriptV1, SAVED, 0)
        const derived = fromHeader(scriptV11)
        const liveBefore = JSON.stringify(live)
        const derivedBefore = JSON.stringify(derived)

        carrySavedValues(live, derived)

        expect(JSON.stringify(live)).toBe(liveBefore)
        expect(JSON.stringify(derived)).toBe(derivedBefore)
    })
})

describe('a plugin-list write keeps the keys the app does not own', () => {
    test('updating a plugin-manager-touched plugin keeps its foreign keys, leaves the other plugin the same object and does not change the live list', () => {
        const live: RisuPlugin[] = [pmTouched(scriptV1, SAVED, 0), fromHeader(scriptOther)]
        const liveBefore = JSON.stringify(live)

        const classified = classifyPluginList(live, [{ name: 'plug-pm', script: scriptV11 }, live[1]])
        expect(classified.updates.length).toBe(1)
        const result = applyPluginChanges(live, classified)

        expect(Array.isArray(result)).toBe(true)
        const list = result as RisuPlugin[]
        expect(foreignOf(list[0] as Stored)).toEqual(foreignOf(live[0] as Stored))
        expect(list[0].script).toBe(scriptV11)
        expect(list[0].realArg).toEqual({ key: 'secret' })
        expect(list[0].enabled).toBe(false)
        expect(list[1]).toBe(live[1])
        expect(JSON.stringify(live)).toBe(liveBefore)
    })
})

describe('a multi-file batch keeps the keys the app does not own', () => {
    test('an update in place keeps the foreign keys', () => {
        const live: RisuPlugin[] = [pmTouched(scriptV1, SAVED, 0)]

        applyPluginBatch(live, [fromHeader(scriptV11)])

        expect(live.length).toBe(1)
        expect(foreignOf(live[0] as Stored)).toEqual(foreignOf(pmTouched(scriptV1, SAVED, 0)))
        expect(live[0].script).toBe(scriptV11)
        expect(live[0].realArg).toEqual({ key: 'secret' })
        expect(live[0].enabled).toBe(false)
    })

    test('guard: a new plugin is appended as its header-only entry, switched on', () => {
        const live: RisuPlugin[] = [pmTouched(scriptV1, SAVED, 0)]
        const incoming = fromHeader(scriptOther)

        applyPluginBatch(live, [incoming])

        expect(live[1]).toEqual({ ...incoming, enabled: true })
        expect(Object.keys(live[1]).sort()).toEqual(Object.keys(incoming).sort())
    })
})

describe('an entry the plugin manager restored keeps its keys too', () => {
    test('the restore-shaped entry gets the derived app keys and keeps its foreign keys', () => {
        const live = pmRestored(scriptV1, SAVED)
        const derived = fromHeader(scriptV11)

        const result = carrySavedValues(live, derived) as Stored

        expect(foreignOf(result)).toEqual(foreignOf(live))
        expect(result.argMeta).toEqual(derived.argMeta)
        expect(result.versionOfPlugin).toBe('1.1.0')
        expect(result.allowedIPC).toEqual([])
        expect(result.updateURL).toBe('')
    })
})

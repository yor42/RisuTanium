// @vitest-environment node
/**
 * I5 compatibility guard (passes before and after): `risutaniumPluginMeta` is not an `allowedDbKeys` entry, so no plugin
 * can read the display names through `getDatabase` or write them through `setDatabase`. The fork-only slow-plugin warning
 * switch is kept out the same way, so a plugin can neither read it nor turn it off. The list is read from the source
 * text: loading `plugins.svelte` here would need every one of its imports mocked, and the guard is about the list itself.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

function allowedKeysBlock(): string {
    const text = readFileSync(new URL('../plugins.svelte.ts', import.meta.url), 'utf8')
    const start = text.indexOf('export const allowedDbKeys')
    expect(start).toBeGreaterThan(-1)
    return text.slice(start, text.indexOf(']', start))
}

describe('the plugin-readable database keys', () => {
    test('the list is the one the guard reads (a key plugins may read is in it)', () => {
        expect(allowedKeysBlock()).toMatch(/'characters'/)
    })

    test('M15: the display-name field is not in it', () => {
        expect(allowedKeysBlock()).not.toContain('risutaniumPluginMeta')
        expect(allowedKeysBlock()).not.toContain('risutaniumCharMeta')
        expect(allowedKeysBlock()).not.toContain('risutaniumModulePresets')
        expect(allowedKeysBlock()).not.toContain('risutaniumPersonaModules')
    })

    test('the slow-plugin warning switch is not in it', () => {
        expect(allowedKeysBlock()).not.toContain('pluginSlowNotice')
    })
})

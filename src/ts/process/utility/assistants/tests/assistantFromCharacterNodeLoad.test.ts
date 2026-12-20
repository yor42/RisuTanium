// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

/**
 * Where there is no window (the Node server, Node tests), loading the character-to-assistant modules, mapping a character and
 * creating a text-only assistant start no load of the image, asset, parser, CBS, script, trigger or plugin modules. Those load
 * lazily or never, so the mapping evaluates nothing and a text-only create touches no image code. Guard (new API): there is no
 * pre-change base; the scratch mutant that imports `assistantImages` statically is the evidence that it can fail. The `stores.svelte`
 * mock closes the static graph of `assistantModel`, which reaches the modules counted here through code outside this test.
 */
const loads = vi.hoisted(() => ({ images: 0, assets: 0, parser: 0, cbs: 0, scripts: 0, triggers: 0, plugins: 0 }))
vi.mock('../assistantImages', () => {
    loads.images += 1
    return {}
})
vi.mock('../../../../globalApi.svelte', () => {
    loads.assets += 1
    return {}
})
vi.mock('../../../../parser/parser.svelte', () => {
    loads.parser += 1
    return {}
})
vi.mock('../../../../cbs', () => {
    loads.cbs += 1
    return {}
})
vi.mock('../../../scripts', () => {
    loads.scripts += 1
    return {}
})
vi.mock('../../../triggers', () => {
    loads.triggers += 1
    return {}
})
vi.mock('../../../../plugins/plugins.svelte', () => {
    loads.plugins += 1
    return {}
})
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: { taskPresets: [{ id: 'p-1' }] } } }))

describe('the character-to-assistant modules in a context without a window', () => {
    it('start no load of image, asset, parser, CBS, script, trigger or plugin modules, even for a text-only create', async () => {
        expect(typeof window).toBe('undefined')
        const mapper = await import('../assistantFromCharacter')
        const creator = await import('../assistantSnapshotCreate')
        expect(mapper.mapCharacterToAssistant).toBeDefined()
        expect(creator.createAssistantFromCharacter).toBeDefined()

        const mapping = mapper.mapCharacterToAssistant({ name: 'Mira', desc: '{{char}} <script>x</script>', image: `assets/${'a'.repeat(64)}.png` })
        expect(mapping.persona[0].text).toBe('{{char}} <script>x</script>')
        const result = await creator.createAssistantFromCharacter(
            { presetId: 'p-1', name: mapping.name, persona: mapper.composePersona(mapping.persona), icon: null, states: [] },
            new AbortController().signal,
        )
        expect(result.ok).toBe(true)
        await vi.dynamicImportSettled()
        expect(loads).toEqual({ images: 0, assets: 0, parser: 0, cbs: 0, scripts: 0, triggers: 0, plugins: 0 })
    })
})

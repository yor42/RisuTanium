/**
 * The settings-only side of the lore embedder gate: which key slot a model sends with, whether that slot holds a key, and
 * whether the fill's owner still has Lore Plus on. Plain keys are set through the real `setServiceKey`; values are synthetic.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => ({ connections: [] }) }))
import { setServiceKey } from 'src/ts/connections/serviceKeys'
import type { Database } from 'src/ts/storage/database.svelte'
import { FORK_ONLY_HYPA_MODELS, UPSTREAM_HYPA_MODELS } from '../../embeddingModels'
import { loreFillOwnerOn, loreHasKey, loreKeySlot, type LoreOwnerHolder } from '../loreSettingsGate'

const ALL_MODELS = [...UPSTREAM_HYPA_MODELS, ...FORK_ONLY_HYPA_MODELS]
const here = (name: string): string => resolve(process.cwd(), 'src/ts/process/memory/chroMemory', name)
const fresh = (): Database => ({ connections: [] }) as unknown as Database

describe('T24 the key slot and the key predicate', () => {
    test('new rule: the three OpenAI models read the memory key, Voyage reads the Voyage key, every other model has no slot', () => {
        for (const model of ALL_MODELS) {
            const expected = model === 'voyageContext3' || model === 'voyageContext4' ? 'voyageApiKey' : ['ada', 'openai3small', 'openai3large'].includes(model) ? 'supaMemoryKey' : null
            expect(loreKeySlot(model), model).toBe(expected)
        }
        expect(loreKeySlot('nonsense')).toBeNull()
    })

    // regression reproducer: T18 (the loop above passes on the base, which never lists voyageContext4)
    test('voyageContext4 reads the Voyage key', () => {
        expect(loreKeySlot('voyageContext4')).toBe('voyageApiKey')
    })

    test('new rule: an absent, cleared or blank key reads as missing; a set key reads as present; the other slot does not count', async () => {
        const db = fresh()
        for (const model of ['ada', 'openai3small', 'openai3large', 'voyageContext3']) expect(loreHasKey(model, db), `${model} absent`).toBe(false)
        await setServiceKey(db, 'supaMemoryKey', 'SYN-oai')
        for (const model of ['ada', 'openai3small', 'openai3large']) expect(loreHasKey(model, db), model).toBe(true)
        expect(loreHasKey('voyageContext3', db)).toBe(false)
        await setServiceKey(db, 'supaMemoryKey', '')
        expect(loreHasKey('openai3small', db), 'cleared').toBe(false)
        await setServiceKey(db, 'supaMemoryKey', '   ')
        expect(loreHasKey('openai3small', db), 'blank').toBe(false)
        await setServiceKey(db, 'voyageApiKey', 'SYN-voy')
        expect(loreHasKey('voyageContext3', db)).toBe(true)
        expect(loreHasKey('openai3small', db)).toBe(false)
    })

    test('guard: a local model and the custom model need no key here', () => {
        const db = fresh()
        for (const model of ['MiniLM', 'multiE5Small', 'bgem3GPU', 'custom']) expect(loreHasKey(model, db), model).toBe(true)
    })
})

describe('T23 the owner predicate of the fill', () => {
    const holder = (over: Partial<LoreOwnerHolder> = {}): LoreOwnerHolder => ({
        useExperimental: true,
        characters: [{ chaId: 'a', lorePlus: true }, { chaId: 'b', lorePlus: false }, { chaId: 'g', lorePlus: true }, { chaId: 'n' }],
        ...over,
    })

    test('new rule: true only while both the experimental switch and the owner\'s Lore Plus are on', () => {
        expect(loreFillOwnerOn(holder(), 'a')).toBe(true)
        expect(loreFillOwnerOn(holder({ useExperimental: false }), 'a')).toBe(false)
        expect(loreFillOwnerOn(holder({ useExperimental: undefined }), 'a')).toBe(false)
        expect(loreFillOwnerOn(holder(), 'b')).toBe(false)
        expect(loreFillOwnerOn(holder(), 'n')).toBe(false)
    })

    test('new rule: an unknown owner is off, a group owner matches through the same list, a null entry does not throw', () => {
        expect(loreFillOwnerOn(holder(), 'missing')).toBe(false)
        expect(loreFillOwnerOn(holder(), 'g')).toBe(true)
        expect(loreFillOwnerOn(holder({ characters: [null, undefined, { chaId: 'a', lorePlus: true }] }), 'a')).toBe(true)
        expect(loreFillOwnerOn(holder({ characters: [null] }), 'a')).toBe(false)
    })
})

describe('T25 the settings side imports no embedding runtime and reads no key value', () => {
    const SETTINGS_SIDE = ['loreSettingsGate.ts', 'loreStatus.ts', 'loreDense.ts']
    const imports = (source: string): string[] => [...source.matchAll(/^\s*(?:import|export)\b[^'"]*from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1])

    test('guard: the gate, the status module and the floor module import no denseEmbedder, hypamemory or transformers', () => {
        for (const file of SETTINGS_SIDE) {
            const found = imports(readFileSync(here(file), 'utf8'))
            expect(found.length, file).toBeGreaterThan(0)
            for (const spec of found) expect(spec, `${file} imports ${spec}`).not.toMatch(/denseEmbedder|hypamemory|transformers/)
        }
    })

    test('guard: the two settings components import the status, floor and gate modules and nothing from the embedder', () => {
        for (const rel of ['src/lib/SideBars/LoreBook/LoreBookSetting.svelte', 'src/lib/Studio/StudioLoreSettings.svelte']) {
            const file = resolve(process.cwd(), rel)
            const found = imports(readFileSync(file, 'utf8'))
            expect(found.some((s) => s.endsWith('chroMemory/loreSettingsGate')), rel).toBe(true)
            for (const spec of found) expect(spec, `${rel} imports ${spec}`).not.toMatch(/denseEmbedder|hypamemory|transformers/)
        }
    })

    test('guard: the gate source never names a function that returns a key value', () => {
        const source = readFileSync(here('loreSettingsGate.ts'), 'utf8')
        for (const name of ['currentServiceKey', 'readKeyField', 'connectionKey']) expect(source, name).not.toContain(name)
    })
})

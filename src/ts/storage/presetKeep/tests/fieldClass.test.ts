// @vitest-environment node
// G5: no stored snapshot carries a credential. The class table and the registry agree, and every botPreset
// credential path of the registry, filled with a sentinel, is absent from every stored string.
import { describe, expect, test } from 'vitest'
import { SECRET_FIELDS, type SecretFieldEntry } from 'src/ts/secretFields'
import type { botPreset } from 'src/ts/storage/database.svelte'
import { createPresetKeepStore } from '../adapter'
import { blankPresetSecrets, PRESET_FIELD_CLASS, snapshotPreset } from '../fieldClass'
import { createMemoryBackend } from '../memory'
import { markerKey, pointKey } from '../layout'
import { isNotCredential, missingSentinels, sentinelObject, sentinelsIn } from 'src/ts/storage/tests/shareStripFixture'

const NONE: ReadonlySet<string> = new Set()

describe('field classification', () => {
    test('the table marks exactly the botPreset credential fields of the registry as secret', () => {
        const fromRegistry = new Set(
            (SECRET_FIELDS as readonly SecretFieldEntry[])
                .filter((entry) => entry.scope === 'botPreset' && !isNotCredential(entry))
                .map((entry) => entry.field as string),
        )
        const fromTable = Object.entries(PRESET_FIELD_CLASS)
            .filter(([, cls]) => cls === 'secret')
            .map(([field]) => field)
        expect(fromTable.sort()).toEqual([...fromRegistry].sort())
        expect(fromTable.length).toBeGreaterThan(0)
    })

    test('meta is exactly the identity keys and destinations are the share endpoint fields', () => {
        const of = (cls: string): string[] =>
            Object.entries(PRESET_FIELD_CLASS).filter(([, c]) => c === cls).map(([k]) => k).sort()
        expect(of('meta')).toEqual(['folderId', 'id', 'name', 'slot'])
        expect(of('destination')).toEqual([
            'forceReplaceUrl',
            'forceReplaceUrl2',
            'koboldURL',
            'proxyConnectionId',
            'textgenWebUIBlockingURL',
            'textgenWebUIStreamURL',
        ])
    })
})

describe('blanking', () => {
    test('a present credential becomes the empty string, an absent one stays absent, nothing is deleted', () => {
        const preset = { name: 'p', openAIKey: 'K', mainPrompt: 'm' } as botPreset
        const blanked = blankPresetSecrets(preset)
        expect(blanked).toBe(preset)
        expect(preset.openAIKey).toBe('')
        expect(Object.hasOwn(preset, 'proxyKey')).toBe(false)
        expect(Object.hasOwn(preset, 'openAIKey')).toBe(true)
    })

    test('snapshotPreset leaves its input untouched', () => {
        const preset = { name: 'p', openAIKey: 'K', proxyKey: 'P', mainPrompt: 'm' } as botPreset
        const copy = JSON.parse(JSON.stringify(preset)) as botPreset
        const snapshot = snapshotPreset(preset)
        expect(preset).toEqual(copy)
        expect(snapshot.openAIKey).toBe('')
        expect(snapshot.proxyKey).toBe('')
        expect(snapshot).not.toBe(preset)
    })
})

describe('sentinels never reach a stored string', () => {
    test('M1: a sentinel at every botPreset credential path is absent from a capture and from a trash', async () => {
        const { object, leaves } = sentinelObject('botPreset')
        const input = { name: 'p', mainPrompt: 'm', forceReplaceUrl: 'https://endpoint.invalid', ...object } as unknown as botPreset
        expect(leaves.length).toBeGreaterThan(0)
        expect(missingSentinels(input, leaves)).toEqual([])
        const before = JSON.stringify(input)
        const backend = createMemoryBackend()
        const store = createPresetKeepStore(backend)
        await store.capture([{ pid: 'p', kind: 'manual', name: 'p', slot: input }], { now: 1, liveIds: NONE, protect: [] })
        await store.trash({ pid: 'p', preset: input, now: 2 })
        expect(JSON.stringify(input)).toBe(before)
        for (const [key, value] of backend.data) {
            expect(sentinelsIn(value, leaves), key).toEqual([])
        }
        const point = JSON.parse(backend.data.get(pointKey('p', 1)) ?? '') as { slot: Record<string, unknown> }
        const marker = JSON.parse(backend.data.get(markerKey('p')) ?? '') as { preset: Record<string, unknown> }
        expect(point.slot.openAIKey).toBe('')
        expect(marker.preset.proxyKey).toBe('')
        expect(point.slot.forceReplaceUrl).toBe('https://endpoint.invalid')
    })

    test('a credential key absent from the input is absent from the stored snapshot', async () => {
        const backend = createMemoryBackend()
        const store = createPresetKeepStore(backend)
        const input = { name: 'p', mainPrompt: 'm', openAIKey: 'K' } as botPreset
        await store.capture([{ pid: 'p', kind: 'manual', name: 'p', slot: input }], { now: 1, liveIds: NONE, protect: [] })
        const point = JSON.parse(backend.data.get(pointKey('p', 1)) ?? '') as { slot: Record<string, unknown> }
        expect(point.slot.openAIKey).toBe('')
        expect(Object.hasOwn(point.slot, 'proxyKey')).toBe(false)
    })
})

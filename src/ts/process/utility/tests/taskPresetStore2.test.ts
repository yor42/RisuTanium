// @vitest-environment node
import { describe, expect, test } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import { assembleDatabase, previousFrom } from 'src/ts/storage/store2/codec'
import { asDatabase, buildSmall, encodeWith, seededEnv, storeOf, unitOf, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import { importableTaskPresets, validateTaskPreset } from '../taskPreset'

/**
 * T2.13 (A13): the connection pin, the proxy fields and the sampler keys of a task preset, and a key a later build wrote,
 * travel through the real store2 codec. All are compatibility guards: the preset unit is an open object, so they pass with
 * or without the M2 code, and pin that no per-key partition of the encoder narrows them away. A preset edited in place is
 * re-encoded while an untouched one is reused (the dirty signal of the save), and a pin deleted by the editor leaves no key.
 */

function pinned(extra: Obj = {}): Obj {
    return {
        id: 'task-pin', name: 'Pinned', instructions: 'Do it.', model: 'reverse_proxy',
        connectionId: 'conn-2', connectionLabel: 'Work proxy', proxyRequestModel: 'm-b', proxyFormat: 1,
        topP: 0.4, minP: 0.05, topK: 40, reasoningEffort: 2, verbosity: 1, thinkingTokens: 2048,
        thinkingType: 'budget', adaptiveThinkingEffort: 'high', deepseekThinking: 'enabled',
        futureKey: { later: [1, { deep: true }] },
        ...extra,
    }
}

function plain(extra: Obj = {}): Obj {
    return { id: 'task-plain', name: 'Plain', instructions: 'Other.', model: 'gpt-test', ...extra }
}

function withPresets(presets: Obj[]): Database {
    return asDatabase({ ...buildSmall(2) as unknown as Obj, taskPresets: presets })
}

function assemble(tree: ReturnType<typeof encodeWith>, ...earlier: ReturnType<typeof encodeWith>[]): Database {
    return assembleDatabase(tree.manifest, storeOf(...earlier, tree))
}

describe('T2.13: the new preset keys and an unknown key survive store2', () => {
    test('(CG) every M2 key and a key this build never read come back deep-equal', () => {
        const input = withPresets([pinned(), plain()])

        const assembled = assemble(encodeWith(input))

        expect(assembled.taskPresets).toEqual(input.taskPresets)
        expect((assembled.taskPresets as unknown as Obj[])[0].futureKey).toEqual({ later: [1, { deep: true }] })
    })

    test('(CG) a blanked pin (empty string) with its label and proxy fields round trips and is never rewritten to absent', () => {
        const input = withPresets([pinned({ connectionId: '' })])

        const assembled = assemble(encodeWith(input))

        const preset = (assembled.taskPresets as unknown as Obj[])[0]
        expect(preset.connectionId).toBe('')
        expect(preset.connectionLabel).toBe('Work proxy')
        expect(preset.proxyRequestModel).toBe('m-b')
        expect(preset.proxyFormat).toBe(1)
        expect(validateTaskPreset(preset)).toEqual([])
    })

    test('(CG) a key holding undefined is stored as absent and the preset still reads as global', () => {
        const input = withPresets([plain({ connectionId: undefined, topP: undefined })])

        const assembled = assemble(encodeWith(input))

        const preset = (assembled.taskPresets as unknown as Obj[])[0]
        expect(Object.hasOwn(preset, 'connectionId')).toBe(false)
        expect(validateTaskPreset(preset)).toEqual([])
    })

    test('(CG) an in-place edit re-encodes only the edited preset; the untouched one is reused with its keys intact', () => {
        const first = encodeWith(withPresets([pinned(), plain()]))
        const edited = assemble(first)
        const presets = edited.taskPresets as unknown as Obj[]
        presets[0].topP = 0.9
        presets[0].connectionLabel = 'Renamed'

        const second = encodeWith(edited, { previous: previousFrom(first), seq: 2, env: seededEnv(2) })

        expect(unitOf(second, 'taskPreset:0').reused).toBe(false)
        expect(unitOf(second, 'taskPreset:1').reused).toBe(true)
        const reread = (assemble(second, first).taskPresets as unknown as Obj[])
        expect(reread[0]).toMatchObject({ topP: 0.9, connectionLabel: 'Renamed', connectionId: 'conn-2', proxyRequestModel: 'm-b', futureKey: { later: [1, { deep: true }] } })
        expect(reread[1]).toEqual(plain())
    })

    test('(CG) deleting the four pin keys in place is stored: the re-encode is not reused and no pin key returns', () => {
        const first = encodeWith(withPresets([pinned()]))
        const edited = assemble(first)
        const preset = (edited.taskPresets as unknown as Obj[])[0]
        for (const key of ['connectionId', 'connectionLabel', 'proxyRequestModel', 'proxyFormat']) {
            delete preset[key]
        }

        const second = encodeWith(edited, { previous: previousFrom(first), seq: 2, env: seededEnv(2) })

        expect(unitOf(second, 'taskPreset:0').reused).toBe(false)
        const reread = (assemble(second, first).taskPresets as unknown as Obj[])[0]
        for (const key of ['connectionId', 'connectionLabel', 'proxyRequestModel', 'proxyFormat']) {
            expect(Object.hasOwn(reread, key)).toBe(false)
        }
        expect(reread.topP).toBe(0.4)
    })
})

describe('T2.13b: the .bin import list blanks the pin and keeps everything else', () => {
    test('(RR) a string connectionId becomes the empty string; label, proxy fields, samplers and unknown keys stay', () => {
        const live = [pinned(), plain()]

        const out = importableTaskPresets(live)

        expect(out[0]).toEqual({ ...pinned(), connectionId: '' })
        expect(out[1]).toEqual(plain())
        expect(Object.hasOwn(out[1], 'connectionId')).toBe(false)
        expect(live[0].connectionId).toBe('conn-2')
    })
})

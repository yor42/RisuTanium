/**
 * `FirefoxBacking.loadModelRegistery` (`./bergamotTranslator`): the bergamot library only selects the int8shiftAll
 * gemm precision when the model file name ends with `intgemm8.bin`, and this fork names each file by its attachment URL
 * (not necessarily ending that way), so the registry must carry an explicit `files.config` for intgemm8 models.
 *
 * The registry is a fake served through a stubbed `fetch`; nothing here touches a network or downloads a model.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@browsermt/bergamot-translator', () => ({
    LatencyOptimisedTranslator: class {},
    TranslatorBacking: class {
        constructor(options?: object) {
            Object.assign(this, options)
        }
    },
}))
vi.mock('./modelHash', () => ({ assertSha256: vi.fn() }))

import { FirefoxBacking } from './bergamotTranslator'

interface FakeRecord {
    fileType: string
    fromLang: string
    toLang: string
    version: string
    attachment: { location: string, filename: string, size: number, hash: string }
}

function release(modelFilename: string, from = 'en', to = 'fr'): FakeRecord[] {
    const file = (fileType: string, filename: string): FakeRecord => ({
        fileType, fromLang: from, toLang: to, version: '1.0',
        attachment: { location: `bucket/${fileType}-${filename}`, filename, size: 10, hash: 'h' },
    })
    return [file('model', modelFilename), file('lex', 'lex.bin'), file('vocab', 'vocab.spm')]
}

describe('FirefoxBacking.loadModelRegistery', () => {
    const fetchMock = vi.fn()

    beforeEach(() => {
        fetchMock.mockReset()
        vi.stubGlobal('fetch', fetchMock)
    })
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    async function load(data: FakeRecord[]) {
        fetchMock.mockResolvedValue({ ok: true, json: async () => ({ data }) })
        return new FirefoxBacking().loadModelRegistery()
    }

    it('sets gemm-precision int8shiftAll for an intgemm8 model', async () => {
        const [entry] = await load(release('model.enfr.intgemm8.bin'))
        expect(entry.files.config).toEqual({ 'gemm-precision': 'int8shiftAll' })
        expect(entry.files.model?.name).toContain('model-model.enfr.intgemm8.bin')
    })

    it('leaves config unset for an intgemm.alphas model', async () => {
        const [entry] = await load(release('model.enfr.intgemm.alphas.bin'))
        expect(entry.files.config).toBeUndefined()
        expect(entry.files.model).toBeDefined()
    })
})

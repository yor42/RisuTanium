/**
 * T-RED1, T-RED2, T-RED3, T-RED4 and T-RED6: nothing `partText` returns, and nothing cut from it, holds a known key.
 */
import { describe, expect, test, vi } from 'vitest'

const vault = vi.hoisted(() => ({ plaintexts: [] as string[] }))

vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({
    vaultKnownPlaintexts: () => vault.plaintexts,
}))

import { buildRedactor } from '../appDataRedact'
import { clipBytes, takeWithinBytes } from '../appDataPage'
import { partText, searchOffsets } from '../appDataText'
import { CONNECTION_KEY, PEM_BEGIN, PEM_BODY, PRESET_KEY, TTS_KEY, admittedSourceOf, makeCharacter, makeDb } from './fixtures'

const VAULT_KEY = 'vault-plain-0123456789abcdefKEY4'

function leaks(text: string): string[] {
    return [CONNECTION_KEY, PRESET_KEY, TTS_KEY, VAULT_KEY, PEM_BODY].filter((key) => text.includes(key))
}

describe('app-data redaction', () => {
    test('T-RED1 connection, preset, vault, PEM body and the character own key are redacted in every field', async () => {
        vault.plaintexts = [VAULT_KEY]
        const db = makeDb({ vertexPrivateKey: `${PEM_BEGIN}\n${PEM_BODY}\n-----END PRIVATE KEY-----` })
        const owner = makeCharacter({
            desc: `use ${CONNECTION_KEY} and ${TTS_KEY} here`,
            scenario: `${PRESET_KEY} ${VAULT_KEY}`,
            oaiTTSConfig: { apiKey: TTS_KEY },
            globalLore: [{ key: 'k', secondkey: '', insertorder: 1, comment: 'c', content: `body ${PEM_BODY}`, mode: 'normal', alwaysActive: false, selective: false }],
        })
        const info = await admittedSourceOf(owner, 'info', db)
        const text = partText(info, 'info')
        expect(leaks(text)).toEqual([])
        expect(text).toContain('[redacted …KEY1]')
        expect(text).toContain('[redacted …KEY3]')
        expect(text).toContain('[redacted …KEY2]')
        expect(text).toContain('[redacted …KEY4]')
        const lore = partText(await admittedSourceOf(owner, 'lorebook', db), 'lorebook', 0)
        expect(leaks(lore)).toEqual([])
        expect(lore).toContain(`[redacted …${PEM_BODY.slice(-4)}]`)
    })

    test('T-RED1 a character-scope key of another card is not in this card set', async () => {
        vault.plaintexts = []
        const mine = makeCharacter({ desc: `x ${TTS_KEY}` })
        const info = await admittedSourceOf(mine, 'info', makeDb())
        expect(partText(info, 'info')).toContain(TTS_KEY)
        const other = makeCharacter({ oaiTTSConfig: { apiKey: TTS_KEY } })
        expect(buildRedactor(makeDb(), other)(`x ${TTS_KEY}`)).not.toContain(TTS_KEY)
    })

    test('T-RED6 PEM armour lines stay readable while the body is redacted', async () => {
        vault.plaintexts = []
        const db = makeDb({ vertexPrivateKey: `${PEM_BEGIN}\n${PEM_BODY}\n-----END PRIVATE KEY-----` })
        const owner = makeCharacter({ desc: `${PEM_BEGIN}\n${PEM_BODY}\n-----END PRIVATE KEY-----` })
        const text = partText(await admittedSourceOf(owner, 'info', db), 'info')
        expect(text).toContain(PEM_BEGIN)
        expect(text).toContain('-----END PRIVATE KEY-----')
        expect(text).not.toContain(PEM_BODY)
    })

    test('T-RED6 armour lines of a preset or character key stay readable too', async () => {
        vault.plaintexts = []
        const pem = `${PEM_BEGIN}\n${PEM_BODY}\n-----END PRIVATE KEY-----`
        const db = makeDb({ botPresets: [{ name: 'p', openAIKey: pem }] })
        const owner = makeCharacter({ desc: pem, oaiTTSConfig: { apiKey: pem } })
        const text = partText(await admittedSourceOf(owner, 'info', db), 'info')
        expect(text).toContain(PEM_BEGIN)
        expect(text).not.toContain(PEM_BODY)
    })

    test('T-RED2 no page of the redacted text holds a key fragment, wherever the page boundary falls', async () => {
        vault.plaintexts = []
        const owner = makeCharacter({ desc: `${'a'.repeat(120)}${CONNECTION_KEY}${'b'.repeat(40)}` })
        const text = partText(await admittedSourceOf(owner, 'info'), 'info')
        for (let budget = 100; budget < 260; budget += 7) {
            let offset = 0
            let joined = ''
            for (;;) {
                const page = takeWithinBytes(text, offset, budget)
                expect(page.text).not.toContain(CONNECTION_KEY.slice(0, 12))
                expect(page.text).not.toContain(CONNECTION_KEY.slice(-12))
                joined += page.text
                if (page.next === null) {
                    break
                }
                offset = page.next
            }
            expect(joined).toBe(text)
        }
    })

    test('T-RED3 a preview clip across a key holds no fragment', async () => {
        vault.plaintexts = []
        const owner = makeCharacter({ globalLore: [{ key: 'k', secondkey: '', insertorder: 1, comment: 'c', content: `${'a'.repeat(60)}${CONNECTION_KEY}`, mode: 'normal', alwaysActive: false, selective: false }] })
        const text = partText(await admittedSourceOf(owner, 'lorebook'), 'lorebook', 0)
        for (let max = 60; max < text.length; max += 3) {
            expect(clipBytes(text, max).text).not.toContain(CONNECTION_KEY.slice(0, 10))
        }
    })

    test('T-RED4 searching a prefix of a key finds nothing', async () => {
        vault.plaintexts = []
        const owner = makeCharacter({ desc: `see ${CONNECTION_KEY}` })
        const text = partText(await admittedSourceOf(owner, 'info'), 'info')
        expect(searchOffsets(text, CONNECTION_KEY.slice(0, 14))).toEqual([])
        expect(searchOffsets(text, 'see [redacted')).toHaveLength(1)
    })
})

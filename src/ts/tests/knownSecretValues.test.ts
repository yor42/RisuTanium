/**
 * `knownSecretValues` is the one collection of configured credential values. The request-log redactor passes its own
 * field filter and must keep the set it always had (compatibility guard: the reference below is that loop, written
 * out); the app-data readers pass no filter and drop PEM armour lines, which widens the set as specified.
 */
import { describe, expect, test, vi } from 'vitest'

const vault = vi.hoisted(() => ({ plaintexts: [] as string[] }))

vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({
    vaultKnownPlaintexts: () => vault.plaintexts,
}))

import { isPemArmourLine, knownSecretValues } from '../knownSecretValues'
import { REVEAL_MIN_LENGTH } from '../requestLogRedact'
import { secretFieldValues } from '../shareStrip'
import { splitKeys } from '../process/request/keyRing'

const PEM_BODY = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7'
const PEM = `-----BEGIN PRIVATE KEY-----\n${PEM_BODY}\n-----END PRIVATE KEY-----`

function database(): object {
    return {
        connections: [{ key: 'conn-key-0123456789abcdef' }, { key: 'short' }],
        elevenLabKey: '  eleven-key-0123456789abcdef  ',
        openAIKey: 'first-key-0123456789abcd\nsecond-key-0123456789abc',
        vertexPrivateKey: PEM,
        additionalParams: [['header::Authorization', 'Bearer param-token-0123456789']],
    }
}

/** The request-log redactor's own collection loop, written out as the reference for the request-log field filter. */
function referenceForLog(db: object): string[] {
    const values = new Set<string>()
    const fields = secretFieldValues(db, 'database', (entry) => entry.field !== 'additionalParams' && entry.field !== 'vertexPrivateKey')
    const sources = [...fields, ...vault.plaintexts]
    for (const source of sources) {
        for (const line of splitKeys(source)) {
            const trimmed = line.trim()
            if (trimmed.length >= REVEAL_MIN_LENGTH) {
                values.add(trimmed)
            }
        }
    }
    return [...values]
}

const logFilter = (entry: { field: string }) => entry.field !== 'additionalParams' && entry.field !== 'vertexPrivateKey'

describe('knownSecretValues', () => {
    test('with the request-log field filter the set is exactly the one the redactor always built', () => {
        vault.plaintexts = ['vault-plain-0123456789abcdef', 'tiny']
        const db = database()
        const values = knownSecretValues(db, logFilter)
        expect(values).toEqual(referenceForLog(db))
        expect(values).toEqual(expect.arrayContaining([
            'conn-key-0123456789abcdef',
            'eleven-key-0123456789abcdef',
            'first-key-0123456789abcd',
            'second-key-0123456789abc',
            'vault-plain-0123456789abcdef',
        ]))
        expect(values).not.toContain('short')
        expect(values).not.toContain('tiny')
        expect(values.join('\n')).not.toContain('param-token')
        expect(values.join('\n')).not.toContain(PEM_BODY)
    })

    test('the app-data variant has no field filter and drops PEM armour lines, so it adds the Vertex key body and additionalParams', () => {
        vault.plaintexts = ['vault-plain-0123456789abcdef']
        const db = database()
        const logSet = knownSecretValues(db, logFilter)
        const appData = knownSecretValues(db, undefined, (line) => !isPemArmourLine(line))
        expect(appData).toEqual(expect.arrayContaining(logSet))
        expect(appData).toContain(PEM_BODY)
        expect(appData).toContain('Bearer param-token-0123456789')
        expect(appData.filter((value) => value.startsWith('-----'))).toEqual([])
        expect(appData.length).toBe(logSet.length + 2)
        expect(knownSecretValues(db).some((value) => value.startsWith('-----BEGIN'))).toBe(true)
    })

    test('a value the vault and a field share is listed once, and nothing under the length floor is kept', () => {
        vault.plaintexts = ['conn-key-0123456789abcdef', 'x'.repeat(REVEAL_MIN_LENGTH - 1), 'y'.repeat(REVEAL_MIN_LENGTH)]
        const values = knownSecretValues(database(), logFilter)
        expect(values.filter((value) => value === 'conn-key-0123456789abcdef')).toHaveLength(1)
        expect(values).toContain('y'.repeat(REVEAL_MIN_LENGTH))
        expect(values.every((value) => value.length >= REVEAL_MIN_LENGTH)).toBe(true)
    })

    test('isPemArmourLine matches only BEGIN and END framing lines', () => {
        expect(isPemArmourLine('-----BEGIN PRIVATE KEY-----')).toBe(true)
        expect(isPemArmourLine('-----END RSA PRIVATE KEY-----')).toBe(true)
        expect(isPemArmourLine(PEM_BODY)).toBe(false)
        expect(isPemArmourLine('-----BEGIN PRIVATE KEY----- trailing')).toBe(false)
    })
})

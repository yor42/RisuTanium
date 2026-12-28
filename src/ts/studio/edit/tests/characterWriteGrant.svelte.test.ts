// @vitest-environment node
/** The grant that lets one synchronous Iris write block address a character that is not selected. */
import { describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: { characters: [{ type: 'character', chaId: 'C' }, { type: 'character', chaId: 'O' }] } }, selIdState: { selId: 1 }, clearCharEmotionCache: () => {} }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))

import { characterOwnerKey } from 'src/ts/studio/history/ownerPhase'
import { grantedCharacterId, withCharacterWriteGrant } from '../characterWriteGrant'
import { resolveLiveTarget } from '../studioSetters'

describe('the character write grant', () => {
    test('a setter target resolves only for the granted character, and only during the block', () => {
        const owner = characterOwnerKey('C')
        expect(resolveLiveTarget(owner)).toEqual({ ok: false, reason: 'not-selected' })
        let during: unknown
        expect(withCharacterWriteGrant('C', () => { during = resolveLiveTarget(owner).ok })).toBe(true)
        expect(during).toBe(true)
        expect(resolveLiveTarget(owner)).toEqual({ ok: false, reason: 'not-selected' })
    })

    test('a throw clears the grant', () => {
        expect(() => withCharacterWriteGrant('C', () => { throw new Error('x') })).toThrow('x')
        expect(grantedCharacterId()).toBeNull()
    })

    test('a grant inside a grant is refused and does not run', () => {
        const inner = vi.fn()
        let accepted: boolean | null = null
        withCharacterWriteGrant('C', () => {
            accepted = withCharacterWriteGrant('O', inner)
            expect(grantedCharacterId()).toBe('C')
        })
        expect(accepted).toBe(false)
        expect(inner).not.toHaveBeenCalled()
    })
})

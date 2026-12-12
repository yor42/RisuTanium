import { get, writable } from 'svelte/store'
import { describe, expect, test, vi } from 'vitest'

// Nothing is selected (Home, Utility, Hybrid): the selection is -1 and the character accessors return undefined despite
// their declared types, as in production.
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: { characters: [], modules: [], enabledModules: [], customPromptTemplateToggle: 't10=T10===1' } })
    const selection = $state({ selId: -1 })
    return {
        DBState: state,
        selIdState: selection,
        selectedCharID: writable(-1),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const stores = await import('src/ts/stores.svelte')
    const characterAt = () => stores.DBState.db.characters?.[get(stores.selectedCharID)]
    return {
        appVer: '1234.5.67',
        getDatabase: () => stores.DBState.db,
        getCurrentCharacter: () => characterAt(),
        getCurrentChat: () => {
            const owner = characterAt()
            return owner?.chats?.[owner.chatPage]
        },
    } as unknown as typeof import('src/ts/storage/database.svelte')
})

import { engineToggleDefault } from '../toggleDefaultsLive.svelte'

describe('engineToggleDefault with no selected character and no subject', () => {
    // Compatibility guard: an undefined owner is tolerated and the prompt template's own defaults still apply.
    test('reads the prompt template default instead of throwing', () => {
        expect(engineToggleDefault('toggle_t10')).toBe('1')
        expect(engineToggleDefault('toggle_missing')).toBeUndefined()
    })
})

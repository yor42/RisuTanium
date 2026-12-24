/**
 * The conversation-long grant memory: keyed by conversation, read only under the assistant that made it, emptied by a
 * reload. A pure module; no store or mock is involved.
 */
import { describe, expect, test, vi } from 'vitest'
import { clearAssistantConversationGrants, clearConversationGrants, conversationGrantsOf, recordConversationGrant, retainConversationGrants } from '../appDataSessionGrants'

describe('appDataSessionGrants', () => {
    test('a grant is read for its own conversation and assistant only, as a copy', () => {
        recordConversationGrant('c1', 'a1', 'bob', '')
        expect([...conversationGrantsOf('c1', 'a1', '')]).toEqual(['bob'])
        expect([...conversationGrantsOf('c2', 'a1', '')]).toEqual([])
        expect([...conversationGrantsOf('c1', 'a2', '')]).toEqual([])
        const copy = conversationGrantsOf('c1', 'a1', '') as Set<string>
        copy.add('mallory')
        expect([...conversationGrantsOf('c1', 'a1', '')]).toEqual(['bob'])
        clearConversationGrants('c1')
    })

    test('an entry that names another assistant is replaced, never merged', () => {
        recordConversationGrant('c1', 'a1', 'bob', '')
        recordConversationGrant('c1', 'a2', 'carol', '')
        expect([...conversationGrantsOf('c1', 'a1', '')]).toEqual([])
        expect([...conversationGrantsOf('c1', 'a2', '')]).toEqual(['carol'])
        clearConversationGrants('c1')
    })

    test('an empty id records nothing', () => {
        recordConversationGrant('', 'a1', 'bob', '')
        recordConversationGrant('c1', '', 'bob', '')
        recordConversationGrant('c1', 'a1', '', '')
        expect([...conversationGrantsOf('c1', 'a1', '')]).toEqual([])
    })

    test('clearing an assistant removes every conversation of that assistant and no other', () => {
        recordConversationGrant('c1', 'a1', 'bob', '')
        recordConversationGrant('c2', 'a1', 'bob', '')
        recordConversationGrant('c3', 'a2', 'bob', '')
        clearAssistantConversationGrants('a1')
        expect([...conversationGrantsOf('c1', 'a1', '')]).toEqual([])
        expect([...conversationGrantsOf('c2', 'a1', '')]).toEqual([])
        expect([...conversationGrantsOf('c3', 'a2', '')]).toEqual(['bob'])
        clearConversationGrants('c3')
    })

    test('E9-T5 a reload starts empty: a fresh module instance sees nothing of the earlier one (compatibility guard)', async () => {
        recordConversationGrant('c1', 'a1', 'bob', '')
        vi.resetModules()
        const fresh = await import('../appDataSessionGrants')
        expect([...fresh.conversationGrantsOf('c1', 'a1', '')]).toEqual([])
        clearConversationGrants('c1')
    })
    test('T11 retaining keeps the assistants the predicate accepts, removes the rest, and an entry whose predicate throws is removed', () => {
        recordConversationGrant('c1', 'a1', 'bob', '')
        recordConversationGrant('c2', 'a2', 'bob', '')
        recordConversationGrant('c3', 'a3', 'bob', '')
        retainConversationGrants((id) => {
            if (id === 'a3') throw new Error('unreadable')
            return id === 'a1'
        })
        expect([...conversationGrantsOf('c1', 'a1', '')]).toEqual(['bob'])
        expect([...conversationGrantsOf('c2', 'a2', '')]).toEqual([])
        expect([...conversationGrantsOf('c3', 'a3', '')]).toEqual([])
        clearConversationGrants('c1')
    })

    test('R8 a grant counts only under the epoch it was made under, a new epoch replaces the entry, and retain receives the epoch', () => {
        recordConversationGrant('c1', 'a1', 'bob', 'e1')
        expect([...conversationGrantsOf('c1', 'a1', 'e1')]).toEqual(['bob'])
        expect([...conversationGrantsOf('c1', 'a1', 'e2')]).toEqual([])
        recordConversationGrant('c1', 'a1', 'carol', 'e2')
        expect([...conversationGrantsOf('c1', 'a1', 'e1')]).toEqual([])
        expect([...conversationGrantsOf('c1', 'a1', 'e2')]).toEqual(['carol'])
        recordConversationGrant('c1', 'a1', 'dave', 'e2')
        expect([...conversationGrantsOf('c1', 'a1', 'e2')].sort()).toEqual(['carol', 'dave'])
        const seen: Array<[string, string]> = []
        retainConversationGrants((id, epoch) => {
            seen.push([id, epoch])
            return true
        })
        expect(seen).toEqual([['a1', 'e2']])
        retainConversationGrants((_id, epoch) => epoch === 'e1')
        expect([...conversationGrantsOf('c1', 'a1', 'e2')]).toEqual([])
        clearConversationGrants('c1')
    })
})

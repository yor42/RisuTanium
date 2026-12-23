import { describe, expect, test, vi } from 'vitest'
import { nodeTierOpen, nodeWorkspaceCanon, nodeWorkspaceScopeKey, parseNodeWorkspaceCanon, parseNodeWorkspaceScope } from '../nodeWorkspaceAddress'
import { folderRootKey } from '../../../mcp/folder/folderUndo'
import { sha256Hex } from '../../../../assetHash'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))

const ID ='aaaaaaaa-1111-4111-8111-11111111111a'

describe('the Node workspace address', () => {
    test('a lowercase uuid round trips through the scope key and the canon', () => {
        expect(nodeWorkspaceScopeKey(ID)).toBe(`assistant:${ID}`)
        expect(nodeWorkspaceCanon(ID)).toBe(`node-workspace:${ID}`)
        expect(parseNodeWorkspaceScope(`assistant:${ID}`)).toBe(ID)
        expect(parseNodeWorkspaceCanon(`node-workspace:${ID}`)).toBe(ID)
    })

    test('an uppercase or malformed id is refused everywhere', () => {
        const upper = ID.toUpperCase()
        expect(nodeWorkspaceScopeKey(upper)).toBeNull()
        expect(nodeWorkspaceCanon(upper)).toBeNull()
        expect(parseNodeWorkspaceScope(`assistant:${upper}`)).toBeNull()
        expect(parseNodeWorkspaceCanon(`node-workspace:${upper}`)).toBeNull()
        expect(parseNodeWorkspaceScope('assistant:abc')).toBeNull()
        expect(parseNodeWorkspaceCanon(`node-workspace:${ID}/x`)).toBeNull()
    })

    test('non-Node strings and non-strings parse to null', () => {
        for (const value of ['C:\\work\\proj', '/work/proj', 'saf:abc', 'ws1', '', `assistant:${ID}x`, 5, null, undefined, {}]) {
            expect(parseNodeWorkspaceScope(value)).toBeNull()
            expect(parseNodeWorkspaceCanon(value)).toBeNull()
        }
        expect(parseNodeWorkspaceScope(`node-workspace:${ID}`)).toBeNull()
        expect(parseNodeWorkspaceCanon(`assistant:${ID}`)).toBeNull()
    })

    test('the tier is closed exactly for an assistant scope', () => {
        expect(nodeTierOpen(`assistant:${ID}`)).toBe(false)
        expect(nodeTierOpen('ws1')).toBe(true)
        expect(nodeTierOpen('assistant:not-a-uuid')).toBe(true)
        expect(nodeTierOpen(`assistant:${ID.toUpperCase()}`)).toBe(true)
        expect(nodeTierOpen('')).toBe(true)
    })

    test('the journal root key of a Node canon is the hash of its own pair, not a folded path', async () => {
        const expected = await sha256Hex(new TextEncoder().encode(JSON.stringify(['node-workspace', ID])))
        expect(await folderRootKey(`node-workspace:${ID}`)).toBe(expected)
        expect(await folderRootKey(`node-workspace:${ID}`)).not.toBe(await folderRootKey('node-workspace:bbbbbbbb-1111-4111-8111-11111111111a'))
    })
})

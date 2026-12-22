/**
 * T-guard-a: the pure record-shape guard (MC-13207). The mutants "a member name check that is case-sensitive", "separators
 * not removed from the name", "an array not walked", "an id key of an id-keyed map judged", "the id-keyed value not walked",
 * "a depth cap that stops silently" and "introducedForbidden ignores the stored paths" turn these red.
 */
import { describe, expect, test } from 'vitest'
import { forbiddenMemberPaths, introducedForbidden, isForbiddenMemberName } from '../scheduleRecordGuard'

describe('isForbiddenMemberName', () => {
    test.each(['grant', 'grants', 'toolGrant', 'folderHandle', 'folder_handle', 'folder-handles', 'HANDLE', 'alias', 'pathAlias', 'approval', 'approvals', 'approved', 'autoApprove'])(
        '%s is forbidden', (name) => {
            expect(isForbiddenMemberName(name)).toBe(true)
        })

    test.each(['id', 'slot', 'slotAt', 'state', 'owner', 'host', 'incarnation', 'instance', 'presetId', 'conversationId', 'text', 'hash', 'attempts', 'tools', 'onException', 'auth', 'files'])(
        '%s is allowed', (name) => {
            expect(isForbiddenMemberName(name)).toBe(false)
        })
})

describe('forbiddenMemberPaths', () => {
    test('finds a member at any depth and through arrays, with its path', () => {
        expect(forbiddenMemberPaths({ run: { presetId: 'p', folderHandle: 'h' } })).toEqual(['/run/folderHandle'])
        expect(forbiddenMemberPaths({ list: [{ ok: 1 }, { deep: { approval: true } }] })).toEqual(['/list/1/deep/approval'])
    })

    test('a value that is a string naming a grant is not a member', () => {
        expect(forbiddenMemberPaths({ text: 'grant the handle an alias for approval' })).toEqual([])
    })

    test('primitives and null have none', () => {
        expect(forbiddenMemberPaths(null)).toEqual([])
        expect(forbiddenMemberPaths('grant')).toEqual([])
        expect(forbiddenMemberPaths(4)).toEqual([])
    })

    test('id-keyed maps: the id is not judged, the value is', () => {
        const state = { v: 1, arms: { 'grant-1': { hv: 1, hash: 'h', at: 1 } }, ledger: { 'alias-job': { slot: 's', handle: 'x' } } }
        expect(forbiddenMemberPaths(state, ['arms', 'ledger'])).toEqual(['/ledger/alias-job/handle'])
        expect(forbiddenMemberPaths(state)).toEqual(['/arms/grant-1', '/ledger/alias-job', '/ledger/alias-job/handle'])
    })

    test('a top-level member named like a grant is forbidden even beside id-keyed maps', () => {
        expect(forbiddenMemberPaths({ v: 1, grants: {}, arms: {} }, ['arms', 'ledger'])).toEqual(['/grants'])
    })

    test('a nesting past the cap counts as forbidden, so the cap hides nothing', () => {
        let deep: Record<string, unknown> = { grant: 1 }
        for (let i = 0; i < 40; i++) {
            deep = { n: deep }
        }
        expect(forbiddenMemberPaths(deep).length).toBeGreaterThan(0)
    })
})

describe('introducedForbidden', () => {
    test('names only what the write adds: a kept member of a newer build is not introduced', () => {
        const stored = { v: 1, remind: { grant: 'kept' } }
        expect(introducedForbidden(stored, { ...stored, arms: {} })).toEqual([])
        expect(introducedForbidden(stored, { ...stored, approval: true })).toEqual(['/approval'])
    })

    test('with nothing stored every forbidden path is introduced', () => {
        expect(introducedForbidden(null, { v: 1, handle: 1 })).toEqual(['/handle'])
        expect(introducedForbidden(undefined, { v: 1 })).toEqual([])
    })
})

/**
 * The `wsmcp:` routing URL: what parses, what builds back, and that nothing malformed is read as a server.
 * Pure module; nothing is mocked.
 */
import { describe, expect, test } from 'vitest'
import { buildWorkspaceServerUrl, isWorkspaceServerUrl, parseWorkspaceServerUrl } from '../workspaceServerUrl'

const HASH = 'a'.repeat(64)
const ID = '0b6f2a9e-1c3d-4e5f-8a7b-9c0d1e2f3a4b'

describe('parseWorkspaceServerUrl', () => {
    test('a built URL parses back to its parts, for both kinds', () => {
        for (const kind of ['http', 'stdio'] as const) {
            const url = buildWorkspaceServerUrl({ kind, id: ID, hash: HASH })
            expect(url).toBe(`wsmcp:${kind}/${ID}/${HASH}`)
            expect(parseWorkspaceServerUrl(url)).toEqual({ kind, id: ID, hash: HASH })
        }
    })

    test.each([
        ['another scheme', `https://x.test/${ID}/${HASH}`],
        ['an unknown kind', `wsmcp:ws/${ID}/${HASH}`],
        ['a missing hash', `wsmcp:http/${ID}`],
        ['an extra segment', `wsmcp:http/${ID}/${HASH}/x`],
        ['a short hash', `wsmcp:http/${ID}/${'a'.repeat(63)}`],
        ['an upper-case hash', `wsmcp:http/${ID}/${'A'.repeat(64)}`],
        ['an empty id', `wsmcp:http//${HASH}`],
        ['an id with a colon', `wsmcp:http/a:b/${HASH}`],
        ['an id with a bidi control', `wsmcp:http/a‮b/${HASH}`],
        ['an id with a space', `wsmcp:http/a b/${HASH}`],
        ['a query', `wsmcp:http/${ID}/${HASH}?x=1`],
        ['an upper-case scheme', `WSMCP:http/${ID}/${HASH}`],
    ])('%s is not a server URL', (_label, url) => {
        expect(parseWorkspaceServerUrl(url)).toBeNull()
    })

    test('a non-string is not a server URL and never throws', () => {
        expect(parseWorkspaceServerUrl(undefined)).toBeNull()
        expect(parseWorkspaceServerUrl(7)).toBeNull()
        expect(isWorkspaceServerUrl(null)).toBe(false)
    })

    test('isWorkspaceServerUrl names the scheme even when the rest is malformed', () => {
        expect(isWorkspaceServerUrl('wsmcp:garbage')).toBe(true)
        expect(isWorkspaceServerUrl('stdio:{}')).toBe(false)
    })

    test('build refuses an id or hash that would not parse back', () => {
        expect(buildWorkspaceServerUrl({ kind: 'http', id: 'a/b', hash: HASH })).toBeNull()
        expect(buildWorkspaceServerUrl({ kind: 'http', id: ID, hash: 'xyz' })).toBeNull()
    })
})

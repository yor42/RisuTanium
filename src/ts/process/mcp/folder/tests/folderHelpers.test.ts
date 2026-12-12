/**
 * #1917: the helpers the folder gate and the folder client used to declare twice are one. Each case compares the shared
 * helper with a verbatim copy of the declarations it replaced, over a corpus of arguments and over every code.
 */
import { describe, expect, test } from 'vitest'
import { denyListedToolContent, FOLDER_NO_EXACT_FILE_TEXT, folderMissingToolContent, refusedToolContent } from '../../../request/toolLoop'
import { normalizeWorkspacePath } from '../../../utility/workspace/paths'
import type { FolderCode } from '../folderBackend'
import {
    FOLDER_CHANGED_TEXT, FOLDER_IN_USE_TEXT, FOLDER_IO_WRITE_TEXT, FOLDER_READ_ONLY_TEXT, FOLDER_TOO_LARGE_TEXT, FOLDER_UNSUPPORTED_FS_TEXT, FOLDER_UNVERIFIABLE_WRITE_TEXT,
    folderArgString, folderPathArg, folderSharedCodeContent, folderWriteCodeContent,
} from '../folderApproval'

// Verbatim from the gate (floorPath) before the merge.
function legacyFloorPath(args: unknown, key: string, optional: boolean): string | null {
    const record = args && typeof args === 'object' ? args as Record<string, unknown> : {}
    const value = record[key]
    if (typeof value !== 'string') {
        return optional ? '' : null
    }
    const raw = optional ? value.replace(/\/+$/, '') : value
    if (optional && (raw === '' || raw === '.')) {
        return ''
    }
    const normalized = normalizeWorkspacePath(raw)
    return normalized.ok ? normalized.path : null
}

// Verbatim from the client (optionalDir, requiredPath) before the merge.
function legacyOptionalDir(args: unknown, key: string): string | null {
    const value = args && typeof args === 'object' ? (args as Record<string, unknown>)[key] : undefined
    const raw = typeof value === 'string' ? value : undefined
    if (raw === undefined) {
        return ''
    }
    const stripped = raw.replace(/\/+$/, '')
    if (stripped === '' || stripped === '.') {
        return ''
    }
    const normalized = normalizeWorkspacePath(stripped)
    return normalized.ok ? normalized.path : null
}

function legacyRequiredPath(args: unknown, key: string): string | null {
    const value = args && typeof args === 'object' ? (args as Record<string, unknown>)[key] : undefined
    if (typeof value !== 'string') {
        return null
    }
    const normalized = normalizeWorkspacePath(value)
    return normalized.ok ? normalized.path : null
}

const PATHS = [
    '', '.', '..', './', '/', '//', 'a', 'a/', 'a//', 'a/b', 'a/./b', 'a/../b', '../a', '/abs', 'C:\\x', 'a\\b', 'a\u0000b', ' a', 'a ', 'dir/.', 'dir/..',
    'CON', 'a:b', 'a/b/c.txt', '.env', 'ünï/çode', 'x'.repeat(400), 'a/'.repeat(80),
]
const VALUES: unknown[] = [...PATHS, undefined, null, 0, 1, true, {}, [], ['a']]
const ARGS: unknown[] = [undefined, null, 'path', 0, [], ...VALUES.map((value) => ({ path: value, dir: value, from: value })), { other: 'a' }]

describe('#1917 path arguments', () => {
    test('(CG) the shared reader gives the gate\'s and the client\'s old answers for every corpus entry', () => {
        let compared = 0
        for (const args of ARGS) {
            for (const key of ['path', 'dir', 'from', 'missing']) {
                expect(folderPathArg(args, key, true)).toBe(legacyFloorPath(args, key, true))
                expect(folderPathArg(args, key, false)).toBe(legacyFloorPath(args, key, false))
                expect(folderPathArg(args, key, true)).toBe(legacyOptionalDir(args, key))
                expect(folderPathArg(args, key, false)).toBe(legacyRequiredPath(args, key))
                compared += 4
            }
        }
        expect(compared).toBeGreaterThan(500)
    })

    test('(CG) a string argument is the string or undefined', () => {
        expect(folderArgString({ a: 'x' }, 'a')).toBe('x')
        expect(folderArgString({ a: 1 }, 'a')).toBeUndefined()
        expect(folderArgString(null, 'a')).toBeUndefined()
        expect(folderArgString('a', 'a')).toBeUndefined()
    })
})

// Verbatim from the client's codedContent before the merge, with the file's own constants.
const LEGACY_READ_UNVERIFIABLE = 'The file could not be checked safely; nothing was done.'
function legacyReadContent(name: string, code: FolderCode): unknown {
    const plainText = (text: string) => [{ type: 'text', text }]
    switch (code) {
        case 'not-found':
        case 'not-exact':
            return plainText(FOLDER_NO_EXACT_FILE_TEXT)
        case 'link':
        case 'floor':
        case 'invalid':
            return denyListedToolContent(name)
        case 'root-missing':
            return folderMissingToolContent(name)
        case 'not-consented':
        case 'folder-unsupported':
            return refusedToolContent(name)
        case 'changed':
        case 'unverifiable':
            return plainText(LEGACY_READ_UNVERIFIABLE)
        default:
            return null
    }
}

const CODES: FolderCode[] = ['not-found', 'not-exact', 'link', 'floor', 'invalid', 'root-missing', 'not-consented', 'folder-unsupported', 'changed', 'in-use', 'read-only', 'unsupported-fs', 'unverifiable', 'too-large', 'io']

describe('#1917 coded refusals', () => {
    test('(CG) the codes both paths share are answered alike, and the read path\'s unverifiable text is the write path\'s', () => {
        expect(LEGACY_READ_UNVERIFIABLE).toBe(FOLDER_UNVERIFIABLE_WRITE_TEXT)
        for (const code of CODES) {
            const shared = folderSharedCodeContent('folder_read', code)
            const legacy = legacyReadContent('folder_read', code)
            if (['changed', 'unverifiable'].includes(code)) {
                expect(shared).toBeNull()
            } else if (legacy !== null) {
                expect(shared).toEqual(legacy)
            } else {
                expect(shared).toBeNull()
            }
        }
    })

    test('(CG) the write path answers every code as before', () => {
        const expected: Partial<Record<FolderCode, string>> = {
            changed: FOLDER_CHANGED_TEXT, 'in-use': FOLDER_IN_USE_TEXT, 'read-only': FOLDER_READ_ONLY_TEXT, 'unsupported-fs': FOLDER_UNSUPPORTED_FS_TEXT,
            unverifiable: FOLDER_UNVERIFIABLE_WRITE_TEXT, 'too-large': FOLDER_TOO_LARGE_TEXT, io: FOLDER_IO_WRITE_TEXT,
        }
        for (const code of CODES) {
            const content = folderWriteCodeContent('folder_write', code)
            const legacy = legacyReadContent('folder_write', code)
            if (expected[code] !== undefined) {
                expect(content).toEqual([{ type: 'text', text: expected[code] }])
            } else {
                expect(content).toEqual(legacy)
            }
        }
    })
})

/**
 * The user's own program names for local MCP servers: the entry rules (cases shared with the native side), the stored
 * list, and what an unreadable or unsaved file does. The byte store is the in-memory test store.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { nodeCreatableViolation, tauriCreatableViolation } from 'src/ts/storage/store/keyRules'
import vectors from './ownProgramVectors.json'

const h = vi.hoisted(() => ({ store: null as MemoryByteStore | null, os: 'linux' }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => h.os }))

import {
    addOwnProgram, BUILTIN_PROGRAMS, checkOwnProgram, listOwnPrograms, OWN_PROGRAM_LIMIT, OWN_PROGRAMS_KEY, programListed, removeOwnProgram,
    resetOwnProgramsForTests,
} from '../ownPrograms'

const bytes = (value: unknown) => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value))
const stored = () => {
    const held = h.store!.files.get(OWN_PROGRAMS_KEY)
    return held === undefined ? null : new TextDecoder().decode(held)
}
const put = (value: unknown) => { h.store!.files.set(OWN_PROGRAMS_KEY, bytes(value)) }

beforeEach(() => {
    resetOwnProgramsForTests()
    h.store = createMemoryByteStore()
    h.os = 'linux'
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('the entry rules', () => {
    test.each(vectors.map((vector) => [JSON.stringify(vector.input).slice(0, 40), vector] as const))('%s', (_label, vector) => {
        const input = vector.input.repeat(vector.repeat ?? 1)
        for (const [windows, expected] of [[true, vector.windows], [false, vector.posix]] as const) {
            const checked = checkOwnProgram(input, windows)
            expect(checked.ok === true ? 'ok' : checked.reason, `windows=${windows}`).toBe(expected)
            if (checked.ok === true) {
                expect(checked.program).toBe(input.trim())
            }
        }
    })

    // Not in the shared cases: the native reader cannot hold one, so a file with one is unreadable there.
    test('a lone surrogate is refused', () => {
        expect(checkOwnProgram('a\uD800b', false)).toEqual({ ok: false, reason: 'character' })
    })
})

describe('the stored list', () => {
    test('the key is creatable on every store, and nothing stored is an empty list', async () => {
        expect(tauriCreatableViolation(OWN_PROGRAMS_KEY)).toBeNull()
        expect(nodeCreatableViolation(OWN_PROGRAMS_KEY)).toBeNull()
        expect(await listOwnPrograms()).toEqual({ state: 'loaded', programs: [] })
    })

    test('an added program is stored trimmed, listed, and removed again', async () => {
        expect(await addOwnProgram('  python ')).toEqual({ ok: true, program: 'python' })
        expect(JSON.parse(stored()!)).toEqual({ v: 1, programs: ['python'] })
        expect(await programListed('python')).toBe(true)
        expect(await removeOwnProgram('python')).toEqual({ ok: true })
        expect(await programListed('python')).toBe(false)
        expect(JSON.parse(stored()!)).toEqual({ v: 1, programs: [] })
    })

    test('only the exact text is listed; the built-in names need no list and read nothing', async () => {
        put({ v: 1, programs: ['python'] })
        for (const other of ['Python', 'python ', ' python', 'python3', 'python.exe', '/usr/bin/python']) {
            expect(await programListed(other), other).toBe(false)
        }
        h.store!.reads.length = 0
        for (const name of BUILTIN_PROGRAMS) {
            expect(await programListed(name), name).toBe(true)
        }
        expect(h.store!.reads).toEqual([])
    })

    test('a refusal, a repeat and the hundred-and-first entry change nothing', async () => {
        expect(await addOwnProgram('python -m x')).toEqual({ ok: false, reason: 'arguments' })
        expect(await addOwnProgram('npx')).toEqual({ ok: false, reason: 'builtin' })
        h.os = 'windows'
        expect(await addOwnProgram('run.bat')).toEqual({ ok: false, reason: 'script' })
        expect(stored()).toBeNull()
        put({ v: 1, programs: Array.from({ length: OWN_PROGRAM_LIMIT }, (_, i) => `tool${i}`) })
        const before = stored()
        expect(await addOwnProgram('tool0')).toEqual({ ok: false, reason: 'duplicate' })
        expect(await addOwnProgram('python')).toEqual({ ok: false, reason: 'full' })
        expect(stored()).toBe(before)
    })

    test('two changes made back to back both survive', async () => {
        await Promise.all([addOwnProgram('python'), addOwnProgram('ruby')])
        expect(await listOwnPrograms()).toEqual({ state: 'loaded', programs: ['python', 'ruby'] })
    })

    test('a stored entry that breaks the rules is not listed and admits nothing', async () => {
        h.os = 'windows'
        put({ v: 1, programs: ['python', 'run.bat', 'python -m x', ' spaced', 'npx', 7, 'python'] })
        expect(await listOwnPrograms()).toEqual({ state: 'loaded', programs: ['python'] })
        for (const bad of ['run.bat', 'python -m x', ' spaced']) {
            expect(await programListed(bad), bad).toBe(false)
        }
    })

    test.each([
        ['not json'],
        [{ v: 2, programs: ['python'] }],
        [{ v: 1, programs: 'python' }],
        [['python']],
        [JSON.stringify({ v: 1, programs: ['python'], pad: 'x'.repeat(256 * 1024) })],
    ])('a file this build cannot read admits nothing and is never overwritten (%#)', async (content) => {
        put(content)
        const before = stored()
        expect(await listOwnPrograms()).toEqual({ state: 'unreadable' })
        expect(await programListed('python')).toBe(false)
        expect(await addOwnProgram('ruby')).toEqual({ ok: false, reason: 'unreadable' })
        expect(await removeOwnProgram('python')).toEqual({ ok: false, reason: 'unreadable' })
        expect(stored()).toBe(before)
        expect(h.store!.writes).toEqual([])
    })

    test('a failed read refuses the change, and a failed write is reported and admits nothing', async () => {
        h.store!.failRead = () => new Error('no read')
        expect(await addOwnProgram('python')).toEqual({ ok: false, reason: 'unreadable' })
        h.store!.failRead = null
        h.store!.failWrite = () => new Error('no write')
        expect(await addOwnProgram('python')).toEqual({ ok: false, reason: 'not-saved' })
        expect(await programListed('python')).toBe(false)
        h.store!.failWrite = null
        expect(await addOwnProgram('python')).toEqual({ ok: true, program: 'python' })
        h.store!.failWrite = () => new Error('no write')
        expect(await removeOwnProgram('python')).toEqual({ ok: false, reason: 'not-saved' })
        expect(await programListed('python')).toBe(true)
    })
})

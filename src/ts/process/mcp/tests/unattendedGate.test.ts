// @vitest-environment node
/**
 * T3b-21 the pure gate of an unattended run: for each (url, class) pair and each tool authority it answers continue (null) or
 * exactly one of `tools-off`, `files-off`, `class`. New rule, no pre-fix base: the gate does not exist there.
 */
import { describe, expect, test } from 'vitest'
import { gateUnattendedCall, tierMissReason, unattendedGate, UNATTENDED_REASONS } from '../unattended'
import { CAPABILITY_CLASSES, classifyCapability, type CapabilityClass } from '../toolCapability'
import type { UnattendedRun, UnattendedSnapshot } from '../../request/toolLoop'

const ON = { tools: true, files: true } as const
const FILES_OFF = { tools: true, files: false } as const
const TOOLS_OFF = { tools: false, files: true } as const

describe('T3b-21 unattendedGate', () => {
    test('tools off refuses every (url, class) pair with tools-off, whatever files says', () => {
        for (const cap of CAPABILITY_CLASSES) {
            for (const url of ['internal:pure', 'internal:folder', 'internal:workspace', 'http://x.test/mcp']) {
                expect(unattendedGate(url, cap, TOOLS_OFF), `${url} ${cap}`).toBe('tools-off')
                expect(unattendedGate(url, cap, { tools: false, files: false }), `${url} ${cap}`).toBe('tools-off')
            }
        }
    })

    test('the pure and delegation tools continue with tools on, files or not', () => {
        for (const snap of [ON, FILES_OFF]) {
            expect(unattendedGate('internal:pure', 'free', snap)).toBeNull()
            expect(unattendedGate('internal:delegate', 'free', snap)).toBeNull()
        }
    })

    test('a folder read and a folder write continue only with files on; without it they are files-off', () => {
        for (const cap of ['folder-read', 'folder-write'] as const) {
            expect(unattendedGate('internal:folder', cap, ON)).toBeNull()
            expect(unattendedGate('internal:folder', cap, FILES_OFF)).toBe('files-off')
        }
    })

    test('every other class, and every free tool that is not pure or delegation, is class with tools and files on', () => {
        const allowed = new Set<string>(['internal:pure|free', 'internal:delegate|free', 'internal:folder|folder-read', 'internal:folder|folder-write'])
        const urls = ['internal:pure', 'internal:delegate', 'internal:folder', 'internal:workspace', 'internal:checklist', 'internal:remind', 'internal:aiaccess', 'internal:googlesearch', 'internal:risuai', 'internal:script', 'stdio:x', 'http://x.test/mcp']
        for (const url of urls) {
            for (const cap of CAPABILITY_CLASSES) {
                if (!allowed.has(`${url}|${cap}`)) {
                    expect(unattendedGate(url, cap, ON), `${url} ${cap}`).toBe('class')
                }
            }
        }
    })

    test('a delete, an instruction write and an unclassified tool as the real classifier names them are class', () => {
        const cases: Array<[string, string, unknown]> = [
            ['internal:folder', 'folder_delete', { path: 'a.txt' }],
            ['internal:folder', 'folder_write', { path: 'AGENTS.md', text: 'x' }],
            ['internal:folder', 'folder_write', { path: 5, text: 'x' }],
            ['internal:folder', 'folder_unknown', {}],
            ['internal:checklist', 'update_checklist', {}],
            ['internal:workspace', 'write_file', { path: 'a.txt' }],
        ]
        for (const [url, name, args] of cases) {
            const cap: CapabilityClass = classifyCapability(url, name, args)
            expect(unattendedGate(url, cap, ON), `${url} ${name}`).toBe('class')
        }
    })

    test('only reasons of the closed set come out of the gate', () => {
        for (const snap of [ON, FILES_OFF, TOOLS_OFF]) {
            for (const cap of CAPABILITY_CLASSES) {
                const reason = unattendedGate('internal:folder', cap, snap)
                expect(reason === null || UNATTENDED_REASONS.includes(reason)).toBe(true)
            }
        }
    })
})

describe('gateUnattendedCall reads the authority fresh and fails closed', () => {
    function runOf(snapshot: () => Promise<UnattendedSnapshot>): UnattendedRun {
        return { snapshot, policy: 'deny', onException: () => undefined }
    }

    test('one read per call; the second call sees a revoked authority', async () => {
        let reads = 0
        let tools = true
        const run = runOf(async () => {
            reads += 1
            return { ok: true, tools, files: true }
        })
        expect(await gateUnattendedCall(run, 'internal:folder', 'folder-read')).toBeNull()
        tools = false
        expect(await gateUnattendedCall(run, 'internal:folder', 'folder-read')).toBe('tools-off')
        expect(reads).toBe(2)
    })

    test('a rejecting read and an ok:false read are tools-off', async () => {
        expect(await gateUnattendedCall(runOf(async () => { throw new Error('down') }), 'internal:pure', 'free')).toBe('tools-off')
        expect(await gateUnattendedCall(runOf(async () => ({ ok: false })), 'internal:pure', 'free')).toBe('tools-off')
    })
})

describe('tierMissReason names the first miss of the tier', () => {
    const base = { undoKept: true, runnable: false, spent: false, auditBroken: false }

    test('each miss has its own reason and the order is eligibility, limit, log, row', () => {
        expect(tierMissReason(base)).toBe('no-row')
        expect(tierMissReason({ ...base, undoKept: false })).toBe('no-undo-copy')
        expect(tierMissReason({ ...base, runnable: true })).toBe('runnable-name')
        expect(tierMissReason({ ...base, spent: true })).toBe('change-limit')
        expect(tierMissReason({ ...base, auditBroken: true })).toBe('log-unwritable')
        expect(tierMissReason({ undoKept: false, runnable: true, spent: true, auditBroken: true })).toBe('no-undo-copy')
        expect(tierMissReason({ ...base, runnable: true, spent: true })).toBe('runnable-name')
        expect(tierMissReason({ ...base, spent: true, auditBroken: true })).toBe('change-limit')
    })
})

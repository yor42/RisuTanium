// @vitest-environment node
/**
 * T3b-21 the pure gate of an unattended run: for each (url, class) pair and each tool authority it answers continue (null) or
 * exactly one of `tools-off`, `files-off`, `class`. New rule, no pre-fix base: the gate does not exist there.
 */
import { describe, expect, test } from 'vitest'
import { gateUnattendedCall, tierMissReason, unattendedGate, UNATTENDED_REASONS } from '../unattended'
import { CAPABILITY_CLASSES, classifyCapability, type CapabilityClass } from '../toolCapability'
import { buildWorkspaceServerUrl } from '../workspaceServerUrl'
import { defHash } from '../library/mcpServerHash'
import type { McpServerRecord } from '../library/mcpServerRecord'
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

    test('a delete in a folder continues only with the delete switch, files and tools all on; the switch lets nothing else through', () => {
        const all = { tools: true, files: true, deletes: true } as const
        expect(unattendedGate('internal:folder', 'folder-delete', all)).toBeNull()
        expect(unattendedGate('internal:folder', 'folder-delete', { ...all, deletes: false })).toBe('class')
        expect(unattendedGate('internal:folder', 'folder-delete', { ...all, files: false })).toBe('class')
        expect(unattendedGate('internal:folder', 'folder-delete', { ...all, tools: false })).toBe('tools-off')
        expect(unattendedGate('internal:workspace', 'folder-delete', all)).toBe('class')
        for (const cap of CAPABILITY_CLASSES) {
            if (cap !== 'folder-delete') {
                expect(unattendedGate('internal:folder', cap, all), cap).toBe(unattendedGate('internal:folder', cap, ON))
            }
        }
        expect(unattendedGate('internal:folder', classifyCapability('internal:folder', 'folder_delete', { path: 'AGENTS.md' }), all)).toBe('class')
    })

    test('the checklist continues only for a run that was offered it, with tools on', () => {
        const all = { tools: true, files: false, checklist: true } as const
        expect(unattendedGate('internal:checklist', 'free', all)).toBeNull()
        expect(unattendedGate('internal:checklist', 'free', { ...all, tools: false })).toBe('tools-off')
        expect(unattendedGate('internal:remind', 'free', all)).toBe('class')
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

describe('T1 / T6 the server picks of a scheduled run at the gate', () => {
    const record = { v: 1, id: 'srv-1', kind: 'http', name: 'Docs', http: { url: 'https://mcp.example.invalid/mcp' }, rev: 'a'.repeat(32) } as unknown as McpServerRecord
    const hash = defHash(record)
    const picks = [{ id: record.id, hash }]
    const urlOf = (kind: 'http' | 'stdio', id: string, of: string): string => buildWorkspaceServerUrl({ kind, id, hash: of }) as string
    const capOf = (url: string): CapabilityClass => classifyCapability(url, 'echo', {})

    test('T1 (RR) a server call with an equal pick continues', () => {
        const url = urlOf('http', record.id, hash)
        expect(unattendedGate(url, capOf(url), { ...ON, services: picks })).toBeNull()
    })

    test('T16 (RR) a picked program address passes by id and hash; another id or hash is services-off', () => {
        const url = urlOf('stdio', record.id, hash)
        expect(unattendedGate(url, capOf(url), { ...ON, services: picks })).toBeNull()
        const otherId = urlOf('stdio', 'srv-2', hash)
        expect(unattendedGate(otherId, capOf(otherId), { ...ON, services: picks })).toBe('services-off')
        const otherHash = urlOf('stdio', record.id, 'b'.repeat(64))
        expect(unattendedGate(otherHash, capOf(otherHash), { ...ON, services: picks })).toBe('services-off')
    })

    test('T6 tools off, no pick, another id or hash and every other network address are refused with their exact reason', () => {
        const url = urlOf('http', record.id, hash)
        expect(unattendedGate(url, capOf(url), { ...TOOLS_OFF, services: picks })).toBe('tools-off')
        expect(unattendedGate(url, capOf(url), ON)).toBe('services-off')
        expect(unattendedGate(url, capOf(url), { ...ON, services: [] })).toBe('services-off')
        const otherId = urlOf('http', 'srv-2', hash)
        expect(unattendedGate(otherId, capOf(otherId), { ...ON, services: picks })).toBe('services-off')
        const otherHash = urlOf('http', record.id, 'b'.repeat(64))
        expect(unattendedGate(otherHash, capOf(otherHash), { ...ON, services: picks })).toBe('services-off')
        for (const other of ['https://mcp.example.invalid/mcp', 'http://x.test/mcp', 'stdio:x', 'wsmcp:http/srv-1/short']) {
            expect(unattendedGate(other, 'network-mcp', { ...ON, services: picks }), other).toBe('class')
        }
    })
})

describe('unattendedGate and the app-data switch', () => {
    const urls = ['internal:appdata', 'internal:iris'] as const

    test('without the switch, and with it off, the app-data and suggestion tools are class as before', () => {
        for (const url of urls) {
            for (const cap of ['read', 'free'] as const) {
                expect(unattendedGate(url, cap, ON), `${url} ${cap}`).toBe('class')
                expect(unattendedGate(url, cap, { ...ON, appData: false }), `${url} ${cap}`).toBe('class')
            }
        }
    })

    test('with it they continue, for reads and for suggestions, and nothing else of theirs does', () => {
        for (const url of urls) {
            expect(unattendedGate(url, 'read', { ...ON, appData: true })).toBeNull()
            expect(unattendedGate(url, 'free', { ...ON, appData: true })).toBeNull()
            for (const cap of CAPABILITY_CLASSES) {
                if (cap !== 'read' && cap !== 'free') {
                    expect(unattendedGate(url, cap, { ...ON, appData: true }), `${url} ${cap}`).toBe('class')
                }
            }
        }
        expect(unattendedGate('internal:appdata', 'read', { tools: false, files: false, appData: true })).toBe('tools-off')
        expect(unattendedGate('internal:workspace', 'read', { ...ON, appData: true })).toBe('class')
    })
})

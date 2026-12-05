/**
 * The approval log of a mutating `internal:risuai` call (#1265 S4, F2): the log takes the planner's own `target` (kind and id)
 * and never reads `binding.target` (the whole character object when its id is empty) or `binding.argsJson` (every argument).
 * The planner is a double that returns a binding full of canaries, so a gate that read the binding would write them.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey } from '../../request/toolLoop'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    target: { kind: 'character', id: '' } as { kind: string, id: string },
    real: false,
    character: null as unknown,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../toolApproval', () => ({ TOOL_SUMMARY_LIMIT: 800, askToolApproval: vi.fn(async () => 'once') }))
vi.mock('../risuaccess/approvalBinding', async (importOriginal) => ({ ...(await importOriginal<typeof import('../risuaccess/approvalBinding')>()), recordApproval: vi.fn() }))
// The one lookup the real planner needs from a database: the character, with an empty chaId so the binding keeps the object itself.
vi.mock('../risuaccess/utils', () => ({
    CharacterMatchError: class extends Error { },
    getCharacter: () => h.character,
}))
// The stub planner answers the rows that name a target; the `real` row runs the actual planner over the stubbed lookup above.
vi.mock('../risuaccess/writePlan', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../risuaccess/writePlan')>()
    return {
        ...actual,
        planRisuaccessWrite: (tool: string, args: unknown, subject?: Parameters<typeof actual.planRisuaccessWrite>[2]) => h.real
            ? actual.planRisuaccessWrite(tool, args, subject)
            : {
                ok: true,
                action: [],
                summary: 'summary CANARY-SUMMARY-TEXT',
                binding: {
                    tool,
                    target: { name: 'CANARY-CHARACTER-NAME', lore: 'CANARY-LORE-TEXT' },
                    entry: null,
                    lowLevelAccess: null,
                    argsJson: '{"data":"CANARY-ARGUMENT-VALUE"}',
                },
                target: h.target,
            },
    }
})

import { authorizeToolCall } from '../toolAuthorize'
import { TOOL_AUDIT_KEY, flushAudit, listAudit, resetToolAuditForTests } from '../toolAudit'
import { resetToolGrantsForTests } from '../toolGrants'

const URL = 'internal:risuai'
let store: MemoryByteStore

async function write(tool: string, args: unknown): Promise<void> {
    const loop = newToolLoop(null)
    loop.advertised = new Set([advertisedToolKey(tool, URL)])
    expect(await authorizeToolCall(tool, args, { mcpURL: URL, toolLoop: loop })).toBeNull()
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.target = { kind: 'character', id: '' }
    h.real = false
    h.character = null
    resetToolGrantsForTests()
    resetToolAuditForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('internal:risuai write entries', () => {
    test('a character with an empty id logs kind and an empty id; no name, lore or argument byte is written', async () => {
        await write('risu-set-character-info', { id: 'x', data: { name: 'CANARY-ARGUMENT-VALUE' } })
        await flushAudit()

        const bytes = new TextDecoder().decode(store.files.get(TOOL_AUDIT_KEY)!)
        expect(bytes).not.toContain('CANARY')
        const [entry] = await listAudit()
        expect(entry).toMatchObject({ dec: 'once', src: 'dialog', cap: 'data-write', srv: URL, tool: 'risu-set-character-info', tgt: 'character:', n: null })
    })

    test('the real planner over a character with an empty chaId: kind only in the log, no name, lore or argument byte', async () => {
        h.real = true
        h.character = {
            name: 'CANARY-REAL-NAME', chaId: '', desc: 'CANARY-REAL-DESC', globalLore: [{ key: 'k', content: 'CANARY-REAL-LORE', comment: 'CANARY-REAL-COMMENT' }],
        }
        await write('risu-set-character-info', { id: 'char-1', data: { name: 'CANARY-REAL-ARGUMENT' } })
        await flushAudit()

        const bytes = new TextDecoder().decode(store.files.get(TOOL_AUDIT_KEY)!)
        expect(bytes).not.toContain('CANARY')
        const [entry] = await listAudit()
        expect(entry).toMatchObject({ dec: 'once', src: 'dialog', srv: URL, tool: 'risu-set-character-info', tgt: 'character:' })
    })

    test('a module logs its kind and id', async () => {
        h.target = { kind: 'module', id: 'mod-1' }
        await write('risu-set-module-lorebook', {})
        await flushAudit()
        expect((await listAudit())[0].tgt).toBe('module:mod-1')
    })

    test('a long or bidi id is escaped and cut to 64 code points', async () => {
        h.target = { kind: 'character', id: `${'i'.repeat(70)}‮` }
        await write('risu-set-character-info', {})
        await flushAudit()
        expect((await listAudit())[0].tgt).toBe(`character:${'i'.repeat(64)}`)
    })
})

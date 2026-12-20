/**
 * The reminder tool through the real `callMCPTool` gate (R-T12 gate row, R-T13 list-unchanged row, R-T43). A call to a tool
 * the loop did not advertise is refused before the client runs; an advertised call adds one pending proposal and leaves the
 * reminder list and the database as they were. Guards of a new module; evidence is the mutants they kill.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../../storage/database.svelte', () => ({ getDatabase: () => ({}) }))
vi.mock('../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { utilitySchedules: { v: 1, items: [] } } }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../../../alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn() }))
vi.mock('../../../util', () => ({ sleep: async () => {} }))
vi.mock('../../modules', () => ({ getModuleMcpEntries: () => [], getModuleMcps: () => [] }))
vi.mock('../mcplib', () => ({ MCPClient: class {} }))

// Loaded after each module reset, so the test and the client share one sink registry.
let mcp: typeof import('../mcp')
let advertisedToolKey: typeof import('../../request/toolLoop').advertisedToolKey
let newToolLoop: typeof import('../../request/toolLoop').newToolLoop
let createReminderSink: typeof import('../reminderSink').createReminderSink
let registerReminderSink: typeof import('../reminderSink').registerReminderSink

beforeEach(async () => {
    vi.resetModules()
    mcp = await import('../mcp')
    ;({ advertisedToolKey, newToolLoop } = await import('../../request/toolLoop'))
    ;({ createReminderSink, registerReminderSink } = await import('../reminderSink'))
}, 60_000)

const keyOf = (name: string): string => advertisedToolKey(name, 'internal:remind')
const textOf = (content: Array<{ type: string, text?: string }>): string => content[0].text ?? ''
const inAnHour = (): { text: string, in_minutes: number } => ({ text: 'Stand up', in_minutes: 60 })

describe('the gate holds the reminder tool to the advertised set', () => {
    test('a loop that did not advertise it is refused and the sink gets nothing (R-T12)', async () => {
        const loop = newToolLoop(null)
        loop.advertised = new Set()
        const sink = createReminderSink(() => 'id-1')
        registerReminderSink(loop, sink)

        const out = await mcp.callMCPTool('propose_reminder', inAnHour(), { mcpURL: 'internal:remind', toolLoop: loop })

        expect(textOf(out)).toBe('Tool propose_reminder is not available.')
        expect(sink.cards()).toEqual([])
    })

    test('an advertised call reaches the client: one pending card, the database and the list untouched', async () => {
        const { DBState } = await import('../../../stores.svelte')
        const before = JSON.stringify(DBState.db)
        const loop = newToolLoop(null)
        loop.advertised = new Set([keyOf('propose_reminder')])
        const sink = createReminderSink(() => 'id-1')
        registerReminderSink(loop, sink)

        const out = await mcp.callMCPTool('propose_reminder', inAnHour(), { mcpURL: 'internal:remind', toolLoop: loop })

        expect(textOf(out)).toBe('Proposed to the user as a card; it is not set until the user confirms.')
        expect(sink.cards()).toHaveLength(1)
        expect(sink.cards()[0]).toMatchObject({ reminderId: 'id-1', state: 'pending' })
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    test('an advertised call in a loop without a sink answers the unpersisted error', async () => {
        const loop = newToolLoop(null)
        loop.advertised = new Set([keyOf('propose_reminder')])

        const out = await mcp.callMCPTool('propose_reminder', inAnHour(), { mcpURL: 'internal:remind', toolLoop: loop })

        expect(textOf(out)).toBe("Error: reminders can't be proposed here.")
    })

    test('a confirm-like tool name under the reminder client is refused: only propose_reminder is advertised (R-T43)', async () => {
        const loop = newToolLoop(null)
        loop.advertised = new Set([keyOf('propose_reminder')])
        const sink = createReminderSink(() => 'id-1')
        registerReminderSink(loop, sink)

        const out = await mcp.callMCPTool('confirm_reminder', { n: 1, state: 'confirmed' }, { mcpURL: 'internal:remind', toolLoop: loop })

        expect(textOf(out)).toBe('Tool confirm_reminder is not available.')
        expect(sink.cards()).toEqual([])
    })
})

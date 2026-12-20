/**
 * The four answers of the stdio consent (Remember, This session, Once, Decline) at the store level.
 *
 * Invariants pinned here: only Remember writes the v1 file, and it writes exactly today's bytes; Once admits the callers
 * that wait on the answered prompt and nothing after them; This session is kept in memory by owner and spec, drops its
 * workspace grants at the restore seal and never reaches the file or the rows-only check; an answer that lands after the
 * seal stores and admits nothing; an answer that is none of the three accepting buttons declines; the prompt text can
 * never hold the '||' that the select dialog splits on.
 *
 * The byte store is the in-memory test store and the alert is a stand-in: nothing here says anything about the dialog
 * (stdioConsentPrompt.svelte.test.ts drives the real one) or the native store.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createHash } from 'node:crypto'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { consentViewOf, quoteForConsent, workspaceSpawnHash, type StdioSpec, type WorkspaceStdioSpec } from '../stdioSpec'

const h = vi.hoisted(() => ({
    /** The select answer; 'UNDEFINED' makes the dialog answer undefined. */
    choice: '0',
    gate: null as Promise<void> | null,
    prompts: [] as string[],
    selects: [] as Array<{ options: string[], display: string, cancel: string | undefined }>,
    errors: [] as string[],
    audits: [] as Array<{ url: string, dec: string, ws: string | null }>,
    store: null as ByteStore | null,
    question: 'question',
}))

vi.mock('../../../alert', () => ({
    alertConfirm: vi.fn(async (message: string) => {
        h.prompts.push(message)
        if (h.gate !== null) {
            await h.gate
        }
        return true
    }),
    alertSelect: vi.fn(async (options: string[], display?: string, cancel?: { cancel?: string }) => {
        h.prompts.push(display ?? '')
        h.selects.push({ options, display: display ?? '', cancel: cancel?.cancel })
        if (h.gate !== null) {
            await h.gate
        }
        return h.choice === 'UNDEFINED' ? undefined : h.choice
    }),
    alertError: vi.fn((message: string) => { h.errors.push(String(message)) }),
    waitUnreadNotice: vi.fn(async () => { }),
}))
vi.mock('../toolAudit', () => ({
    auditSpawnDecision: vi.fn((input: { url: string, dec: string, ws: string | null }) => { h.audits.push({ url: input.url, dec: input.dec, ws: input.ws }) }),
}))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/lang', () => ({
    language: {
        alerts: {
            mcpStdioConsent: (name: string) => `consent ${name}`,
            mcpStdioConsentCommand: (command: string) => `command ${command}`,
            mcpStdioConsentArgument: (index: number, argument: string) => `argument ${index} ${argument}`,
            mcpStdioConsentEnvironment: (name: string, value: string) => `environment ${name} ${value}`,
            get mcpStdioConsentQuestion() { return h.question },
            mcpStdioConsentRemember: 'Remember',
            mcpStdioConsentSession: 'This session',
            mcpStdioConsentOnce: 'Once',
            mcpStdioConsentDecline: 'Decline',
            mcpWorkspaceStdioConsent: (server: string, workspace: string) => `ws-consent ${server} ${workspace}`,
            mcpStdioConsentSecretEnvironment: (name: string) => `secret-environment ${name}`,
            get mcpWorkspaceStdioConsentQuestion() { return h.question },
            mcpStdioApprovalsUnreadable: (location: string) => `unreadable ${location}`,
        },
    },
}))

const SPEC: StdioSpec = { command: 'npx', args: ['-y', '@x/server'], env: {} }
const OTHER_SPEC: StdioSpec = { command: 'npx', args: ['-y', '@x/other'], env: {} }
const MODULE_URL = 'stdio:{"command":"npx","args":["-y","@x/server"]}'
const KEY = 'consent/mcp-stdio-approvals.json'
const OWNER = [{ moduleId: 'm1', moduleName: 'One' }]
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
const sha256 = (value: string) => createHash('sha256').update(Buffer.from(value)).digest('hex')

const REMEMBER = '0'
const SESSION = '1'
const ONCE = '2'
const DECLINE = '3'

type Page = {
    approval: typeof import('../stdioApproval')
}

async function newPage(store: ByteStore): Promise<Page> {
    vi.resetModules()
    h.store = store
    return { approval: await import('../stdioApproval') }
}

const CANARY = 'CANARY-SECRET-VALUE-9f3a'
const WS_SPEC: WorkspaceStdioSpec = {
    command: 'node', args: ['s.js'], plainEnv: [['NODE_OPTIONS', '--x']], secretEnv: [['API_TOKEN', CANARY]],
}
const wsInput = (over: Partial<Parameters<Page['approval']['admitWorkspaceStdio']>[0]> = {}) => ({
    workspaceId: 'A', workspaceName: 'Workspace A', entryId: 'e1', serverName: 'Srv', url: 'wsmcp:stdio/A/def',
    consent: consentViewOf(WS_SPEC), spawnHash: 'sh1', signal: new AbortController().signal, ...over,
})

beforeEach(() => {
    h.choice = REMEMBER
    h.gate = null
    h.prompts.length = 0
    h.selects.length = 0
    h.errors.length = 0
    h.audits.length = 0
    h.question = 'question'
    vi.restoreAllMocks()
})

/** Starts a gated prompt; the returned function opens it. */
function holdPrompts(): () => void {
    let open: () => void = () => { }
    h.gate = new Promise<void>((resolve) => { open = resolve })
    return () => { h.gate = null; open() }
}

describe('Once', () => {
    test('reproducer (T1): a module admitted once leaves no row and no write, and the next admission asks again', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        h.choice = ONCE
        expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(store.writes).toEqual([])
        expect(store.files.has(KEY)).toBe(false)
        const { stdioSpecHash } = await import('../stdioSpec')
        expect(await page.approval.isStdioApproved('m1', await stdioSpecHash(SPEC))).toBe(false)
        expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(h.prompts).toHaveLength(2)
    })

    test('reproducer (T1): a workspace server admitted once leaves no row and asks again next time', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        h.choice = ONCE
        expect(await page.approval.admitWorkspaceStdio(wsInput())).toBe('admitted')
        expect(store.writes).toEqual([])
        expect(store.files.has(KEY)).toBe(false)
        expect(await page.approval.isStdioApproved('ws:A', 'sh1')).toBe(false)
        expect(await page.approval.admitWorkspaceStdio(wsInput())).toBe('admitted')
        expect(h.prompts).toHaveLength(2)
    })
})

describe('This session', () => {
    test('reproducer (T2): a module session grant writes nothing, stays out of the rows-only check, and admits the same spec and owner silently', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        const { stdioSpecHash } = await import('../stdioSpec')
        h.choice = SESSION
        expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(store.writes).toEqual([])
        expect(store.files.has(KEY)).toBe(false)
        expect(await page.approval.isStdioApproved('m1', await stdioSpecHash(SPEC))).toBe(false)
        expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(h.prompts).toHaveLength(1)
        // The grant belongs to the owner: a second owner listed after the first is covered by the first.
        expect(await page.approval.admitStdio(SPEC, [...OWNER, { moduleId: 'm2', moduleName: 'Two' }], MODULE_URL)).toBe(true)
        expect(h.prompts).toHaveLength(1)
    })

    test('a session grant does not cover another spec or another owner', async () => {
        const page = await newPage(createMemoryByteStore())
        h.choice = SESSION
        expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(await page.approval.admitStdio(OTHER_SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(h.prompts).toHaveLength(2)
        expect(await page.approval.admitStdio(SPEC, [{ moduleId: 'm2', moduleName: 'Two' }], MODULE_URL)).toBe(true)
        expect(h.prompts).toHaveLength(3)
    })

    test('reproducer (T2): a workspace session grant writes nothing, covers that workspace and spawn only, and a reset forgets it', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        h.choice = SESSION
        expect(await page.approval.admitWorkspaceStdio(wsInput())).toBe('admitted')
        expect(store.writes).toEqual([])
        expect(await page.approval.isStdioApproved('ws:A', 'sh1')).toBe(false)
        expect(await page.approval.admitWorkspaceStdio(wsInput())).toBe('admitted')
        expect(h.prompts).toHaveLength(1)
        expect(await page.approval.admitWorkspaceStdio(wsInput({ workspaceId: 'B' }))).toBe('admitted')
        expect(h.prompts).toHaveLength(2)
        expect(await page.approval.admitWorkspaceStdio(wsInput({ spawnHash: 'sh2' }))).toBe('admitted')
        expect(h.prompts).toHaveLength(3)

        page.approval.resetStdioApprovalsForTests()
        expect(await page.approval.admitWorkspaceStdio(wsInput())).toBe('admitted')
        expect(h.prompts).toHaveLength(4)
    })

    test('a module session grant does not admit a workspace row of the same id and hash, nor the reverse', async () => {
        const page = await newPage(createMemoryByteStore())
        const { stdioSpecHash } = await import('../stdioSpec')
        h.choice = SESSION
        expect(await page.approval.admitStdio(SPEC, [{ moduleId: 'A', moduleName: 'Mod A' }], MODULE_URL)).toBe(true)
        expect(await page.approval.admitWorkspaceStdio(wsInput({ spawnHash: await stdioSpecHash(SPEC) }))).toBe('admitted')
        expect(h.prompts).toHaveLength(2)
    })
})

describe('the restore seal', () => {
    test('guard (T3): the seal drops a workspace session grant, and after the release the workspace asks again; a module session survives', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        h.choice = SESSION
        expect(await page.approval.admitWorkspaceStdio(wsInput())).toBe('admitted')
        expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(h.prompts).toHaveLength(2)

        const cleared = await page.approval.clearWorkspaceStdioApprovalsForRestore()
        if (cleared.ok === false) { throw new Error(cleared.detail) }
        expect(await page.approval.admitWorkspaceStdio(wsInput())).toBe('sealed')
        cleared.release()
        expect(await page.approval.admitWorkspaceStdio(wsInput())).toBe('admitted')
        expect(h.prompts).toHaveLength(3)
        expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(h.prompts).toHaveLength(3)
    })

    test.each([
        ['Remember', REMEMBER],
        ['This session', SESSION],
        ['Once', ONCE],
    ])('guard (T4) of the new path: an answer "%s" that lands after the seal admits nothing and stores nothing', async (_label, choice) => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        h.choice = choice
        const open = holdPrompts()
        const admission = page.approval.admitWorkspaceStdio(wsInput())
        await vi.waitFor(() => { expect(h.prompts).toHaveLength(1) })

        const cleared = await page.approval.clearWorkspaceStdioApprovalsForRestore()
        if (cleared.ok === false) { throw new Error(cleared.detail) }
        open()
        expect(await admission).toBe('sealed')
        expect(store.files.has(KEY)).toBe(false)
        expect(await page.approval.isStdioApproved('ws:A', 'sh1')).toBe(false)

        cleared.release()
        expect(await page.approval.admitWorkspaceStdio(wsInput())).toBe('admitted')
        expect(h.prompts).toHaveLength(2)
    })
})

describe('Remember', () => {
    test('guard (T5): the row is written as the exact v1 bytes, and a fresh page reads it silently', async () => {
        vi.spyOn(Date, 'now').mockReturnValue(1700000000000)
        const store = createMemoryByteStore()
        const first = await newPage(store)
        h.choice = REMEMBER
        expect(await first.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        await vi.waitFor(() => { expect(store.files.has(KEY)).toBe(true) })
        expect(text(store.files.get(KEY)!)).toBe('{"v":1,"approvals":{"m1":{"ff58c2a7465cb87a26bb65fe46b5ec573d3bcfc218cc7bc49a47bc509376127c":{"at":1700000000000}}}}')

        h.prompts.length = 0
        const second = await newPage(store)
        expect(await second.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(h.prompts).toEqual([])
    })

    test('guard (T6): a file written before this change admits a module and a workspace spawn with no prompt and no write', async () => {
        const modHash = sha256(JSON.stringify(['risu-mcp-stdio/1', 'npx', ['-y', '@modelcontextprotocol/server-filesystem@2025.1.14', '/home/user/docs'], []]))
        expect(modHash).toBe('c6c152e0400b10823b883db7c0ac4facc93a5e77fd490181637deaf502e084fb')
        const wsHash = workspaceSpawnHash('def-hash-golden', [['api_token', 's3cret']])
        expect(wsHash).toBe('4d8870952e212955c43b76ed275fd3096361b596bff233083b20f93cd248f492')
        const store = createMemoryByteStore()
        const file = '{"v":1,"approvals":{"modFs":{"c6c152e0400b10823b883db7c0ac4facc93a5e77fd490181637deaf502e084fb":{"at":1700000000000}},"ws:wsA":{"4d8870952e212955c43b76ed275fd3096361b596bff233083b20f93cd248f492":{"at":1700000000001}}}}'
        store.files.set(KEY, new TextEncoder().encode(file))
        const page = await newPage(store)
        const fs: StdioSpec = { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem@2025.1.14', '/home/user/docs'], env: {} }
        expect(await page.approval.admitStdio(fs, [{ moduleId: 'modFs', moduleName: 'Files' }], 'stdio:fs')).toBe(true)
        expect(await page.approval.admitWorkspaceStdio(wsInput({ workspaceId: 'wsA', spawnHash: wsHash }))).toBe('admitted')
        expect(h.prompts).toEqual([])
        expect(store.writes).toEqual([])
        expect(text(store.files.get(KEY)!)).toBe(file)
    })
})

describe('the prompt and its answers', () => {
    test('reproducer (T10): four own buttons in the order Remember, This session, Once, Decline, with Decline as the cancel answer', async () => {
        const page = await newPage(createMemoryByteStore())
        await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)
        expect(h.selects).toHaveLength(1)
        expect(h.selects[0].options).toEqual(['Remember', 'This session', 'Once', 'Decline'])
        expect(h.selects[0].cancel).toBe('3')
        expect(h.selects[0].display).toContain('consent "One"')
        expect(h.selects[0].display).toContain('question')
    })

    test.each([
        [REMEMBER, true], [SESSION, true], [ONCE, true],
        [DECLINE, false], ['-1', false], ['', false], ['x', false], ['4', false], ['UNDEFINED', false],
        ['constructor', false], ['__proto__', false], ['toString', false], ['hasOwnProperty', false],
    ])('reproducer (T10): the answer %j admits=%s, and everything that is not a button of this prompt declines', async (answer, admits) => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        h.choice = answer
        expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(admits)
        if (!admits) {
            expect(store.writes).toEqual([])
            expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(false)
            expect(h.prompts).toHaveLength(1)
        }
    })

    test.each(['UNDEFINED', 'constructor', '__proto__', 'toString', 'hasOwnProperty'])('reproducer (T10): the answer %j declines a workspace server too, with nothing stored', async (answer) => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        h.choice = answer
        expect(await page.approval.admitWorkspaceStdio(wsInput())).toBe('declined')
        expect(await page.approval.admitWorkspaceStdio(wsInput())).toBe('declinedEarlier')
        expect(store.writes).toEqual([])
        expect(await page.approval.isStdioApproved('ws:A', 'sh1')).toBe(false)
    })
})

/** What AlertComp and alertSelect do with the message of a select: one heading, then one part per button. */
function composeAndSplit(selectIndex: number): string[] {
    const { options, display } = h.selects[selectIndex]
    const message = `__DISPLAY__${display}||${options.join('||')}`
    return message.substring(11).split('||')
}

describe('the \'||\' separator of the select dialog', () => {
    test('reproducer (T11): arguments and names holding || cannot truncate the prompt or add buttons', async () => {
        const page = await newPage(createMemoryByteStore())
        const spec: StdioSpec = { command: 'npx', args: ['a||Remember||b', '|||', 'lone|bar', 'tail'], env: {} }
        await page.approval.admitStdio(spec, [{ moduleId: 'm1', moduleName: 'x||y' }], MODULE_URL)
        const display = h.selects[0].display
        expect(display).not.toContain('||')
        const parts = composeAndSplit(0)
        expect(parts).toHaveLength(5)
        expect(parts.slice(1)).toEqual(['Remember', 'This session', 'Once', 'Decline'])
        expect(parts[0]).toBe(display)
        expect(display).toContain('argument 4 "tail"')
        expect(display).toContain('argument 3 "lone|bar"')
        expect(display).toContain('Remember')
        expect(display).toContain('consent "x')
    })

    test.each([['ends with a bar |'], ['ends with bars |||'], ['||'], ['|']])('reproducer (T11): a prompt text ending in %j still splits into one heading and four buttons', async (question) => {
        const page = await newPage(createMemoryByteStore())
        h.question = question
        await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)
        const parts = composeAndSplit(0)
        expect(parts).toHaveLength(5)
        expect(parts[0]).toBe(h.selects[0].display)
        expect(parts.slice(1)).toEqual(['Remember', 'This session', 'Once', 'Decline'])
    })

    test('reproducer (T11): a workspace and server name holding || are neutralised the same way', async () => {
        const page = await newPage(createMemoryByteStore())
        await page.approval.admitWorkspaceStdio(wsInput({ workspaceName: 'w||s', serverName: 's||v' }))
        const parts = composeAndSplit(0)
        expect(parts).toHaveLength(5)
        expect(parts[4]).toBe('Decline')
    })

    test('guard: the escaping of a real quote and backslash stays as it was', () => {
        expect(quoteForConsent('a||b')).toBe('"a||b"')
        expect(quoteForConsent('a"b\\c')).toBe('"a\\"b\\\\c"')
    })
})

describe('concurrent waiters', () => {
    test('reproducer (T13): two module callers share one prompt, Once admits both, and a third call asks again', async () => {
        const page = await newPage(createMemoryByteStore())
        h.choice = ONCE
        const open = holdPrompts()
        const a = page.approval.admitStdio(SPEC, OWNER, MODULE_URL)
        const b = page.approval.admitStdio(SPEC, OWNER, MODULE_URL)
        await vi.waitFor(() => { expect(h.prompts).toHaveLength(1) })
        open()
        expect(await Promise.all([a, b])).toEqual([true, true])
        expect(h.prompts).toHaveLength(1)
        expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(h.prompts).toHaveLength(2)
    })

    test('T13: with This session the third call is silent', async () => {
        const page = await newPage(createMemoryByteStore())
        h.choice = SESSION
        const open = holdPrompts()
        const a = page.approval.admitStdio(SPEC, OWNER, MODULE_URL)
        const b = page.approval.admitStdio(SPEC, OWNER, MODULE_URL)
        await vi.waitFor(() => { expect(h.prompts).toHaveLength(1) })
        open()
        expect(await Promise.all([a, b])).toEqual([true, true])
        expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(h.prompts).toHaveLength(1)
    })

    test('reproducer (T13): two workspace waiters share one prompt under Once, and the next call asks', async () => {
        const page = await newPage(createMemoryByteStore())
        h.choice = ONCE
        const open = holdPrompts()
        const a = page.approval.admitWorkspaceStdio(wsInput())
        const b = page.approval.admitWorkspaceStdio(wsInput())
        await vi.waitFor(() => { expect(h.prompts).toHaveLength(1) })
        open()
        expect(await Promise.all([a, b])).toEqual(['admitted', 'admitted'])
        expect(await page.approval.admitWorkspaceStdio(wsInput())).toBe('admitted')
        expect(h.prompts).toHaveLength(2)
    })

    test('reproducer (T13): a workspace waiter stopped before the answer is not admitted, and Once then admits nobody', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        h.choice = ONCE
        const open = holdPrompts()
        const stop = new AbortController()
        const admission = page.approval.admitWorkspaceStdio(wsInput({ signal: stop.signal }))
        await vi.waitFor(() => { expect(h.prompts).toHaveLength(1) })
        stop.abort()
        expect(await admission).toBe('stopped')
        open()
        await vi.waitFor(() => { expect(h.audits).toEqual([{ url: 'wsmcp:stdio/A/def', dec: 'once', ws: 'A' }]) })
        expect(store.writes).toEqual([])
        expect(await page.approval.admitWorkspaceStdio(wsInput())).toBe('admitted')
        expect(h.prompts).toHaveLength(2)
    })
})

describe('a file the build cannot read', () => {
    test('guard (T14): Remember holds in memory, the bytes stay, one notice; a second call is silent', async () => {
        const store = createMemoryByteStore()
        const seeded = new TextEncoder().encode('not json {')
        store.files.set(KEY, seeded.slice())
        const page = await newPage(store)
        h.choice = REMEMBER
        expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(Array.from(store.files.get(KEY)!)).toEqual(Array.from(seeded))
        expect(store.writes).toEqual([])
        expect(h.prompts).toHaveLength(1)
        expect(h.errors).toHaveLength(1)
    })

    test.each([['Once', ONCE, 2], ['This session', SESSION, 1]])('reproducer (T14): %s on an unreadable file never touches the store, and prompts %i time(s) for two calls', async (_label, choice, prompts) => {
        const store = createMemoryByteStore()
        const seeded = new TextEncoder().encode('not json {')
        store.files.set(KEY, seeded.slice())
        const page = await newPage(store)
        h.choice = choice
        expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)).toBe(true)
        expect(Array.from(store.files.get(KEY)!)).toEqual(Array.from(seeded))
        expect(store.writes).toEqual([])
        expect(h.prompts).toHaveLength(prompts)
    })
})

describe('the approval log', () => {
    test.each([
        [ONCE, 'once'], [SESSION, 'session'], [REMEMBER, 'always'], [DECLINE, 'deny'],
    ])('reproducer (T15): the answer %s is logged as %s, with the workspace for a workspace server and never a secret', async (choice, dec) => {
        const page = await newPage(createMemoryByteStore())
        h.choice = choice
        await page.approval.admitStdio(SPEC, OWNER, MODULE_URL)
        await page.approval.admitWorkspaceStdio(wsInput())
        expect(h.audits).toEqual([
            { url: MODULE_URL, dec, ws: null },
            { url: 'wsmcp:stdio/A/def', dec, ws: 'A' },
        ])
        expect(JSON.stringify(h.audits)).not.toContain(CANARY)
        expect(JSON.stringify(h.prompts)).not.toContain(CANARY)
    })
})

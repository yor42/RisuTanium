// @vitest-environment jsdom

/**
 * The card's "Local programs" switch on the desktop app: its own block, warning and program list, which picks a save writes
 * with each switch, the states of a program row, and the file warning beside a ticked program.
 *
 * MOCKED: the three commands, the host seams, the list of own programs, and what the server library's writers need of the page
 * (the database holder, the platform flags, the vault). The card, its server lists and the library's record writers are real.
 *
 * Labels: (R) fails on the base, (G*) guard of a new rule that passes on the base.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../ts/storage/database.svelte'
import type { RunFields } from '../../../ts/process/utility/schedules/runCommands'
import type { ScheduleView } from '../../../ts/process/utility/schedules/scheduleList'

const mocks = vi.hoisted(() => ({
    createRun: vi.fn(), editRun: vi.fn(), prepareRun: vi.fn(), scheduleToolHost: vi.fn(), scheduleHostKind: vi.fn(),
    fileOperationsAvailable: vi.fn(), libraryServersAvailable: vi.fn(), programListed: vi.fn(),
    nodeProgramState: vi.fn(), nodeListOwnPrograms: vi.fn(),
}))
vi.mock('../../../ts/process/utility/schedules/nodeRunnerNote', () => ({
    readNodeRunnerNote: vi.fn(async () => ({ kind: 'not-node' })), lastNodeRunnerNote: () => null, lastNodeRunnerZone: () => null,
}))
vi.mock('../../../ts/process/mcp/nodePrograms', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../ts/process/mcp/nodePrograms')>()),
    nodeProgramState: mocks.nodeProgramState, nodeListOwnPrograms: mocks.nodeListOwnPrograms,
}))
vi.mock('../../../ts/alert', () => ({
    alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertError: vi.fn(), alertConfirm: vi.fn(async () => false),
    waitUnreadNotice: vi.fn(async () => {}),
}))
vi.mock(import('../../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: -1 } } as typeof import('../../../ts/stores.svelte')
})
vi.mock('../../../ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../ts/globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn(), addFetchLog: vi.fn(), fetchLogRedactor: () => (_field: string, value: string) => value,
    readImage: vi.fn(), saveAsset: vi.fn(), loadAsset: vi.fn(), getFileSrc: vi.fn(), downloadFile: vi.fn(),
}))
vi.mock('../../../ts/platform', () => ({ isTauri: false, isNodeServer: true, isMobile: false }))
vi.mock('../../../ts/process/utility/schedules/pageCanNotify', () => ({ pagePostsHere: () => false, markNotificationThrew: vi.fn() }))
vi.mock('../../../ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../ts/storage/tauriByteTransport')>()), isAndroidTransport: () => false,
}))
vi.mock('../../../ts/process/utility/schedules/scheduleToolHost', () => ({
    scheduleToolHost: mocks.scheduleToolHost, scheduleHostKind: mocks.scheduleHostKind,
    fileOperationsAvailable: mocks.fileOperationsAvailable, libraryServersAvailable: mocks.libraryServersAvailable,
    fileOperationLimits: vi.fn(async () => ({ changes: 20, megabytes: 5 })), fileOperationFolders: vi.fn(async () => null),
    libraryPrivateAllowed: vi.fn(async () => false), pauseAvailable: vi.fn(async () => false), serverUndoLimits: vi.fn(async () => null),
}))
vi.mock('../../../ts/process/mcp/ownPrograms', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../ts/process/mcp/ownPrograms')>()), programListed: mocks.programListed,
}))
vi.mock('../../../ts/process/utility/schedules/runCommands', () => ({ createRun: mocks.createRun, editRun: mocks.editRun, prepareRun: mocks.prepareRun }))

import { language } from '../../../lang'
import { alertToast } from '../../../ts/alert'
import { resetVaultStoreForTest } from '../../../ts/connections/keyVaultStore.svelte'
import { writeServerRecord } from '../../../ts/process/mcp/library/mcpServerModel.svelte'
import { addHttp, addStdio, pickOf } from '../../../ts/process/utility/schedules/tests/runServicesRig'
import { DBState } from '../../../ts/stores.svelte'
import ScheduleRunCard from '../ScheduleRunCard.svelte'

const text = language.scheduledRuns
const caps = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 3, lateMinutes: 15 }
const view = { status: 'readable', raw: {}, index: 4, envelope: {} } as unknown as ScheduleView
const fields: RunFields = { id: 'r9', conversationId: 'conv-1', presetId: 'p1', text: 'Old text', h: 7, m: 0, repeat: { kind: 'daily' }, tools: true, onException: 'deny' }
const mounted: Array<ReturnType<typeof mount>> = []

type Pick = { id: string, hash: string }

async function settle(): Promise<void> {
    for (let round = 0; round < 6; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

const byId = (root: HTMLElement, testid: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-testid="${testid}"]`)
const box = (root: HTMLElement, testid: string): HTMLInputElement => byId(root, testid)!.querySelector<HTMLInputElement>('input[type="checkbox"]')!
const tickBox = (root: HTMLElement, name: string): HTMLInputElement => root.querySelector<HTMLInputElement>(`input[type="checkbox"][aria-label="${name}"]`)!
const names = (root: HTMLElement, item: 'server' | 'program'): string[] => [...root.querySelectorAll(`[data-testid="schedule-run-${item}-name"]`)].map((node) => node.textContent!)
const described = (input: Element): string[] => input.getAttribute('aria-describedby')!.split(' ')
    .map((id) => document.getElementById(id)!)
    .flatMap((node) => node.children.length === 0 ? [node.textContent!.trim()] : [...node.children].map((child) => child.textContent!.trim()))

async function toggle(input: HTMLInputElement): Promise<void> {
    input.click()
    await settle()
}

async function open(picks?: Pick[], options: { kind?: 'node' | 'desktop', files?: boolean } = {}): Promise<HTMLElement> {
    mocks.scheduleHostKind.mockResolvedValue(options.kind ?? 'desktop')
    mocks.fileOperationsAvailable.mockResolvedValue(options.files !== undefined)
    const target = document.createElement('div')
    document.body.appendChild(target)
    const editing = picks === undefined
        ? undefined
        : { view, fields, auth: { tools: true as const, files: options.files ?? false, ...(picks.length === 0 ? {} : { services: picks }) } }
    mounted.push(mount(ScheduleRunCard, { target, props: { conversationId: 'conv-1', onclose: () => {}, ...(editing === undefined ? {} : { editing }) } }))
    await vi.waitFor(async () => {
        await settle()
        expect(byId(target, 'schedule-run-tools')).not.toBeNull()
    })
    return target
}

async function save(root: HTMLElement): Promise<unknown> {
    const message = root.querySelector<HTMLTextAreaElement>('[data-testid="schedule-run-text"]')!
    message.value = 'x'
    message.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    const button = [...root.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text.cardSave)!
    button.click()
    await settle()
    const edited = mocks.editRun.mock.calls.at(-1)
    const authority = (edited === undefined ? mocks.createRun.mock.calls.at(-1)![0] : edited[1]).authority as { services?: Pick[] }
    return authority.services
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.createRun.mockResolvedValue({ ok: true, id: 'r1', armed: true })
    mocks.editRun.mockResolvedValue({ ok: true, armed: true })
    mocks.prepareRun.mockResolvedValue({ ok: true, presetName: 'Alpha', caps, assistantName: 'Ada', assistantId: 'a1' })
    mocks.scheduleToolHost.mockResolvedValue(true)
    mocks.libraryServersAvailable.mockResolvedValue(true)
    mocks.programListed.mockResolvedValue(true)
    mocks.nodeProgramState.mockResolvedValue('absent')
    mocks.nodeListOwnPrograms.mockResolvedValue({ state: 'loaded', programs: [] })
    resetVaultStoreForTest()
    DBState.db = {} as unknown as Database
})

afterEach(() => {
    for (const component of mounted.splice(0)) unmount(component)
    document.body.replaceChildren()
})

/** A program with an argument, a plain environment value and a secret one, and one online server beside it. */
function library(): void {
    addHttp('web', 'Online')
    addStdio('prog', 'Local tool', {
        command: 'my-tool', args: ['--root', 'two  spaces'], env: [['MODE', 'plain-value']],
        slots: [{ slot: 'API_KEY', use: 'env' }], secretValues: { API_KEY: 'SECRET-VALUE' },
    })
}

describe('T19 the Local programs block (R)', () => {
    test('it follows External services, is off by default, disabled while tools is off, and names no program until turned on', async () => {
        library()
        const root = await open()

        expect(byId(root, 'schedule-run-services')!.nextElementSibling).toBe(byId(root, 'schedule-run-programs'))
        expect(byId(root, 'schedule-run-programs')!.textContent).toContain(text.cardProgramsLabel)
        expect(byId(root, 'schedule-run-programs')!.textContent).toContain(text.cardProgramsNote)
        expect(box(root, 'schedule-run-programs').checked).toBe(false)
        expect(box(root, 'schedule-run-programs').disabled).toBe(true)

        await toggle(box(root, 'schedule-run-tools'))
        expect(box(root, 'schedule-run-programs').disabled).toBe(false)
        expect(box(root, 'schedule-run-services').checked).toBe(false)
        expect(byId(root, 'schedule-run-programs-warning')).toBeNull()
        expect(names(root, 'program')).toEqual([])
    })

    test('turned on: the warning describes the list, and each program shows exactly what starts, a secret by name only', async () => {
        library()
        const root = await open()
        await toggle(box(root, 'schedule-run-tools'))
        await toggle(box(root, 'schedule-run-programs'))

        const warning = byId(root, 'schedule-run-programs-warning')!
        expect(warning.textContent).toBe(text.cardProgramsWarning)
        expect(root.querySelector(`[role="group"][aria-label="${text.cardProgramsLabel}"]`)!.getAttribute('aria-describedby')).toBe(warning.id)
        expect(names(root, 'program')).toEqual(['Local tool'])
        expect(names(root, 'server')).toEqual([])
        const lines = [
            language.alerts.mcpStdioConsentCommand('"my-tool"'),
            language.alerts.mcpStdioConsentArgument(1, '"--root"'),
            language.alerts.mcpStdioConsentArgument(2, '"two  spaces"'),
            language.alerts.mcpStdioConsentEnvironment('"MODE"', '"plain-value"'),
            language.alerts.mcpStdioConsentSecretEnvironment('"API_KEY"'),
        ]
        expect(described(tickBox(root, 'Local tool'))).toEqual(lines)
        for (const line of root.querySelectorAll('[data-testid="schedule-run-program-line"]')) {
            expect(line.classList.contains('whitespace-pre-wrap')).toBe(true)
        }
        expect(root.innerHTML).not.toContain('SECRET-VALUE')
        expect(byId(root, 'schedule-run-programs-none')!.textContent).toBe(text.cardProgramsNoneTicked)
    })

    test('a Node page has no such block', async () => {
        library()
        const root = await open(undefined, { kind: 'node' })
        expect(byId(root, 'schedule-run-services')).not.toBeNull()
        expect(byId(root, 'schedule-run-programs')).toBeNull()
    })

    test('no program in the library is said in one line', async () => {
        addHttp('web', 'Online')
        const root = await open()
        await toggle(box(root, 'schedule-run-tools'))
        await toggle(box(root, 'schedule-run-programs'))
        expect(byId(root, 'schedule-run-programs-empty')!.textContent).toBe(text.cardProgramsEmpty)
    })
})

describe('T20 what a save writes (R)', () => {
    test.each([
        ['only programs on', false, true, ['prog']],
        ['only online servers on', true, false, ['web']],
        ['both on', true, true, ['web', 'prog']],
        ['both off', false, false, []],
    ])('%s', async (_name, online, local, expected) => {
        library()
        const root = await open([pickOf('web'), pickOf('prog')])
        expect(box(root, 'schedule-run-services').checked).toBe(true)
        expect(box(root, 'schedule-run-programs').checked).toBe(true)

        if (!online) await toggle(box(root, 'schedule-run-services'))
        if (!local) await toggle(box(root, 'schedule-run-programs'))

        expect(await save(root)).toEqual(expected.length === 0 ? undefined : expected.map(pickOf))
    })

    test('a schedule with only a program opens with External services off, and a new tick is saved', async () => {
        library()
        const root = await open([pickOf('prog')])
        expect(box(root, 'schedule-run-services').checked).toBe(false)
        expect(box(root, 'schedule-run-programs').checked).toBe(true)
        expect(tickBox(root, 'Local tool').checked).toBe(true)
        expect(byId(root, 'schedule-run-programs-none')).toBeNull()

        await toggle(box(root, 'schedule-run-services'))
        expect(byId(root, 'schedule-run-services-hidden')).toBeNull()
        expect(byId(root, 'schedule-run-services-none')!.textContent).toBe(text.cardExternalNoneTicked)
        await toggle(tickBox(root, 'Online'))
        expect(await save(root)).toEqual([pickOf('prog'), pickOf('web')])
    })

    test('a schedule with only an online server opens with Local programs off', async () => {
        library()
        const root = await open([pickOf('web')])
        expect(box(root, 'schedule-run-services').checked).toBe(true)
        expect(box(root, 'schedule-run-programs').checked).toBe(false)
        expect(await save(root)).toEqual([pickOf('web')])
    })

    test('a deleted server counts in the online list and is not written', async () => {
        library()
        const gone = { id: 'gone', hash: 'd'.repeat(64) }
        const root = await open([gone, pickOf('prog')])
        expect(byId(root, 'schedule-run-services-deleted')!.textContent).toBe(text.cardExternalDeleted(1))
        expect(byId(root, 'schedule-run-programs-deleted')).toBeNull()
        expect(await save(root)).toEqual([pickOf('prog')])
    })

    test('a program this version cannot read is counted among the programs and stays saved', async () => {
        library()
        const pick = pickOf('prog')
        DBState.db.utilityMcpServers = (DBState.db.utilityMcpServers ?? []).map((entry) =>
            (entry as { id?: string }).id === 'prog' ? { ...(entry as object), v: 2 } : entry) as Database['utilityMcpServers']
        const root = await open([pick])
        expect(byId(root, 'schedule-run-programs-hidden')!.textContent).toBe(text.cardProgramsHidden(1))
        expect(await save(root)).toEqual([pick])
    })

    test('on a Node page the one switch keeps a program pick', async () => {
        library()
        const root = await open([pickOf('prog')], { kind: 'node' })
        expect(box(root, 'schedule-run-services').checked).toBe(true)
        expect(byId(root, 'schedule-run-services-hidden')!.textContent).toBe(text.cardExternalHidden(1))
        expect(await save(root)).toEqual([pickOf('prog')])
    })
})

describe('T21 the states of a program (R)', () => {
    test('a program changed since its tick is unticked with the changed line and can be ticked again', async () => {
        library()
        const old = pickOf('prog')
        expect(writeServerRecord('prog', { command: 'other-tool' }, 'user-edit').ok).toBe(true)
        const root = await open([old])
        const input = tickBox(root, 'Local tool')

        expect(input.checked).toBe(false)
        expect(byId(root, 'schedule-run-program-changed')!.textContent).toBe(text.cardExternalChanged)
        expect(described(input)).toContain(text.cardExternalChanged)
        await toggle(input)
        expect(await save(root)).toEqual([pickOf('prog')])
    })

    test('a program that is not among the own programs carries the line and can be ticked', async () => {
        library()
        mocks.programListed.mockImplementation(async (command: string) => command !== 'my-tool')
        const root = await open([])
        await toggle(box(root, 'schedule-run-programs'))
        await vi.waitFor(async () => {
            await settle()
            expect(byId(root, 'schedule-run-program-unlisted')?.textContent).toBe(text.cardProgramsNotListed)
        })
        const input = tickBox(root, 'Local tool')
        expect(described(input)).toContain(text.cardProgramsNotListed)
        expect(mocks.programListed).toHaveBeenCalledWith('my-tool')

        await toggle(input)
        expect(await save(root)).toEqual([pickOf('prog')])
    })

    test('a listed program carries no such line', async () => {
        library()
        const root = await open([pickOf('prog')])
        await vi.waitFor(() => expect(mocks.programListed).toHaveBeenCalled())
        await settle()
        expect(byId(root, 'schedule-run-program-unlisted')).toBeNull()
    })

    test('a program whose secret is missing carries the key line and can be ticked', async () => {
        addStdio('prog', 'Local tool', { slots: [{ slot: 'API_KEY', use: 'env' }] })
        const root = await open([])
        await toggle(box(root, 'schedule-run-programs'))
        const input = tickBox(root, 'Local tool')

        expect(byId(root, 'schedule-run-program-key')!.textContent).toBe(text.cardExternalKeyMissing)
        expect(described(input)).toContain(text.cardExternalKeyMissing)
        await toggle(input)
        expect(await save(root)).toEqual([pickOf('prog')])
    })
})

describe('T22 the file warning (G*)', () => {
    test('it shows with only a program ticked, and not with files or the program switch off', async () => {
        library()
        const root = await open([pickOf('prog')], { files: true })
        expect(byId(root, 'schedule-run-files-online')!.textContent).toBe(text.cardFilesOnlineWarning)

        await toggle(box(root, 'schedule-run-programs'))
        expect(byId(root, 'schedule-run-files-online')).toBeNull()

        await toggle(box(root, 'schedule-run-programs'))
        await toggle(box(root, 'schedule-run-files'))
        expect(byId(root, 'schedule-run-files-online')).toBeNull()
    })

    test('it follows the switch of the kind that is ticked', async () => {
        library()
        const root = await open([pickOf('web'), pickOf('prog')], { files: true })
        await toggle(box(root, 'schedule-run-services'))
        expect(byId(root, 'schedule-run-files-online')).not.toBeNull()
        await toggle(box(root, 'schedule-run-programs'))
        expect(byId(root, 'schedule-run-files-online')).toBeNull()
    })
})

/** The mutants "the block stays desktop only" and "a failed last step reads as a plain save" turn these red. */
describe('T14 local programs on a Node page', () => {
    const serverOpen = async (picks?: Pick[], options: { files?: boolean } = {}) => {
        mocks.nodeProgramState.mockResolvedValue('on')
        return await open(picks, { kind: 'node', ...options })
    }

    test('with programs on: the block has the server\'s note and warning, and each list its own kind', async () => {
        library()
        const root = await serverOpen()
        await toggle(box(root, 'schedule-run-tools'))

        expect(byId(root, 'schedule-run-programs')!.textContent).toContain(text.cardProgramsNoteServer)
        expect(byId(root, 'schedule-run-programs')!.textContent).not.toContain(text.cardProgramsNote)
        await toggle(box(root, 'schedule-run-programs'))
        await toggle(box(root, 'schedule-run-services'))
        expect(byId(root, 'schedule-run-programs-warning')!.textContent).toBe(text.cardProgramsWarningServer)
        expect(names(root, 'program')).toEqual(['Local tool'])
        expect(names(root, 'server')).toEqual(['Online'])
    })

    test('the two switches split the picks of a stored schedule, and a save writes only what is on', async () => {
        library()
        const root = await serverOpen([pickOf('web'), pickOf('prog')])
        expect(box(root, 'schedule-run-services').checked).toBe(true)
        expect(box(root, 'schedule-run-programs').checked).toBe(true)
        expect(byId(root, 'schedule-run-services-hidden')).toBeNull()

        await toggle(box(root, 'schedule-run-services'))

        expect(await save(root)).toEqual([pickOf('prog')])
    })

    test('a program not among the server\'s own programs says so, and the device\'s own list is not read', async () => {
        library()
        addStdio('runner', 'Runner', { command: 'npx' })
        const root = await serverOpen([pickOf('prog'), pickOf('runner')])

        await vi.waitFor(async () => {
            await settle()
            expect(root.querySelectorAll('[data-testid="schedule-run-program-unlisted"]')).toHaveLength(1)
        })
        expect(described(tickBox(root, 'Local tool'))).toContain(text.cardProgramsNotListed)
        expect(mocks.programListed).not.toHaveBeenCalled()
        expect(mocks.nodeListOwnPrograms).toHaveBeenCalledTimes(1)
    })

    test('a program the server lists carries no such line', async () => {
        library()
        mocks.nodeListOwnPrograms.mockResolvedValue({ state: 'loaded', programs: ['my-tool'] })
        const root = await serverOpen([pickOf('prog')])
        await vi.waitFor(() => expect(mocks.nodeListOwnPrograms).toHaveBeenCalled())
        await settle()
        expect(byId(root, 'schedule-run-program-unlisted')).toBeNull()
    })

    test('with programs off the card stays as before: no block, and a stored program pick is kept', async () => {
        library()
        mocks.nodeProgramState.mockResolvedValue('off')
        const root = await open([pickOf('prog')], { kind: 'node' })
        expect(byId(root, 'schedule-run-programs')).toBeNull()
        expect(byId(root, 'schedule-run-services-hidden')!.textContent).toBe(text.cardExternalHidden(1))
        expect(await save(root)).toEqual([pickOf('prog')])
    })

    test.each([
        ['a failed last step', { ok: true, armed: true, programsNotAllowed: true }, 'savedProgramsNotAllowed'],
        ['a plain save', { ok: true, armed: true }, 'saved'],
    ] as const)('%s has its own words', async (_name, result, key) => {
        library()
        mocks.editRun.mockResolvedValue(result)
        const root = await serverOpen([pickOf('prog')])

        await save(root)

        expect(alertToast).toHaveBeenCalledWith(text[key])
    })
})

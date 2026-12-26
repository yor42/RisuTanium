// @vitest-environment happy-dom

/**
 * The tablet guard presses controls of the running test app through a closed list of targets (`pageAgent` in
 * `Agents/Tools/device-guard/tabfolder.mjs`). This file runs that code against the real `AlertComp.svelte` and
 * `PatternTask.svelte`, so a markup change that would make the guard answer another dialog fails here.
 *
 * Invariants:
 *  - "Yes" is pressed only on a two-button question, "OK" only on a plain notice, "Not now" only on an update
 *    offer, the last choice only on the five-choice reminder question, and the result OK only on a plain done
 *    card; no other target presses any of these dialogs;
 *  - a dialog held under another one is not open, and every other dialog is;
 *  - the attributes the targets read exist in the source files that draw them.
 *
 * The module mocks are those of `AlertComp.tos.svelte.test.ts`; the dialog markup under test uses none of them.
 */

import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Database } from '../../ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from '../../ts/platform'
import { language } from 'src/lang'
import type { alertData } from '../../ts/alert'
import { createTaskController, type TaskClock, type TaskController, type TaskDef } from '../Nexus/pattern/taskProgress'
import PatternTask from '../Nexus/pattern/PatternTask.svelte'

// The guard sends `pageAgent` to the page as its own source text, so the test runs that text too. TABFOLDER_GUARD_DIR
// names another device-guard folder to read it from instead of the repository's.
const guardDir = process.env.TABFOLDER_GUARD_DIR ?? join(process.cwd(), 'Agents/Tools/device-guard')
const guardText = readFileSync(join(guardDir, 'tabfolder.mjs'), 'utf8').replaceAll('\r\n', '\n')
const agentStart = guardText.indexOf('export function pageAgent(')
const agentText = guardText.slice(agentStart, guardText.indexOf('\n}\n', agentStart) + 2).replace('export ', '')
const pageAgent = new Function(`return (${agentText})`)() as (request: { op: string, target?: string }) => unknown

//#region module mocks (see file header)

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

const { changeCharSpy, avatarThumbSpy, openUrlSpy } = vi.hoisted(() => ({
    changeCharSpy: vi.fn(),
    avatarThumbSpy: vi.fn(async () => null),
    openUrlSpy: vi.fn(),
}))

vi.mock(
    import('src/ts/globalApi.svelte'),
    () =>
        ({
            forageStorage: {
                keys: vi.fn(async () => []),
                getItem: vi.fn(async () => null),
                setItem: vi.fn(async () => {}),
            },
            getFileSrc: vi.fn(async (loc: string) => `data:mock-image;loc=${loc}`),
            checkCharOrder: vi.fn(),
            requiresFullEncoderReload: { state: false },
            AppendableBuffer: class {},
            VirtualWriter: class {},
            LocalWriter: class {},
            BlankWriter: class {},
            downloadFile: vi.fn(),
            openURL: openUrlSpy,
            loadAsset: vi.fn(),
            saveAsset: vi.fn(),
            readImage: vi.fn(),
            globalFetch: vi.fn(),
            aiWatermarkingLawApplies: vi.fn(() => false),
            changeChatTo: vi.fn(),
            hubURL: '',
            getFetchLogs: vi.fn(() => []),
            getFetchData: vi.fn(() => ({})),
            aiLawApplies: vi.fn(() => false),
        }) as unknown as typeof import('src/ts/globalApi.svelte'),
)

vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const { DBState } = await import('../../ts/stores.svelte')
    return {
        getDatabase: vi.fn((options?: { snapshot?: boolean }) => DBState.db),
        getCurrentCharacter: vi.fn(() => DBState.db.characters?.[0]),
        presetTemplate: { name: 'test-preset' },
    } as unknown as typeof import('src/ts/storage/database.svelte')
})

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
    getDetailedOSLabel: vi.fn(async () => 'test-os'),
    getFallbackOSLabel: vi.fn(() => 'test-os'),
    getRisuEnvironmentLabel: vi.fn((): RisuEnvironmentLabel => 'web'),
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    remove: vi.fn(),
    readDir: vi.fn(async () => []),
    BaseDirectory: { AppData: 0 },
}))

vi.mock(import('../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        MobileGUIStack: writable([]),
        CharEmotion: writable(new Map()),
        OpenRealmStore: writable({ isOpen: false }),
        MobileSearch: writable(''),
        alertStore: writable({ type: 'none', msg: '' }),
        selIdState: { state: -1 },
        SettingsMenuIndex: writable(0),
        ShowRealmFrameStore: writable(false),
        settingsOpen: writable(false),
        botMakerMode: writable(false),
        DynamicGUI: writable(false),
        sideBarClosing: writable(false),
        sideBarStore: writable({ tab: 0 }),
        PlaygroundStore: writable({ open: false }),
        QuickSettings: writable([]),
        additionalHamburgerMenu: writable([]),
        CharConfigSubMenu: writable(0),
        MobileGUI: writable(false),
        hypaV3ModalOpen: writable(false),
        ReloadGUIPointer: writable(0),
        bookmarkListOpen: writable(false),
        alertGenerationInfoStore: writable(null),
    } as unknown as typeof import('../../ts/stores.svelte')
})

vi.mock(import('../../ts/characters'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        changeChar: changeCharSpy,
    }
})

vi.mock(import('../../ts/media/avatarThumb'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        getAvatarThumbSrc: avatarThumbSpy,
    }
})

//#endregion

import { alertStore } from '../../ts/stores.svelte'
import AlertComp from './AlertComp.svelte'

const TARGETS = [
    'settings', 'menu', 'drawer-settings', 'data-page', 'restore-row', 'backup-row', 'format-bin', 'format-rtb',
    'start', 'continue', 'yes', 'notice-ok', 'later', 'remind-week', 'result-ok',
]

const mounted: Array<{ target: HTMLElement, app: unknown }> = []

// happy-dom lays nothing out, so every element gets its own cell and the hit test answers with the element of that cell.
let cells: Element[] = []
beforeEach(() => {
    cells = []
    const at = (el: Element) => {
        let index = cells.indexOf(el)
        if (index < 0) index = cells.push(el) - 1
        return { left: (index % 40) * 20, top: Math.floor(index / 40) * 2 }
    }
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const { left, top } = at(this)
        return { left, top, right: left + 10, bottom: top + 1, width: 10, height: 1, x: left, y: top, toJSON: () => ({}) } as DOMRect
    })
    Object.defineProperty(document, 'elementFromPoint', {
        configurable: true,
        value: (x: number, y: number) => cells[Math.round((y - 0.5) / 2) * 40 + Math.round((x - 5) / 20)] ?? null,
    })
})

async function clear(): Promise<void> {
    for (const { target, app } of mounted.splice(0)) {
        await unmount(app as never).catch(() => {})
        target.remove()
    }
    document.body.replaceChildren()
    alertStore.set({ type: 'none', msg: '' } as never)
}

afterEach(async () => {
    await clear()
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
})

function mountInto(component: unknown, props: Record<string, unknown>): void {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ target, app: mount(component as never, { target, props }) })
    flushSync()
}

const dialogs = (): string[] => (pageAgent({ op: 'look' }) as { dialogs: string[] }).dialogs

/** Shows the alerts one after another in one mounted `AlertComp`, as the app does. */
function showAlerts(...values: alertData[]): void {
    mountInto(AlertComp, {})
    for (const value of values) {
        alertStore.set(value as never)
        flushSync()
    }
}

/** Every target against a fresh copy of the same screen, with what each press answered. */
async function pressEach(open: () => () => unknown): Promise<Record<string, unknown>> {
    const pressed: Record<string, unknown> = {}
    for (const name of TARGETS) {
        await clear()
        const answer = open()
        if (pageAgent({ op: 'press', target: name }) === 'pressed') {
            flushSync()
            pressed[name] = answer()
        }
    }
    await clear()
    open()
    return pressed
}

const alertCase = (...values: alertData[]) => () => {
    showAlerts(...values)
    return () => (get(alertStore) as { msg: string }).msg
}

const five = [
    language.remindIgnore, language.remindLater1Day, language.remindLater3Days,
    language.remindLater5Days, language.remindLater1Week,
].join('||')
const offer = { currentVersion: '1.0.0', version: '1.1.0', notes: 'Notes' }

describe('the guard page agent on the real alert dialogs', () => {
    const rows: Array<[string, alertData[], string[], Record<string, string>]> = [
        ['a yes or no question', [{ type: 'ask', msg: 'Continue?' }], ['question'], { yes: 'yes' }],
        ['a question with a stop button', [{ type: 'ask', msg: 'Continue?', stopLabel: 'Stop' }], ['question'], {}],
        ['a question with a wider button', [{ type: 'ask', msg: 'Continue?', widerLabel: 'All' }], ['question'], {}],
        ['an update offer', [{ type: 'updateOffer', msg: '', updateOffer: offer } as alertData], ['offer'], { later: 'later' }],
        ['a notice', [{ type: 'normal', msg: 'Saved' }], ['notice'], { 'notice-ok': '' }],
        ['a markdown notice', [{ type: 'markdown', msg: 'Saved' }], ['notice'], { 'notice-ok': '' }],
        ['an error', [{ type: 'error', msg: 'Failed' }], ['error'], {}],
        ['a wait with Cancel', [{ type: 'wait', msg: 'Working', onCancel: () => {} }], ['wait'], {}],
        ['the card export tool', [{ type: 'cardexport', msg: 'x', submsg: 'preset' }], ['question'], {}],
        ['the upstream agreement', [{ type: 'tos', msg: 'tos' }], ['other'], {}],
        ['the five-choice reminder question', [{ type: 'select', msg: `__DISPLAY__${language.remindLaterQuestion}||${five}`, cancelAnswer: '0' }], ['reminder'], { 'remind-week': '4' }],
        ['a two-choice question', [{ type: 'select', msg: 'One||Two' }], ['question'], {}],
        ['a question held under a wait', [{ type: 'ask', msg: 'Continue?' }, { type: 'wait', msg: 'Working' }], ['wait'], {}],
    ]
    test.each(rows)('%s', async (_name, values, kinds, expected) => {
        vi.stubEnv('VITE_RISU_LEGAL_CONFIGURED', 'TRUE')
        expect(await pressEach(alertCase(...values))).toEqual(expected)
        expect(dialogs()).toEqual(kinds)
    })
})

const steps = [{ label: 'Read' }, { label: 'Write' }]
const still: TaskClock = {
    now: () => 0,
    setTimeout: () => 0 as unknown as ReturnType<typeof setTimeout>,
    clearTimeout: () => {},
    hidden: () => false,
}

function cardCase(def: Partial<TaskDef>, move: (task: TaskController) => void) {
    return () => {
        const task = createTaskController({ title: 'Save', steps, onCancel: () => {}, ...def }, still)
        move(task)
        let answered: unknown = null
        mountInto(PatternTask, { view: task.view, oncancel: () => {}, onanswer: (a: unknown) => { answered = a } })
        return () => answered
    }
}

describe('the guard page agent on the real task card', () => {
    const confirm = { headline: 'Start?', consequences: ['It writes.'], cancelLabel: 'No', primaryLabel: 'Start' }
    const rows: Array<[string, Partial<TaskDef>, (task: TaskController) => void, string, Record<string, unknown>]> = [
        ['the preflight', { confirm }, () => {}, 'other', {}],
        ['a running task', {}, () => {}, 'running', {}],
        ['a cancelling task', {}, (t) => { t.requestCancel() }, 'running', {}],
        ['a done task', {}, (t) => t.finish({ headline: 'Done' }), 'done', { 'result-ok': { kind: 'ok' } }],
        ['a done task with skips', {}, (t) => t.finish({ headline: 'Done', skipped: [{ name: 'a', reason: 'b' }] }), 'other', {}],
        ['a failed task', {}, (t) => t.fail({ headline: 'Failed', dataState: 'same' }), 'failed', {}],
        ['a cancelled task', {}, (t) => { t.requestCancel(); t.settleCancel() }, 'other', {}],
        ['a done task with another button', {}, (t) => t.finish({ headline: 'Done', actions: [{ id: 'retry', label: 'Retry' }] }), 'other', {}],
    ]
    test.each(rows)('%s', async (_name, def, move, kind, expected) => {
        expect(await pressEach(cardCase(def, move))).toEqual(expected)
        expect(dialogs()).toEqual([kind])
    })
})

const root = process.cwd()
const source = (rel: string): string => readFileSync(join(root, rel), 'utf8')
function svelteFiles(rel: string): string[] {
    return readdirSync(join(root, rel)).flatMap((name) => {
        const path = `${rel}/${name}`
        if (statSync(join(root, path)).isDirectory()) return svelteFiles(path)
        return name.endsWith('.svelte') ? [path] : []
    })
}

describe('the attributes the guard reads are drawn by the files that own them', () => {
    test.each([
        ['src/lib/ChatShell/sidebar/ShellSidebar.svelte', 'data-part="sidebar-settings"'],
        ['src/lib/UI/Home/HomeTopBar.svelte', 'data-part="home-menu-button"'],
        ['src/lib/UI/Home/HomeDrawer.svelte', 'data-part="home-drawer-settings"'],
        ['src/lib/SideBars/Sidebar.svelte', 'data-rail-root'],
        ['src/lib/SideBars/Sidebar.svelte', 'data-rail-menu-wrap'],
        ['src/lib/SideBars/Sidebar.svelte', 'data-part="rail-settings"'],
        ['src/lib/SideBars/Sidebar.svelte', 'aria-expanded={menuMode === 1}'],
        ['src/lib/UI/GUI/SideBarArrow.svelte', 'data-panel-handle'],
        ['src/lib/ChatShell/ShellHeader.svelte', 'data-part="chat-header-back"'],
        ['src/lib/SettingsShell/SettingsShellIndex.svelte', 'data-part="settings-index-entry"'],
        ['src/lib/SettingsShell/SettingsShellIndex.svelte', 'data-page={page.id}'],
        ['src/lib/SettingsShell/ShellSettingRow.svelte', 'data-setting-row={id}'],
        ['src/lib/SettingsShell/data/DataRestoreFileRow.svelte', 'data-part="settings-data-action"'],
        ['src/lib/SettingsShell/data/DataRestoreFileRow.svelte', "dataActionItem('data.restoreFile')"],
        ['src/lib/SettingsShell/data/DataBackupRow.svelte', 'data-part="settings-data-action"'],
        ['src/lib/SettingsShell/data/DataBackupRow.svelte', "dataActionItem('data.backup')"],
        ['src/lib/SettingsShell/data/BackupChooserSheet.svelte', 'data-part="settings-data-chooser-format"'],
        ['src/lib/SettingsShell/data/BackupChooserSheet.svelte', 'value="rtb"'],
        ['src/lib/SettingsShell/data/BackupChooserSheet.svelte', 'value="bin"'],
        ['src/lib/SettingsShell/data/BackupChooserSheet.svelte', 'data-part="settings-data-chooser-start"'],
        ['src/lib/SettingsShell/SettingsShell.svelte', 'data-part="settings-shell"'],
        ['src/App.svelte', 'data-chat-surface'],
        ['src/App.svelte', "style:display={covered ? 'none' : 'contents'}"],
        ['src/ts/process/mcp/folder/folderBackend.ts', "FOLDER_WRITE_ARGS_HEADER = 'x-risu-folder-args'"],
        ['src/ts/process/mcp/folder/folderBackend.ts', "FOLDER_WRITE_BODY_FIELD = 'bodyBase64'"],
        ['Agents/Tools/device-guard/tabfolder.mjs', "headers: { 'x-risu-folder-args':"],
        ['Agents/Tools/device-guard/tabfolder.mjs', 'args: { bodyBase64:'],
    ])('%s draws %s', (file, text) => {
        expect(source(file)).toContain(text)
    })

    test('only App draws the main surface, past its boot and first-setup branches', () => {
        expect(svelteFiles('src').filter((file) => !file.endsWith('.testHost.svelte') && /(?<!\[)data-chat-surface[\s>]/.test(source(file)))).toEqual(['src/App.svelte'])
        const app = source('src/App.svelte')
        const surface = app.indexOf('<div data-chat-surface')
        for (const branch of ['{:else if !$loadedStore}', '{:else if !didFirstSetup}']) {
            expect(app.indexOf(branch), branch).toBeGreaterThan(-1)
            expect(app.indexOf(branch), branch).toBeLessThan(surface)
        }
    })

    test('only the Home pieces draw the three Home anchors, and chat, welcome and Settings use none of them', () => {
        const owners: Record<string, string> = {
            'home-greeting': 'src/lib/UI/Home/HomeGreeting.svelte',
            'home-mode-switch': 'src/lib/UI/Home/HomeModeSwitcher.svelte',
            'home-empty-hero': 'src/lib/UI/Home/HomeEmptyHero.svelte',
        }
        const all = svelteFiles('src/lib')
        // Markup draws the attribute; a `[data-part=...]` selector in a script only looks it up.
        const draws = (file: string, part: string) => new RegExp(`(?<!\\[)data-part="${part}"`).test(source(file))
        for (const [part, owner] of Object.entries(owners)) {
            expect(all.filter((file) => draws(file, part)), part).toEqual([owner])
        }
        const others = all.filter((file) => /^src\/lib\/(ChatShell|SettingsShell)\/|\/Welcome/.test(file))
        expect(others.length).toBeGreaterThan(10)
        expect(others.filter((file) => /Home(Greeting|ModeSwitcher|EmptyHero)\b/.test(source(file)))).toEqual([])
    })
})

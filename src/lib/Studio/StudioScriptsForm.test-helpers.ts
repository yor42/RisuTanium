// Shared by the scripts form suites that run the form over the real history service: a rig (service, fake clock, save
// marks), a mounted form, and the small DOM helpers. A `vi.mock` is per test file, so each suite keeps its own mocks of the
// stores, the app API, the picker module and the language table; the files that mount the form over a real service all
// mock the same set (see any `StudioScriptsForm.*.svelte.test.ts`). Characters are plain records shaped like a decoded card:
// the lists come from `triggerOpsFixtures.test-helpers` and the card decoder cell in `StudioScriptsForm.cardFixture.test.ts`.
import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from '../../ts/storage/characterSaveMarks'
import type { toSaveType } from '../../ts/storage/risuSave'
import type { SaveAck } from '../../ts/studio/edit/saveAck.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey, moduleOwnerKey, type OwnerKey } from '../../ts/studio/history/ownerPhase'
import {
    resetStudioHistoryAccessorForTests,
    setStudioHistoryServiceForTests,
    setStudioVisitAckForTests,
} from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import { resetStudioScreenForTests, studioScreen } from '../../ts/studio/studioScreen.svelte'
import StudioScriptsForm from './StudioScriptsForm.svelte'

export const A = characterOwnerKey('A')
export const moduleKey = (id: string) => moduleOwnerKey(id)

export type LiveDb = { db: { characters: Record<string, unknown>[]; modules: Record<string, unknown>[]; [key: string]: unknown } }

export interface Rig {
    clock: FakeClock
    service: OwnerHistoryService
    marks: { count: number }
    // The module id the host reports as open; a module owner writes only while its id is this.
    open: { module: string | null }
}

const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const stubAck = { display: 'saved', canRetry: () => false, retry: () => false, noteEdit: () => {}, dispose: () => {} } as unknown as SaveAck
let rigCount = 0

/** A decoded-card-shaped character; `over` replaces any key. */
export function charWith(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        chaId: 'A',
        type: 'character',
        name: 'Alice',
        desc: '',
        firstMessage: '',
        alternateGreetings: [],
        chats: [{ id: 'c1', note: '', fmIndex: -1 }],
        chatPage: 0,
        triggerscript: [],
        virtualscript: '',
        lowLevelAccess: false,
        ...over,
    }
}

/** Installs a fresh service, the visit ack stand-in and the save-mark counter; the characters are the caller's. */
export function makeRig(db: LiveDb, characters: Record<string, unknown>[], modules: Record<string, unknown>[] = [], marks: { count: number } = { count: 0 }, keepDb = false, onLanded?: (owner: OwnerKey, topStepId: string | null) => void): Rig {
    marks.count = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { marks.count += 1 } })
    resetStudioScreenForTests()
    // `keepDb` leaves the caller's database and screen as they are, for a suite that mounts the whole detail.
    if (!keepDb) {
        db.db = { characters, modules, showDeprecatedTriggerV1: false }
        studioScreen.chaId = String(characters[0]?.chaId ?? 'A')
    }
    const clock = createFakeClock()
    const open = { module: modules.length > 0 ? String(modules[0].id) : null as string | null }
    const service = createOwnerHistoryService({
        store: createMemoryStudioStore({}),
        claim: createClaimDouble(),
        clock,
        pageSession: `s${++rigCount}`,
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
        openModuleId: () => open.module,
        onModuleSlotReplaced: () => {},
        onLanded,
    })
    setStudioHistoryServiceForTests(service)
    setStudioVisitAckForTests(stubAck)
    return { clock, service, marks, open }
}

export function dropRig(): void {
    resetStudioHistoryAccessorForTests()
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
}

export interface Mounted {
    host: HTMLElement
    app: ReturnType<typeof mount>
}

let mounted: Mounted[] = []

export async function settle(): Promise<void> {
    await drainMicrotasks()
    flushSync()
}

type FormProps = ComponentProps<typeof StudioScriptsForm>

/** Mounts the form of the character `A` (or of a module) and waits for the owner's history to be ready. */
export async function mountForm(rig: Rig, over: Partial<FormProps> = {}, waitReady = true): Promise<Mounted> {
    const props: FormProps = { ownerType: 'character', selectionKey: 'character:A', chaId: 'A', moduleId: null, slotIndex: null, ...over }
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = mount(StudioScriptsForm, { target: host, props })
    const entry = { host, app }
    mounted.push(entry)
    flushSync()
    if (!waitReady) return entry
    await rig.service.whenReady(props.ownerType === 'module' ? moduleKey(props.moduleId ?? '') : A)
    await settle()
    return entry
}

export async function unmountForm(entry: Mounted): Promise<void> {
    mounted = mounted.filter((item) => item !== entry)
    await unmount(entry.app)
    entry.host.remove()
}

export async function unmountAll(): Promise<void> {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
}

export const part = (name: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-part="${name}"]`)
export const parts = (name: string): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(`[data-part="${name}"]`))

export function click(name: string): void {
    const target = part(name)
    if (target === null) throw new Error(`no part ${name}`)
    target.click()
    flushSync()
}

export function typeInto(area: HTMLTextAreaElement, value: string): void {
    area.value = value
    area.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    flushSync()
}

export function keyOn(target: HTMLElement, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    flushSync()
    return event
}

/** The live character's trigger list, as the stored bytes. */
export const listBytes = (db: LiveDb): string => JSON.stringify(db.db.characters[0].triggerscript)
export const steps = (rig: Rig): number => rig.service.view(A).done.length

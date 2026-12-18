// @vitest-environment jsdom
/**
 * V4: the controller against an injected native call. `fakeNative` answers like the native module (one process-wide
 * slot, canonical spelling, a refusal for chords other apps hold); `manualNative` hands each call to the test so the
 * order of the FIFO chain is observable.
 */
import { beforeEach, describe, expect, test } from 'vitest'
import { createQuickChatController } from './shortcutController.svelte'
import type { NativeCall } from './shortcutNative'
import { QUICK_CHAT_SHORTCUT_KEY, readShortcutPrefs, writeShortcutPrefs } from './shortcutPrefs'

interface FakeNative {
    call: NativeCall
    log: string[]
    slot: { current: string | null }
    held: Set<string>
    failNext: Map<string, unknown>
}

function canonicalOf(text: string): string {
    return text.toLowerCase().split('+').map((part) => {
        if (part === 'control' || part === 'ctrl') return 'Ctrl'
        if (part === 'shift') return 'Shift'
        if (part === 'alt') return 'Alt'
        return part.charAt(0).toUpperCase() + part.slice(1)
    }).join('+')
}

function fakeNative(initial: string | null = null): FakeNative {
    const fake: FakeNative = { call: async () => null, log: [], slot: { current: initial }, held: new Set(), failNext: new Map() }
    fake.call = async (command, args) => {
        const accelerator = typeof args?.accelerator === 'string' ? args.accelerator : ''
        fake.log.push(accelerator === '' ? command : `${command} ${accelerator}`)
        const failure = fake.failNext.get(command)
        if (failure !== undefined) {
            fake.failNext.delete(command)
            throw failure
        }
        switch (command) {
            case 'quick_chat_shortcut_status':
                return fake.slot.current
            case 'quick_chat_shortcut_clear':
                fake.slot.current = null
                return null
            case 'quick_chat_shortcut_check':
                return canonicalOf(accelerator)
            case 'quick_chat_shortcut_set': {
                const canonical = canonicalOf(accelerator)
                if (fake.held.has(canonical)) {
                    throw { kind: 'register', detail: 'held elsewhere' }
                }
                fake.slot.current = canonical
                return canonical
            }
        }
        throw new Error(`unexpected ${command}`)
    }
    return fake
}

interface ManualCall {
    command: string
    resolve(value: unknown): void
    reject(reason: unknown): void
}

function manualNative() {
    const calls: ManualCall[] = []
    const call: NativeCall = (command) => new Promise((resolve, reject) => {
        calls.push({ command, resolve, reject })
    })
    return { call, calls }
}

async function flush(): Promise<void> {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve()
    }
}

beforeEach(() => localStorage.clear())

describe('V4 controller', () => {
    test('(a) boot with the setting on reads the status, then sets the stored chord', async () => {
        writeShortcutPrefs({ enabled: true, accelerator: 'Ctrl+Alt+Shift+F9' })
        const native = fakeNative()
        const controller = createQuickChatController({ call: native.call, isDesktop: true })
        await controller.start()
        expect(native.log).toEqual(['quick_chat_shortcut_status', 'quick_chat_shortcut_set Ctrl+Alt+Shift+F9'])
        expect(controller.view).toMatchObject({ enabled: true, active: 'Ctrl+Alt+Shift+F9', error: null, busy: false })
    })

    test('(b) a boot failure keeps the setting on, marks it not active and records a boot error (MC-12854)', async () => {
        writeShortcutPrefs({ enabled: true, accelerator: 'Ctrl+Alt+Shift+F9' })
        const native = fakeNative()
        native.held.add('Ctrl+Alt+Shift+F9')
        const controller = createQuickChatController({ call: native.call, isDesktop: true })
        await controller.start()
        expect(controller.view).toMatchObject({ enabled: true, active: null, busy: false })
        expect(controller.view.error).toEqual({ failure: { kind: 'register', detail: 'held elsewhere' }, origin: 'boot', chord: 'Ctrl+Alt+Shift+F9' })
        expect(readShortcutPrefs()).toEqual({ enabled: true, accelerator: 'Ctrl+Alt+Shift+F9' })
    })

    test('(c) boot with the setting off clears a held chord and makes no call when nothing is held', async () => {
        const held = fakeNative('Ctrl+Shift+Space')
        await createQuickChatController({ call: held.call, isDesktop: true }).start()
        expect(held.log).toEqual(['quick_chat_shortcut_status', 'quick_chat_shortcut_clear'])
        expect(held.slot.current).toBeNull()

        const none = fakeNative()
        const controller = createQuickChatController({ call: none.call, isDesktop: true })
        await controller.start()
        expect(none.log).toEqual(['quick_chat_shortcut_status'])
        expect(controller.view).toMatchObject({ enabled: false, active: null, error: null })
    })

    test('(d) off the desktop app no native call is made', async () => {
        const native = fakeNative()
        const controller = createQuickChatController({ call: native.call, isDesktop: false })
        await controller.start()
        expect(native.log).toEqual([])
    })

    test('(e) the choice is persisted only after the native call accepted it', async () => {
        const manual = manualNative()
        const controller = createQuickChatController({ call: manual.call, isDesktop: true })
        const pending = controller.setEnabled(true)
        await flush()
        expect(manual.calls.map((c) => c.command)).toEqual(['quick_chat_shortcut_set'])
        expect(localStorage.getItem(QUICK_CHAT_SHORTCUT_KEY)).toBeNull()
        expect(controller.view.busy).toBe(true)
        manual.calls[0].resolve('Ctrl+Shift+Space')
        await pending
        expect(readShortcutPrefs()).toEqual({ enabled: true, accelerator: 'Ctrl+Shift+Space' })
        expect(controller.view).toMatchObject({ enabled: true, active: 'Ctrl+Shift+Space', busy: false })
    })

    test('(f) a failed change restores the previous enabled value and stores nothing', async () => {
        const native = fakeNative()
        const controller = createQuickChatController({ call: native.call, isDesktop: true })
        native.failNext.set('quick_chat_shortcut_set', { kind: 'register', detail: 'held' })
        await controller.setEnabled(true)
        expect(controller.view.enabled).toBe(false)
        expect(controller.view.error?.origin).toBe('user')
        expect(localStorage.getItem(QUICK_CHAT_SHORTCUT_KEY)).toBeNull()

        await controller.setEnabled(true)
        expect(controller.view).toMatchObject({ enabled: true, error: null })
        native.failNext.set('quick_chat_shortcut_clear', { kind: 'unregister', detail: 'stuck' })
        await controller.setEnabled(false)
        expect(controller.view.enabled).toBe(true)
        expect(controller.view.active).toBe('Ctrl+Shift+Space')
        expect(readShortcutPrefs().enabled).toBe(true)
    })

    test('(g) a refused rebind keeps the chord that is registered and shown', async () => {
        const native = fakeNative()
        const controller = createQuickChatController({ call: native.call, isDesktop: true })
        await controller.setEnabled(true)
        native.held.add('Ctrl+Alt+Shift+F10')
        await controller.setChord('Ctrl+Alt+Shift+F10')
        expect(controller.view).toMatchObject({ accelerator: 'Ctrl+Shift+Space', active: 'Ctrl+Shift+Space' })
        expect(controller.view.error?.failure).toEqual({ kind: 'register', detail: 'held elsewhere' })
        expect(readShortcutPrefs().accelerator).toBe('Ctrl+Shift+Space')
        expect(native.slot.current).toBe('Ctrl+Shift+Space')
    })

    test('(h) a rebind while on stores the canonical text the native side returns', async () => {
        const native = fakeNative()
        const controller = createQuickChatController({ call: native.call, isDesktop: true })
        await controller.setEnabled(true)
        await controller.setChord('control+shift+f9')
        expect(controller.view.accelerator).toBe('Ctrl+Shift+F9')
        expect(readShortcutPrefs().accelerator).toBe('Ctrl+Shift+F9')
        expect(controller.view.active).toBe('Ctrl+Shift+F9')
    })

    test('(i) a rebind while off checks the chord, registers nothing and stores the canonical text', async () => {
        const native = fakeNative()
        const controller = createQuickChatController({ call: native.call, isDesktop: true })
        await controller.setChord('alt+shift+f9')
        expect(native.log).toEqual(['quick_chat_shortcut_check alt+shift+f9'])
        expect(native.slot.current).toBeNull()
        expect(readShortcutPrefs()).toEqual({ enabled: false, accelerator: 'Alt+Shift+F9' })
    })

    test('(j) operations run one at a time in the order they were asked', async () => {
        const manual = manualNative()
        const controller = createQuickChatController({ call: manual.call, isDesktop: true })
        const first = controller.setEnabled(true)
        const second = controller.setEnabled(false)
        const third = controller.setEnabled(true)
        await flush()
        expect(manual.calls.map((c) => c.command)).toEqual(['quick_chat_shortcut_set'])
        manual.calls[0].resolve('Ctrl+Shift+Space')
        await first
        await flush()
        expect(manual.calls.map((c) => c.command)).toEqual(['quick_chat_shortcut_set', 'quick_chat_shortcut_clear'])
        manual.calls[1].resolve(null)
        await second
        await flush()
        expect(manual.calls.map((c) => c.command)).toEqual(['quick_chat_shortcut_set', 'quick_chat_shortcut_clear', 'quick_chat_shortcut_set'])
        manual.calls[2].resolve('Ctrl+Shift+Space')
        await third
        expect(controller.view).toMatchObject({ enabled: true, active: 'Ctrl+Shift+Space', busy: false })
        expect(readShortcutPrefs().enabled).toBe(true)
    })

    test('(k) a rejection from the first operation does not stop the queued one or leave the controls busy', async () => {
        const manual = manualNative()
        const controller = createQuickChatController({ call: manual.call, isDesktop: true })
        const first = controller.setEnabled(true)
        const second = controller.setEnabled(true)
        await flush()
        manual.calls[0].reject('the bridge is gone')
        await first
        expect(controller.view.error).toEqual({ failure: { kind: 'ipc', detail: 'the bridge is gone' }, origin: 'user', chord: 'Ctrl+Shift+Space' })
        expect(controller.view.busy).toBe(true)
        await flush()
        expect(manual.calls.map((c) => c.command)).toEqual(['quick_chat_shortcut_set', 'quick_chat_shortcut_set'])
        manual.calls[1].resolve('Ctrl+Shift+Space')
        await second
        expect(controller.view).toMatchObject({ enabled: true, busy: false, error: null })
    })
})

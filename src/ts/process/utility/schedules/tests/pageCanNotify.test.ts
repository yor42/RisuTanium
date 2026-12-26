// @vitest-environment happy-dom
/**
 * R-T11c: `canNotify()` per page kind. `canNotifyFrom` takes the platform facts, so each row names them; the wiring rows then
 * read them from the real notification status, the real baseline accessor and a stubbed platform. The mutants "any Tauri kind
 * can notify", "desktop `denied` makes it false", "the Node answer ignores `tree-replaced`" and "the Windows constant is off" turn
 * these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const rig = vi.hoisted(() => ({
    transport: 'other' as 'android' | 'desktop' | 'other',
    os: 'linux',
    node: false,
    mobile: false,
    tree: false,
}))

vi.mock('@tauri-apps/plugin-os', () => ({ type: () => rig.os }))
vi.mock('src/ts/platform', () => ({
    get isNodeServer() { return rig.node },
    get isMobile() { return rig.mobile },
    isTauri: false,
}))
vi.mock('src/ts/storage/tauriByteTransport', () => ({ transportKind: () => rig.transport }))
vi.mock('src/ts/storage/store2/saveLoop', () => ({ isSaveLoopTreeReplaced: () => rig.tree }))

import { finishRemindRound, resetRemindHostForTests } from 'src/ts/android/remindHost'
import { activateStore2Save, resetStore2SaveForTest, type Store2SaveContext } from 'src/ts/storage/store2/saveActive'
import {
    LISTED_REASON_TEXT, WINDOWS_PC4_PASSED, canNotify, canNotifyFrom, markNotificationThrew, pagePostsHere, resetCanNotifyForTests,
    type CanNotifyFacts,
} from '../pageCanNotify'

const BASE: CanNotifyFacts = {
    kind: 'none', phase: 'none', allowed: true, windows: false, status: 'granted', threw: false, secure: true, mobile: false,
    baselineKnown: true, treeReplaced: false,
}
const facts = (change: Partial<CanNotifyFacts>): CanNotifyFacts => ({ ...BASE, ...change })

describe('canNotifyFrom', () => {
    test('Android: only the last round with the host counts, never the notification status', () => {
        expect(canNotifyFrom(facts({ kind: 'android', phase: 'none', status: 'granted' }))).toEqual({ ok: false, reason: 'app' })
        expect(canNotifyFrom(facts({ kind: 'android', phase: 'failed', status: 'granted' }))).toEqual({ ok: false, reason: 'app' })
        expect(canNotifyFrom(facts({ kind: 'android', phase: 'starting', allowed: false, status: 'unsupported' }))).toEqual({ ok: true })
        expect(canNotifyFrom(facts({ kind: 'android', phase: 'ok', status: 'unsupported' }))).toEqual({ ok: true })
        expect(canNotifyFrom(facts({ kind: 'android', phase: 'ok', allowed: false }))).toEqual({ ok: true, denied: true })
    })

    test('desktop Tauri: unsupported is false with the app reason; default and granted are true', () => {
        expect(canNotifyFrom(facts({ kind: 'tauri', status: 'unsupported' }))).toEqual({ ok: false, reason: 'app' })
        expect(canNotifyFrom(facts({ kind: 'tauri', status: 'default' }))).toEqual({ ok: true })
        expect(canNotifyFrom(facts({ kind: 'tauri', status: 'granted' }))).toEqual({ ok: true })
    })

    test('desktop Tauri: denied is true and says so', () => {
        expect(canNotifyFrom(facts({ kind: 'tauri', status: 'denied' }))).toEqual({ ok: true, denied: true })
    })

    test('desktop Tauri: a constructor that threw makes it false', () => {
        expect(canNotifyFrom(facts({ kind: 'tauri', threw: true }))).toEqual({ ok: false, reason: 'app' })
    })

    test('Windows desktop follows the permission status like the other desktops', () => {
        expect(WINDOWS_PC4_PASSED).toBe(true)
        const windows = (change: Partial<CanNotifyFacts>) => canNotifyFrom(facts({ kind: 'tauri', windows: true, ...change }))
        expect(windows({ status: 'granted' })).toEqual({ ok: true })
        expect(windows({ status: 'default' })).toEqual({ ok: true })
        expect(windows({ status: 'denied' })).toEqual({ ok: true, denied: true })
        expect(windows({ status: 'unsupported' })).toEqual({ ok: false, reason: 'app' })
        expect(windows({ threw: true })).toEqual({ ok: false, reason: 'app' })
    })

    test.each([
        ['an insecure page', { secure: false }],
        ['a phone browser', { mobile: true }],
        ['a status of default', { status: 'default' as const }],
        ['a status of denied', { status: 'denied' as const }],
        ['an unsupported status', { status: 'unsupported' as const }],
        ['a constructor that threw', { threw: true }],
        ['an unknown baseline', { baselineKnown: false }],
        ['a tree-replaced save loop', { treeReplaced: true }],
    ])('Node: %s is false with the host reason', (_name, change) => {
        expect(canNotifyFrom(facts({ kind: 'node', ...change }))).toEqual({ ok: false, reason: 'host' })
    })

    test('Node: a secure desktop page with granted permission, a known baseline and a running loop is true', () => {
        expect(canNotifyFrom(facts({ kind: 'node' }))).toEqual({ ok: true })
    })

    test('a page of no known kind cannot notify', () => {
        expect(canNotifyFrom(facts({ kind: 'none' }))).toEqual({ ok: false, reason: 'host' })
    })

    test('the English fallback of each reason', () => {
        expect(LISTED_REASON_TEXT).toEqual({
            host: 'this host can\'t notify',
            app: 'this app can\'t show notifications here',
        })
    })
})

describe('canNotify on the real wiring', () => {
    function setStatus(permission: string | undefined): void {
        if (permission === undefined) {
            Reflect.deleteProperty(globalThis, 'Notification')
            return
        }
        vi.stubGlobal('Notification', { permission })
    }

    function activateBaseline(base: 'unknown' | { line: string | null, stamp: string | null, seq: number }): void {
        activateStore2Save({ session: { kind: 'node', committer: {} }, lineage: { base } } as unknown as Store2SaveContext)
    }

    beforeEach(() => {
        rig.transport = 'other'
        rig.os = 'linux'
        rig.node = false
        rig.mobile = false
        rig.tree = false
        resetCanNotifyForTests()
        vi.stubGlobal('isSecureContext', true)
    })

    afterEach(() => {
        resetStore2SaveForTest()
        vi.unstubAllGlobals()
    })

    test('an Android page without the message channel only lists, whatever the permission; with one it follows the rounds', () => {
        rig.transport = 'android'
        setStatus('granted')

        expect(canNotify()).toEqual({ ok: false, reason: 'app' })
        window.__risuTaniumHost = { postMessage: () => {}, addEventListener: () => {} }
        expect(canNotify()).toEqual({ ok: true })
        finishRemindRound('failed')
        expect(canNotify()).toEqual({ ok: false, reason: 'app' })
        finishRemindRound('ok', { covered: new Set(), pending: new Set(), outcomes: new Map(), allowed: false })
        expect(canNotify()).toEqual({ ok: true, denied: true })
        delete window.__risuTaniumHost
        resetRemindHostForTests()
    })

    test('the page posts itself only where it can notify and is not the Android app', () => {
        rig.transport = 'desktop'
        setStatus('granted')
        expect(pagePostsHere()).toBe(true)
        setStatus(undefined)
        expect(pagePostsHere()).toBe(false)
        rig.transport = 'android'
        setStatus('granted')
        window.__risuTaniumHost = { postMessage: () => {}, addEventListener: () => {} }
        expect(canNotify()).toEqual({ ok: true })
        expect(pagePostsHere()).toBe(false)
        delete window.__risuTaniumHost
        resetRemindHostForTests()
    })

    test('a Linux desktop page follows the status, denied included, and a throw ends it for the page life', () => {
        rig.transport = 'desktop'
        setStatus('granted')
        expect(canNotify()).toEqual({ ok: true })
        setStatus('denied')
        expect(canNotify()).toEqual({ ok: true, denied: true })
        setStatus(undefined)
        expect(canNotify()).toEqual({ ok: false, reason: 'app' })
        setStatus('granted')
        markNotificationThrew()
        expect(canNotify()).toEqual({ ok: false, reason: 'app' })
    })

    test('a Windows desktop page follows the status, denied included', () => {
        rig.transport = 'desktop'
        rig.os = 'windows'
        setStatus('granted')
        expect(canNotify()).toEqual({ ok: true })
        setStatus('denied')
        expect(canNotify()).toEqual({ ok: true, denied: true })
        setStatus(undefined)
        expect(canNotify()).toEqual({ ok: false, reason: 'app' })
    })

    test('a Node page needs every condition at once, read from the live baseline and loop', () => {
        rig.node = true
        setStatus('granted')
        expect(canNotify()).toEqual({ ok: false, reason: 'host' })
        activateBaseline({ line: 'l', stamp: null, seq: 1 })
        expect(canNotify()).toEqual({ ok: true })
        rig.tree = true
        expect(canNotify()).toEqual({ ok: false, reason: 'host' })
        rig.tree = false
        activateBaseline('unknown')
        expect(canNotify()).toEqual({ ok: false, reason: 'host' })
        activateBaseline({ line: 'l', stamp: null, seq: 1 })
        rig.mobile = true
        expect(canNotify()).toEqual({ ok: false, reason: 'host' })
        rig.mobile = false
        vi.stubGlobal('isSecureContext', false)
        expect(canNotify()).toEqual({ ok: false, reason: 'host' })
    })

    test('a platform fact that throws reads as false, never as a throw', () => {
        rig.transport = 'desktop'
        vi.stubGlobal('Notification', { get permission(): string { throw new Error('blocked') } })

        expect(canNotify()).toEqual({ ok: false, reason: 'app' })
    })
})

/**
 * The restore notices for skipped inlays (`skippedNoticesOf`): inlays skipped as `deviceFull` get their own line naming the
 * device storage, `notStored` and `invalid` keep theirs, and a mix shows each line once.
 *
 * Labels: reproducer (red before the change: a `deviceFull` skip produced no notice), guard (passes before and after).
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('@tauri-apps/plugin-os', () => ({ type: () => 'android' }))

vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(), removeItem: vi.fn(), keys: vi.fn(async () => []) }) },
}))

vi.mock(import('src/ts/globalApi.svelte'), () => {
    const stub: Record<string, unknown> = { forageStorage: {} }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/globalApi.svelte')
})

vi.mock(import('src/ts/stores.svelte'), () => {
    const stub: Record<string, unknown> = { DBState: { db: {} }, selIdState: { selId: -1 } }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { skippedNoticesOf } from 'src/ts/drive/backuplocal'
import { shownSkippedNames } from 'src/ts/drive/backuplocal'
import type { InlaySkipped } from 'src/ts/drive/inlayBackupImport'

const full = (label: string): InlaySkipped => ({ label, reason: 'deviceFull' })
const refused = (label: string): InlaySkipped => ({ label, reason: 'notStored' })
const damaged = (label: string): InlaySkipped => ({ label, reason: 'invalid' })

describe('the notices of skipped inlays', () => {
    test('reproducer: a deviceFull skip gets the device-storage notice with its count and names', () => {
        expect(skippedNoticesOf([], [full('a'), full('b')], null)).toEqual([
            language.restoreInlaysDeviceFull(2, shownSkippedNames(['a', 'b'])),
        ])
    })

    test('the device-full notice is not the not-stored notice', () => {
        expect(language.restoreInlaysDeviceFull(1, ['a'])).not.toBe(language.restoreInlaysNotStored(1, ['a']))
        expect(language.restoreInlaysDeviceFull(1, ['a']).toLowerCase()).toContain('storage')
    })

    test('guard: a notStored skip keeps its own notice and never the device-full one', () => {
        expect(skippedNoticesOf([], [refused('a')], null)).toEqual([language.restoreInlaysNotStored(1, shownSkippedNames(['a']))])
    })

    test('guard: an invalid skip keeps its own notice', () => {
        expect(skippedNoticesOf([], [damaged('a')], null)).toEqual([language.restoreInlaysInvalid(1, shownSkippedNames(['a']))])
    })

    test('reproducer: a mix names each reason once with only its own inlays', () => {
        const notices = skippedNoticesOf([], [full('f1'), refused('r1'), damaged('d1'), full('f2')], null)
        expect(notices).toEqual([
            language.restoreInlaysInvalid(1, shownSkippedNames(['d1'])),
            language.restoreInlaysNotStored(1, shownSkippedNames(['r1'])),
            language.restoreInlaysDeviceFull(2, shownSkippedNames(['f1', 'f2'])),
        ])
    })

    test('guard: no skipped inlay, no notice', () => {
        expect(skippedNoticesOf([], [], null)).toEqual([])
    })
})

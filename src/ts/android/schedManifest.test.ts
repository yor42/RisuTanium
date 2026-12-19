// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

// The SOURCE manifest; the merged manifest is checked on a device (DV-B2a-1).
const ANDROID_NS = 'http://schemas.android.com/apk/res/android'
const source = readFileSync(resolve(process.cwd(), 'src-tauri/gen/android/app/src/main/AndroidManifest.xml'), 'utf8')
const doc = new DOMParser().parseFromString(source, 'application/xml')
const attr = (el: Element, name: string): string | null => el.getAttributeNS(ANDROID_NS, name)
const all = (tag: string): Element[] => Array.from(doc.getElementsByTagName(tag))
const named = (tag: string, name: string): Element => {
    const found = all(tag).filter((el) => attr(el, 'name') === name)
    expect(found).toHaveLength(1)
    return found[0]
}

describe('B-2a manifest wiring', () => {
    test('the document parses', () => {
        expect(doc.getElementsByTagName('parsererror')).toHaveLength(0)
    })
    test('alarm receiver is not exported and has no intent filter', () => {
        const el = named('receiver', '.SchedAlarmReceiver')
        expect(attr(el, 'exported')).toBe('false')
        expect(el.getElementsByTagName('intent-filter')).toHaveLength(0)
    })
    test('boot receiver is exported for exactly the two actions', () => {
        const el = named('receiver', '.BootRearmReceiver')
        expect(attr(el, 'exported')).toBe('true')
        const actions = Array.from(el.getElementsByTagName('action')).map((a) => attr(a, 'name')).sort()
        expect(actions).toEqual(['android.intent.action.BOOT_COMPLETED', 'android.intent.action.MY_PACKAGE_REPLACED'])
    })
    test('job service is not exported and needs BIND_JOB_SERVICE', () => {
        const el = named('service', '.SchedJobService')
        expect(attr(el, 'exported')).toBe('false')
        expect(attr(el, 'permission')).toBe('android.permission.BIND_JOB_SERVICE')
    })
    test('boot permission only, no exact-alarm permission, nothing inside an activity', () => {
        const permissions = all('uses-permission').map((el) => attr(el, 'name'))
        expect(permissions).toContain('android.permission.RECEIVE_BOOT_COMPLETED')
        expect(permissions.filter((p) => p?.includes('EXACT_ALARM'))).toEqual([])
        for (const activity of all('activity')) {
            expect(activity.getElementsByTagName('receiver')).toHaveLength(0)
            expect(activity.getElementsByTagName('service')).toHaveLength(0)
        }
        const app = all('application')[0]
        expect(attr(app, 'allowBackup')).toBeNull()
        expect(attr(app, 'dataExtractionRules')).toBeNull()
    })
})

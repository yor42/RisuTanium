// @vitest-environment node

/**
 * Android 11 and later hide the installed text-to-speech engines from an app that does not declare the TTS service
 * intent. The check reads the real manifest text: the declaration must sit in a `queries` element of the manifest itself,
 * outside `application`.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

const manifest = readFileSync(resolve(__dirname, '../../../src-tauri/gen/android/app/src/main/AndroidManifest.xml'), 'utf8')

describe('the Android manifest and the device engines', () => {
    test('T13: a queries element declares the TTS_SERVICE intent action', () => {
        const queries = [...manifest.matchAll(/<queries>([\s\S]*?)<\/queries>/g)]
        expect(queries).toHaveLength(1)
        expect(queries[0][1]).toMatch(/<intent>\s*<action\s+android:name="android\.intent\.action\.TTS_SERVICE"\s*\/>\s*<\/intent>/)
    })

    test('the declaration is a child of the manifest, not of the application', () => {
        const queriesAt = manifest.indexOf('<queries>')
        const applicationAt = manifest.indexOf('<application')
        expect(queriesAt).toBeGreaterThan(-1)
        expect(queriesAt).toBeLessThan(applicationAt)
    })
})

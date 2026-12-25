import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { STAND_IN_ICON_KEY, shownModuleIcon } from './moduleIcon'

describe('shownModuleIcon', () => {
    test('the stand-in key is the content hash of the shipped picture', () => {
        const hash = createHash('sha256').update(readFileSync(join(process.cwd(), 'public/none.webp'))).digest('hex')
        expect(STAND_IN_ICON_KEY).toBe(`assets/${hash}.png`)
    })

    test('an asset key is shown', () => {
        expect(shownModuleIcon({ icon: 'assets/abc.png' })).toBe('assets/abc.png')
    })

    test('no icon, the stand-in picture and anything that is not an asset key are not', () => {
        const values: unknown[] = [
            undefined, '', STAND_IN_ICON_KEY, 42, null, 'https://example.com/a.png', 'data:image/png;base64,AA==',
            '//example.com/a.png', 'assets/../database.bin', 'assets\\a.png', 'assets/',
        ]
        for (const icon of values) {
            expect(shownModuleIcon({ icon } as { icon?: string }), String(icon)).toBeNull()
        }
    })
})

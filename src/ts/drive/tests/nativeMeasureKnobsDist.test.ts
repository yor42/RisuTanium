import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// The checker is a plain node script; running it on a scratch dist is the only way to see its exit code.
const CHECKER = resolve(__dirname, '../../../../util/checkReleaseDist.mjs')

let dist = ''

function runChecker(): { status: number | null, out: string } {
    const run = spawnSync(process.execPath, [CHECKER, dist], { encoding: 'utf8' })
    return { status: run.status, out: `${run.stdout}${run.stderr}` }
}

beforeEach(() => {
    dist = mkdtempSync(join(tmpdir(), 'risu-dist-'))
    mkdirSync(join(dist, 'assets'))
})

afterEach(() => {
    rmSync(dist, { recursive: true, force: true })
})

describe('checkReleaseDist native measure knobs', () => {
    test('guard: a dist without any knob text is accepted', () => {
        writeFileSync(join(dist, 'assets', 'index.js'), 'console.log("native stage", "layout")')

        expect(runChecker().status).toBe(0)
    })

    test.each([
        'risu-measure-native-layout', 'risu-measure-native-sync', 'risu-measure-native-temp', 'native measure knobs', 'native measure knob invalid', 'noFileSync', 'tempSubdir',
    ])('new behaviour: a dist carrying %s is refused and names it', (marker) => {
        writeFileSync(join(dist, 'assets', 'index.js'), `x = "a ${marker} b"`)

        const result = runChecker()

        expect(result.status).toBe(1)
        expect(result.out).toContain(marker)
    })
})

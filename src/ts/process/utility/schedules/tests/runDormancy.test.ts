import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * The scheduled runner stays dormant (I10): nothing the run commands or the run UI load may reach `scheduledRun` or
 * `scheduledRunBoot`, statically, on demand or through a re-export. Adding a later file is one line in `GUARDED`.
 */

const ROOT = process.cwd()
const GUARDED = [
    'src/ts/process/utility/schedules/runCommands.ts',
    'src/ts/process/utility/schedules/runCopy.ts',
    'src/lib/Utility/WeekStrip.svelte',
    'src/lib/Utility/ScheduleRunCard.svelte',
    'src/lib/Utility/UtilityScreen.svelte',
    'src/lib/Setting/Pages/ScheduledRunsSection.svelte',
    'src/lib/Setting/Pages/ScheduledRunLimits.svelte',
    'src/lib/Setting/Pages/RemindersSettings.svelte',
    'src/ts/process/utility/schedules/runNotices.ts',
    'src/ts/process/utility/schedules/scheduleRunnerStatus.ts',
    'src/App.svelte',
]
const RUNNER = /(^|\/)scheduledRun(Boot)?$/
/**
 * The run commands start the runner through the boot's startScheduledRunsIfOn (the switch-on command) and read its active
 * port (the listing). The boot loads the runner module only on demand and only with the switch on, so the commands may import
 * the boot, never the runner.
 */
const ALLOWED_BOOT: Readonly<Record<string, string>> = { 'src/ts/process/utility/schedules/runCommands.ts': './scheduledRunBoot' }

/**
 * Every value import, re-export and dynamic import specifier of a source; `import type`, `export type` and comments are
 * skipped, and indentation is allowed.
 */
function specifiers(code: string): string[] {
    const clean = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '')
    const found = [...clean.matchAll(/^\s*import\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((match) => match[1])
    for (const match of clean.matchAll(/^\s*export\s+(?!type\b)[^;'"]*?\sfrom\s+['"]([^'"]+)['"]/gm)) {
        found.push(match[1])
    }
    for (const match of clean.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) {
        found.push(match[1])
    }
    return found
}

const runnerOf = (code: string, allowed?: string): string[] => specifiers(code).filter((specifier) => RUNNER.test(specifier) && specifier !== allowed)

describe('the runner stays dormant (I10)', () => {
    test.each(GUARDED)('T-G1 %s imports neither the runner nor its boot, statically, on demand or by re-export', (path) => {
        expect(runnerOf(readFileSync(resolve(ROOT, path), 'utf8'), ALLOWED_BOOT[path])).toEqual([])
    })

    test('T-G1 the scanned sources really have imports to scan', () => {
        expect(specifiers(readFileSync(resolve(ROOT, GUARDED[0]), 'utf8')).length).toBeGreaterThan(10)
    })

    test('T-G1 the scanner sees an indented import, a multi-line one, a re-export and a dynamic import, and skips type-only ones', () => {
        const probe = [
            'import \'./scheduledRun\'',
            'import type { A } from \'./scheduledRun\'',
            '    import { b } from \'./scheduledRunBoot\'',
            'import {',
            '    c,',
            '} from \'../x/scheduledRun\'',
            'export { d } from \'./scheduledRun\'',
            'export * from \'./scheduledRunBoot\'',
            'export {',
            '    e,',
            '} from \'../y/scheduledRun\'',
            'export type { F } from \'./scheduledRun\'',
            'const l = () => import(\'./scheduledRun\')',
            '// import { g } from \'./scheduledRun\'',
            '<!-- export * from \'./scheduledRun\' -->',
        ].join('\n')
        expect(runnerOf(probe)).toEqual([
            './scheduledRun', './scheduledRunBoot', '../x/scheduledRun',
            './scheduledRun', './scheduledRunBoot', '../y/scheduledRun',
            './scheduledRun',
        ])
    })
})

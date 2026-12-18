// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Source-text checks (#2111 E3 kit), the only CI-covered evidence for the Rust and Gradle side: CI compiles no Rust and
// builds no APK. Only the applicationId/namespace test is a compatibility guard that passes before and after; the other
// four are new-behaviour checks that fail on the base, where the command, the suffix and the refusals are absent. A release
// build must not carry the restore log command, and the release package identity must not change.

const root = resolve(__dirname, '..', '..', '..', '..', '..')

function source(...parts: string[]): string {
    return readFileSync(join(root, ...parts), 'utf8').replace(/\r\n/g, '\n')
}

/** The attribute and doc lines directly above `needle`'s line, in order, stopping at the first other line. */
function attributesAbove(text: string, needle: string): string[] {
    const lines = text.split('\n')
    const at = lines.findIndex(line => line.includes(needle))
    expect(at, needle).toBeGreaterThan(-1)
    const above: string[] = []
    for (let index = at - 1; index >= 0; index--) {
        const line = lines[index].trim()
        if (!line.startsWith('#[') && !line.startsWith('///')) break
        above.unshift(line)
    }
    return above
}

/** The opening lines of the blocks that enclose character offset `position`, outermost first. */
function enclosingBlocks(text: string, position: number): string[] {
    const stack: string[] = []
    let lineStart = 0
    for (let index = 0; index < position; index++) {
        const char = text[index]
        if (char === '\n') lineStart = index + 1
        if (char === '{') stack.push(text.slice(lineStart, index + 1).trim())
        if (char === '}') stack.pop()
    }
    return stack
}

function occurrences(text: string, needle: string): number[] {
    const found: number[] = []
    let at = text.indexOf(needle)
    while (at !== -1) {
        found.push(at)
        at = text.indexOf(needle, at + 1)
    }
    return found
}

describe('restore log command registration (Rust source)', () => {
    const lib = source('src-tauri', 'src', 'lib.rs')
    const measure = source('src-tauri', 'src', 'native_measure.rs')

    it('lib.rs registers the command once, in the measurement tail, under a measure and android cfg', () => {
        const entries = occurrences(lib, 'native_measure::measure_restore_log_write')
        expect(entries).toHaveLength(1)
        const tail = lib.indexOf('Measurement builds only, and last')
        expect(tail).toBeGreaterThan(-1)
        expect(entries[0]).toBeGreaterThan(tail)
        const attributes = attributesAbove(lib, 'native_measure::measure_restore_log_write')
        const cfg = attributes.find(line => line.startsWith('#[cfg('))
        expect(cfg, 'a #[cfg( directly above the handler entry').toBeDefined()
        expect(cfg).toMatch(/feature = "measure"/)
        expect(cfg).toMatch(/target_os = "android"/)
        // The handler list is scanned to its first `]`: the entry must sit before it.
        const between = lib.slice(lib.indexOf('\n', tail), entries[0]).replace(/#\[cfg\([^\n]*\)\]/g, '')
        expect(between).not.toContain(']')
    })

    it('native_measure.rs compiles the command and its helpers only with the measure feature', () => {
        for (const needle of ['pub async fn measure_restore_log_write', 'fn write_restore_log', 'fn restore_log_target', 'const RESTORE_LOG_DIR', 'const RESTORE_LOG_FILES']) {
            const cfg = attributesAbove(measure, needle).find(line => line.startsWith('#[cfg('))
            expect(cfg, needle).toBeDefined()
            expect(cfg, needle).toMatch(/feature = "measure"/)
            expect(cfg, needle).not.toMatch(/not\(feature/)
        }
        expect(attributesAbove(measure, 'pub async fn measure_restore_log_write')).toContain('#[tauri::command]')
    })
})

describe('measurement package identity (Gradle source)', () => {
    const gradle = source('src-tauri', 'gen', 'android', 'app', 'build.gradle.kts')

    it('keeps the release applicationId and namespace text', () => {
        expect(occurrences(gradle, 'applicationId = "io.github.yor42.risutanium"\n')).toHaveLength(1)
        expect(occurrences(gradle, 'namespace = "io.github.yor42.risutanium"\n')).toHaveLength(1)
    })

    it('applies the suffix and the resource overlay only inside if (measurePackage)', () => {
        const suffixes = occurrences(gradle, 'applicationIdSuffix')
        expect(suffixes).toHaveLength(1)
        expect(gradle.slice(suffixes[0]).split('\n')[0]).toBe('applicationIdSuffix = ".measure"')
        expect(enclosingBlocks(gradle, suffixes[0])).toContain('if (measurePackage) {')
        const overlays = occurrences(gradle, 'src/measurePackage/res')
        expect(overlays).toHaveLength(1)
        expect(enclosingBlocks(gradle, overlays[0])).toContain('if (measurePackage) {')
    })

    it('refuses a release signing source and a build without the measurement flag', () => {
        const declaration = gradle.indexOf('val measurePackage = findProperty("risuMeasurePackage") == "1"')
        expect(declaration).toBeGreaterThan(-1)
        const guard = gradle.slice(declaration, gradle.indexOf('android {'))
        expect(guard).toContain('if (measurePackage) {')
        expect(guard).toContain('useSigningEnv || keystorePropertiesFile.exists()')
        expect(guard).toContain('System.getenv("VITE_RISU_MEASURE") != "1"')
        expect(occurrences(guard, 'throw GradleException')).toHaveLength(2)
    })
})

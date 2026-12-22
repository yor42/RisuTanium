// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Source-text checks (#1920 S2a), the only CI-covered evidence for the Rust side: CI compiles no Android Rust. The
// measure-only release command revokes a folder's grant on demand, so it must exist in measurement builds on Android
// and nowhere else. These are new-behaviour checks: on the base the command and its module are absent.

const root = resolve(__dirname, '..', '..', '..')

function source(...parts: string[]): string {
    return readFileSync(join(root, ...parts), 'utf8').replace(/\r\n/g, '\n')
}

/** The attribute lines directly above the line holding `needle`, in order. */
function attributesAbove(text: string, needle: string): string[] {
    const lines = text.split('\n')
    const at = lines.findIndex(line => line.includes(needle))
    expect(at, needle).toBeGreaterThan(-1)
    const above: string[] = []
    for (let index = at - 1; index >= 0; index--) {
        const line = lines[index].trim()
        if (!line.startsWith('#[')) break
        above.unshift(line)
    }
    return above
}

describe('saf_measure_release is measurement-only', () => {
    it('registers the handler only under the measure feature on Android', () => {
        const lib = source('src-tauri', 'src', 'lib.rs')
        const above = attributesAbove(lib, 'saf_tree::measure_release::saf_measure_release')
        expect(above).toEqual(['#[cfg(all(feature = "measure", target_os = "android"))]'])
    })

    it('compiles the module and the authority and plugin entries only under the measure feature', () => {
        const mod = source('src-tauri', 'src', 'saf_tree', 'mod.rs')
        expect(attributesAbove(mod, 'pub(crate) mod measure_release;')).toEqual(['#[cfg(feature = "measure")]'])
        const authority = source('src-tauri', 'src', 'saf_tree', 'authority.rs')
        expect(attributesAbove(authority, 'pub(crate) fn measure_release(')).toEqual(['#[cfg(feature = "measure")]'])
        const plugin = source('src-tauri', 'src', 'saf_tree', 'plugin.rs')
        expect(attributesAbove(plugin, 'pub(crate) async fn measure_release<')).toEqual(['#[cfg(feature = "measure")]'])
    })
})

/**
 * The Tauri CLI refuses to build when an npm `@tauri-apps/*` package and its
 * Rust crate resolve to different major.minor releases. `src-tauri/Cargo.lock`
 * is tracked and every `--locked` build uses it as it stands, so the locked
 * crate versions must keep the npm package's major.minor, and the `Cargo.toml`
 * tilde ranges keep a lock refresh inside it.
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

interface PackageJson {
    dependencies?: Record<string, string>
    devDependencies?: Record<string, string>
}

function crateFor(npmName: string): string | null {
    if (npmName === '@tauri-apps/api') return 'tauri'
    const plugin = /^@tauri-apps\/plugin-(.+)$/.exec(npmName)
    return plugin ? `tauri-plugin-${plugin[1]}` : null
}

function crateRange(cargoToml: string, crate: string): string | null {
    const line = new RegExp(`^${crate}\\s*=\\s*(?:"([^"]+)"|\\{[^}]*\\bversion\\s*=\\s*"([^"]+)")`, 'm').exec(cargoToml)
    return line ? (line[1] ?? line[2]) : null
}

function lockedPackages(lock: string): { name: string, version: string }[] {
    return lock.split(/^\[\[package\]\]\s*$/m).slice(1).flatMap((block) => {
        const name = /^name = "([^"]+)"/m.exec(block)
        const version = /^version = "([^"]+)"/m.exec(block)
        return name && version ? [{ name: name[1], version: version[1] }] : []
    })
}

function majorMinor(version: string): string {
    const match = /^[~^=]?(\d+)\.(\d+)/.exec(version)
    if (!match) throw new Error(`unparsable version ${version}`)
    return `${match[1]}.${match[2]}`
}

async function readPairs(): Promise<{ npmName: string, npmVersion: string, crate: string, range: string | null }[]> {
    const pkg = JSON.parse(await readFile(resolve(process.cwd(), 'package.json'), 'utf8')) as PackageJson
    const cargoToml = await readFile(resolve(process.cwd(), 'src-tauri/Cargo.toml'), 'utf8')
    const deps = { ...pkg.dependencies, ...pkg.devDependencies }
    return Object.entries(deps).flatMap(([npmName, npmVersion]) => {
        const crate = crateFor(npmName)
        return crate ? [{ npmName, npmVersion, crate, range: crateRange(cargoToml, crate) }] : []
    })
}

describe('npm and Rust Tauri package versions', () => {
    test('every npm Tauri runtime package has a crate on the same major.minor through a tilde range', async () => {
        const pairs = await readPairs()

        expect(pairs.map(p => p.crate)).toContain('tauri')
        expect(pairs.map(p => p.crate)).toContain('tauri-plugin-updater')
        for (const pair of pairs) {
            expect(pair.range, `${pair.crate} in src-tauri/Cargo.toml`).not.toBeNull()
            expect(pair.range!.startsWith('~'), `${pair.crate} range ${pair.range} must be a tilde range`).toBe(true)
            expect(majorMinor(pair.range!), `${pair.crate} vs ${pair.npmName}`).toBe(majorMinor(pair.npmVersion))
        }
    })

    test('every locked entry of a Tauri crate keeps the npm package major.minor', async () => {
        const lock = lockedPackages(await readFile(resolve(process.cwd(), 'src-tauri/Cargo.lock'), 'utf8'))
        const pairs = await readPairs()

        for (const pair of pairs) {
            const entries = lock.filter(entry => entry.name === pair.crate)
            expect(entries.length, `${pair.crate} in src-tauri/Cargo.lock`).toBeGreaterThan(0)
            for (const entry of entries) {
                expect(majorMinor(entry.version), `locked ${pair.crate} ${entry.version} vs ${pair.npmName}`).toBe(majorMinor(pair.npmVersion))
            }
        }
    })

    test('the lock resolves the crates behind every cfg target', async () => {
        const lock = lockedPackages(await readFile(resolve(process.cwd(), 'src-tauri/Cargo.lock'), 'utf8'))
        const versionsOf = (name: string): string[] => lock.filter(entry => entry.name === name).map(entry => entry.version)

        // jni is an Android-only dependency pinned in Cargo.toml; the updater is desktop-only.
        expect(versionsOf('jni')).toContain('0.21.1')
        expect(versionsOf('tauri-plugin-updater').length).toBeGreaterThan(0)
        expect(versionsOf('tauri-plugin-single-instance').length).toBeGreaterThan(0)
    })
})

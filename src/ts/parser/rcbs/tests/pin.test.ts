// @vitest-environment node
// The RapidCBS pin: the installed package bytes, the manifest spec, the lockfile integrity and the release-age exemption
// all agree with src/ts/parser/rcbs/pin.json. A version bump changes every field together.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { parse } from 'yaml'
import pin from '../pin.json'

type Obj = Record<string, unknown>

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..', '..', '..', '..')
const asObj = (value: unknown): Obj => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Obj) : {})
const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
const readYaml = (name: string): Obj => asObj(parse(readFileSync(path.join(root, name), 'utf8')))

describe('installed @panpka/rapidcbs', () => {
    // Compatibility guard: fails only when the installed dependency changes.
    test('T11a the installed wasm, glue and manifest equal the pin', () => {
        const wasmPath = createRequire(import.meta.url).resolve('@panpka/rapidcbs/rcbs.wasm')
        const dist = path.dirname(wasmPath)
        const wasm = readFileSync(wasmPath)
        expect(sha256(wasm)).toBe(pin.wasmSha256)
        expect(wasm.length).toBe(pin.wasmLength)

        const compiled = new WebAssembly.Module(wasm)
        const imports = WebAssembly.Module.imports(compiled).map((item) => `${item.module}.${item.name}`)
        const exports = WebAssembly.Module.exports(compiled).map((item) => item.name)
        expect(imports).toHaveLength(18)
        expect(exports).toHaveLength(6)
        expect(new Set(imports)).toEqual(new Set(pin.wasmImports))
        expect(new Set(exports)).toEqual(new Set(pin.wasmExports))

        expect(sha256(readFileSync(path.join(dist, 'index.js')))).toBe(pin.glueSha256)
        const manifest = asObj(JSON.parse(readFileSync(path.join(dist, '..', 'package.json'), 'utf8')))
        expect(manifest.version).toBe(pin.version)
        const scripts = asObj(manifest.scripts)
        for (const hook of ['preinstall', 'install', 'postinstall']) {
            expect(scripts[hook]).toBeUndefined()
        }
    })
})

describe('the declared pin', () => {
    // Compatibility guard for the manifest and lockfile legs; passes before and after.
    test('T11c the manifest, the lockfile and the workspace policy name exactly the pinned version', () => {
        const manifest = asObj(JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')))
        expect(asObj(manifest.dependencies)['@panpka/rapidcbs']).toBe(pin.version)

        const lock = readYaml('pnpm-lock.yaml')
        const importer = asObj(asObj(asObj(lock.importers)['.']).dependencies)['@panpka/rapidcbs']
        expect(asObj(importer)).toEqual({ specifier: pin.version, version: pin.version })
        const key = `@panpka/rapidcbs@${pin.version}`
        expect(asObj(asObj(asObj(lock.packages)[key]).resolution).integrity).toBe(pin.tarballIntegrity)
        expect(asObj(asObj(lock.packages)[key]).requiresBuild).toBeUndefined()
        expect(asObj(asObj(lock.snapshots)[key]).requiresBuild).toBeUndefined()

        // Regression reproducer on a mutant base (bare name, lowered age, extra pattern entry): the whole list is pinned. A
        // future exclusion for another package updates this assertion on purpose.
        const workspace = readYaml('pnpm-workspace.yaml')
        expect(workspace.minimumReleaseAge).toBe(4320)
        expect(workspace.minimumReleaseAgeExclude).toEqual([`@panpka/rapidcbs@${pin.version}`])
    })
})

// @vitest-environment node
/**
 * util/checkVersionAgreement.mjs: the check that the files naming the app version agree. Rows run the CLI on a copy of
 * the real files (package.json, tauri.conf.json, Cargo.toml, Cargo.lock, database.svelte.ts, version.json and the
 * update contract) at their repository-relative paths. Each row edits one or more values by string replace, asserting
 * that the replaced text was present, and asserts the exact lines the check prints, so a row cannot pass by failing
 * at another rule.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, test } from 'vitest'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const SCRIPT = path.join(here, 'checkVersionAgreement.mjs')

const PACKAGE = 'package.json'
const CONF = path.join('src-tauri', 'tauri.conf.json')
const CARGO_TOML = path.join('src-tauri', 'Cargo.toml')
const CARGO_LOCK = path.join('src-tauri', 'Cargo.lock')
const APP = path.join('src', 'ts', 'storage', 'database.svelte.ts')
const VERSION_JSON = 'version.json'
const CONTRACT = path.join('src-tauri', 'gen', 'android', 'app', 'src', 'test', 'resources', 'app-update-v1', 'contract.properties')
const FILES = [PACKAGE, CONF, CARGO_TOML, CARGO_LOCK, APP, VERSION_JSON, CONTRACT]

const BASE = JSON.parse(readFileSync(path.join(root, PACKAGE), 'utf8')).version as string
/** The upstream base read from appSubVer, so a suffix move made in appSubVer and version.json together keeps every row valid. */
const SUFFIX = /^export let appSubVer = (['"])([^'"]*)\1/m.exec(readFileSync(path.join(root, 'src', 'ts', 'storage', 'database.svelte.ts'), 'utf8'))?.[2] as string
const USAGE = '::error::usage: checkVersionAgreement.mjs [rootDir]'
const NOT_PLAIN = '::error::version: appVer must be plain MAJOR.MINOR.PATCH'
const CONTRACT_MISSING = '::error::version: the update contract file is unreadable.'

const made: string[] = []

type Edit = (text: string) => string
type Edits = Partial<Record<string, Edit | null>>

/** Replaces `from` by `to`, failing the row when `from` is not present exactly once, so an edit cannot be a no-op. */
function swap(from: string, to: string): Edit {
    return (text) => {
        expect(text.split(from).length - 1, `fixture text ${from}`).toBe(1)
        return text.replace(from, to)
    }
}

const toCrlf: Edit = text => text.replace(/\n/g, '\r\n')

/** A copy of the real files. An edit of `null` removes the file; the copies are LF whatever the checkout's line endings. */
function fixture(edits: Edits = {}): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'version-agreement-'))
    made.push(dir)
    for (const file of FILES) {
        const edit = edits[file]
        if (edit === null) continue
        const text = readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n')
        mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
        writeFileSync(path.join(dir, file), edit ? edit(text) : text)
    }
    return dir
}

function run(args: string[], cwd = root): { status: number | null, out: string, errors: string[] } {
    const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' })
    const out = `${result.stdout}${result.stderr}`
    return { status: result.status, out, errors: out.split(/\r?\n/).filter(line => line.startsWith('::error::')) }
}

const setJson = (to: string): Edit => swap(`"version": "${BASE}"`, `"version": "${to}"`)
const setToml = (to: string): Edit => swap(`version = "${BASE}"`, `version = "${to}"`)
const setLock = (to: string): Edit => swap(`name = "risuai"\nversion = "${BASE}"`, `name = "risuai"\nversion = "${to}"`)
const setAppVer = (to: string): Edit => swap(`export let appVer = "${BASE}"`, `export let appVer = "${to}"`)
const setVersionJson = (to: string): Edit => swap(`"version": "${BASE}-${SUFFIX}"`, `"version": "${to}"`)

const differs = (label: string, value: string, reference = BASE): string => `::error::version: ${label} is ${value}, the other files say ${reference}`

afterEach(() => {
    for (const dir of made.splice(0)) {
        rmSync(dir, { recursive: true, force: true })
    }
})

describe('the real repository', () => {
    test('R3: the real files agree', () => {
        const result = run([])
        expect(result.out).toMatch(/^version agreement: /)
        expect(result.status).toBe(0)
    })

    test('the script only imports node built-ins and the release rule, so CI runs it before the install', () => {
        const imports = [...readFileSync(SCRIPT, 'utf8').matchAll(/^import\s.*\sfrom\s+'([^']+)'/gm)].map(match => match[1])
        expect(imports.length).toBeGreaterThan(0)
        for (const source of imports) expect(source === './androidRelease.mjs' || source.startsWith('node:'), source).toBe(true)
    })
})

describe('agreeing files', () => {
    test('A1: a copy of the real files passes and prints the base, version code and upstream base', () => {
        const [major, minor, patch] = BASE.split('.').map(Number)
        const result = run([fixture()])
        expect(result.out.trim()).toBe(`version agreement: ${BASE}, versionCode ${major * 1000000 + minor * 1000 + patch}, upstream base ${SUFFIX}`)
        expect(result.status).toBe(0)
    })

    test('A7: CRLF copies of Cargo.toml, Cargo.lock, database.svelte.ts and version.json pass', () => {
        const result = run([fixture({ [CARGO_TOML]: toCrlf, [CARGO_LOCK]: toCrlf, [APP]: toCrlf, [VERSION_JSON]: toCrlf })])
        expect(result.errors).toEqual([])
        expect(result.status).toBe(0)
    })

    test('A5: look-alike entries placed before the real ones do not change what is read', () => {
        const result = run([fixture({
            [CARGO_TOML]: text => `[dependencies.decoy]\nversion = "9.9.9"\n\n${text}`,
            [CARGO_LOCK]: text => text.replace('[[package]]', '[[package]]\nname = "aaa"\nversion = "8.8.8"\n\n[[package]]\nname = "risuai-extra"\nversion = "9.9.9"\n\n[[package]]'),
        })])
        expect(result.errors).toEqual([])
        expect(result.status).toBe(0)
    })
})

describe('one source disagrees', () => {
    const rows: [string, string, Edit][] = [
        ['package.json', PACKAGE, setJson('0.9.9')],
        ['tauri.conf.json', CONF, setJson('0.9.9')],
        ['Cargo.toml', CARGO_TOML, setToml('0.9.9')],
        ['Cargo.lock', CARGO_LOCK, setLock('0.9.9')],
        ['appVer', APP, setAppVer('0.9.9')],
        ['version.json', VERSION_JSON, setVersionJson(`0.9.9-${SUFFIX}`)],
    ]

    test.each(rows)('A2: %s changed alone is the only source named', (label, file, edit) => {
        const result = run([fixture({ [file]: edit })])
        expect(result.errors).toEqual([differs(label, '0.9.9')])
        expect(result.status).toBe(1)
    })

    test('A2b: two sources changed together are the two named, to different values and to the same one', () => {
        const apart = run([fixture({ [PACKAGE]: setJson('0.2.0'), [CARGO_TOML]: setToml('0.3.0') })])
        expect(apart.errors).toEqual([differs('package.json', '0.2.0'), differs('Cargo.toml', '0.3.0')])
        expect(apart.status).toBe(1)

        const together = run([fixture({ [PACKAGE]: setJson('0.2.0'), [CARGO_TOML]: setToml('0.2.0') })])
        expect(together.errors).toEqual([differs('package.json', '0.2.0'), differs('Cargo.toml', '0.2.0')])
        expect(together.status).toBe(1)
    })

    test('A9: a split with no strict majority prints one line listing all six values', () => {
        const result = run([fixture({ [PACKAGE]: setJson('0.2.0'), [CONF]: setJson('0.2.0'), [CARGO_TOML]: setToml('0.2.0') })])
        expect(result.errors).toEqual([`::error::version: no majority among the version files: package.json=0.2.0, tauri.conf.json=0.2.0, Cargo.toml=0.2.0, Cargo.lock=${BASE}, appVer=${BASE}, version.json=${BASE}`])
        expect(result.status).toBe(1)
    })

    test('A9b: unreadable sources leave the vote, so the three that agree are the reference', () => {
        const result = run([fixture({ [PACKAGE]: null, [CARGO_TOML]: null, [CARGO_LOCK]: null })])
        expect(result.errors).toEqual([differs('package.json', 'unreadable'), differs('Cargo.toml', 'unreadable'), differs('Cargo.lock', 'unreadable')])
        expect(result.status).toBe(1)
    })
})

describe('the version.json suffix', () => {
    test('A3: a suffix other than appSubVer is named, including a leading v and a second -up', () => {
        for (const value of [`${BASE}-up2099.1.1`, `${BASE}-upv${SUFFIX.slice(2)}`, `${BASE}-${SUFFIX}1`, `${BASE}-up2026-up3`]) {
            const result = run([fixture({ [VERSION_JSON]: setVersionJson(value) })])
            expect(result.errors, value).toEqual(['::error::version: version.json suffix differs from appSubVer'])
            expect(result.status, value).toBe(1)
        }
    })

    test('A3: a value without -up is unreadable for the vote and has no suffix to compare', () => {
        const result = run([fixture({ [VERSION_JSON]: setVersionJson(BASE) })])
        expect(result.errors).toEqual([differs('version.json', 'unreadable')])
        expect(result.status).toBe(1)
    })

    test('A3: an appSubVer that changed alone, or cannot be read, is named', () => {
        const changed = run([fixture({ [APP]: swap(`export let appSubVer = '${SUFFIX}'`, `export let appSubVer = 'up2099.1.1'`) })])
        expect(changed.errors).toEqual(['::error::version: version.json suffix differs from appSubVer'])
        expect(changed.status).toBe(1)

        const missing = run([fixture({ [APP]: swap(`export let appSubVer = '${SUFFIX}'`, '') })])
        expect(missing.errors).toEqual(['::error::version: appSubVer in database.svelte.ts is unreadable'])
        expect(missing.status).toBe(1)
    })

    test('A3: a double-quoted appSubVer is read the same as a single-quoted one', () => {
        const result = run([fixture({ [APP]: swap(`export let appSubVer = '${SUFFIX}'`, `export let appSubVer = "${SUFFIX}"`) })])
        expect(result.errors).toEqual([])
        expect(result.status).toBe(0)
    })
})

describe('the plain version rule', () => {
    test('A4: a suffix in tauri.conf.json is refused by the release rule naming that file', () => {
        const result = run([fixture({ [CONF]: setJson(`${BASE}-rc.1`) })])
        expect(result.errors.length).toBe(2)
        expect(result.errors).toContain(differs('tauri.conf.json', `${BASE}-rc.1`))
        expect(result.errors.some(line => line.startsWith('::error::guard: src-tauri/tauri.conf.json version must be MAJOR.MINOR.PATCH'))).toBe(true)
        expect(result.status).toBe(1)
    })

    test('A4: a suffix in appVer gets the fixed appVer line and never blames tauri.conf.json', () => {
        const result = run([fixture({ [APP]: setAppVer(`${BASE}-rc.1`) })])
        expect(result.errors).toEqual([differs('appVer', `${BASE}-rc.1`), NOT_PLAIN])
        expect(result.out).not.toContain('tauri.conf.json')
        expect(result.status).toBe(1)
    })
})

describe('unreadable sources', () => {
    test('A6: an absent lock, two risuai entries, no package version and two appVer lines are each unreadable', () => {
        const rows: [string, Edits][] = [
            ['Cargo.lock', { [CARGO_LOCK]: null }],
            ['Cargo.lock', { [CARGO_LOCK]: text => `${text}\n[[package]]\nname = "risuai"\nversion = "${BASE}"\n` }],
            ['Cargo.toml', { [CARGO_TOML]: swap(`version = "${BASE}"\n`, '') }],
            ['appVer', { [APP]: text => `${text}\nexport let appVer = "${BASE}"\n` }],
        ]
        for (const [label, edits] of rows) {
            const result = run([fixture(edits)])
            expect(result.errors, label).toEqual([differs(label, 'unreadable')])
            expect(result.status, label).toBe(1)
        }
    })

    test('A8: a version carrying a newline and a workflow command is unreadable and never printed', () => {
        const injected = `${BASE}\\n::error::INJECT`
        for (const [file, edit] of [[PACKAGE, setJson(injected)], [CONF, setJson(injected)], [VERSION_JSON, setVersionJson(`${injected}-${SUFFIX}`)]] as [string, Edit][]) {
            const result = run([fixture({ [file]: edit })])
            expect(result.out, file).not.toContain('INJECT')
            expect(result.status, file).toBe(1)
            expect(result.errors.length, file).toBeGreaterThan(0)
            expect(result.errors.every(line => /^::error::(version|guard): /.test(line)), file).toBe(true)
        }
    })

    test('T-hyg: a source that cannot be read as a file is unreadable, with no stack frame, error code or path', () => {
        const dir = fixture({ [PACKAGE]: null })
        mkdirSync(path.join(dir, PACKAGE))
        const result = run([dir])
        expect(result.errors).toEqual([differs('package.json', 'unreadable')])
        expect(result.out).not.toMatch(/\n\s+at /)
        expect(result.out).not.toMatch(/EISDIR|ENOENT/)
        expect(result.out).not.toContain(path.basename(dir))
        expect(result.status).toBe(1)
    })
})

describe('an absent tauri.conf.json', () => {
    test('A6: is one unreadable line and no release-rule line', () => {
        const result = run([fixture({ [CONF]: null })])
        expect(result.errors).toEqual([differs('tauri.conf.json', 'unreadable')])
        expect(result.status).toBe(1)
    })
})

describe('the update contract', () => {
    test('A10: a missing contract is one contract line and no appVer line', () => {
        const result = run([fixture({ [CONTRACT]: null })])
        expect(result.errors).toEqual([CONTRACT_MISSING])
        expect(result.status).toBe(1)
    })

    test('A10: garbled bounds are one contract line and no appVer line', () => {
        const result = run([fixture({ [CONTRACT]: () => 'versionCodeMin=abc\nversionCodeMax=xyz\n' })])
        expect(result.errors).toEqual(['::error::guard: the update contract bounds are unreadable.'])
        expect(result.out).not.toContain('appVer')
        expect(result.status).toBe(1)
    })
})

describe('invocation', () => {
    test('A11: a root that is not a directory, or extra arguments, exit 2 with one usage line and run no check', () => {
        const dir = fixture()
        for (const args of [[path.join(dir, PACKAGE)], [path.join(dir, 'missing')], [dir, dir]]) {
            const result = run(args)
            expect(result.errors, args.join(' ')).toEqual([USAGE])
            expect(result.status, args.join(' ')).toBe(2)
        }
    })
})

// Fails when the files that name the app version disagree.
// Usage: node util/checkVersionAgreement.mjs [rootDir]
// Default rootDir is the repository root. Node built-ins and ./androidRelease.mjs only, so CI runs it before the install.
//
// Sources: package.json, tauri.conf.json, Cargo.toml [package], the Cargo.lock entry for risuai, `appVer` in
// database.svelte.ts and the base part of version.json (`BASE-up<suffix>`). A source is a voter when it yields a
// parsable value. The reference is the value held by a strict majority of the voters; every source that differs from
// it, or is unreadable, is named on its own line. Without a strict majority one line lists all six values.
// Further rules: tauri.conf.json and `appVer` are plain MAJOR.MINOR.PATCH (the release version rule), the
// version.json suffix equals `appSubVer`, and the derived Android version code is inside the update contract.
//
// Every line is fixed text plus values that matched a strict pattern; file text, exceptions and paths are never printed,
// so a file's content cannot become a workflow command.
// Exit codes: 0 pass, 1 a check failed or a source is unreadable, 2 a bad invocation.
import { readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Refusal, releaseVersion } from './androidRelease.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const CONTRACT = ['src-tauri', 'gen', 'android', 'app', 'src', 'test', 'resources', 'app-update-v1', 'contract.properties']
const LABELS = ['package.json', 'tauri.conf.json', 'Cargo.toml', 'Cargo.lock', 'appVer', 'version.json']
const UNEXPECTED = '::error::version: unexpected failure; nothing was changed'
const USAGE = '::error::usage: checkVersionAgreement.mjs [rootDir]'
const CONTRACT_MISSING = '::error::version: the update contract file is unreadable.'
const APP_VER_NOT_PLAIN = '::error::version: appVer must be plain MAJOR.MINOR.PATCH'
const PARSABLE = /^[0-9A-Za-z.+-]{1,40}$/

function readText(root, ...parts) {
    try {
        return readFileSync(path.join(root, ...parts), 'utf8')
    } catch {
        return null
    }
}

function parsable(value) {
    return typeof value === 'string' && PARSABLE.test(value) ? value : null
}

function jsonVersion(text) {
    if (text === null) return null
    try {
        return JSON.parse(text).version
    } catch {
        return null
    }
}

/** The first `version = "..."` inside [package]; dependency tables are never read. */
function cargoTomlVersion(text) {
    if (text === null) return null
    let inPackage = false
    for (const raw of text.split('\n')) {
        const line = raw.replace(/\r$/, '')
        if (/^\s*\[/.test(line)) {
            inPackage = /^\s*\[package\]\s*$/.test(line)
            continue
        }
        const match = inPackage ? /^version\s*=\s*"([^"]*)"\s*$/.exec(line) : null
        if (match) return match[1]
    }
    return null
}

/** The version of the one [[package]] block named exactly risuai. */
function cargoLockVersion(text) {
    if (text === null) return null
    const found = []
    for (const block of text.split(/^\[\[package\]\]\s*$/m).slice(1)) {
        const name = /^name = "([^"]*)"\s*$/m.exec(block)
        const version = /^version = "([^"]*)"\s*$/m.exec(block)
        if (name && name[1] === 'risuai') found.push(version ? version[1] : null)
    }
    return found.length === 1 ? found[0] : null
}

function singleMatch(text, pattern) {
    if (text === null) return null
    const matches = [...text.matchAll(pattern)]
    return matches.length === 1 ? matches[0] : null
}

function appVerValue(text) {
    const match = singleMatch(text, /^export let appVer = "([^"]*)"/gm)
    return match ? match[1] : null
}

function appSubVerValue(text) {
    const match = singleMatch(text, /^export let appSubVer = (['"])([^'"]*)\1/gm)
    return match ? match[2] : null
}

/** Splits version.json at the first `-up`: the base votes, the suffix (`up...`) must equal `appSubVer`. */
function splitVersionJson(value) {
    if (typeof value !== 'string') return { base: null, suffix: null }
    const at = value.indexOf('-up')
    if (at <= 0) return { base: null, suffix: null }
    return { base: parsable(value.slice(0, at)), suffix: parsable(value.slice(at + 1)) }
}

function contractUnreadable(contractText) {
    if (contractText === null) return CONTRACT_MISSING
    try {
        releaseVersion('{"version":"1.0.0"}', contractText)
    } catch (error) {
        if (error instanceof Refusal && error.line.includes('update contract bounds')) return error.line
        if (!(error instanceof Refusal)) throw error
    }
    return null
}

/** Returns { lines, code } for the repository at `root`. */
export function checkVersions(root) {
    const confText = readText(root, 'src-tauri', 'tauri.conf.json')
    const contractText = readText(root, ...CONTRACT)
    const appText = readText(root, 'src', 'ts', 'storage', 'database.svelte.ts')
    const versionJson = splitVersionJson(jsonVersion(readText(root, 'version.json')))
    const values = [
        parsable(jsonVersion(readText(root, 'package.json'))),
        parsable(jsonVersion(confText)),
        parsable(cargoTomlVersion(readText(root, 'src-tauri', 'Cargo.toml'))),
        parsable(cargoLockVersion(readText(root, 'src-tauri', 'Cargo.lock'))),
        parsable(appVerValue(appText)),
        versionJson.base,
    ]
    const appSubVer = parsable(appSubVerValue(appText))
    const lines = []

    const voters = values.filter((value) => value !== null)
    const counts = new Map()
    for (const value of voters) counts.set(value, (counts.get(value) ?? 0) + 1)
    const reference = [...counts].find(([, count]) => count > voters.length / 2)?.[0] ?? null
    if (reference === null) {
        const listed = LABELS.map((label, index) => `${label}=${values[index] ?? 'unreadable'}`).join(', ')
        lines.push(`::error::version: no majority among the version files: ${listed}`)
    } else {
        values.forEach((value, index) => {
            if (value !== reference) lines.push(`::error::version: ${LABELS[index]} is ${value ?? 'unreadable'}, the other files say ${reference}`)
        })
    }

    if (versionJson.suffix !== null && appSubVer !== null && versionJson.suffix !== appSubVer) {
        lines.push('::error::version: version.json suffix differs from appSubVer')
    }
    if (appSubVer === null) lines.push('::error::version: appSubVer in database.svelte.ts is unreadable')

    // The contract is validated once: a contract fault is one line and must not be repeated as a version fault.
    const contractLine = contractUnreadable(contractText)
    let code = null
    if (contractLine !== null) {
        lines.push(contractLine)
    } else {
        if (confText !== null) {
            try {
                code = releaseVersion(confText, contractText).code
            } catch (error) {
                if (!(error instanceof Refusal)) throw error
                lines.push(error.line)
            }
        }
        const appVer = parsable(appVerValue(appText))
        if (appVer !== null) {
            try {
                releaseVersion(JSON.stringify({ version: appVer }), contractText)
            } catch (error) {
                if (!(error instanceof Refusal)) throw error
                lines.push(APP_VER_NOT_PLAIN)
            }
        }
    }

    if (lines.length === 0) return { lines: [`version agreement: ${reference}, versionCode ${code}, upstream base ${appSubVer}`], code: 0 }
    return { lines, code: 1 }
}

/** Returns the exit code. Output lines go through `log`. */
export function main(argv, log = console.log) {
    try {
        if (argv.length > 1) {
            log(USAGE)
            return 2
        }
        const root = argv.length === 1 ? path.resolve(argv[0]) : path.resolve(here, '..')
        let isDirectory = false
        try {
            isDirectory = statSync(root).isDirectory()
        } catch {
            isDirectory = false
        }
        if (!isDirectory) {
            log(USAGE)
            return 2
        }
        const result = checkVersions(root)
        for (const line of result.lines) log(line)
        return result.code
    } catch {
        log(UNEXPECTED)
        return 1
    }
}

/** Both sides go through realpath, so a run through a directory link or a short name still counts as direct. */
function isDirectRun() {
    if (!process.argv[1]) return false
    try {
        const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)
        return same(realpathSync.native(path.resolve(process.argv[1])), realpathSync.native(fileURLToPath(import.meta.url)))
    } catch {
        return false
    }
}

if (isDirectRun()) {
    process.exitCode = main(process.argv.slice(2))
}

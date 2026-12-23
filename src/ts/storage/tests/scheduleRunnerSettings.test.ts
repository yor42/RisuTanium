// @vitest-environment node
/**
 * The supervisor's settings and its start-up guards: which settings are refused and why (T4a-2, T4a-4), the browser's
 * argument list and the SPKI pin of the server's own certificate (T4a-5), and the one-supervisor-per-profile rule
 * (T4a-6). Each row is a new rule proven by a mutant of the supervisor; there is no base to run them against.
 */
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'

interface RunnerSettings {
    url: string
    navUrl: string
    https: boolean
    browser: string
    profile: string
    save: string
    tz?: string
    spki?: string
    platform: string
}

interface ParseDeps {
    cwd: string
    platform: string
    exists(target: string): boolean
    stat(target: string): { mode: number, isDirectory(): boolean } | null
    geteuid: (() => number) | null
    readFile(target: string, encoding: string): string
    realpath(target: string): string
}

type Parsed = { ok: true, settings: RunnerSettings } | { ok: false, reason: string, message: string }

interface RunnerModule {
    parseSettings(env: Record<string, string>, deps: ParseDeps): Parsed
    profileRefusal(statMode: number, platform: string): string | null
    profileInSave(profile: string, save: string, deps: { realpath(target: string): string, platform: string }): boolean
    chromiumArgs(settings: RunnerSettings): string[]
    spkiHash(pem: string): string
    ensureProfileDir(profile: string, platform: string, fsImpl: { mkdirSync: typeof mkdirSync, statSync: typeof statSync }): string | null
    acquirePidFile(pidPath: string, deps?: { pid?: number }): { ok: true, release(): void } | { ok: false, reason: string }
    realDeps(): ParseDeps
}

const requireCjs = createRequire(import.meta.url)
const runner = requireCjs('../../../../server/node/scheduleRunner.cjs') as RunnerModule

// Produced by `server/node/ssl/Generate Certificate.sh` (the server's own leaf certificate), and the expected pin by the
// independent pipeline: openssl x509 -in server.crt -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64
const SERVER_CERT = `-----BEGIN CERTIFICATE-----
MIIENDCCAxygAwIBAgIUHOWD39EXnjlkxGiQQTrhDwm9ELAwDQYJKoZIhvcNAQEL
BQAwgZsxCzAJBgNVBAYTAktSMRAwDgYDVQQIDAdLaXZvdG9zMSIwIAYDVQQHDBlN
aWxsZW5uaXVtIFNjaWVuY2UgU2Nob29sMSQwIgYDVQQKDBtHYW1lIERldmVsb3Bt
ZW50IERlcGFydG1lbnQxHjAcBgNVBAsMFUNlcnRpZmljYXRlIEF1dGhvcml0eTEQ
MA4GA1UEAwwHQXJpcyBDQTAeFw0yNjEyMjMwMTE1MjNaFw0zNjEyMjAwMTE1MjNa
MIGTMQswCQYDVQQGEwJLUjEQMA4GA1UECAwHS2l2b3RvczEiMCAGA1UEBwwZTWls
bGVubml1bSBTY2llbmNlIFNjaG9vbDEkMCIGA1UECgwbR2FtZSBEZXZlbG9wbWVu
dCBEZXBhcnRtZW50MRQwEgYDVQQLDAtUZW5kb3UgQXJpczESMBAGA1UEAwwJbG9j
YWxob3N0MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA4O0vnrIWcSdR
sCs+HxiuRKgngQVaKQBEDJb/RdMQ8Hg8B5+wOV/s+lEHuRp7gwot5IFEi5uWZ0ac
ze6B06I7KhGjyzvawdVCB2LBUZMsG+wanmA2+E2mc7qVlMQ+26q7rVglsemGNvpw
jR67Kc80+7yLLqemMGdYB3PXU2STv1VmfBDa/DRBXzPQjp7gp09WIEqnhVM5DmA+
EFRjYS2PaRRSSCHRO2lryJdz7FxqSiAPCE/A6lSHqGTNSP9+HH90wSnsYw5OcmyD
M+FfyX2WiPJmNKkBRKjR00oM3p28dPh/wF0zfEBButIgVE6DFLtIwqzk4WjiOhvv
Jk55tZo59wIDAQABo3YwdDAaBgNVHREEEzARgglsb2NhbGhvc3SHBH8AAAEwCQYD
VR0TBAIwADALBgNVHQ8EBAMCBaAwHQYDVR0OBBYEFDEfqF8tX/qarCqXXMyj3CH5
t2CZMB8GA1UdIwQYMBaAFG5Zl5YxE/LJT/pLDEqohdTvH9mEMA0GCSqGSIb3DQEB
CwUAA4IBAQA4GD6BAtB21wlwPNn/ethpph+Nd19fTdaDW3Iyqh8czen/I9oxTGHL
gl2YpR7PFWTchnMT51cz6CrIjz8ZhENA28b/TeGtKm6ENaIrR0S7E3hlh7eR0OYq
TNrKkrfJ2Z1PPZD8UA8POu8mNJssfUcgtuhilSoowFjM494o0r/ID51+O3EQ5H4L
HWAxC7SbSjTh/MD+D8WvXlgI+HT557LcCXbu4FHUmnrFOfYDVSMSUCrsWlfXWhxx
k89mnSPfGx8Y8/aP/cuKnD0Guqfrph3Co6AnpY359P4aBk02C+czi90YC9t5tilO
uMyVaPvbDkQ/rqWyvArb7xHH2w2KfWZM
-----END CERTIFICATE-----
`
const SERVER_CERT_PIN = 'D+mku71Qa+ovulBAdiAVDh7f2Xu2juo5cs14iv9ivmI='

const CWD = '/srv/app'
const SERVER_CERT_PATH = '/srv/app/server/node/ssl/certificate/server.crt'
const SERVER_KEY_PATH = '/srv/app/server/node/ssl/certificate/server.key'

function depsFor(options: { present?: string[], platform?: string, euid?: number | null, cwd?: string, realpath?: (target: string) => string, cert?: string } = {}): ParseDeps {
    const present = new Set(options.present ?? ['/usr/bin/chromium'])
    return {
        cwd: options.cwd ?? CWD,
        platform: options.platform ?? 'linux',
        exists: (target) => present.has(target),
        stat: () => null,
        geteuid: options.euid === null ? null : () => options.euid ?? 1000,
        readFile: () => options.cert ?? SERVER_CERT,
        realpath: options.realpath ?? ((target) => target),
    }
}

const base = { RISU_RUNNER_BROWSER: '/usr/bin/chromium' }

function parse(env: Record<string, string>, deps = depsFor()): Parsed {
    return runner.parseSettings({ ...base, ...env }, deps)
}

function refused(result: Parsed): string {
    return 'reason' in result ? result.reason : 'accepted'
}

const temporary: string[] = []

afterEach(() => {
    for (const folder of temporary.splice(0)) {
        rmSync(folder, { recursive: true, force: true })
    }
})

function scratch(): string {
    const folder = mkdtempSync(join(tmpdir(), 'runner-settings-'))
    temporary.push(folder)
    return folder
}

describe('T4a-2 the profile folder is private', () => {
    test('(a) a folder others can read or enter is refused on POSIX; 0700 passes; Windows is not checked', () => {
        expect(runner.profileRefusal(0o40755, 'linux')).toBe('profile-mode')
        expect(runner.profileRefusal(0o40750, 'linux')).toBe('profile-mode')
        expect(runner.profileRefusal(0o40705, 'darwin')).toBe('profile-mode')
        expect(runner.profileRefusal(0o40700, 'linux')).toBeNull()
        expect(runner.profileRefusal(0o40755, 'win32')).toBeNull()
    })

    // POSIX modes have no Windows equivalent; the CI run on Linux covers this row.
    describe.skipIf(process.platform === 'win32')('on a POSIX file system', () => {
        test('(b) a new folder is created 0700, and an existing 0755 folder is refused', () => {
            const root = scratch()
            const profile = join(root, 'profile')
            expect(runner.ensureProfileDir(profile, process.platform, { mkdirSync, statSync })).toBeNull()
            expect(statSync(profile).mode & 0o777).toBe(0o700)
            const open = join(root, 'open')
            mkdirSync(open)
            chmodSync(open, 0o755)
            const deps = { ...runner.realDeps(), geteuid: () => 1000 }
            const result = runner.parseSettings({ RISU_RUNNER_BROWSER: process.execPath, RISU_RUNNER_PROFILE: open, RISU_RUNNER_SAVE: join(root, 'save') }, deps)
            expect(refused(result)).toBe('profile-mode')
            expect(refused(runner.parseSettings({ RISU_RUNNER_BROWSER: process.execPath, RISU_RUNNER_PROFILE: profile, RISU_RUNNER_SAVE: join(root, 'save') }, deps))).toBe('accepted')
        })
    })
})

describe('T4a-4 refusals and acceptances', () => {
    test('http is accepted only for this computer, and any https is accepted', () => {
        expect(refused(parse({ RISU_RUNNER_URL: 'http://192.168.1.2:6001' }))).toBe('url-not-secure')
        expect(refused(parse({ RISU_RUNNER_URL: 'http://example.com' }))).toBe('url-not-secure')
        expect(refused(parse({ RISU_RUNNER_URL: 'http://127.0.0.1:6001' }))).toBe('accepted')
        expect(refused(parse({ RISU_RUNNER_URL: 'http://[::1]:6001' }))).toBe('accepted')
        expect(refused(parse({ RISU_RUNNER_URL: 'http://localhost:6001' }))).toBe('accepted')
        expect(refused(parse({ RISU_RUNNER_URL: 'https://host.example:6001' }))).toBe('accepted')
        expect(refused(parse({ RISU_RUNNER_URL: 'ftp://127.0.0.1' }))).toBe('url-invalid')
        expect(refused(parse({ RISU_RUNNER_URL: 'not a url' }))).toBe('url-invalid')
    })

    test('an explicit bad time zone is refused; an inherited TZ the browser may not know is passed through', () => {
        expect(refused(parse({ RISU_RUNNER_TZ: 'Mars/Base' }))).toBe('tz-invalid')
        const good = parse({ RISU_RUNNER_TZ: 'Europe/Berlin' })
        expect(good.ok && good.settings.tz).toBe('Europe/Berlin')
        const inherited = parse({ TZ: ':/etc/localtime' })
        expect(inherited.ok && inherited.settings.tz).toBeUndefined()
    })

    test('a missing browser is refused, an explicit one must exist, and the per-platform list is searched', () => {
        expect(refused(runner.parseSettings({}, depsFor({ present: [] })))).toBe('browser-missing')
        expect(refused(runner.parseSettings({ RISU_RUNNER_BROWSER: '/nope/chrome' }, depsFor()))).toBe('browser-missing')
        const found = runner.parseSettings({}, depsFor({ present: ['/usr/bin/google-chrome'] }))
        expect(found.ok && found.settings.browser).toBe('/usr/bin/google-chrome')
        const windows = runner.parseSettings({ ProgramFiles: 'C:\\Program Files' }, depsFor({
            platform: 'win32',
            cwd: 'C:\\srv\\app',
            present: ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'],
        }))
        expect(windows.ok && windows.settings.browser).toBe('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
    })

    test('root without a user is refused on POSIX only', () => {
        expect(refused(parse({}, depsFor({ euid: 0 })))).toBe('root-without-user')
        expect(refused(parse({}, depsFor({ euid: 1000 })))).toBe('accepted')
        expect(refused(parse({}, depsFor({ euid: null })))).toBe('accepted')
        expect(refused(parse({}, depsFor({ euid: 0, platform: 'win32', cwd: 'C:\\srv\\app', present: ['/usr/bin/chromium'] })))).not.toBe('root-without-user')
    })

    test('a profile that is the save folder or inside it is refused', () => {
        expect(refused(parse({ RISU_RUNNER_PROFILE: '/srv/app/save/runner' }))).toBe('profile-in-save')
        expect(refused(parse({ RISU_RUNNER_PROFILE: '/srv/app/save' }))).toBe('profile-in-save')
        expect(refused(parse({ RISU_RUNNER_PROFILE: '/srv/app/runner-profile', RISU_RUNNER_SAVE: '/srv/data' }))).toBe('accepted')
        expect(refused(parse({ RISU_RUNNER_PROFILE: '/srv/app/save2/p' }))).toBe('accepted')
    })

    test('the server\'s certificate makes https the default and the pinned certificate; a plain server gets http', () => {
        const withCert = depsFor({ present: ['/usr/bin/chromium', SERVER_CERT_PATH, SERVER_KEY_PATH] })
        const secure = parse({ PORT: '6100' }, withCert)
        expect(secure.ok && secure.settings.url).toBe('https://127.0.0.1:6100')
        expect(secure.ok && secure.settings.https).toBe(true)
        expect(secure.ok && secure.settings.spki).toBe(SERVER_CERT_PIN)
        const plain = parse({})
        expect(plain.ok && plain.settings.url).toBe('http://127.0.0.1:6001')
        expect(plain.ok && plain.settings.spki).toBeUndefined()
        const explicit = parse({ RISU_RUNNER_URL: 'http://127.0.0.1:7000' }, withCert)
        expect(explicit.ok && explicit.settings.url).toBe('http://127.0.0.1:7000')
        expect(explicit.ok && explicit.settings.spki).toBeUndefined()
        expect(refused(parse({ RISU_RUNNER_URL: 'https://127.0.0.1:6001', RISU_RUNNER_CERT: '/srv/cert.pem' }, depsFor({ cert: 'not a certificate' })))).toBe('cert-unreadable')
    })

    test('(l) the profile is compared on real paths, also when it does not exist yet', () => {
        const links: Record<string, string> = { 'C:\\link': 'C:\\srv\\save' }
        const realpath = (target: string): string => {
            if (target === 'C:\\srv\\save' || target === 'C:\\link' || target === 'C:\\srv' || target === 'C:\\') {
                return links[target] ?? target
            }
            throw Object.assign(new Error('missing'), { code: 'ENOENT' })
        }
        expect(runner.profileInSave('C:\\link\\p', 'C:\\srv\\save', { realpath, platform: 'win32' })).toBe(true)
        expect(runner.profileInSave('C:\\link\\new\\p', 'C:\\srv\\save', { realpath, platform: 'win32' })).toBe(true)
        expect(runner.profileInSave('C:\\srv\\other\\p', 'C:\\srv\\save', { realpath, platform: 'win32' })).toBe(false)
    })

    test('(m) case is folded on win32 and darwin only, and the compare is by whole segment', () => {
        const same = (target: string) => target
        expect(runner.profileInSave('C:\\SRV\\SAVE\\p', 'C:\\srv\\save', { realpath: same, platform: 'win32' })).toBe(true)
        expect(runner.profileInSave('/SRV/SAVE/p', '/srv/save', { realpath: same, platform: 'darwin' })).toBe(true)
        expect(runner.profileInSave('/srv/SAVE/p', '/srv/save', { realpath: same, platform: 'linux' })).toBe(false)
        expect(runner.profileInSave('/srv/save2/p', '/srv/save', { realpath: same, platform: 'linux' })).toBe(false)
        expect(runner.profileInSave('/srv/save/p', '/srv/save', { realpath: same, platform: 'linux' })).toBe(true)
        expect(runner.profileInSave('/srv/save', '/srv/save', { realpath: same, platform: 'linux' })).toBe(true)
    })
})

describe('T4a-5 the browser pins the server\'s own key', () => {
    test('the pin is the SHA-256 of the DER SPKI of a certificate from Generate Certificate.sh', () => {
        expect(runner.spkiHash(SERVER_CERT)).toBe(SERVER_CERT_PIN)
    })

    test('the https argument list carries the pin flag exactly, and never a blanket certificate bypass', () => {
        const parsed = parse({ RISU_RUNNER_URL: 'https://127.0.0.1:6001', RISU_RUNNER_CERT: '/srv/cert.pem' })
        if ('reason' in parsed) {
            throw new Error(parsed.reason)
        }
        const args = runner.chromiumArgs(parsed.settings)
        expect(args).toContain(`--ignore-certificate-errors-spki-list=${SERVER_CERT_PIN}`)
        expect(args).not.toContain('--ignore-certificate-errors')
        expect(args.filter((arg) => arg.startsWith('--ignore-certificate-errors'))).toHaveLength(1)
        expect(args[args.length - 1]).toBe('about:blank')
        expect(args).toContain(`--user-data-dir=${parsed.settings.profile}`)
        expect(args).toContain('--headless=new')
        expect(args).toContain('--remote-debugging-pipe')
        expect(args).not.toContain('--no-sandbox')
        expect(args.some((arg) => arg.startsWith('--remote-debugging-port'))).toBe(false)
        const plain = parse({})
        if ('reason' in plain) {
            throw new Error(plain.reason)
        }
        expect(runner.chromiumArgs(plain.settings).some((arg) => arg.startsWith('--ignore-certificate-errors'))).toBe(false)
    })
})

describe('T4a-6 one supervisor per profile', () => {
    test('a live holder refuses a second supervisor, and the refused one leaves the file alone', () => {
        const folder = scratch()
        const pidPath = join(folder, '.supervisor.pid')
        const first = runner.acquirePidFile(pidPath, { pid: process.pid })
        expect(first.ok).toBe(true)
        const second = runner.acquirePidFile(pidPath, { pid: process.pid + 100_000 })
        expect(second).toMatchObject({ ok: false, reason: 'already-running' })
        expect(readFileSync(pidPath, 'utf8')).toBe(String(process.pid))
        if (first.ok) {
            first.release()
        }
        expect(existsSync(pidPath)).toBe(false)
    })

    test('a stale pid file, left by a process that has exited, is replaced', () => {
        const folder = scratch()
        const pidPath = join(folder, '.supervisor.pid')
        const finished = spawnSync(process.execPath, ['-e', ''], { encoding: 'utf8' })
        expect(finished.status).toBe(0)
        writeFileSync(pidPath, String(finished.pid))
        const taken = runner.acquirePidFile(pidPath, { pid: process.pid })
        expect(taken.ok).toBe(true)
        expect(readFileSync(pidPath, 'utf8')).toBe(String(process.pid))
    })
})

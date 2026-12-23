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
    dropUser: { uid: number, gid: number } | null
}

interface ParseDeps {
    cwd: string
    platform: string
    exists(target: string): boolean
    stat(target: string): { mode: number, isDirectory(): boolean } | null
    geteuid: (() => number) | null
    readFile(target: string, encoding: string): string
    realpath(target: string): string
    procStatus?(): string
}

interface SpawnOptionsOut {
    stdio: string[]
    env: Record<string, string | undefined>
    detached: boolean
    windowsHide: boolean
    uid?: number
    gid?: number
}

interface ProfileFs {
    mkdirSync(target: string, options: object): unknown
    statSync(target: string): { mode: number, uid?: number, gid?: number }
    chownSync?(target: string, uid: number, gid: number): void
}

interface PidDeps {
    fsImpl?: {
        writeFileSync(target: string, data: string, options: { flag: string, mode: number }): void
        readFileSync(target: string, encoding: string): string
        unlinkSync(target: string): void
    }
    pid?: number
    isAlive?(target: number): boolean
    readStat?: ((target: number) => string) | null
}

type Parsed = { ok: true, settings: RunnerSettings } | { ok: false, reason: string, message: string }

interface RunnerModule {
    parseSettings(env: Record<string, string>, deps: ParseDeps): Parsed
    profileRefusal(statMode: number, platform: string): string | null
    profileInSave(profile: string, save: string, deps: { realpath(target: string): string, platform: string }): boolean
    chromiumArgs(settings: RunnerSettings): string[]
    spkiHash(pem: string): string
    ensureProfileDir(profile: string, platform: string, fsImpl: ProfileFs, dropUser?: { uid: number, gid: number } | null): string | null
    acquirePidFile(pidPath: string, deps?: PidDeps): { ok: true, release(): void } | { ok: false, reason: string }
    realDeps(): ParseDeps
    spawnOptions(settings: RunnerSettings, env: Record<string, string | undefined>): SpawnOptionsOut
    missingCaps(text: string): string[]
    sandboxVerdict(text: string | null): boolean
    sandboxPageComplete(text: string | null): boolean
    startTimeFromStat(text: string): string | null
    parsePidFile(text: string): { pid: number, start: string | null }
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

function depsFor(options: { present?: string[], platform?: string, euid?: number | null, cwd?: string, realpath?: (target: string) => string, cert?: string, procStatus?: () => string } = {}): ParseDeps {
    const present = new Set(options.present ?? ['/usr/bin/chromium'])
    return {
        cwd: options.cwd ?? CWD,
        platform: options.platform ?? 'linux',
        exists: (target) => present.has(target),
        stat: () => null,
        geteuid: options.euid === null ? null : () => options.euid ?? 1000,
        readFile: () => options.cert ?? SERVER_CERT,
        realpath: options.realpath ?? ((target) => target),
        procStatus: options.procStatus,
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

// The file holds the pid, and on a host that exposes /proc the start time of this process after it.
function expectOwnPidContent(content: string): void {
    expect(runner.parsePidFile(content).pid).toBe(process.pid)
    if (process.platform === 'linux') {
        const start = runner.startTimeFromStat(readFileSync('/proc/' + process.pid + '/stat', 'latin1'))
        expect(content).toBe(process.pid + ' ' + start)
    } else {
        expect(content).toBe(String(process.pid))
    }
}

describe('T4a-6 one supervisor per profile', () => {
    test('a live holder refuses a second supervisor, and the refused one leaves the file alone', () => {
        const folder = scratch()
        const pidPath = join(folder, '.supervisor.pid')
        const first = runner.acquirePidFile(pidPath, { pid: process.pid })
        expect(first.ok).toBe(true)
        const second = runner.acquirePidFile(pidPath, { pid: process.pid + 100_000 })
        expect(second).toMatchObject({ ok: false, reason: 'already-running' })
        expectOwnPidContent(readFileSync(pidPath, 'utf8'))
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
        expectOwnPidContent(readFileSync(pidPath, 'utf8'))
    })
})

describe('TD-2 the browser can be dropped to another user', () => {
    const ids = { RISU_RUNNER_CHROMIUM_UID: '10001', RISU_RUNNER_CHROMIUM_GID: '10001' }

    test('root with both ids gives dropUser, and a start without ids has none', () => {
        const dropped = parse(ids, depsFor({ euid: 0 }))
        expect(dropped.ok && dropped.settings.dropUser).toEqual({ uid: 10001, gid: 10001 })
        const edge = parse({ RISU_RUNNER_CHROMIUM_UID: '2147483647', RISU_RUNNER_CHROMIUM_GID: '1' }, depsFor({ euid: 0 }))
        expect(edge.ok && edge.settings.dropUser).toEqual({ uid: 2147483647, gid: 1 })
        const plain = parse({}, depsFor({ euid: 1000 }))
        expect(plain.ok && plain.settings.dropUser).toBeNull()
    })

    test('one id missing, 0, a negative, trailing text, out of range or fractional is refused, and root without ids keeps its own reason', () => {
        const root = depsFor({ euid: 0 })
        const bad: Array<Record<string, string>> = [
            { RISU_RUNNER_CHROMIUM_UID: '10001' },
            { RISU_RUNNER_CHROMIUM_GID: '10001' },
            { RISU_RUNNER_CHROMIUM_UID: '0', RISU_RUNNER_CHROMIUM_GID: '10001' },
            { RISU_RUNNER_CHROMIUM_UID: '10001', RISU_RUNNER_CHROMIUM_GID: '0' },
            { RISU_RUNNER_CHROMIUM_UID: '-1', RISU_RUNNER_CHROMIUM_GID: '10001' },
            { RISU_RUNNER_CHROMIUM_UID: '10001x', RISU_RUNNER_CHROMIUM_GID: '10001' },
            { RISU_RUNNER_CHROMIUM_UID: '10001', RISU_RUNNER_CHROMIUM_GID: '2147483648' },
            { RISU_RUNNER_CHROMIUM_UID: '1.5', RISU_RUNNER_CHROMIUM_GID: '10001' },
            { RISU_RUNNER_CHROMIUM_UID: ' 10001', RISU_RUNNER_CHROMIUM_GID: '10001' },
        ]
        for (const env of bad) {
            expect(refused(parse(env, root)), JSON.stringify(env)).toBe('drop-user-invalid')
        }
        // Not root, and not a POSIX platform, are refused as well: the ids can only be used by a root supervisor.
        expect(refused(parse(ids, depsFor({ euid: 1000 })))).toBe('drop-user-invalid')
        expect(refused(parse(ids, depsFor({ euid: 0, platform: 'win32', cwd: 'C:\\srv\\app' })))).toBe('drop-user-invalid')
        expect(refused(parse({}, root))).toBe('root-without-user')
    })
})

describe('TD-2b the dropped browser gets the user and an allowlisted environment', () => {
    const okSettings = (() => {
        const parsed = parse({ RISU_RUNNER_TZ: 'Europe/Berlin' })
        if ('reason' in parsed) {
            throw new Error(parsed.reason)
        }
        return { ...parsed.settings, profile: '/srv/app/runner-profile' }
    })()
    const env = {
        PATH: '/usr/bin',
        LANG: 'C.UTF-8',
        LC_ALL: 'C.UTF-8',
        LANGUAGE: 'en',
        TZ: 'UTC',
        HOME: '/root',
        XDG_CONFIG_HOME: '/root/.config',
        RISU_SYNTHETIC_SECRET: 'synthetic-value',
    }

    test('uid and gid are set, only the allowlist is passed and HOME and the XDG folders lie in the profile', () => {
        const options = runner.spawnOptions({ ...okSettings, dropUser: { uid: 10001, gid: 10001 } }, env)
        expect(options.uid).toBe(10001)
        expect(options.gid).toBe(10001)
        expect(Object.keys(options.env).sort()).toEqual(['HOME', 'LANG', 'LANGUAGE', 'LC_ALL', 'PATH', 'TZ', 'XDG_CACHE_HOME', 'XDG_CONFIG_HOME'])
        expect(options.env.RISU_SYNTHETIC_SECRET).toBeUndefined()
        expect(options.env.HOME).toBe('/srv/app/runner-profile')
        expect(options.env.XDG_CONFIG_HOME).toBe('/srv/app/runner-profile/.config')
        expect(options.env.XDG_CACHE_HOME).toBe('/srv/app/runner-profile/.cache')
        expect(options.env.TZ).toBe('Europe/Berlin')
        expect(options.env.PATH).toBe('/usr/bin')
        expect(options.stdio).toEqual(['ignore', 'ignore', 'ignore', 'pipe', 'pipe'])
        const inherited = runner.spawnOptions({ ...okSettings, tz: undefined, dropUser: { uid: 10001, gid: 10002 } }, env)
        expect(inherited.env.TZ).toBe('UTC')
        expect(inherited.gid).toBe(10002)
    })

    test('without a drop user the environment passes through and no uid or gid is set', () => {
        const options = runner.spawnOptions({ ...okSettings, dropUser: null }, env)
        expect(options.env.RISU_SYNTHETIC_SECRET).toBe('synthetic-value')
        expect(options.env.HOME).toBe('/root')
        expect('uid' in options).toBe(false)
        expect('gid' in options).toBe(false)
    })
})

describe('TD-2c the profile folder is handed to the dropped user', () => {
    function profileFs(owner: { uid: number, gid: number }, failChown = false) {
        const calls: string[] = []
        return {
            calls,
            fsImpl: {
                mkdirSync: (target: string) => { calls.push('mkdir ' + target) },
                statSync: () => ({ mode: 0o40700, uid: owner.uid, gid: owner.gid }),
                chownSync: (target: string, uid: number, gid: number) => {
                    calls.push('chown ' + target + ' ' + uid + ':' + gid)
                    if (failChown) {
                        throw Object.assign(new Error('denied'), { code: 'EPERM' })
                    }
                },
            },
        }
    }
    const drop = { uid: 10001, gid: 10001 }

    test('chown runs when only the uid differs, or only the gid, and not when both match', () => {
        const uidOnly = profileFs({ uid: 0, gid: 10001 })
        expect(runner.ensureProfileDir('/p', 'linux', uidOnly.fsImpl, drop)).toBeNull()
        expect(uidOnly.calls).toEqual(['mkdir /p', 'chown /p 10001:10001'])
        const gidOnly = profileFs({ uid: 10001, gid: 0 })
        expect(runner.ensureProfileDir('/p', 'linux', gidOnly.fsImpl, drop)).toBeNull()
        expect(gidOnly.calls).toEqual(['mkdir /p', 'chown /p 10001:10001'])
        const equal = profileFs({ uid: 10001, gid: 10001 })
        expect(runner.ensureProfileDir('/p', 'linux', equal.fsImpl, drop)).toBeNull()
        expect(equal.calls).toEqual(['mkdir /p'])
        const none = profileFs({ uid: 0, gid: 0 })
        expect(runner.ensureProfileDir('/p', 'linux', none.fsImpl)).toBeNull()
        expect(none.calls).toEqual(['mkdir /p'])
    })

    test('a failed chown is profile-unusable', () => {
        const failing = profileFs({ uid: 0, gid: 0 }, true)
        expect(runner.ensureProfileDir('/p', 'linux', failing.fsImpl, drop)).toBe('profile-unusable')
    })
})

// Reconstructed /proc/self/status head and tail around real CapEff values, as the Docker engine's own flags give them
// (docker run --rm <flags> <image> cat /proc/self/status): the default capability set, a hardened set that keeps CHOWN, SETUID and SETGID only, and the default
// set with CHOWN dropped. Only the capability lines differ between the three.
const STATUS_HEAD = [
    'Name:\tcat',
    'State:\tR (running)',
    'Tgid:\t1',
    'Pid:\t1',
    'Uid:\t0\t0\t0\t0',
    'Gid:\t0\t0\t0\t0',
    'Threads:\t1',
    'SigCgt:\t0000000000000000',
].join('\n')
const STATUS_TAIL = ['NoNewPrivs:\t0', 'Seccomp:\t2', 'Seccomp_filters:\t2', 'Cpus_allowed:\tffffffff'].join('\n')

function statusWith(caps: string): string {
    return [STATUS_HEAD, 'CapInh:\t0000000000000000', 'CapPrm:\t' + caps, 'CapEff:\t' + caps, 'CapBnd:\t' + caps, 'CapAmb:\t0000000000000000', STATUS_TAIL, ''].join('\n')
}

const STATUS_DEFAULT = statusWith('00000000a80425fb')
const STATUS_HARD = statusWith('00000000000000c1')
const STATUS_NO_CHOWN = statusWith('00000000a80425fa')

describe('TD-2d the capabilities the drop needs', () => {
    test('missingCaps names the absent bits of a real CapEff line', () => {
        expect(runner.missingCaps(STATUS_DEFAULT)).toEqual([])
        expect(runner.missingCaps(STATUS_HARD)).toEqual(['DAC_OVERRIDE', 'KILL'])
        expect(runner.missingCaps(STATUS_NO_CHOWN)).toEqual(['CHOWN'])
        expect(runner.missingCaps('')).toEqual(['CHOWN', 'DAC_OVERRIDE', 'KILL', 'SETGID', 'SETUID'])
    })

    test('a drop start with missing capabilities is caps-missing and names them; the default set and other platforms pass', () => {
        const ids = { RISU_RUNNER_CHROMIUM_UID: '10001', RISU_RUNNER_CHROMIUM_GID: '10001' }
        const hard = parse(ids, depsFor({ euid: 0, procStatus: () => STATUS_HARD }))
        expect(refused(hard)).toBe('caps-missing')
        expect('message' in hard && hard.message).toContain('DAC_OVERRIDE')
        expect('message' in hard && hard.message).toContain('KILL')
        expect('message' in hard && hard.message).not.toContain('CHOWN')
        expect(refused(parse(ids, depsFor({ euid: 0, procStatus: () => STATUS_NO_CHOWN })))).toBe('caps-missing')
        expect(refused(parse(ids, depsFor({ euid: 0, procStatus: () => STATUS_DEFAULT })))).toBe('accepted')
        expect(refused(parse(ids, depsFor({ euid: 0, procStatus: () => { throw new Error('unreadable') } })))).toBe('caps-missing')
        expect(refused(parse(ids, depsFor({ euid: 0, platform: 'darwin', procStatus: () => STATUS_HARD })))).toBe('accepted')
    })
})

// The spike's chrome://sandbox text (the "sandbox" field of its amd64 profile result), under Docker's default profile plus
// the clone, unshare and chroot rule.
const SANDBOX_POSITIVE = 'Sandbox Status\nLayer 1 Sandbox\tNamespace\nPID namespaces\tYes\nNetwork namespaces\tYes\nSeccomp-BPF sandbox\tYes\nSeccomp-BPF sandbox supports TSYNC\tYes\nPtrace Protection with Yama LSM (Broker)\tYes\nPtrace Protection with Yama LSM (Non-broker)\tNo\n\nYou are adequately sandboxed.'

describe('TD-3 the sandbox verdict', () => {
    const without = (line: string) => SANDBOX_POSITIVE.split('\n').filter((entry) => entry !== line).join('\n')

    test('true on the spike text and false on every missing or negative line', () => {
        expect(runner.sandboxVerdict(SANDBOX_POSITIVE)).toBe(true)
        expect(runner.sandboxVerdict(SANDBOX_POSITIVE.replace('Layer 1 Sandbox\tNamespace', 'Layer 1 Sandbox\tNone'))).toBe(false)
        expect(runner.sandboxVerdict(SANDBOX_POSITIVE.replace('Seccomp-BPF sandbox\tYes', 'Seccomp-BPF sandbox\tNo'))).toBe(false)
        expect(runner.sandboxVerdict(without('You are adequately sandboxed.'))).toBe(false)
        expect(runner.sandboxVerdict(SANDBOX_POSITIVE.replace('You are adequately sandboxed.', 'you are adequately sandboxed.'))).toBe(false)
        expect(runner.sandboxVerdict(SANDBOX_POSITIVE.replace('You are adequately sandboxed.', 'You are NOT adequately sandboxed.'))).toBe(false)
        expect(runner.sandboxVerdict(without('Layer 1 Sandbox\tNamespace'))).toBe(false)
        expect(runner.sandboxVerdict(without('Seccomp-BPF sandbox\tYes'))).toBe(false)
        expect(runner.sandboxVerdict('')).toBe(false)
        expect(runner.sandboxVerdict(null)).toBe(false)
    })

    test('the page counts as complete only with its closing verdict line, either way', () => {
        expect(runner.sandboxPageComplete(SANDBOX_POSITIVE)).toBe(true)
        expect(runner.sandboxPageComplete(SANDBOX_POSITIVE.replace('You are adequately sandboxed.', 'You are NOT adequately sandboxed.'))).toBe(true)
        expect(runner.sandboxPageComplete('Sandbox Status')).toBe(false)
        expect(runner.sandboxPageComplete(without('You are adequately sandboxed.'))).toBe(false)
        expect(runner.sandboxPageComplete('')).toBe(false)
        expect(runner.sandboxPageComplete(null)).toBe(false)
    })
})

describe('TD-13 the pid file names its holder by pid and start time', () => {
    const PID_PATH = '/p/.supervisor.pid'
    const OWN = 15

    // One real /proc/<pid>/stat line (captured with docker run --rm <image> cat /proc/self/stat); only the pid, the comm
    // and field 22 change. The comm holds a space and a closing parenthesis, so only a parse after the last ")" finds field 22.
    function statText(pid: number, start: number): string {
        return pid + ' (node ) x) R 0 1 1 0 -1 4194560 1062 0 0 0 1 0 0 0 20 0 1 0 ' + start + ' 2699264 278 18446744073709551615 97257128878080 97257128897961 140730974638512 0 0 0 0 0 0 0 0 0 17 8 0 0 0 0 0 97257128913968 97257128915584 97257198665728 140730974646090 140730974646110 140730974646110 140730974646251 0\n'
    }

    function setup(initial: string | undefined) {
        const files = new Map<string, string>()
        if (initial !== undefined) {
            files.set(PID_PATH, initial)
        }
        const writes: Array<{ data: string, flag: string, mode: number }> = []
        const fsImpl = {
            writeFileSync(target: string, data: string, options: { flag: string, mode: number }) {
                writes.push({ data, flag: options.flag, mode: options.mode })
                if (options.flag === 'wx' && files.has(target)) {
                    throw Object.assign(new Error('exists'), { code: 'EEXIST' })
                }
                files.set(target, data)
            },
            readFileSync(target: string) {
                const value = files.get(target)
                if (value === undefined) {
                    throw Object.assign(new Error('missing'), { code: 'ENOENT' })
                }
                return value
            },
            unlinkSync(target: string) {
                if (!files.delete(target)) {
                    throw Object.assign(new Error('missing'), { code: 'ENOENT' })
                }
            },
        }
        return { files, writes, fsImpl }
    }

    function stats(starts: Record<number, number | string>): (target: number) => string {
        return (target) => {
            const start = starts[target]
            if (start === undefined) {
                throw Object.assign(new Error('gone'), { code: 'ENOENT' })
            }
            return typeof start === 'string' ? start : statText(target, start)
        }
    }

    function acquire(initial: string | undefined, readStat: ((target: number) => string) | null, isAlive: (target: number) => boolean = () => true) {
        const world = setup(initial)
        const result = runner.acquirePidFile(PID_PATH, { fsImpl: world.fsImpl, pid: OWN, isAlive, readStat })
        return { ...world, result }
    }

    test('(a) a stale pid that names a thread of the new supervisor is replaced', () => {
        const run = acquire('21 4000', stats({ [OWN]: 9000, 21: 9100 }))
        expect(run.result.ok).toBe(true)
        expect(run.files.get(PID_PATH)).toBe('15 9000')
    })

    test('(b) the same pid and start is a live holder, and the file is left alone', () => {
        const run = acquire('30 4000', stats({ [OWN]: 9000, 30: 4000 }))
        expect(run.result).toMatchObject({ ok: false, reason: 'already-running' })
        expect(run.files.get(PID_PATH)).toBe('30 4000')
        expect(run.writes).toHaveLength(1)
    })

    test('(c) a pid reused by another process is replaced', () => {
        const run = acquire('7 4000', stats({ [OWN]: 9000, 7: 8000 }))
        expect(run.result.ok).toBe(true)
        expect(run.files.get(PID_PATH)).toBe('15 9000')
    })

    test('(d) an old one-line file keeps the liveness decision', () => {
        const run = acquire('30', stats({ [OWN]: 9000, 30: 8000 }))
        expect(run.result).toMatchObject({ ok: false, reason: 'already-running' })
    })

    test('(e) a holder whose stat cannot be read stays a live holder', () => {
        const run = acquire('30 4000', stats({ [OWN]: 9000 }))
        expect(run.result).toMatchObject({ ok: false, reason: 'already-running' })
    })

    test('(f) without a stat reader the decision is liveness, and the file is one line', () => {
        const refusedRun = acquire('30 4000', null)
        expect(refusedRun.result).toMatchObject({ ok: false, reason: 'already-running' })
        const free = acquire(undefined, null)
        expect(free.result.ok).toBe(true)
        expect(free.files.get(PID_PATH)).toBe('15')
    })

    test('(g) the own pid in the file is stale', () => {
        const run = acquire('15 4000', stats({ [OWN]: 9000 }))
        expect(run.result.ok).toBe(true)
    })

    test('(h) a planted 0 or a negative pid is stale even when the check says alive', () => {
        for (const planted of ['0', '0 4000', '-1', '-1 4000']) {
            const run = acquire(planted, stats({ [OWN]: 9000 }))
            expect(run.result.ok, planted).toBe(true)
        }
    })

    test('(i) the file is written exclusively with the own start, and release removes only that content', () => {
        const run = acquire('21 4000', stats({ [OWN]: 9000, 21: 9100 }))
        expect(run.result.ok).toBe(true)
        const last = run.writes[run.writes.length - 1]
        expect(last).toEqual({ data: '15 9000', flag: 'wx', mode: 0o600 })
        if (run.result.ok) {
            run.files.set(PID_PATH, '15 1234')
            run.result.release()
            expect(run.files.has(PID_PATH)).toBe(true)
            run.files.set(PID_PATH, '15 9000')
            run.result.release()
            expect(run.files.has(PID_PATH)).toBe(false)
        }
    })

    test('(j) a garbled start token is read as an old file', () => {
        const run = acquire('30 abc', stats({ [OWN]: 9000, 30: 8000 }))
        expect(run.result).toMatchObject({ ok: false, reason: 'already-running' })
    })

    test('(k) a holder stat that does not parse stays a live holder', () => {
        const run = acquire('30 4000', stats({ [OWN]: 9000, 30: 'garbage' }))
        expect(run.result).toMatchObject({ ok: false, reason: 'already-running' })
    })

    test('startTimeFromStat reads field 22 after the last parenthesis, and parsePidFile reads the pid and the start', () => {
        expect(runner.startTimeFromStat(statText(15, 9000))).toBe('9000')
        expect(runner.startTimeFromStat('15 (a) b) R 0')).toBeNull()
        expect(runner.startTimeFromStat('no parenthesis')).toBeNull()
        expect(runner.parsePidFile('15 9000')).toEqual({ pid: 15, start: '9000' })
        expect(runner.parsePidFile('15')).toEqual({ pid: 15, start: null })
        expect(runner.parsePidFile('15 x1')).toEqual({ pid: 15, start: null })
        expect(Number.isNaN(runner.parsePidFile('').pid)).toBe(true)
    })
})

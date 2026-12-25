/**
 * Runs the real `server/node/server.cjs` as a child process for tests of the
 * Node adapter: its own temp working directory (the server keeps its `save/`
 * directory under the working directory), its own free port, one login per
 * fixture. Import it only from a test that runs in the Vitest `node`
 * environment; it needs a real network stack and Web Crypto.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FetchLike } from 'src/ts/storage/store/nodeHttpStore'

// RISU_NODE_SERVER_SCRIPT points the fixture at another build of the server,
// for running a test against an earlier version of server.cjs.
const SERVER_SCRIPT = process.env.RISU_NODE_SERVER_SCRIPT ?? fileURLToPath(new URL('../../../../server/node/server.cjs', import.meta.url))
if (process.env.RISU_NODE_SERVER_SCRIPT !== undefined) {
    console.warn(`nodeServerFixture: running the Node server from RISU_NODE_SERVER_SCRIPT=${SERVER_SCRIPT}`)
}
const REPO_NODE_MODULES = fileURLToPath(new URL('../../../../node_modules', import.meta.url))
const READY_TIMEOUT_MS = 20_000
const EXIT_TIMEOUT_MS = 5_000
const READY_LINE = 'HTTP server is running'
// Launches of a fresh fixture that may each take a new port when another process
// takes the probed one before the server binds it.
const MAX_FIRST_LAUNCH_ATTEMPTS = 5
// A restart keeps its port, so a port another process holds is waited out: the
// relaunch is repeated on the same port, but only after an address-in-use failure.
const MAX_RESTART_RETRIES = 5
const RESTART_RETRY_DELAY_MS = 150
// Bound on the identity request after the ready line (connect, reply and body).
const IDENTITY_TIMEOUT_MS = 5_000

/** The server process ended before printing its ready line; `addressInUse` is read from its drained output. */
class ServerExitedEarly extends Error {
    constructor(message: string, readonly addressInUse: boolean) {
        super(message)
    }
}

export interface NodeServerFixture {
    baseUrl: string
    /** The server's `save/` directory; every key is one hex-named file in it. */
    saveDir: string
    /** A fresh `risu-auth` header value for the logged-in key pair. */
    authHeader(): Promise<string>
    /**
     * A token signed by the logged-in key pair over exactly `claims` (its public
     * key is added as `pub` unless `claims` carries one): the way to make a token
     * with an audience, with no expiry or with a past one.
     */
    signToken(claims: Record<string, unknown>): Promise<string>
    /** Removes every stored key. The server's own files (names starting with `__`) stay. */
    clearKeys(): Promise<void>
    /**
     * Ends the server process and keeps the working directory. `hard` sends
     * SIGKILL (no shutdown handlers run); otherwise the default termination
     * signal. Safe to call when the process is already gone.
     */
    halt(mode?: 'graceful' | 'hard' | NodeJS.Signals): Promise<void>
    /** How the most recent run ended (`code` or `signal`); undefined while it still runs or before the first launch. */
    exitStatus(): { code: number | null, signal: NodeJS.Signals | null } | undefined
    /**
     * Starts the server again on the same working directory and port (ending
     * a running process first). Each of `env` and `nodeArgs` replaces the one
     * the previous run used; an omitted field keeps the previous value. The login
     * survives: the server keeps the fixture's key hash on disk.
     */
    restart(options?: NodeServerLaunchOptions): Promise<void>
    /** Everything the current run has written to stdout and stderr so far; a restart starts it afresh. */
    output(): string
    /** Writes to the current run's stdin; throws unless the fixture was started with `pipeStdin`. */
    writeStdin(data: string): void
    /** Ends the current run's stdin, so a pending read sees end of file. Does nothing without `pipeStdin`; safe to call twice. */
    endStdin(): void
    /** Stops the server and removes its working directory. Safe to call twice. */
    stop(): Promise<void>
}

export function hexOfKey(key: string): string {
    return Buffer.from(key, 'utf-8').toString('hex')
}

function freePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const probe = createServer()
        probe.once('error', reject)
        // No host: bind the way server.cjs does (all interfaces), so a port held on
        // any interface is not handed out.
        probe.listen(0, () => {
            const address = probe.address()
            const port = typeof address === 'object' && address !== null ? address.port : 0
            probe.close(() => resolve(port))
        })
    })
}

function base64url(value: unknown): string {
    return Buffer.from(JSON.stringify(value), 'utf-8').toString('base64url')
}

export interface NodeServerLaunchOptions {
    /** Extra environment variables for the server process. */
    env?: Record<string, string>
    /** Extra Node arguments placed before the server script, such as `--require <file>`. */
    nodeArgs?: string[]
}

export interface NodeServerOptions extends NodeServerLaunchOptions {
    /**
     * Set a password and register the fixture's key pair (the default). `false`
     * leaves a fresh server with no password, as a first run finds it; the
     * fixture's own `authHeader` then belongs to a key pair the server does not
     * know.
     */
    provisioned?: boolean
    /**
     * Runs the server in this existing directory instead of a fresh temp one, so a
     * second process can share the first one's `save/` directory. The fixture
     * never removes it. A password that is already set is kept: the fixture only
     * registers its own key pair.
     */
    workDir?: string
    /**
     * Runs this file instead of the repository's `server/node/server.cjs`, for a
     * test against an earlier build of the server extracted outside the tree. The
     * script's own `require`s must sit beside it; its packages are found through
     * `NODE_PATH`, which the fixture points at the repository's `node_modules`
     * unless `env` sets its own.
     */
    serverScript?: string
    /**
     * Supplies the port of every first launch (the default probes a free one). For
     * tests of the fixture's own launch handling, which need to say which ports
     * it is offered.
     */
    portSource?: () => Promise<number>
    /** Gives the server a stdin pipe the test writes to, for every run. By default the server has no stdin. */
    pipeStdin?: boolean
}

/** The Node arguments that cap a request's header block at `bytes`; a larger one gets the server's own 431. */
export function headerLimitArgs(bytes: number): string[] {
    return [`--max-http-header-size=${bytes}`]
}

export interface ReplyDropPlan {
    /** Names the kind a request is counted under; by default the route name after `/api/`. */
    kindOf?: (url: string, init: RequestInit | undefined) => string
    /** Per kind: whether the `nth` request (counted from 1) of that kind has its reply lost after the server applied it. */
    drops: Readonly<Record<string, (nth: number) => boolean>>
}

export interface ReplyDropper {
    /** The `fetch` to hand a store: a dropped reply is a rejected request, as a connection lost after the server acted. */
    fetch: FetchLike
    /** Requests started, per kind. */
    readonly seen: ReadonlyMap<string, number>
    /** Replies dropped, per kind. */
    readonly dropped: ReadonlyMap<string, number>
}

function routeKindOf(url: string): string {
    return new URL(url).pathname.replace(/^\/api\//, '')
}

/**
 * A `fetch` over the real network that applies a request and then loses its reply:
 * the real server completes the request, the answer is read to its end and thrown
 * away, and the caller sees a transport failure. Only the kinds named in `plan.drops`
 * are affected; counting is per kind, in the order requests start.
 */
export function createReplyDropper(plan: ReplyDropPlan): ReplyDropper {
    const seen = new Map<string, number>()
    const dropped = new Map<string, number>()
    const kindOf = plan.kindOf ?? routeKindOf
    return {
        seen,
        dropped,
        fetch: async (url, init) => {
            const kind = kindOf(url, init)
            const nth = (seen.get(kind) ?? 0) + 1
            seen.set(kind, nth)
            const response = await globalThis.fetch(url, init)
            if (plan.drops[kind]?.(nth) === true) {
                await response.arrayBuffer().catch(() => undefined)
                dropped.set(kind, (dropped.get(kind) ?? 0) + 1)
                throw new TypeError('fetch failed: the reply was lost')
            }
            return response
        },
    }
}

export async function startNodeServer(options: NodeServerOptions = {}): Promise<NodeServerFixture> {
    const workDir = options.workDir ?? await mkdtemp(join(tmpdir(), 'risu-node-store-'))
    // Fixed once the first launch has bound; a restart reuses it so the base URL stays.
    const nextPort = options.portSource ?? freePort
    let port = await nextPort()
    let baseUrl = `http://127.0.0.1:${port}`
    let child: ChildProcess | undefined
    let exited: Promise<void> | undefined
    let stopped = false
    let output = ''
    let lastExit: { code: number | null, signal: NodeJS.Signals | null } | undefined

    let launchOptions: NodeServerLaunchOptions = { env: options.env, nodeArgs: options.nodeArgs }

    const killChild = (signal?: NodeJS.Signals) => {
        if (child !== undefined && child.exitCode === null && child.signalCode === null) {
            child.kill(signal)
        }
    }
    const exitHook = () => killChild()
    process.once('exit', exitHook)

    const halt = async (mode: 'graceful' | 'hard' | NodeJS.Signals = 'graceful') => {
        killChild(mode === 'hard' ? 'SIGKILL' : mode === 'graceful' ? undefined : mode)
        if (exited !== undefined) {
            await Promise.race([exited, new Promise<void>((resolve) => setTimeout(resolve, EXIT_TIMEOUT_MS))])
        }
    }

    const stop = async () => {
        if (stopped) {
            return
        }
        stopped = true
        process.removeListener('exit', exitHook)
        await halt()
        // A child that outlived the graceful halt still holds its working directory
        // (EBUSY on Windows): end it forcefully before removing the directory.
        if (child !== undefined && child.exitCode === null && child.signalCode === null) {
            killChild('SIGKILL')
            if (exited !== undefined) {
                await Promise.race([exited, new Promise<void>((resolve) => setTimeout(resolve, EXIT_TIMEOUT_MS))])
            }
        }
        if (options.workDir === undefined) {
            await rm(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
        }
    }

    // The server listens on all interfaces, but another socket can hold the same
    // port on `127.0.0.1` alone (on Windows both binds succeed and requests to
    // `127.0.0.1` reach the other socket). Only the server answers `/api/test_auth`
    // with a JSON body carrying a string `status`; one `AbortSignal` bounds the
    // request and the body read.
    const answersAsServer = async (): Promise<boolean> => {
        try {
            const signal = AbortSignal.timeout(IDENTITY_TIMEOUT_MS)
            const response = await fetch(`${baseUrl}/api/test_auth`, { signal })
            if (response.status !== 200) {
                return false
            }
            const body: unknown = await response.json()
            return typeof body === 'object' && body !== null && 'status' in body && typeof body.status === 'string'
        } catch {
            return false
        }
    }

    const launch = async () => {
        output = ''
        child = spawn(process.execPath, [...(launchOptions.nodeArgs ?? []), options.serverScript ?? SERVER_SCRIPT], {
            cwd: workDir,
            env: { ...process.env, PORT: String(port), ...(options.serverScript === undefined ? {} : { NODE_PATH: REPO_NODE_MODULES }), ...launchOptions.env },
            stdio: [options.pipeStdin === true ? 'pipe' : 'ignore', 'pipe', 'pipe'],
        })
        const running = child
        // A write that loses the race with the server's exit is not a test failure of its own.
        running.stdin?.on('error', () => undefined)
        lastExit = undefined
        exited = new Promise<void>((resolve) => running.once('exit', (code, signal) => {
            lastExit = { code, signal }
            resolve()
        }))
        await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`The Node server did not start within ${READY_TIMEOUT_MS} ms.\n${output}`)), READY_TIMEOUT_MS)
            const onData = (chunk: Buffer) => {
                output += chunk.toString('utf-8')
                if (output.includes(READY_LINE)) {
                    clearTimeout(timer)
                    resolve()
                }
            }
            running.stdout?.on('data', onData)
            running.stderr?.on('data', onData)
            running.once('error', (error) => {
                clearTimeout(timer)
                reject(error)
            })
            // 'close' follows the end of both streams, so `output` is complete here;
            // 'exit' can come before the pipes are drained.
            running.once('close', (code) => {
                clearTimeout(timer)
                reject(new ServerExitedEarly(`The Node server exited with code ${code} before it was ready.\n${output}`, output.includes('EADDRINUSE')))
            })
        })
        if (!(await answersAsServer())) {
            killChild()
            await exited
            throw new ServerExitedEarly(`The address 127.0.0.1:${port} is in use by another socket: the ready server did not answer /api/test_auth.\n${output}`, true)
        }
    }

    try {
        // Another process can take the probed port before the server binds it. Only
        // the first launch of a fixture whose port the fixture chose takes a new one.
        const portChosenByCaller = options.env?.PORT !== undefined
        for (let attempt = 1; ; attempt++) {
            try {
                await launch()
                break
            } catch (error) {
                if (!(error instanceof ServerExitedEarly) || !error.addressInUse || portChosenByCaller || attempt >= MAX_FIRST_LAUNCH_ATTEMPTS) {
                    throw error
                }
                port = await nextPort()
                baseUrl = `http://127.0.0.1:${port}`
            }
        }

        const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
        const publicJwk = await crypto.subtle.exportKey('jwk', publicKey)

        const authHeader = async (): Promise<string> => {
            const issuedAt = Math.floor(Date.now() / 1000)
            const head = base64url({ alg: 'ES256', typ: 'JWT' })
            const payload = base64url({ iat: issuedAt, exp: issuedAt + 300, pub: publicJwk })
            const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, Buffer.from(`${head}.${payload}`))
            return `${head}.${payload}.${Buffer.from(signature).toString('base64url')}`
        }

        const signToken = async (claims: Record<string, unknown>): Promise<string> => {
            const head = base64url({ alg: 'ES256', typ: 'JWT' })
            const payload = base64url({ pub: publicJwk, ...claims })
            const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, Buffer.from(`${head}.${payload}`))
            return `${head}.${payload}.${Buffer.from(signature).toString('base64url')}`
        }

        // A fresh server has no password: set one, then register this key pair.
        // The login limiter allows only a few logins per window, so this runs
        // once per fixture.
        const jsonPost = (path: string, body: unknown) => fetch(`${baseUrl}${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
        })
        if (options.provisioned !== false) {
            const digest = await (await jsonPost('/api/crypto', { data: 'fixture-password' })).text()
            const setResponse = await jsonPost('/api/set_password', { password: digest })
            const loginResponse = await jsonPost('/api/login', { password: digest, publicKey: publicJwk })
            // A shared work directory already holds the first process's password.
            if ((!setResponse.ok && options.workDir === undefined) || !loginResponse.ok) {
                throw new Error(`The Node server refused the fixture login (${setResponse.status}, ${loginResponse.status}).`)
            }
        }

        const saveDir = join(workDir, 'save')
        return {
            baseUrl,
            saveDir,
            authHeader,
            signToken,
            async clearKeys() {
                for (const name of await readdir(saveDir)) {
                    if (!name.startsWith('__')) {
                        await rm(join(saveDir, name), { force: true })
                    }
                }
            },
            halt,
            exitStatus: () => lastExit,
            async restart(restartOptions) {
                await halt()
                launchOptions = {
                    env: restartOptions?.env ?? launchOptions.env,
                    nodeArgs: restartOptions?.nodeArgs ?? launchOptions.nodeArgs,
                }
                for (let retry = 0; ; retry++) {
                    try {
                        await launch()
                        return
                    } catch (error) {
                        if (!(error instanceof ServerExitedEarly) || !error.addressInUse || retry >= MAX_RESTART_RETRIES) {
                            throw error
                        }
                        await new Promise<void>((resolve) => setTimeout(resolve, RESTART_RETRY_DELAY_MS))
                    }
                }
            },
            output: () => output,
            writeStdin(data) {
                if (child?.stdin === null || child?.stdin === undefined) {
                    throw new Error('The Node server fixture was started without pipeStdin.')
                }
                child.stdin.write(data)
            },
            endStdin: () => { child?.stdin?.end() },
            stop,
        }
    } catch (error) {
        await stop()
        throw error
    }
}

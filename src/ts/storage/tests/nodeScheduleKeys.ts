/**
 * Extra P-256 key pairs for the schedule route tests: the fixture owns one
 * logged-in pair, the runner pairing and key-list rows need more. Synthetic
 * keys only; every helper talks to the real server over HTTP.
 */
import { createHash } from 'node:crypto'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export interface TestKeyPair {
    publicJwk: JsonWebKey
    /** sha256 hex of `JSON.stringify(publicJwk)`, the hash the server derives from a login or an enrol. */
    keyHash: string
    /** A signed `risu-auth` token; `claims` override the default `iat`/`exp` (300 s) and may drop them with `undefined`. */
    token(claims?: Record<string, unknown>): Promise<string>
    /** A token whose signature does not verify (the payload is signed by another key). */
    badSignatureToken(): Promise<string>
}

function base64url(value: unknown): string {
    return Buffer.from(JSON.stringify(value), 'utf-8').toString('base64url')
}

export function hashOfJwk(jwk: JsonWebKey): string {
    return createHash('sha256').update(JSON.stringify(jwk)).digest('hex')
}

export async function createKeyPair(): Promise<TestKeyPair> {
    const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    const publicJwk = await crypto.subtle.exportKey('jwk', publicKey)
    const sign = async (key: CryptoKey, claims: Record<string, unknown>): Promise<string> => {
        const head = base64url({ alg: 'ES256', typ: 'JWT' })
        const payload = base64url({ pub: publicJwk, ...claims })
        const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.from(`${head}.${payload}`))
        return `${head}.${payload}.${Buffer.from(signature).toString('base64url')}`
    }
    const defaults = () => {
        const issuedAt = Math.floor(Date.now() / 1000)
        return { iat: issuedAt, exp: issuedAt + 300 }
    }
    return {
        publicJwk,
        keyHash: hashOfJwk(publicJwk),
        token: (claims = {}) => sign(privateKey, { ...defaults(), ...claims }),
        async badSignatureToken() {
            const other = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
            return sign(other.privateKey, defaults())
        },
    }
}

async function postJson(baseUrl: string, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
    return fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
    })
}

/** The password digest the fixture sets (`/api/crypto` of `fixture-password`). */
export async function fixtureDigest(baseUrl: string): Promise<string> {
    return await (await postJson(baseUrl, '/api/crypto', { data: 'fixture-password' })).text()
}

/** Logs `pair` in with the fixture's password. */
export async function loginWithKey(baseUrl: string, pair: TestKeyPair): Promise<Response> {
    return postJson(baseUrl, '/api/login', { password: await fixtureDigest(baseUrl), publicKey: pair.publicJwk })
}

/** Presents a pairing code for `pair`'s key. */
export function enrolWithKey(baseUrl: string, code: string, pair: TestKeyPair, ...override: unknown[]): Promise<Response> {
    // An explicit `undefined` override sends no `publicKey` member at all.
    const publicKey = override.length > 0 ? override[0] : pair.publicJwk
    return postJson(baseUrl, '/api/schedule/runner/enrol', { code, publicKey })
}

/** Environment that makes the server poll for a pairing request every 100 ms. */
export const FAST_RUNNER_POLL = { RISU_SCHEDULE_RUNNER_POLL_MS: '100' }

const REQUEST_NAME = '__schedule-runner-code.request'
const CODE_NAME = '__schedule-runner-code'

/** Asks the supervisor's way (the request file) for a code and returns it once the server has written it. */
export async function mintCode(saveDir: string): Promise<string> {
    const codePath = join(saveDir, CODE_NAME)
    await rm(codePath, { force: true })
    await writeFile(join(saveDir, REQUEST_NAME), '')
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline) {
        try {
            const code = (await readFile(codePath, 'utf-8')).trim()
            if (/^[0-9a-f]{64}$/.test(code)) {
                return code
            }
        } catch {
            // not written yet
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 50))
    }
    throw new Error('The server did not write a pairing code.')
}

/** Mints a code and enrols `pair` as the runner; the answer of the enrol. */
export async function pairRunner(baseUrl: string, saveDir: string, pair: TestKeyPair): Promise<Response> {
    return enrolWithKey(baseUrl, await mintCode(saveDir), pair)
}

/** Logs `pair` in and pairs it as the runner in one step. */
export async function loginAndPair(baseUrl: string, saveDir: string, pair: TestKeyPair): Promise<void> {
    const login = await loginWithKey(baseUrl, pair)
    if (login.status !== 200) {
        throw new Error(`login ${login.status}`)
    }
    const enrol = await pairRunner(baseUrl, saveDir, pair)
    if (enrol.status !== 200) {
        throw new Error(`enrol ${enrol.status}`)
    }
}

/** A `POST /api/schedule/outbox` body for a reply record, built like the runner would. */
export function replyRequest(key: string, restoreGen: number, bodyText: string, headerOverrides: Record<string, unknown> = {}): { header: string, body64: string } {
    const body = Buffer.from(bodyText, 'utf-8')
    const header = { v: 1, kind: 'reply', key, restoreGen, at: 1_700_000_000_000, bodyBytes: body.length, blob: {}, ...headerOverrides }
    return { header: JSON.stringify(header), body64: body.toString('base64') }
}

export const KEY_A = '00000000-0000-4000-8000-000000000001'
export const KEY_B = '00000000-0000-4000-8000-000000000002'

export async function authedFetch(baseUrl: string, pair: TestKeyPair, method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<Response> {
    const headers: Record<string, string> = { 'risu-auth': await pair.token(), ...extraHeaders }
    if (body !== undefined) {
        headers['content-type'] = 'application/json'
    }
    return fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })
}

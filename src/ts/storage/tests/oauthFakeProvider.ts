/**
 * An invented OAuth token endpoint on 127.0.0.1 for tests of refresh handling. It is strict: with rotation on, each
 * refresh token works once and a used or unknown one is answered `invalid_grant`. Every token is a synthetic string.
 */
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface ProviderHit {
    method: string | undefined
    url: string | undefined
    headers: IncomingHttpHeaders
    form: Record<string, string>
    /** The request body as sent. */
    body: string
}

export interface ProviderAnswer {
    status: number
    headers?: Record<string, string>
    body: string | Buffer
}

export interface FakeProvider {
    url: string
    tokenUrl: string
    hits: ProviderHit[]
    /** Whether a successful refresh replaces the refresh token. */
    rotate: boolean
    /** The `expires_in` of a successful answer; `undefined` sends none. */
    expiresIn: number | undefined
    /** An answer that replaces the normal one, for a whole test or for one request. */
    override: ((hit: ProviderHit) => ProviderAnswer | undefined) | undefined
    /** Adds a refresh token that works. */
    issue(token: string): void
    /** Holds every following answer; `arrived` settles at the first held request. */
    hold(): { arrived: Promise<void>, release: () => void }
    stop(): Promise<void>
}

export async function startFakeProvider(): Promise<FakeProvider> {
    const valid = new Set<string>()
    let count = 1
    let held: { gate: Promise<void>, seen: () => void } | undefined
    let server: Server | undefined

    const provider: FakeProvider = {
        url: '',
        tokenUrl: '',
        hits: [],
        rotate: true,
        expiresIn: 3600,
        override: undefined,
        issue: (token) => { valid.add(token) },
        hold() {
            let release = () => {}
            let seen = () => {}
            const gate = new Promise<void>((resolve) => { release = () => { held = undefined; resolve() } })
            const arrived = new Promise<void>((resolve) => { seen = resolve })
            held = { gate, seen }
            return { arrived, release }
        },
        async stop() {
            server?.closeAllConnections()
            await new Promise<void>((resolve) => server?.close(() => resolve()) ?? resolve())
        },
    }

    const answerFor = (hit: ProviderHit): ProviderAnswer => {
        const json = { 'content-type': 'application/json' }
        const custom = provider.override?.(hit)
        if (custom !== undefined) {
            return custom
        }
        const spent = hit.form.refresh_token
        if (hit.form.grant_type !== 'refresh_token' || !valid.has(spent)) {
            return { status: 400, headers: json, body: JSON.stringify({ error: 'invalid_grant', error_description: 'provider-message-synthetic' }) }
        }
        count += 1
        const body: Record<string, unknown> = { access_token: `ACCESS-${count}`, token_type: 'Bearer' }
        if (provider.rotate) {
            valid.delete(spent)
            valid.add(`REFRESH-${count}`)
            body.refresh_token = `REFRESH-${count}`
        }
        if (provider.expiresIn !== undefined) {
            body.expires_in = provider.expiresIn
        }
        return { status: 200, headers: json, body: JSON.stringify(body) }
    }

    server = createServer((incoming, response) => {
        const chunks: Buffer[] = []
        incoming.on('data', (chunk: Buffer) => chunks.push(chunk))
        incoming.on('end', () => {
            const sent = Buffer.concat(chunks).toString('utf-8')
            const hit: ProviderHit = {
                method: incoming.method,
                url: incoming.url,
                headers: incoming.headers,
                form: Object.fromEntries(new URLSearchParams(sent)),
                body: sent,
            }
            provider.hits.push(hit)
            // Judged on arrival, so a rotation has happened even if the answer is held.
            const answer = answerFor(hit)
            const send = () => {
                response.writeHead(answer.status, answer.headers ?? {})
                response.end(answer.body)
            }
            if (held === undefined) {
                send()
                return
            }
            held.seen()
            void held.gate.then(send)
        })
    })
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
    provider.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    provider.tokenUrl = `${provider.url}/token`
    return provider
}

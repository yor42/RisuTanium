// @vitest-environment node
/**
 * The OAuth login of `MCPClient` keeps the `state` it sends. A helper payload that carries a non-null `state` differing
 * from it ends the login before any token request; a payload with no state, or `state: null`, proceeds as it always did.
 * T1 is a regression reproducer; T2 and T3 are compatibility guards (they pass before and after). MOCKED: `fetchNative`,
 * `openURL`, the alert helpers; the helper payloads are synthetic.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    fetchNative: vi.fn(),
    openURL: vi.fn(),
    alertConfirm: vi.fn(),
    alertInput: vi.fn(),
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    fetchNative: h.fetchNative,
    globalFetch: vi.fn(),
    openURL: h.openURL,
}))
vi.mock('src/ts/alert', () => ({
    alertInput: h.alertInput,
    alertConfirm: h.alertConfirm,
}))
vi.mock('src/ts/network/privateNetworkConsent', () => ({
    getAllowPrivate: vi.fn(async () => false),
}))

import { MCPClient } from '../mcplib'

const SERVER = 'https://mcp.example.invalid/mcp'
const HELPER_API = 'https://account.sionyw.com/oauthhelper/api'
const DISCOVERY = 'https://mcp.example.invalid/.well-known/oauth-authorization-server'
const REGISTER = 'https://mcp.example.invalid/register'
const TOKEN = 'https://mcp.example.invalid/token'

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
})

function setup(payloadFor: (sentState: string) => Record<string, unknown>) {
    h.fetchNative.mockReset()
    h.openURL.mockReset()
    h.alertConfirm.mockReset()
    h.alertInput.mockReset()
    const urls: Record<string, () => Response> = {
        [DISCOVERY]: () => json({}, 404),
        [REGISTER]: () => json({ client_id: 'id', client_secret: 'secret' }, 201),
        [HELPER_API]: () => {
            const sent = new URL(h.openURL.mock.calls[0][0] as string).searchParams.get('state')
            return json({ success: true, payload: payloadFor(sent!) })
        },
        [TOKEN]: () => json({ access_token: 'tok' }),
    }
    h.fetchNative.mockImplementation(async (url: string) => {
        const reply = urls[url]
        if (!reply) {
            throw new Error('stop')
        }
        return reply()
    })
    h.alertConfirm.mockImplementation(async () => true)
    h.alertInput.mockImplementation(async () => 'auth-code')
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
}

const tokenCalls = () => h.fetchNative.mock.calls.filter(([url]) => url === TOKEN)

async function login(): Promise<void> {
    const client = new MCPClient(SERVER)
    client.registerRefreshToken = vi.fn()
    await client.oauthLogin()
}

beforeEach(() => {
    vi.restoreAllMocks()
})

describe('MCP OAuth helper state', () => {
    test('T1 a differing state throws and the token endpoint is never called', async () => {
        setup(() => ({ code: 'c', state: 'other' }))
        await expect(login()).rejects.toThrow('OAuth state mismatch')
        expect(tokenCalls()).toHaveLength(0)
    })

    test('T2 guard: an echoed state proceeds to the token exchange', async () => {
        setup((sent) => ({ code: 'c', state: sent }))
        await login()
        expect(tokenCalls()).toHaveLength(1)
    })

    test.each([
        ['no state', { code: 'c' }],
        ['state null', { code: 'c', state: null }],
    ])('T3 guard: %s proceeds to the token exchange', async (_name, payload) => {
        setup(() => payload)
        await login()
        expect(tokenCalls()).toHaveLength(1)
    })
})

// @vitest-environment node
/**
 * The OAuth calls of `MCPClient` (refresh, register, helper, token) carry codes, secrets and tokens, so each is sent with
 * `logFetch: false` and never reaches the request log. Regression reproducer: before the fix the flag is absent.
 * MOCKED: `fetchNative`, `openURL`, the alert helpers.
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

const callFor = (url: string) => h.fetchNative.mock.calls.find(([called]) => called === url)

beforeEach(() => {
    h.fetchNative.mockReset()
    h.openURL.mockReset()
    h.alertConfirm.mockReset()
    h.alertInput.mockReset()
    const urls: Record<string, () => Response> = {
        [DISCOVERY]: () => json({}, 404),
        [REGISTER]: () => json({ client_id: 'id', client_secret: 'secret' }, 201),
        [HELPER_API]: () => json({ success: true, payload: { code: 'c' } }),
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
})

describe('MCP OAuth calls stay out of the request log', () => {
    test('register, helper and token calls of a sign-in carry logFetch false', async () => {
        const client = new MCPClient(SERVER)
        client.registerRefreshToken = vi.fn()

        await client.oauthLogin()

        for (const url of [REGISTER, HELPER_API, TOKEN]) {
            const call = callFor(url)
            expect(call, url).toBeDefined()
            expect(call![1].logFetch, url).toBe(false)
        }
    })

    test('the refresh-token call carries logFetch false', async () => {
        const client = new MCPClient(SERVER)
        client.getRefreshToken = vi.fn(async () => ({
            refreshToken: 'r', clientId: 'id', clientSecret: 'secret', tokenUrl: TOKEN,
        })) as never

        await client.oauthLogin()

        const call = callFor(TOKEN)
        expect(call).toBeDefined()
        expect(new URLSearchParams(call![1].body as string).get('grant_type')).toBe('refresh_token')
        expect(call![1].logFetch).toBe(false)
    })
})

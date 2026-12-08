// @vitest-environment node
/** The pure wire helpers of the library-server OAuth flow. No IO, no mocks. */
import { describe, expect, test } from 'vitest'
import {
    basicCredentials,
    endpointAllowed,
    formEncode,
    metadataUrlAllowed,
    parseTokenResponse,
    refreshForm,
} from '../mcpOAuthFlow'

const JSON_TYPE = 'application/json; charset=utf-8'

describe('P2 basicCredentials', () => {
    test('form-encodes id and secret before base64, including a colon, a space and a percent sign', () => {
        expect(basicCredentials('a:b c%', 'd:e f%')).toBe(btoa('a%3Ab+c%25:d%3Ae+f%25'))
    })

    test('the RFC 6749 section 2.3.1 style example: an id with a space and a secret with a plus', () => {
        expect(basicCredentials('Aladdin Sane', 'open+sesame')).toBe(btoa('Aladdin+Sane:open%2Bsesame'))
    })

    test('formEncode keeps alphanumerics and *-._ and encodes the rest', () => {
        expect(formEncode('aZ09*-._')).toBe('aZ09*-._')
        expect(formEncode(`!'()~ &=/`)).toBe('%21%27%28%29%7E+%26%3D%2F')
    })
})

describe('refreshForm', () => {
    const base = { refreshToken: 'rt', clientId: 'cid', clientSecret: 'cs', resource: 'https://mcp.example.invalid/mcp' }

    test('a public client sends client_id and no secret', () => {
        expect(refreshForm({ ...base, authMethod: 'none' })).toEqual({
            form: { grant_type: 'refresh_token', refresh_token: 'rt', client_id: 'cid', resource: base.resource },
            basic: null,
        })
    })

    test('client_secret_post sends the secret in the form', () => {
        const request = refreshForm({ ...base, authMethod: 'client_secret_post' })
        expect(request.form.client_secret).toBe('cs')
        expect(request.basic).toBeNull()
    })

    test('client_secret_basic keeps the secret and the id out of the form', () => {
        const request = refreshForm({ ...base, authMethod: 'client_secret_basic' })
        expect(request.form).toEqual({ grant_type: 'refresh_token', refresh_token: 'rt', resource: base.resource })
        expect(request.basic).toEqual({ id: 'cid', secret: 'cs' })
    })

    test('an empty resource is left out', () => {
        expect('resource' in refreshForm({ ...base, resource: '', authMethod: 'none' }).form).toBe(false)
    })
})

describe('parseTokenResponse', () => {
    test('a success carries the access token, rotated refresh token and lifetime', () => {
        expect(parseTokenResponse(200, JSON_TYPE, JSON.stringify({ access_token: 'at', token_type: 'Bearer', refresh_token: 'rt2', expires_in: 3600 })))
            .toEqual({ ok: true, accessToken: 'at', tokenType: 'Bearer', refreshToken: 'rt2', expiresIn: 3600 })
    })

    test('token_type absent or any case of bearer passes; another type is malformed', () => {
        expect(parseTokenResponse(200, JSON_TYPE, '{"access_token":"at"}').ok).toBe(true)
        expect(parseTokenResponse(200, JSON_TYPE, '{"access_token":"at","token_type":"BEARER"}').ok).toBe(true)
        expect(parseTokenResponse(200, JSON_TYPE, '{"access_token":"at","token_type":"mac"}')).toEqual({ ok: false, error: 'malformed' })
    })

    test('a non-JSON type, a non-object, a missing or empty token and a non-string token are malformed', () => {
        for (const [type, text] of [
            ['text/html', '{"access_token":"at"}'],
            [null, '{"access_token":"at"}'],
            [JSON_TYPE, '[1]'],
            [JSON_TYPE, 'not json'],
            [JSON_TYPE, '{}'],
            [JSON_TYPE, '{"access_token":""}'],
            [JSON_TYPE, '{"access_token":5}'],
        ] as const) {
            expect(parseTokenResponse(200, type, text), `${type} ${text}`).toEqual({ ok: false, error: 'malformed' })
        }
    })

    test('a vendor +json type is JSON', () => {
        expect(parseTokenResponse(200, 'application/vnd.api+json', '{"access_token":"at"}').ok).toBe(true)
    })

    test('optional fields of the wrong type are dropped, not trusted', () => {
        const parsed = parseTokenResponse(200, JSON_TYPE, '{"access_token":"at","refresh_token":7,"expires_in":"3600"}')
        expect(parsed).toEqual({ ok: true, accessToken: 'at', tokenType: 'Bearer' })
    })

    test('invalid_grant and invalid_client are told apart on 400 and 401 only', () => {
        for (const status of [400, 401]) {
            expect(parseTokenResponse(status, JSON_TYPE, '{"error":"invalid_grant"}')).toEqual({ ok: false, error: 'invalid_grant' })
            expect(parseTokenResponse(status, JSON_TYPE, '{"error":"invalid_client"}')).toEqual({ ok: false, error: 'invalid_client' })
            expect(parseTokenResponse(status, JSON_TYPE, '{"error":"server_error"}')).toEqual({ ok: false, error: 'other' })
        }
        expect(parseTokenResponse(500, JSON_TYPE, '{"error":"invalid_grant"}')).toEqual({ ok: false, error: 'other' })
        expect(parseTokenResponse(403, JSON_TYPE, '{"error":"invalid_grant"}')).toEqual({ ok: false, error: 'other' })
    })

    test('an error body that is not JSON is other, never malformed', () => {
        expect(parseTokenResponse(400, 'text/plain', 'invalid_grant')).toEqual({ ok: false, error: 'other' })
        expect(parseTokenResponse(400, JSON_TYPE, 'not json')).toEqual({ ok: false, error: 'other' })
    })
})

describe('metadataUrlAllowed and endpointAllowed share one rule', () => {
    const HTTPS_SERVER = 'https://mcp.example.invalid/mcp'
    const HTTP_SERVER = 'http://127.0.0.1:8080/mcp'

    test.each([
        ['metadataUrlAllowed', metadataUrlAllowed],
        ['endpointAllowed', endpointAllowed],
    ])('%s: https server', (_name, allowed) => {
        expect(allowed('https://mcp.example.invalid/.well-known/x', HTTPS_SERVER)).toBe(true)
        expect(allowed('https://auth.other.invalid/token', HTTPS_SERVER)).toBe(true)
        expect(allowed('http://mcp.example.invalid/token', HTTPS_SERVER)).toBe(false)
        expect(allowed('https://u:p@auth.other.invalid/token', HTTPS_SERVER)).toBe(false)
        expect(allowed('https://u@auth.other.invalid/token', HTTPS_SERVER)).toBe(false)
        expect(allowed('https://auth.other.invalid/token#frag', HTTPS_SERVER)).toBe(false)
        expect(allowed('https://auth.other.invalid/token#', HTTPS_SERVER)).toBe(false)
        expect(allowed('ftp://auth.other.invalid/token', HTTPS_SERVER)).toBe(false)
        expect(allowed('not a url', HTTPS_SERVER)).toBe(false)
        expect(allowed('https://auth.other.invalid/token', 'not a url')).toBe(false)
    })

    test.each([
        ['metadataUrlAllowed', metadataUrlAllowed],
        ['endpointAllowed', endpointAllowed],
    ])('%s: http server stays on its own origin, http allowed', (_name, allowed) => {
        expect(allowed('http://127.0.0.1:8080/token', HTTP_SERVER)).toBe(true)
        expect(allowed('http://127.0.0.1:9090/token', HTTP_SERVER)).toBe(false)
        expect(allowed('https://127.0.0.1:8080/token', HTTP_SERVER)).toBe(false)
        expect(allowed('https://auth.example.invalid/token', HTTP_SERVER)).toBe(false)
        expect(allowed('http://127.0.0.1:8080/token#x', HTTP_SERVER)).toBe(false)
        expect(allowed('http://u:p@127.0.0.1:8080/token', HTTP_SERVER)).toBe(false)
    })
})

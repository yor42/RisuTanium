// @vitest-environment node
/** The pure wire helpers of the library-server OAuth flow. No IO, no mocks. */
import { describe, expect, test } from 'vitest'
import {
    REDIRECT,
    asMetadataUrl,
    authorizationUrl,
    basicCredentials,
    endpointAllowed,
    formEncode,
    metadataUrlAllowed,
    newState,
    originMetadataUrl,
    parsePastedAddress,
    parseRegistration,
    parseTokenResponse,
    parseWwwAuthenticate,
    pkceChallenge,
    pkcePair,
    refreshForm,
    registrationBody,
    validateAsMetadata,
    validateResourceMetadata,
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

describe('parseWwwAuthenticate', () => {
    test('reads resource_metadata, scope and error from a Bearer challenge', () => {
        expect(parseWwwAuthenticate('Bearer realm="x", resource_metadata="https://a.invalid/prm", scope="read write", error="invalid_token"'))
            .toEqual({ resourceMetadata: 'https://a.invalid/prm', scope: 'read write', error: 'invalid_token' })
    })
    test('no Bearer challenge or no header is null; a bare Bearer is empty', () => {
        expect(parseWwwAuthenticate(null)).toBeNull()
        expect(parseWwwAuthenticate('Basic realm="x"')).toBeNull()
        expect(parseWwwAuthenticate('Bearer')).toEqual({})
    })
})

describe('D6 validateResourceMetadata', () => {
    const SERVER = 'https://mcp.example.invalid/api/mcp'
    const good = { resource: 'https://mcp.example.invalid/api', authorization_servers: ['https://auth.example.invalid'] }

    test('a matching resource returns the issuer', () => {
        expect(validateResourceMetadata(good, SERVER)).toEqual({ ok: true, issuer: 'https://auth.example.invalid' })
        expect(validateResourceMetadata({ ...good, resource: SERVER }, SERVER).ok).toBe(true)
        expect(validateResourceMetadata({ ...good, resource: 'https://mcp.example.invalid' }, SERVER).ok).toBe(true)
    })
    test('another origin, another path, a sibling prefix or a missing resource is refused', () => {
        expect(validateResourceMetadata({ ...good, resource: 'https://other.invalid/api' }, SERVER).ok).toBe(false)
        expect(validateResourceMetadata({ ...good, resource: 'https://mcp.example.invalid/other' }, SERVER).ok).toBe(false)
        expect(validateResourceMetadata({ ...good, resource: 'https://mcp.example.invalid/ap' }, SERVER).ok).toBe(false)
        expect(validateResourceMetadata({ authorization_servers: good.authorization_servers }, SERVER).ok).toBe(false)
        expect(validateResourceMetadata(null, SERVER).ok).toBe(false)
    })
    test('an issuer that breaks the scheme rule is endpoint-refused with its host', () => {
        expect(validateResourceMetadata({ ...good, authorization_servers: ['http://auth.example.invalid'] }, SERVER))
            .toEqual({ ok: false, reason: 'endpoint-refused', host: 'auth.example.invalid' })
        expect(validateResourceMetadata({ ...good, authorization_servers: [] }, SERVER).ok).toBe(false)
    })
    test('an http server keeps its issuer on its own origin', () => {
        const http = 'http://127.0.0.1:8080/mcp'
        const prm = { resource: 'http://127.0.0.1:8080/mcp', authorization_servers: ['http://127.0.0.1:8080'] }
        expect(validateResourceMetadata(prm, http).ok).toBe(true)
        expect(validateResourceMetadata({ ...prm, authorization_servers: ['http://127.0.0.1:9090'] }, http).ok).toBe(false)
    })
})

describe('asMetadataUrl', () => {
    test('RFC 8414 path insertion and the origin-level fallback', () => {
        expect(asMetadataUrl('https://auth.example.invalid')).toBe('https://auth.example.invalid/.well-known/oauth-authorization-server')
        expect(asMetadataUrl('https://auth.example.invalid/')).toBe('https://auth.example.invalid/.well-known/oauth-authorization-server')
        expect(asMetadataUrl('https://auth.example.invalid/tenant/1')).toBe('https://auth.example.invalid/.well-known/oauth-authorization-server/tenant/1')
        expect(originMetadataUrl('https://mcp.example.invalid/a/mcp?x=1')).toBe('https://mcp.example.invalid/.well-known/oauth-authorization-server')
    })
})

describe('D2 D5 validateAsMetadata', () => {
    const SERVER = 'https://mcp.example.invalid/mcp'
    const ISSUER = 'https://auth.example.invalid'
    const good = {
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/authorize`,
        token_endpoint: `${ISSUER}/token`,
        registration_endpoint: `${ISSUER}/register`,
        code_challenge_methods_supported: ['S256'],
    }

    test('a complete document is accepted', () => {
        expect(validateAsMetadata(good, ISSUER, SERVER)).toEqual({
            ok: true,
            metadata: {
                issuer: ISSUER,
                authorizationEndpoint: `${ISSUER}/authorize`,
                tokenEndpoint: `${ISSUER}/token`,
                registrationEndpoint: `${ISSUER}/register`,
            },
        })
        const { code_challenge_methods_supported: _omit, ...noMethods } = good
        expect(validateAsMetadata(noMethods, ISSUER, SERVER).ok).toBe(true)
    })
    test('D5: no registration_endpoint is no-registration', () => {
        const { registration_endpoint: _omit, ...noRegistration } = good
        expect(validateAsMetadata(noRegistration, ISSUER, SERVER)).toEqual({ ok: false, reason: 'no-registration' })
    })
    test('D2: a non-https, userinfo or fragment endpoint on an https server is endpoint-refused', () => {
        for (const key of ['authorization_endpoint', 'token_endpoint', 'registration_endpoint']) {
            for (const bad of ['http://auth.example.invalid/x', 'https://u:p@auth.example.invalid/x', 'https://auth.example.invalid/x#f']) {
                expect(validateAsMetadata({ ...good, [key]: bad }, ISSUER, SERVER).ok).toBe(false)
            }
        }
        expect(validateAsMetadata({ ...good, token_endpoint: 'http://t.example.invalid/x' }, ISSUER, SERVER))
            .toEqual({ ok: false, reason: 'endpoint-refused', host: 't.example.invalid' })
    })
    test('D2: S256 missing from a present list is refused', () => {
        expect(validateAsMetadata({ ...good, code_challenge_methods_supported: ['plain'] }, ISSUER, SERVER).ok).toBe(false)
        expect(validateAsMetadata({ ...good, code_challenge_methods_supported: 'S256' }, ISSUER, SERVER).ok).toBe(false)
    })
    test('D6: an issuer that is not the expected one is refused; the origin fallback needs the server origin', () => {
        expect(validateAsMetadata({ ...good, issuer: 'https://evil.invalid' }, ISSUER, SERVER).ok).toBe(false)
        const own = { ...good, issuer: 'https://mcp.example.invalid/tenant' }
        expect(validateAsMetadata(own, 'ignored', SERVER, true).ok).toBe(true)
        expect(validateAsMetadata({ ...good, issuer: 'https://auth.example.invalid' }, 'ignored', SERVER, true).ok).toBe(false)
    })
    test('an http server refuses other-origin endpoints', () => {
        const http = 'http://127.0.0.1:8080/mcp'
        const own = 'http://127.0.0.1:8080'
        const doc = { issuer: own, authorization_endpoint: `${own}/a`, token_endpoint: `${own}/t`, registration_endpoint: `${own}/r` }
        expect(validateAsMetadata(doc, own, http).ok).toBe(true)
        expect(validateAsMetadata({ ...doc, token_endpoint: 'https://other.invalid/t' }, own, http).ok).toBe(false)
    })
})

describe('P1 PKCE and state', () => {
    test('the RFC 7636 appendix B vector', async () => {
        expect(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
    })
    test('pkcePair makes a 43-character base64url verifier whose S256 is the challenge', async () => {
        const a = await pkcePair()
        const b = await pkcePair()
        expect(a.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/)
        expect(a.verifier).not.toBe(b.verifier)
        expect(a.challenge).toBe(await pkceChallenge(a.verifier))
    })
    test('newState is 43 base64url characters and fresh each time', () => {
        expect(newState()).toMatch(/^[A-Za-z0-9_-]{43}$/)
        expect(newState()).not.toBe(newState())
    })
})

describe('registration', () => {
    test('REDIRECT is the fixed loopback address', () => {
        expect(REDIRECT).toBe('http://127.0.0.1:53682/risutanium-oauth')
    })
    test('the body asks for a public client with the given return address', () => {
        expect(registrationBody(REDIRECT)).toEqual({
            client_name: 'RisuTanium',
            redirect_uris: [REDIRECT],
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
        })
    })
    test('200 and 201 with a client_id and no secret are a public client', () => {
        expect(parseRegistration(201, '{"client_id":"abc"}')).toEqual({ ok: true, clientId: 'abc', authMethod: 'none' })
        expect(parseRegistration(200, '{"client_id":"abc","token_endpoint_auth_method":"none"}')).toEqual({ ok: true, clientId: 'abc', authMethod: 'none' })
    })
    test('a secret is accepted only with client_secret_post', () => {
        expect(parseRegistration(201, '{"client_id":"a","client_secret":"s","token_endpoint_auth_method":"client_secret_post"}'))
            .toEqual({ ok: true, clientId: 'a', clientSecret: 's', authMethod: 'client_secret_post' })
        for (const method of ['"client_secret_basic"', '"private_key_jwt"', '"none"']) {
            expect(parseRegistration(201, `{"client_id":"a","client_secret":"s","token_endpoint_auth_method":${method}}`))
                .toEqual({ ok: false, reason: 'unsupported-client' })
        }
        expect(parseRegistration(201, '{"client_id":"a","client_secret":"s"}')).toEqual({ ok: false, reason: 'unsupported-client' })
    })
    test('other statuses, bad JSON and a missing or empty client_id fail', () => {
        expect(parseRegistration(400, '{"client_id":"a"}').ok).toBe(false)
        expect(parseRegistration(201, 'nope').ok).toBe(false)
        expect(parseRegistration(201, '{}').ok).toBe(false)
        expect(parseRegistration(201, '{"client_id":""}').ok).toBe(false)
        expect(parseRegistration(201, '{"client_id":5}').ok).toBe(false)
    })
})

describe('S4 authorizationUrl', () => {
    const input = {
        endpoint: 'https://auth.example.invalid/authorize',
        clientId: 'cid',
        redirectUri: REDIRECT,
        challenge: 'chal',
        state: 'st',
        resource: 'https://mcp.example.invalid/mcp',
    }
    test('carries S256, resource, state and the return address once each', () => {
        const url = new URL(authorizationUrl(input))
        expect(url.searchParams.get('response_type')).toBe('code')
        expect(url.searchParams.get('client_id')).toBe('cid')
        expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT)
        expect(url.searchParams.get('code_challenge')).toBe('chal')
        expect(url.searchParams.get('code_challenge_method')).toBe('S256')
        expect(url.searchParams.get('state')).toBe('st')
        expect(url.searchParams.get('resource')).toBe('https://mcp.example.invalid/mcp')
        expect(url.searchParams.has('scope')).toBe(false)
    })
    test('an endpoint that already holds client_id or state does not repeat it; other parameters stay', () => {
        const url = new URL(authorizationUrl({ ...input, endpoint: `${input.endpoint}?client_id=old&state=old&tenant=t` }))
        expect(url.searchParams.getAll('client_id')).toEqual(['cid'])
        expect(url.searchParams.getAll('state')).toEqual(['st'])
        expect(url.searchParams.get('tenant')).toBe('t')
    })
    test('scope is sent only when named', () => {
        expect(new URL(authorizationUrl({ ...input, scope: 'read' })).searchParams.get('scope')).toBe('read')
    })
})

describe('S3 parsePastedAddress', () => {
    const ISSUER = 'https://auth.example.invalid'
    const parse = (text: string) => parsePastedAddress(text, REDIRECT, 'st', ISSUER)

    test('a matching address yields the code, with surrounding whitespace tolerated', () => {
        expect(parse(` ${REDIRECT}?code=abc&state=st\n`)).toEqual({ ok: true, code: 'abc' })
        expect(parse(`${REDIRECT}?code=abc&state=st&iss=${encodeURIComponent(ISSUER)}`)).toEqual({ ok: true, code: 'abc' })
    })
    test('another origin, port, path or non-address text is wrong-address', () => {
        for (const text of [
            'http://127.0.0.1:53683/risutanium-oauth?code=a&state=st',
            'http://localhost:53682/risutanium-oauth?code=a&state=st',
            'http://127.0.0.1:53682/other?code=a&state=st',
            'https://127.0.0.1:53682/risutanium-oauth?code=a&state=st',
            'hello',
            '',
        ]) {
            expect(parse(text)).toEqual({ ok: false, reason: 'wrong-address' })
        }
    })
    test('error is denied for access_denied and failed otherwise, before the state is read', () => {
        expect(parse(`${REDIRECT}?error=access_denied`)).toEqual({ ok: false, reason: 'denied' })
        expect(parse(`${REDIRECT}?error=server_error&state=st`)).toEqual({ ok: false, reason: 'failed' })
    })
    test('a missing or different state is state-mismatch', () => {
        expect(parse(`${REDIRECT}?code=a&state=other`)).toEqual({ ok: false, reason: 'state-mismatch' })
        expect(parse(`${REDIRECT}?code=a`)).toEqual({ ok: false, reason: 'state-mismatch' })
    })
    test('a missing code or a different iss is failed', () => {
        expect(parse(`${REDIRECT}?state=st`)).toEqual({ ok: false, reason: 'failed' })
        expect(parse(`${REDIRECT}?code=a&state=st&iss=https%3A%2F%2Fevil.invalid`)).toEqual({ ok: false, reason: 'failed' })
    })
})

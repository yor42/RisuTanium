// @vitest-environment node
/**
 * The message encryption and sender token of the Node server's push (`server/node/pushCrypto.cjs`), against the published
 * examples of RFC 8291 and RFC 8292.
 */
import { createECDH } from 'node:crypto'
import { createRequire } from 'node:module'
import { describe, expect, test } from 'vitest'

type Encrypt = (input: { plaintext: Buffer, publicKey: Buffer, auth: Buffer, senderPrivateKey?: Buffer, salt?: Buffer }) => Buffer
type CryptoModule = {
    generatePrivateKey(): Buffer
    publicKeyOf(privateKey: Buffer): Buffer
    isPublicKey(bytes: Buffer): boolean
    encryptContent: Encrypt
    vapidHeader(input: { privateKey: Buffer, endpoint: string, nowMs: number }): string
}
type Fake = {
    createBrowser(): { ecdh: ReturnType<typeof createECDH>, auth: Buffer }
    decrypt(browser: unknown, body: Buffer): string
    verifyVapid(authorization: string): { claims: { aud: string, exp: number, sub: string }, publicKey: string }
}

const requireCjs = createRequire(import.meta.url)
const { generatePrivateKey, publicKeyOf, isPublicKey, encryptContent, vapidHeader } = requireCjs('../../../../server/node/pushCrypto.cjs') as CryptoModule
const { createBrowser, decrypt, verifyVapid } = requireCjs('./nodePushFake.cjs') as Fake

const b64 = (text: string) => Buffer.from(text, 'base64url')

describe('the message encryption (RFC 8291)', () => {
    test('A3. the example of section 5 gives its body byte for byte', () => {
        const body = encryptContent({
            plaintext: Buffer.from('When I grow up, I want to be a watermelon'),
            publicKey: b64('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'),
            auth: b64('BTBZMqHH6r4Tts7J_aSIgg'),
            senderPrivateKey: b64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
            salt: b64('DGv6ra1nlYgDCS1FRnbzlw'),
        })
        expect(body.toString('base64url')).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
    })

    test('each message has its own sender key and salt, and the browser reads it', () => {
        const browser = createBrowser()
        const input = { plaintext: Buffer.from('same text'), publicKey: browser.ecdh.getPublicKey(), auth: browser.auth }
        const first = encryptContent(input)
        const second = encryptContent(input)
        expect(first.subarray(0, 16).equals(second.subarray(0, 16))).toBe(false)
        expect(first.subarray(21, 86).equals(second.subarray(21, 86))).toBe(false)
        expect(decrypt(browser, first)).toBe('same text')
        expect(decrypt(browser, second)).toBe('same text')
    })

    test('a point off the curve and a compressed point are not public keys', () => {
        const browser = createBrowser()
        const off = Buffer.alloc(65, 1)
        off[0] = 4
        expect(isPublicKey(browser.ecdh.getPublicKey())).toBe(true)
        expect(isPublicKey(off)).toBe(false)
        expect(isPublicKey(browser.ecdh.getPublicKey(undefined, 'compressed'))).toBe(false)
    })
})

describe('the sender token (RFC 8292)', () => {
    test('A4. the verifier of these tests accepts the example of section 2.4', () => {
        const example = 'vapid t=eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiJ9.eyJhdWQiOiJodHRwczovL3B1c2guZXhhbXBsZS5uZXQiLCJleHAiOjE0NTM1MjM3NjgsInN1YiI6Im1haWx0bzpwdXNoQGV4YW1wbGUuY29tIn0.i3CYb7t4xfxCDquptFOepC9GAu_HLGkMlMuCGSK2rpiUfnK9ojFwDXb1JrErtmysazNjjvW2L9OkSSHzvoD1oA, k=BA1Hxzyi1RUM1b5wjxsn7nGxAszw2u61m164i3MrAIxHF6YK5h4SDYic-dRuU_RCPCfA5aq9ojSwk5Y2EmClBPs'
        expect(verifyVapid(example).claims.aud).toBe('https://push.example.net')
    })

    test('A4. the token verifies with the public key and names the origin, at most 24 hours and the fixed sender', () => {
        const privateKey = generatePrivateKey()
        const now = 1_800_000_000_000
        const value = vapidHeader({ privateKey, endpoint: 'https://push.test:8443/send/abc?x=1', nowMs: now })
        const { claims, publicKey } = verifyVapid(value)
        expect(publicKey).toBe(publicKeyOf(privateKey).toString('base64url'))
        expect(claims.aud).toBe('https://push.test:8443')
        expect(claims.sub).toBe('https://github.com/yor42/RisuTanium')
        expect(claims.exp - now / 1000).toBeGreaterThan(0)
        expect(claims.exp - now / 1000).toBeLessThanOrEqual(24 * 60 * 60)
    })

    test('A4. a private key is always 32 bytes, a leading zero byte included', () => {
        // About one raw key in 256 is shorter than 32 bytes.
        for (let index = 0; index < 4000; index++) {
            expect(generatePrivateKey()).toHaveLength(32)
        }
        const ecdh = createECDH('prime256v1')
        do {
            ecdh.generateKeys()
        } while (ecdh.getPrivateKey().length === 32)
        const raw = ecdh.getPrivateKey()
        const padded = Buffer.concat([Buffer.alloc(32 - raw.length), raw])
        expect(publicKeyOf(padded).equals(ecdh.getPublicKey())).toBe(true)
        expect(verifyVapid(vapidHeader({ privateKey: padded, endpoint: 'https://push.test/', nowMs: 0 })).publicKey).toBe(ecdh.getPublicKey().toString('base64url'))
    }, 60_000)
})

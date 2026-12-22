/**
 * Seals an existing plain synthetic .rtb into a v1 sealed envelope with the real writer (#2507, native restore F5 device rows).
 * The password and the keys are synthetic: the run records the master key, the payload key and the password (hex, base64, utf-8)
 * in a sidecar needles file, so a log grep can look for them. Nothing here touches real data or a network.
 * Opt-in: SEAL_GENERATE=1 SEAL_IN=<plain.rtb> SEAL_OUT=<sealed.rtb> SEAL_NEEDLES=<needles.json> [SEAL_PASSWORD=<text>]
 * [SEAL_M=<KiB>] [SEAL_T=<passes>] [SEAL_CHUNK=<bytes>].
 * Run: node node_modules/vitest/vitest.mjs run --config Agents/Tools/vitest.harness.config.ts Agents/Tools/save-gen/sealRtbFixture.harness.ts
 */
// @vitest-environment node
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { describe, expect, test } from 'vitest'
import { deriveKek } from 'src/ts/drive/rtb/sealed/kdf'
import { DEFAULT_SEAL_PARAMS } from 'src/ts/drive/rtb/sealed/policy'
import { prepareSeal } from 'src/ts/drive/rtb/sealed/sealWriter'

const GENERATE = process.env.SEAL_GENERATE === '1'
const READ = 8 * 1024 * 1024

function need(name: string): string {
    const value = process.env[name]
    if (!value) throw new Error(`${name} is required`)
    return value
}

describe.skipIf(!GENERATE)('seal a plain synthetic .rtb (SEAL_GENERATE=1)', () => {
    test('writes the sealed file and the needles', async () => {
        const input = need('SEAL_IN'), output = need('SEAL_OUT'), needlesPath = need('SEAL_NEEDLES')
        const password = process.env.SEAL_PASSWORD ?? 'nr5-synthetic-password-2507'
        const params = {
            m: Number(process.env.SEAL_M ?? DEFAULT_SEAL_PARAMS.m),
            t: Number(process.env.SEAL_T ?? DEFAULT_SEAL_PARAMS.t),
            chunkSize: Number(process.env.SEAL_CHUNK ?? DEFAULT_SEAL_PARAMS.chunkSize),
        }
        let payloadKey = new Uint8Array(0)
        const seal = await prepareSeal(password, params, {
            kdf: deriveKek,
            onPayloadKey: (key) => { payloadKey = key.slice() },
        })
        const size = fs.statSync(input).size
        expect(payloadKey.length).toBe(32)
        const fd = fs.openSync(input, 'r')
        const out = fs.openSync(output, 'w')
        const hash = createHash('sha256')
        try {
            const sink = seal.sink((chunk) => {
                fs.writeSync(out, chunk)
                hash.update(chunk)
            })
            const buf = Buffer.alloc(READ)
            for (let at = 0; at < size;) {
                const n = fs.readSync(fd, buf, 0, Math.min(READ, size - at), at)
                if (n <= 0) throw new Error('short read')
                await sink.write(buf.subarray(0, n))
                at += n
            }
            await sink.finish()
        } finally {
            fs.closeSync(fd)
            fs.closeSync(out)
        }
        expect(fs.statSync(output).size).toBe(seal.sealedSize(size))
        const text = (bytes: Uint8Array) => ({ hex: Buffer.from(bytes).toString('hex'), base64: Buffer.from(bytes).toString('base64') })
        fs.writeFileSync(needlesPath, JSON.stringify({
            note: 'synthetic keys for a log grep; never real data',
            password,
            params,
            plainBytes: size,
            sealedBytes: fs.statSync(output).size,
            sealedSha256: hash.digest('hex'),
            payloadKey: text(payloadKey),
        }, null, 2))
    }, 30 * 60 * 1000)
})

import { createHash } from 'node:crypto'
import { describe, expect, test, vi } from 'vitest'
import { buildLegacyCases, buildSmall, bytesOf, chat, dbWithCharacters, encodeWith, message, mulberry32, profileWithChats, prosePool, seededEnv } from './codecFixtures'
import { previousFrom, type EncodedTree } from '../../store2/codec'

vi.setConfig({ testTimeout: 60_000 })

/** One digest over every unit's identity, type and frame bytes, in the order the encode produced them. */
function digestOf(tree: EncodedTree): string {
    const hash = createHash('sha256')
    for (const unit of tree.units) {
        hash.update(`${unit.identity}\n${unit.type}\n`)
        hash.update(bytesOf(unit))
    }
    return hash.digest('hex')
}

/**
 * The whole-character emit as stages (`characterSteps`, its core side and its chat units) must put the same units in the
 * same order as it did before it was split. The digests were taken from the encoder before the extraction.
 */
describe('the staged character emit writes the bytes the unsplit emit wrote', () => {
    const cases = buildLegacyCases()

    test('a small profile: lore, scripts, chats, inlay lists, asset lists', () => {
        expect(digestOf(encodeWith(buildSmall(6), { env: seededEnv(9) }))).toBe(GOLDEN.small)
    })

    test('every legacy and edge shape, one character each', () => {
        const digests = cases.map(({ label, character }) => `${label}:${digestOf(encodeWith(dbWithCharacters([character]), { env: seededEnv(9) }))}`)
        expect(createHash('sha256').update(digests.join('\n')).digest('hex')).toBe(GOLDEN.legacy)
    })

    test('every legacy and edge shape together', () => {
        expect(digestOf(encodeWith(dbWithCharacters(cases.map(one => one.character)), { env: seededEnv(9) }))).toBe(GOLDEN.together)
    })

    test('a chat that spans several chunks keeps its chunks in order', () => {
        const rng = mulberry32(99)
        const pool = prosePool(rng, 20, 100, 300)
        const messages = Array.from({ length: 120 }, (_, m) => message(rng, pool, m, 2_000))
        const tree = encodeWith(profileWithChats([chat(rng, 0, messages), chat(rng, 1, messages.slice(0, 3))]), { env: seededEnv(9) })
        const entry = previousFrom(tree).objects?.shards?.flatMap(shard => shard.entries)[0]
        expect(entry?.chats[0].chunks.length).toBeGreaterThan(2)
        expect(digestOf(tree)).toBe(GOLDEN.chunked)
    })
})

const GOLDEN = { small: 'a8e70ae91d7432f725d0fc3c15d53e0c50500d9fec9316286ee802546ab3f830', legacy: 'd5fa810fde8739268aaeda950c87decef71f1b1c3fb0fc77428b92942e7c1cc8', together: 'cfac034cf23ae096b6dfb775346d0e552bb0f1ec295dd45954f2210398960567', chunked: 'eb8b24669c0a42e7f418d28c71dd56f721f0699dfd2157a07040316ed7e91dc8' }

/** The servers' report as a saved turn holds it: cut in the header's order, and always readable back. */
import { describe, expect, test } from 'vitest'
import { EXTERNAL_MEMBER_BYTES, EXTERNAL_SERVERS_MAX, fitExternalMember, readExternalMember, type ExternalMember, type ExternalServerRow } from '../schedExternal'

const row = (name: string, tools = 0): ExternalServerRow => ({
    name, calls: tools, failed: 0, bytes: 10,
    ...(tools === 0 ? {} : { tools: Array.from({ length: tools }, (_value, at) => ({ name: `${name}-tool-${at}`.padEnd(60, 'x'), calls: 1, failed: 0 })) }),
})

describe('fitExternalMember', () => {
    test('a member that fits is kept as it is', () => {
        const member: ExternalMember = { v: 1, servers: [row('a', 2)] }

        expect(fitExternalMember(member)).toEqual(member)
    })

    test('too many bytes: tool rows give way and the result reads back, the input unchanged', () => {
        const member: ExternalMember = { v: 1, servers: Array.from({ length: 20 }, (_value, at) => row(`s${at}`, 16)) }
        const before = JSON.stringify(member)

        const fitted = fitExternalMember(member)!

        expect(new TextEncoder().encode(JSON.stringify(fitted)).length).toBeLessThanOrEqual(EXTERNAL_MEMBER_BYTES)
        expect(readExternalMember(fitted)).toEqual(fitted)
        expect(fitted.servers).toHaveLength(20)
        expect(fitted.servers.at(-1)!.moreTools).toBe(16)
        expect(JSON.stringify(member)).toBe(before)
    })

    test('more servers than a reader takes are folded into the rest', () => {
        const member: ExternalMember = { v: 1, servers: Array.from({ length: EXTERNAL_SERVERS_MAX + 3 }, (_value, at) => row(`s${at}`)) }

        const fitted = fitExternalMember(member)!

        expect(readExternalMember(fitted)).toEqual(fitted)
        expect(fitted.rest?.servers).toBe(member.servers.length - fitted.servers.length)
        expect(fitted.rest!.servers).toBeGreaterThanOrEqual(3)
        expect(member.servers).toHaveLength(EXTERNAL_SERVERS_MAX + 3)
    })
})

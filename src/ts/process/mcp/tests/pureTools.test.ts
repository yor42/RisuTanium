/**
 * `current_time` with a fixed clock, and the `PureClient` routing. Argument-shape rows for each tool sit with the
 * tool's own test file; here the client is checked to route by name and to answer unknown names and unexpected throws
 * as text instead of throwing.
 */
import { describe, expect, test, vi } from 'vitest'
import { currentTime } from '../pureTools'
import { PURE_TOOLS, PURE_URL, PureClient } from '../pureclient'

const at = (iso: string) => () => new Date(iso)

describe('current_time', () => {
    test.each([
        ['2026-03-01T12:34:56Z', 'UTC', '2026-03-01T12:34:56+00:00 (Sunday, UTC)'],
        ['2026-03-01T12:34:56Z', 'Asia/Seoul', '2026-03-01T21:34:56+09:00 (Sunday, Asia/Seoul)'],
        ['2026-03-01T23:30:00Z', 'Asia/Seoul', '2026-03-02T08:30:00+09:00 (Monday, Asia/Seoul)'],
        ['2026-03-08T06:59:59Z', 'America/New_York', '2026-03-08T01:59:59-05:00 (Sunday, America/New_York)'],
        ['2026-03-08T07:00:00Z', 'America/New_York', '2026-03-08T03:00:00-04:00 (Sunday, America/New_York)'],
        ['2026-11-01T05:59:59Z', 'America/New_York', '2026-11-01T01:59:59-04:00 (Sunday, America/New_York)'],
        ['2026-11-01T06:00:00Z', 'America/New_York', '2026-11-01T01:00:00-05:00 (Sunday, America/New_York)'],
        ['2026-06-01T00:00:00Z', 'Asia/Kolkata', '2026-06-01T05:30:00+05:30 (Monday, Asia/Kolkata)'],
    ])('%s in %s', (iso, timezone, expected) => {
        expect(currentTime({ timezone }, at(iso))).toBe(expected)
    })

    test('midnight reads 00 and never 24', () => {
        expect(currentTime({ timezone: 'UTC' }, at('2026-03-01T00:00:00Z'))).toBe('2026-03-01T00:00:00+00:00 (Sunday, UTC)')
    })

    test.each([['undefined', undefined], ['null', null], ['an empty object', {}], ['a blank zone', { timezone: '' }]] as Array<[string, unknown]>)('%s uses the zone of this device', (_title, args) => {
        const device = new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
        const text = currentTime(args, at('2026-03-01T12:34:56Z'))

        expect(text).toMatch(/^2026-03-0[12]T\d\d:\d\d:56[+-]\d\d:\d\d \(\w+, /)
        expect(text.endsWith(`, ${device})`)).toBe(true)
    })

    test.each([
        ['an unknown zone', { timezone: 'Mars/Olympus' }, 'Error: unknown time zone.'],
        ['a 65-character zone', { timezone: 'A'.repeat(65) }, 'Error: unknown time zone.'],
        ['a numeric zone', { timezone: 5 }, 'Error: timezone must be a string.'],
        ['a string argument', 'x', 'Error: arguments must be an object.'],
        ['a number argument', 5, 'Error: arguments must be an object.'],
        ['an array argument', [], 'Error: arguments must be an object.'],
    ] as Array<[string, unknown, string]>)('%s', (_title, args, expected) => {
        expect(currentTime(args, at('2026-03-01T12:34:56Z'))).toBe(expected)
    })
})

describe('PureClient', () => {
    const client = new PureClient()
    const text = async (name: string, args: unknown) => {
        const result = await client.callTool(name, args)
        expect(result).toHaveLength(1)
        return (result[0] as { text: string }).text
    }

    test('lists exactly the advertised tools under its URL', async () => {
        expect(client.url).toBe(PURE_URL)
        expect(await client.getToolList()).toEqual([...PURE_TOOLS])
        expect(PURE_TOOLS.map((tool) => tool.name)).toEqual(['current_time', 'calculate', 'roll_dice', 'convert_units'])
    })

    test('routes each tool by name', async () => {
        expect(await text('calculate', { expression: '6*7' })).toBe('42')
        expect(await text('convert_units', { value: 1, from: 'km', to: 'm' })).toBe('1 km = 1000 m')
        expect(await text('roll_dice', { notation: 'd1' })).toBe('Rolled d1: 1 (Details: 1d1: [1] = 1)')
        expect(await text('current_time', { timezone: 'UTC' })).toMatch(/\+00:00 \(\w+, UTC\)$/)
    })

    test('an unknown name is answered as text', async () => {
        expect(await text('list_files', {})).toBe('Unknown tool: list_files')
        expect(await text('constructor', {})).toBe('Unknown tool: constructor')
    })

    test('diagnostic: an unexpected throw inside a tool comes back as Error text', async () => {
        const spy = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockImplementation(() => { throw new TypeError('boom') })
        try {
            expect(await text('current_time', { timezone: 'UTC' })).toBe('Error: current_time failed: boom')
        } finally {
            spy.mockRestore()
        }
    })
})

/**
 * The dice roller shared by `internal:dice` (modules) and the `roll_dice` built-in tool. The grammar is the long-standing
 * one (a global search for `NdM[+-K]` anywhere in the text); only limits and an Error result for bad arguments are new.
 * Rows named `grammar` pin text that modules already rely on and pass before and after the limits.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { DICE_MAX_DETAILS_LENGTH, DiceClient, rollDiceNotation, rollDiceText } from '../dice'
import { rollDiceTool } from '../pureTools'

const fixed = (value: number) => () => value

async function rollViaClient(args: unknown): Promise<string> {
    const result = await new DiceClient().callTool('rollDice', args)
    expect(result).toHaveLength(1)
    expect(result[0].type).toBe('text')
    return (result[0] as { text: string }).text
}

afterEach(() => vi.restoreAllMocks())

describe('grammar: the success text of internal:dice is unchanged', () => {
    test.each([
        ['2d6+3', 'Rolled 2d6+3: 11 (Details: 2d6+3: [4, 4] +3 = 11)'],
        ['d20', 'Rolled d20: 11 (Details: 1d20: [11] = 11)'],
        ['1d6+1d4', 'Rolled 1d6+1d4: 8 (Details: 1d6+1: [4] +1 = 5; 1d4: [3] = 3)'],
        ['roll 2d6 please', 'Rolled roll 2d6 please: 8 (Details: 2d6: [4, 4] = 8)'],
        ['abc', 'Rolled abc: 0 (Details: )'],
        ['1d6-2', 'Rolled 1d6-2: 2 (Details: 1d6-2: [4] -2 = 2)'],
    ])('%s', async (notation, expected) => {
        vi.spyOn(Math, 'random').mockReturnValue(0.5)

        expect(await rollViaClient({ notation })).toBe(expected)
    })

    test('the same text comes from the roll_dice tool function', () => {
        expect(rollDiceTool({ notation: '2d6+3' }, fixed(0.5))).toBe('Rolled 2d6+3: 11 (Details: 2d6+3: [4, 4] +3 = 11)')
    })

    test('an unknown tool name still throws, as before', async () => {
        await expect(new DiceClient().callTool('other', {})).rejects.toThrow('Unknown tool: other')
    })
})

describe('limits are errors that roll nothing', () => {
    const cases: Array<[string, string, string]> = [
        ['5000d6', '5000d6', 'Error: a term must roll 1 to 100 dice.'],
        ['explicit zero dice', '0d6', 'Error: a term must roll 1 to 100 dice.'],
        ['zero sides', '1d0', 'Error: a die must have 1 to 1000000 sides.'],
        ['too many sides', '1d1000001', 'Error: a die must have 1 to 1000000 sides.'],
        ['21 terms', '1d6 '.repeat(21), 'Error: notation has more than 20 dice terms.'],
        ['over 500 dice in all', '100d6 '.repeat(6), 'Error: notation rolls more than 500 dice.'],
        ['modifier over the cap', 'd6+1000001', 'Error: a modifier must be at most 1000000 in size.'],
        ['notation over 200 characters', `${'x'.repeat(201)}`, 'Error: notation is too long (at most 200 characters).'],
    ]

    test.each(cases)('%s: client, shared function and tool function agree and never touch the generator', async (_title, notation, expected) => {
        const random = vi.spyOn(Math, 'random')
        const rng = vi.fn(() => 0.5)

        expect(await rollViaClient({ notation })).toBe(expected)
        expect(rollDiceText({ notation }, rng)).toBe(expected)
        expect(rollDiceTool({ notation }, rng)).toBe(expected)
        expect(random).not.toHaveBeenCalled()
        expect(rng).not.toHaveBeenCalled()
    })

    test('exactly 20 terms, 100 dice a term and 500 dice are accepted', () => {
        expect(rollDiceNotation('1d6 '.repeat(20), fixed(0.5))).toMatchObject({ ok: true, total: 80 })
        expect(rollDiceNotation('100d6 '.repeat(5), fixed(0.5))).toMatchObject({ ok: true, total: 2000 })
        expect(rollDiceNotation('1d1000000+1000000', fixed(0))).toMatchObject({ ok: true, total: 1000001 })
    })

    test('an over-long details text is cut with an ellipsis', () => {
        const result = rollDiceNotation('100d1000000 '.repeat(5), fixed(0.9999991))

        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.details.length).toBe(DICE_MAX_DETAILS_LENGTH + 3)
            expect(result.details.endsWith('...')).toBe(true)
        }
    })
})

describe('arguments of any shape give an exact Error text and never throw', () => {
    const MESSAGE = 'Error: notation must be a string.'

    test.each([
        ['undefined', undefined], ['null', null], ['a string', 'x'], ['a number', 5], ['an array', []], ['an empty object', {}],
        ['a numeric notation', { notation: 5 }], ['a null notation', { notation: null }], ['an array notation', { notation: ['1d6'] }],
    ] as Array<[string, unknown]>)('%s', async (_title, args) => {
        expect(rollDiceText(args, fixed(0.5))).toBe(MESSAGE)
        expect(rollDiceTool(args, fixed(0.5))).toBe(MESSAGE)
        expect(await rollViaClient(args)).toBe(MESSAGE)
    })
})

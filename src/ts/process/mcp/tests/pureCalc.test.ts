/**
 * The calculator of the `calculate` tool. Every rejection row asserts the exact message, so a missing limit or a
 * missing argument guard fails here and not only in a catch-all that turns any throw into `Error:`.
 */
import { describe, expect, test } from 'vitest'
import { calculate } from '../pureTools'
import { CALC_MAX_ARGUMENTS, CALC_MAX_DEPTH, CALC_MAX_LENGTH, evaluateExpression } from '../pureCalc'

const calc = (expression: string) => calculate({ expression })

describe('arithmetic', () => {
    test.each([
        ['2+2', '4'],
        ['2^3^2', '512'],
        ['-2^2', '-4'],
        ['2^-1', '0.5'],
        ['0.1+0.2', '0.3'],
        ['7 % 4', '3'],
        ['(12.5 + 3) * 4', '62'],
        ['10 / 4', '2.5'],
        ['sqrt(16) + abs(-3)', '7'],
        ['max(1, 5, 3) - min(4, 2)', '3'],
        ['PI * 2', '6.28318530717959'],
        ['e', '2.71828182845905'],
        ['1e3 + .5', '1000.5'],
        ['floor(2.7) + ceil(2.1) + round(2.5) + trunc(-2.7)', '6'],
        ['ln(e) + log10(1000) + log2(8)', '7'],
        ['+3', '3'],
        ['1e-999', '0'],
        ['--2', '2'],
    ])('%s = %s', (expression, expected) => {
        expect(calc(expression)).toBe(expected)
    })
})

describe('names resolve only through the fixed tables', () => {
    test.each([
        ['constructor(1)', "Error: unknown name 'constructor'."],
        ['__proto__', "Error: unknown name '__proto__'."],
        ['toString(1)', "Error: unknown name 'toString'."],
        ['this', "Error: unknown name 'this'."],
        ['hasOwnProperty', "Error: unknown name 'hasOwnProperty'."],
        ['sqrt', "Error: 'sqrt' is a function; write sqrt(...)."],
        ['`1`', "Error: unexpected character '`'."],
        ['1;2', "Error: unexpected character ';'."],
        ['2 3', 'Error: unexpected input after the expression.'],
        ['(1', "Error: a ')' is missing."],
        ['1+', 'Error: the expression ends too early.'],
        ['sqrt(1,2)', 'Error: sqrt takes 1 argument(s).'],
        ['max()', 'Error: max takes 1 to 50 argument(s).'],
    ])('%s', (expression, expected) => {
        expect(calc(expression)).toBe(expected)
    })
})

describe('limits', () => {
    test('a nesting depth of 33 is refused and 32 is accepted', () => {
        expect(calc(`${'('.repeat(CALC_MAX_DEPTH + 1)}1${')'.repeat(CALC_MAX_DEPTH + 1)}`)).toBe('Error: the expression is nested too deeply.')
        expect(calc(`${'('.repeat(CALC_MAX_DEPTH)}1${')'.repeat(CALC_MAX_DEPTH)}`)).toBe('1')
    })

    test('a 500-character run of opening parentheses is refused by depth, not by length', () => {
        expect(calc('('.repeat(CALC_MAX_LENGTH))).toBe('Error: the expression is nested too deeply.')
    })

    test('a chain of 32 unary minus signs is accepted and 33 is refused', () => {
        expect(calc(`${'-'.repeat(32)}1`)).toBe('1')
        expect(calc(`${'-'.repeat(33)}1`)).toBe('Error: the expression is nested too deeply.')
    })

    test('a long exponent tower is refused by depth', () => {
        expect(calc(`${'1^'.repeat(40)}1`)).toBe('Error: the expression is nested too deeply.')
    })

    test('501 characters are refused and 500 are accepted', () => {
        expect(calc(`1${'+1'.repeat(249)} `)).toBe('250')
        expect(calc(`1${'+1'.repeat(250)}`)).toBe('Error: the expression is too long (at most 500 characters).')
        expect(evaluateExpression('1'.repeat(501))).toEqual({ ok: false, error: 'the expression is too long (at most 500 characters).' })
    })

    test('max() takes 50 arguments and refuses 51', () => {
        const args = (count: number) => Array.from({ length: count }, (_, index) => String(index)).join(',')
        expect(calc(`max(${args(CALC_MAX_ARGUMENTS)})`)).toBe('49')
        expect(calc(`max(${args(CALC_MAX_ARGUMENTS + 1)})`)).toBe('Error: a call takes at most 50 arguments.')
    })

    test('a number literal over 30 characters is refused', () => {
        expect(calc('1'.repeat(31))).toBe('Error: a number is too long.')
    })

    test.each([
        ['1/0', 'Error: division by zero.'],
        ['0/0', 'Error: division by zero.'],
        ['5 % 0', 'Error: division by zero.'],
        ['9^9^9', 'Error: the result is not a finite number.'],
        ['10^200', 'Error: the result is too large.'],
        ['sqrt(-1)', 'Error: sqrt(...) is not a finite number.'],
        ['1e999', 'Error: a number is not a finite number.'],
        ['ln(0)', 'Error: ln(...) is not a finite number.'],
    ])('%s', (expression, expected) => {
        expect(calc(expression)).toBe(expected)
    })

    test('a result of exactly 1e100 is accepted', () => {
        expect(calc('1e100')).toBe('1e+100')
    })
})

describe('arguments of any shape give an exact Error text and never throw', () => {
    test.each([
        ['undefined', undefined], ['null', null], ['an empty array', []], ['a string', 'x'], ['a number', 5],
        ['an empty object', {}], ['a numeric expression', { expression: 5 }], ['a null expression', { expression: null }],
    ] as Array<[string, unknown]>)('%s', (_title, args) => {
        expect(calculate(args)).toBe('Error: expression must be a string.')
    })

    test('a blank expression', () => {
        expect(calc('   ')).toBe('Error: expression is empty.')
    })
})

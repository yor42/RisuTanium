/** The unit table of the `convert_units` tool; every rejection row asserts the exact message. */
import { describe, expect, test } from 'vitest'
import { convertUnits } from '../pureTools'

const convert = (value: unknown, from: unknown, to: unknown) => convertUnits({ value, from, to })

describe('conversions', () => {
    test.each([
        [1, 'km', 'mi', '1 km = 0.6213711922 mi'],
        [10, 'lb', 'kg', '10 lb = 4.5359237 kg'],
        [100, 'C', 'F', '100 C = 212 F'],
        [32, 'F', 'K', '32 F = 273.15 K'],
        [1, 'cup', 'ml', '1 cup = 236.5882365 ml'],
        [1, 'GiB', 'GB', '1 GiB = 1.073741824 GB'],
        [1, 'KiB', 'B', '1 KiB = 1024 B'],
        [1, 'kB', 'B', '1 kB = 1000 B'],
        [3, 'h', 'min', '3 h = 180 min'],
        [36, 'km/h', 'm/s', '36 km/h = 10 m/s'],
        [1, 'KM', 'm', '1 KM = 1000 m'],
        [0, 'K', 'C', '0 K = -273.15 C'],
        [-273.15, 'C', 'K', '-273.15 C = 0 K'],
        [-459.67, 'F', 'C', '-459.67 F = -273.15 C'],
    ])('%s %s to %s', (value, from, to, expected) => {
        expect(convert(value, from, to)).toBe(expected)
    })

    test('data-size units match by exact case', () => {
        expect(convert(1, 'KiB', 'kB')).toBe('1 KiB = 1.024 kB')
        expect(convert(1, 'mb', 'B')).toBe("Error: unknown unit 'mb'.")
        expect(convert(1, 'MB', 'b')).toBe("Error: unknown unit 'b'.")
        expect(convert(1, 'Kib', 'B')).toBe("Error: unknown unit 'Kib'.")
    })
})

describe('rejections', () => {
    test.each([
        ['kilometers to kilograms', 1, 'km', 'kg', 'Error: cannot convert length to mass.'],
        ['a prototype name as the source', 1, 'constructor', 'm', "Error: unknown unit 'constructor'."],
        ['a prototype name as the target', 1, 'm', '__proto__', "Error: unknown unit '__proto__'."],
        ['below absolute zero', -300, 'C', 'F', 'Error: the temperature is below absolute zero.'],
        ['a value over 1e15', 1e16, 'm', 'km', 'Error: value is out of range.'],
        ['infinity', Infinity, 'm', 'km', 'Error: value must be a finite number.'],
        ['NaN', NaN, 'm', 'km', 'Error: value must be a finite number.'],
        ['a string value', '5', 'm', 'km', 'Error: value must be a finite number.'],
        ['a missing unit', 1, undefined, 'km', 'Error: from and to must be strings.'],
        ['a numeric unit', 1, 'm', 5, 'Error: from and to must be strings.'],
        ['a month', 1, 'month', 'day', "Error: unknown unit 'month'."],
    ])('%s', (_title, value, from, to, expected) => {
        expect(convert(value, from, to)).toBe(expected)
    })

    test('a very long unit name is cut in the message', () => {
        expect(convert(1, 'x'.repeat(100), 'm')).toBe(`Error: unknown unit '${'x'.repeat(40)}...'.`)
    })

    test.each([['undefined', undefined], ['null', null], ['a string', 'x'], ['a number', 5], ['an array', []]] as Array<[string, unknown]>)('arguments that are %s', (_title, args) => {
        expect(convertUnits(args)).toBe('Error: arguments must be an object with value, from and to.')
    })
})

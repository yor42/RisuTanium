/**
 * The fixed unit table of the `convert_units` tool. Units come from `Map`s only, so a name such as `constructor`
 * is an unknown unit. Everything is offline: no currency, and no month or year (their length is not fixed).
 */

type Category = 'length' | 'mass' | 'volume' | 'time' | 'speed' | 'data size' | 'temperature';

type UnitEntry = { category: Category, /** Size of one unit in the category's base unit. Unused for temperature. */ factor: number };

/** Largest input magnitude a conversion accepts. */
export const UNITS_MAX_VALUE = 1e15;

const caseInsensitive = new Map<string, UnitEntry>();
const caseSensitive = new Map<string, UnitEntry>();

function add(target: Map<string, UnitEntry>, category: Category, rows: ReadonlyArray<readonly [readonly string[], number]>): void {
    for (const [names, factor] of rows) {
        for (const name of names) {
            target.set(name, { category, factor })
        }
    }
}

add(caseInsensitive, 'length', [
    [['mm'], 0.001], [['cm'], 0.01], [['m'], 1], [['km'], 1000],
    [['in'], 0.0254], [['ft'], 0.3048], [['yd'], 0.9144], [['mi'], 1609.344], [['nmi'], 1852],
])
add(caseInsensitive, 'mass', [
    [['mg'], 0.001], [['g'], 1], [['kg'], 1000], [['t'], 1e6],
    [['oz'], 28.349523125], [['lb'], 453.59237], [['st'], 6350.29318],
])
add(caseInsensitive, 'volume', [
    [['ml'], 1], [['cl'], 10], [['dl'], 100], [['l'], 1000], [['m3'], 1e6],
    [['tsp'], 4.92892159375], [['tbsp'], 14.78676478125], [['fl_oz'], 29.5735295625],
    [['cup'], 236.5882365], [['pt'], 473.176473], [['qt'], 946.352946], [['gal'], 3785.411784],
    [['imp_pt'], 568.26125], [['imp_gal'], 4546.09],
])
add(caseInsensitive, 'time', [
    [['ms'], 0.001], [['s'], 1], [['min'], 60], [['h'], 3600], [['day', 'd'], 86400], [['week'], 604800],
])
add(caseInsensitive, 'speed', [
    [['m/s'], 1], [['km/h'], 1 / 3.6], [['mph'], 0.44704], [['knot', 'kn'], 1852 / 3600], [['ft/s'], 0.3048],
])
// Data sizes differ by letter case (`MB` against `Mb`), so they match exactly.
add(caseSensitive, 'data size', [
    [['bit'], 1], [['B'], 8], [['kB'], 8e3], [['MB'], 8e6], [['GB'], 8e9], [['TB'], 8e12],
    [['KiB'], 8 * 1024], [['MiB'], 8 * 1024 ** 2], [['GiB'], 8 * 1024 ** 3], [['TiB'], 8 * 1024 ** 4],
])
add(caseInsensitive, 'temperature', [[['c'], 1], [['f'], 1], [['k'], 1]])

function lookup(name: string): UnitEntry | undefined {
    return caseSensitive.get(name) ?? caseInsensitive.get(name.toLowerCase());
}

const toKelvin = (unit: string, value: number): number => {
    switch (unit.toLowerCase()) {
        case 'c': return value + 273.15;
        case 'f': return (value - 32) * 5 / 9 + 273.15;
        default: return value;
    }
};

const fromKelvin = (unit: string, kelvin: number): number => {
    switch (unit.toLowerCase()) {
        case 'c': return kelvin - 273.15;
        case 'f': return (kelvin - 273.15) * 9 / 5 + 32;
        default: return kelvin;
    }
};

export type ConvertResult = { ok: true, value: number } | { ok: false, error: string };

const shown = (name: string): string => name.length > 40 ? `${name.slice(0, 40)}...` : name;

/** Converts a finite value between two units of one category. Never throws. */
export function convertValue(value: number, from: string, to: string): ConvertResult {
    if (!Number.isFinite(value)) {
        return { ok: false, error: 'value must be a finite number.' };
    }
    if (Math.abs(value) > UNITS_MAX_VALUE) {
        return { ok: false, error: 'value is out of range.' };
    }
    const source = lookup(from);
    if (source === undefined) {
        return { ok: false, error: `unknown unit '${shown(from)}'.` };
    }
    const target = lookup(to);
    if (target === undefined) {
        return { ok: false, error: `unknown unit '${shown(to)}'.` };
    }
    if (source.category !== target.category) {
        return { ok: false, error: `cannot convert ${source.category} to ${target.category}.` };
    }
    if (source.category === 'temperature') {
        const kelvin = toKelvin(from, value);
        if (kelvin < -1e-9) {
            return { ok: false, error: 'the temperature is below absolute zero.' };
        }
        return { ok: true, value: fromKelvin(to, Math.max(kelvin, 0)) };
    }
    return { ok: true, value: value * source.factor / target.factor };
}

/** A result with 10 significant digits. */
export function formatUnitValue(value: number): string {
    return String(Number(value.toPrecision(10)));
}

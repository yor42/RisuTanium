import { rollDiceText } from "./dice";
import { CALC_MAX_LENGTH, evaluateExpression, formatCalcValue } from "./pureCalc";
import { convertValue, formatUnitValue } from "./pureUnits";

/**
 * The functions behind the pure built-in tools. Each takes whatever a provider sends as arguments (a model may omit
 * them or send a string, a number, an array or null), returns text, and starts every failure with `Error: `. None throws.
 */

const MAX_TIME_ZONE_LENGTH = 64;

function argumentObject(args: unknown): Record<string, unknown> | null {
    return args !== null && typeof args === 'object' && !Array.isArray(args) ? args as Record<string, unknown> : null;
}

function pageTimeZone(): string {
    try {
        return new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
        return 'UTC';
    }
}

function pad(value: number, width = 2): string {
    return String(value).padStart(width, '0');
}

/** The local date and time with a numeric offset, the weekday and the zone; `Error: ...` for a bad argument or zone. */
export function currentTime(args: unknown, now: () => Date = () => new Date()): string {
    let timeZone: string | undefined;
    if (args !== undefined && args !== null) {
        const object = argumentObject(args);
        if (object === null) {
            return 'Error: arguments must be an object.';
        }
        const requested = object.timezone;
        if (requested !== undefined && requested !== null && requested !== '') {
            if (typeof requested !== 'string') {
                return 'Error: timezone must be a string.';
            }
            timeZone = requested;
        }
    }
    if (timeZone !== undefined && timeZone.length > MAX_TIME_ZONE_LENGTH) {
        return 'Error: unknown time zone.';
    }
    const zone = timeZone ?? pageTimeZone();
    let formatter: Intl.DateTimeFormat;
    try {
        formatter = new Intl.DateTimeFormat('en-US', {
            timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'long',
        });
    } catch {
        return 'Error: unknown time zone.';
    }
    const date = now();
    const parts: Record<string, string> = {};
    for (const part of formatter.formatToParts(date)) {
        parts[part.type] = part.value;
    }
    const localAsUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour) % 24, Number(parts.minute), Number(parts.second));
    const offsetMinutes = Math.round((localAsUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
    const sign = offsetMinutes < 0 ? '-' : '+';
    const absolute = Math.abs(offsetMinutes);
    const offset = `${sign}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)}`;
    return `${parts.year}-${parts.month}-${parts.day}T${pad(Number(parts.hour) % 24)}:${parts.minute}:${parts.second}${offset} (${parts.weekday}, ${zone})`;
}

/** The value of an arithmetic expression, or `Error: ...`. */
export function calculate(args: unknown): string {
    const object = argumentObject(args);
    const expression = object === null ? undefined : object.expression;
    if (typeof expression !== 'string') {
        return 'Error: expression must be a string.';
    }
    if (expression.trim() === '') {
        return 'Error: expression is empty.';
    }
    if (expression.length > CALC_MAX_LENGTH) {
        return `Error: the expression is too long (at most ${CALC_MAX_LENGTH} characters).`;
    }
    const result = evaluateExpression(expression);
    if (result.ok === false) {
        return `Error: ${result.error}`;
    }
    return formatCalcValue(result.value);
}

/** The value converted between two units of one category, or `Error: ...`. */
export function convertUnits(args: unknown): string {
    const object = argumentObject(args);
    if (object === null) {
        return 'Error: arguments must be an object with value, from and to.';
    }
    const { value, from, to } = object;
    if (typeof value !== 'number') {
        return 'Error: value must be a finite number.';
    }
    if (typeof from !== 'string' || typeof to !== 'string') {
        return 'Error: from and to must be strings.';
    }
    const result = convertValue(value, from, to);
    if (result.ok === false) {
        return `Error: ${result.error}`;
    }
    return `${value} ${from} = ${formatUnitValue(result.value)} ${to}`;
}

/** One dice roll in the notation of `internal:dice`, or `Error: ...`. */
export function rollDiceTool(args: unknown, rng?: () => number): string {
    return rollDiceText(args, rng);
}

/**
 * The calculator behind the `calculate` tool: a tokenizer and a recursive-descent parser over a fixed grammar. Nothing
 * here evaluates text as code. Names resolve only through the two `Map`s below, so `constructor`, `__proto__` and
 * `toString` are plain unknown names. Every limit is checked before work it would bound.
 */

export const CALC_MAX_LENGTH = 500;
export const CALC_MAX_DEPTH = 32;
export const CALC_MAX_ARGUMENTS = 50;
export const CALC_MAX_LITERAL_LENGTH = 30;
/** A result whose size exceeds this is refused. */
export const CALC_MAX_MAGNITUDE = 1e100;

export type CalcResult = { ok: true, value: number } | { ok: false, error: string };

type FunctionSpec = { min: number, max: number, run: (values: number[]) => number };

const unary = (run: (value: number) => number): FunctionSpec => ({ min: 1, max: 1, run: (values) => run(values[0]) });

const FUNCTIONS: ReadonlyMap<string, FunctionSpec> = new Map<string, FunctionSpec>([
    ['sqrt', unary(Math.sqrt)],
    ['cbrt', unary(Math.cbrt)],
    ['abs', unary(Math.abs)],
    ['round', unary(Math.round)],
    ['floor', unary(Math.floor)],
    ['ceil', unary(Math.ceil)],
    ['trunc', unary(Math.trunc)],
    ['ln', unary(Math.log)],
    ['log10', unary(Math.log10)],
    ['log2', unary(Math.log2)],
    ['exp', unary(Math.exp)],
    ['sin', unary(Math.sin)],
    ['cos', unary(Math.cos)],
    ['tan', unary(Math.tan)],
    ['asin', unary(Math.asin)],
    ['acos', unary(Math.acos)],
    ['atan', unary(Math.atan)],
    ['min', { min: 1, max: CALC_MAX_ARGUMENTS, run: (values) => Math.min(...values) }],
    ['max', { min: 1, max: CALC_MAX_ARGUMENTS, run: (values) => Math.max(...values) }],
]);

const CONSTANTS: ReadonlyMap<string, number> = new Map<string, number>([
    ['pi', Math.PI],
    ['e', Math.E],
]);

type Token =
    | { kind: 'number', value: number }
    | { kind: 'name', text: string }
    | { kind: 'op', text: string }
    | { kind: 'end' };

class CalcError extends Error {}

function fail(message: string): never {
    throw new CalcError(message);
}

const NUMBER_PATTERN = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*/;

function tokenize(source: string): Token[] {
    const tokens: Token[] = [];
    let index = 0;
    while (index < source.length) {
        const rest = source.slice(index);
        const char = rest[0];
        if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
            index++;
            continue;
        }
        const number = NUMBER_PATTERN.exec(rest);
        if (number !== null) {
            if (number[0].length > CALC_MAX_LITERAL_LENGTH) {
                fail('a number is too long.');
            }
            tokens.push({ kind: 'number', value: Number(number[0]) });
            index += number[0].length;
            continue;
        }
        const name = NAME_PATTERN.exec(rest);
        if (name !== null) {
            tokens.push({ kind: 'name', text: name[0] });
            index += name[0].length;
            continue;
        }
        if ('+-*/%^(),'.includes(char)) {
            tokens.push({ kind: 'op', text: char });
            index++;
            continue;
        }
        fail(`unexpected character '${char}'.`);
    }
    tokens.push({ kind: 'end' });
    return tokens;
}

function finite(value: number, what: string): number {
    if (!Number.isFinite(value)) {
        fail(`${what} is not a finite number.`);
    }
    return value;
}

class Parser {
    private position = 0;
    private depth = 0;

    constructor(private readonly tokens: Token[]) {}

    parse(): number {
        const value = this.expression();
        if (this.peek().kind !== 'end') {
            fail('unexpected input after the expression.');
        }
        return value;
    }

    private peek(): Token {
        return this.tokens[this.position];
    }

    private isOp(text: string): boolean {
        const token = this.peek();
        return token.kind === 'op' && token.text === text;
    }

    private enter(): void {
        this.depth++;
        if (this.depth > CALC_MAX_DEPTH) {
            fail('the expression is nested too deeply.');
        }
    }

    private leave(): void {
        this.depth--;
    }

    private expression(): number {
        let value = this.term();
        while (this.isOp('+') || this.isOp('-')) {
            const plus = this.isOp('+');
            this.position++;
            const right = this.term();
            value = finite(plus ? value + right : value - right, 'the result');
        }
        return value;
    }

    private term(): number {
        let value = this.signed();
        while (this.isOp('*') || this.isOp('/') || this.isOp('%')) {
            const token = this.peek();
            const op = token.kind === 'op' ? token.text : '';
            this.position++;
            const right = this.signed();
            if (op === '*') {
                value = finite(value * right, 'the result');
            } else {
                if (right === 0) {
                    fail('division by zero.');
                }
                value = finite(op === '/' ? value / right : value % right, 'the result');
            }
        }
        return value;
    }

    private signed(): number {
        if (this.isOp('-') || this.isOp('+')) {
            const negative = this.isOp('-');
            this.position++;
            this.enter();
            const value = this.signed();
            this.leave();
            return negative ? -value : value;
        }
        return this.power();
    }

    private power(): number {
        const base = this.atom();
        if (this.isOp('^')) {
            this.position++;
            this.enter();
            const exponent = this.signed();
            this.leave();
            return finite(Math.pow(base, exponent), 'the result');
        }
        return base;
    }

    private atom(): number {
        const token = this.peek();
        if (token.kind === 'number') {
            this.position++;
            return finite(token.value, 'a number');
        }
        if (token.kind === 'name') {
            this.position++;
            if (this.isOp('(')) {
                return this.call(token.text);
            }
            const constant = CONSTANTS.get(token.text.toLowerCase());
            if (constant !== undefined) {
                return constant;
            }
            if (FUNCTIONS.has(token.text.toLowerCase())) {
                fail(`'${token.text}' is a function; write ${token.text}(...).`);
            }
            fail(`unknown name '${token.text}'.`);
        }
        if (token.kind === 'op' && token.text === '(') {
            this.position++;
            this.enter();
            const value = this.expression();
            this.leave();
            if (!this.isOp(')')) {
                fail("a ')' is missing.");
            }
            this.position++;
            return value;
        }
        fail(token.kind === 'end' ? 'the expression ends too early.' : `unexpected '${token.text}'.`);
    }

    private call(name: string): number {
        const spec = FUNCTIONS.get(name.toLowerCase());
        if (spec === undefined) {
            fail(`unknown name '${name}'.`);
        }
        this.position++;
        this.enter();
        const values: number[] = [];
        if (!this.isOp(')')) {
            for (;;) {
                if (values.length >= CALC_MAX_ARGUMENTS) {
                    fail(`a call takes at most ${CALC_MAX_ARGUMENTS} arguments.`);
                }
                values.push(this.expression());
                if (this.isOp(',')) {
                    this.position++;
                    continue;
                }
                break;
            }
        }
        if (!this.isOp(')')) {
            fail("a ')' is missing.");
        }
        this.position++;
        this.leave();
        if (values.length < spec.min || values.length > spec.max) {
            fail(`${name} takes ${spec.min === spec.max ? spec.min : `${spec.min} to ${spec.max}`} argument(s).`);
        }
        return finite(spec.run(values), `${name}(...)`);
    }
}

/** Evaluates one arithmetic expression. Returns an error text for anything outside the grammar or the limits. */
export function evaluateExpression(source: string): CalcResult {
    if (source.length > CALC_MAX_LENGTH) {
        return { ok: false, error: `the expression is too long (at most ${CALC_MAX_LENGTH} characters).` };
    }
    try {
        const value = new Parser(tokenize(source)).parse();
        if (Math.abs(value) > CALC_MAX_MAGNITUDE) {
            return { ok: false, error: 'the result is too large.' };
        }
        return { ok: true, value };
    } catch (error) {
        if (error instanceof CalcError) {
            return { ok: false, error: error.message };
        }
        throw error;
    }
}

/** A result with 15 significant digits, so 0.1+0.2 reads 0.3. */
export function formatCalcValue(value: number): string {
    return String(Number(value.toPrecision(15)));
}

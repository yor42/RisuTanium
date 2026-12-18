import { MCPClientLike } from "./internalmcp";
import type { RPCToolCallContent } from "./mcplib";

/** Longest notation text a roll accepts. */
export const DICE_MAX_NOTATION_LENGTH = 200;
/** Most `NdM` terms one notation may hold. */
export const DICE_MAX_TERMS = 20;
/** Most dice one term may roll. */
export const DICE_MAX_COUNT = 100;
/** Most dice one notation may roll in all. */
export const DICE_MAX_TOTAL_DICE = 500;
/** Most sides one die may have. */
export const DICE_MAX_SIDES = 1_000_000;
/** Largest modifier magnitude one term may carry. */
export const DICE_MAX_MODIFIER = 1_000_000;
/** The details text is cut to this many characters. */
export const DICE_MAX_DETAILS_LENGTH = 4_000;

export type DiceRoll = { ok: true, total: number, details: string } | { ok: false, error: string };

type DiceTerm = { count: number, sides: number, modifier: number, modifierText: string | undefined };

/**
 * Rolls every `NdM[+-K]` piece found in the text. The grammar is deliberately the long-standing one: the pattern is
 * searched anywhere in the text (words around a notation are ignored), a modifier belongs to a term only when it follows
 * that term directly (so "1d6+1d4" is the terms "1d6+1" and "d4"), and a missing count means one die. Only limits are
 * added: an over-limit or explicit zero-dice notation returns an error before any die is rolled. Text with no piece at
 * all rolls nothing and totals 0.
 */
export function rollDiceNotation(notation: unknown, rng: () => number = Math.random): DiceRoll {
    if (typeof notation !== 'string') {
        return { ok: false, error: 'notation must be a string.' };
    }
    if (notation.length > DICE_MAX_NOTATION_LENGTH) {
        return { ok: false, error: `notation is too long (at most ${DICE_MAX_NOTATION_LENGTH} characters).` };
    }
    const dicePattern = /(\d*)d(\d+)([+-]\d+)?/g;
    const terms: DiceTerm[] = [];
    let totalDice = 0;
    let match;
    while ((match = dicePattern.exec(notation)) !== null) {
        if (terms.length >= DICE_MAX_TERMS) {
            return { ok: false, error: `notation has more than ${DICE_MAX_TERMS} dice terms.` };
        }
        const count = match[1] === '' ? 1 : parseInt(match[1]);
        const sides = parseInt(match[2]);
        const modifier = match[3] ? parseInt(match[3]) : 0;
        if (count < 1 || count > DICE_MAX_COUNT) {
            return { ok: false, error: `a term must roll 1 to ${DICE_MAX_COUNT} dice.` };
        }
        if (sides < 1 || sides > DICE_MAX_SIDES) {
            return { ok: false, error: `a die must have 1 to ${DICE_MAX_SIDES} sides.` };
        }
        if (Math.abs(modifier) > DICE_MAX_MODIFIER) {
            return { ok: false, error: `a modifier must be at most ${DICE_MAX_MODIFIER} in size.` };
        }
        totalDice += count;
        if (totalDice > DICE_MAX_TOTAL_DICE) {
            return { ok: false, error: `notation rolls more than ${DICE_MAX_TOTAL_DICE} dice.` };
        }
        terms.push({ count, sides, modifier, modifierText: match[3] });
    }
    let total = 0;
    const details: string[] = [];
    for (const term of terms) {
        let rollTotal = 0;
        const rolls: number[] = [];
        for (let i = 0; i < term.count; i++) {
            const roll = Math.floor(rng() * term.sides) + 1;
            rolls.push(roll);
            rollTotal += roll;
        }
        rollTotal += term.modifier;
        total += rollTotal;
        details.push(`${term.count}d${term.sides}${term.modifier ? term.modifierText : ''}: [${rolls.join(', ')}]${term.modifier ? ` ${term.modifierText}` : ''} = ${rollTotal}`);
    }
    const text = details.join('; ');
    return { ok: true, total, details: text.length > DICE_MAX_DETAILS_LENGTH ? `${text.slice(0, DICE_MAX_DETAILS_LENGTH)}...` : text };
}

/**
 * The text of one roll for tool arguments of any shape: the success text of the dice client, or an `Error: ...` line.
 * It never throws, whatever the arguments are.
 */
export function rollDiceText(args: unknown, rng: () => number = Math.random): string {
    if (args === null || typeof args !== 'object' || Array.isArray(args)) {
        return 'Error: notation must be a string.';
    }
    const notation: unknown = (args as Record<string, unknown>).notation;
    const result = rollDiceNotation(notation, rng);
    if (result.ok === false) {
        return `Error: ${result.error}`;
    }
    return `Rolled ${String(notation)}: ${result.total} (Details: ${result.details})`;
}

export class DiceClient extends MCPClientLike {
    constructor() {
        super("internal:dice");
        this.serverInfo.serverInfo.name = "Dice";
        this.serverInfo.serverInfo.version = "1.0.0";
        this.serverInfo.instructions = "A tool to roll dice in various formats. like '2d6+3' or 'd20'.";
    }
    async getToolList() {
        return [{
            name: 'rollDice',
            description: 'Roll dice based on the given notation.',
            inputSchema: {
                type: 'object',
                properties: {
                    notation: {
                        type: 'string',
                        description: 'The dice notation to roll, e.g., "2d6+3".'
                    }
                },
                required: ['notation']
            }
        }];
    }
    async callTool(toolName: string, args: any): Promise<RPCToolCallContent[]> {
        if (toolName === 'rollDice') {
            return [{
                type: 'text',
                text: rollDiceText(args)
            }]
        }
        throw new Error(`Unknown tool: ${toolName}`);
    }
}

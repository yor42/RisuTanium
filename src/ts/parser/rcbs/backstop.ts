// The kept-registered-tag backstop. It runs on the engine's output: a registered tag that survives into the output is a
// tag one engine kept and the other may have consumed, so the render goes to the fork. A false positive only costs
// speed, because the fork then renders the same text.
//
// The set of registered names has one source, the fork's own lookup (`isRegisteredCbsName`); it is never a captured
// list, which would also hold the display-only registrations that both engines keep on purpose.
import { CBS_BLOCK_NAMES, isRegisteredCbsName } from '../parser.svelte'
import { normalizedNameAt } from './route'

// Registrations whose names the letter-and-digit tokeniser cannot see: the aliases `(`, `)`, `<`, `>` and `;`, and the
// name `__`, which the fork's normalisation turns into the empty string.
export const SYMBOL_NAMES = ['(', ')', '<', '>', ';', '__'] as const

// Calls `visit` with the index just after every `{{` or `{#` start position, overlapping starts included (`{{{` holds
// two). A visit that returns true stops the scan. Unlike `someOpener` it does not skip the second opener character, so
// a tag glued behind an extra brace is still seen.
function someOpenerStart(text: string, visit: (bodyStart: number) => boolean): boolean {
    const last = text.length - 1
    for (let i = 0; i < last; i++) {
        if (text.charCodeAt(i) === 123) {
            const next = text.charCodeAt(i + 1)
            if ((next === 123 || next === 35) && visit(i + 2)) {
                return true
            }
        }
    }
    return false
}

export function keptTagHit(text: string): boolean {
    return someOpenerStart(text, (start) => {
        if (text.startsWith('//', start) || text.startsWith('? ', start)) {
            return true
        }
        const name = normalizedNameAt(text, start)
        if (name !== '' && isRegisteredCbsName(name)) {
            return true
        }
        for (const block of CBS_BLOCK_NAMES) {
            if (text.startsWith(block, start)) {
                return true
            }
        }
        for (const symbol of SYMBOL_NAMES) {
            if (text.startsWith(symbol, start)) {
                const after = start + symbol.length
                if (text.startsWith('}}', after) || text.startsWith(':', after)) {
                    return true
                }
            }
        }
        return false
    })
}

// @vitest-environment node
/**
 * The Iris cards take every colour from the scheme utilities (`bg-darkbg`, `text-textcolor2`, `border-borderc` and the like) and read
 * no shared token. A palette utility, a hex or functional colour or a `var(--...)` read in these files is a colour the scheme and a theme
 * pack cannot reach.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const root = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const read = (relPath: string) => readFileSync(path.join(root, relPath), 'utf8')

/** The one token a card root may read is the stacking layer (a z-index, not a colour). */
const STACKING_LAYER = 'z-[calc(var(--pattern-z-layer)-1)]'
const withoutStacking = (source: string) => source.replaceAll(STACKING_LAYER, '')

const PALETTE = '(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)'
const UTILITY = '(?:bg|text|border|ring|from|via|to|fill|stroke|divide|outline|shadow|placeholder|accent|decoration|caret)'

/** The raw-colour tokens of a source: palette utilities, white and black utilities, hex colours and functional colours. */
function rawColours(source: string): string[] {
    const patterns = [
        new RegExp(`\\b${UTILITY}-${PALETTE}-\\d{2,3}(?:/\\d+)?`, 'g'),
        new RegExp(`\\b${UTILITY}-(?:white|black)(?:/\\d+)?(?![\\w-])`, 'g'),
        /(?<![{\w&])#[0-9a-fA-F]{3,8}\b/g,
        /\b(?:rgba?|hsla?|oklch|oklab|color-mix)\(/g,
    ]
    return patterns.flatMap((pattern) => source.match(pattern) ?? [])
}

describe('T11 the cards read the scheme utilities only', () => {
    test.each(['src/lib/Others/IrisProposalCard.svelte', 'src/lib/Others/IrisScriptChanges.svelte', 'src/lib/Others/IrisCodeChange.svelte'])('compatibility guard (passes before and after): %s has no raw colour and no token read', (file) => {
        const source = read(file)
        expect(rawColours(source)).toEqual([])
        expect(withoutStacking(source)).not.toContain('var(--')
        expect(source).not.toContain('--nexus')
    })
})

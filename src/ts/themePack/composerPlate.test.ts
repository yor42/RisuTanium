// @vitest-environment node
// The picker tile of a built-in pack draws the send button as a filled plate, so the chat sheet of each pack must give the
// real send button that fill (and the plus button its own face) instead of leaving a bare icon on the bar.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const THEMES = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)), 'docs/design/chat/themes')
const SLUGS = ['origin-navy', 'banana-cocoa', 'scratch-white', 'office-sheet', 'terran-eclipse', 'aqua-halo', 'elemental-ivory']

function rulesFor(css: string, part: string): string[] {
    const found: string[] = []
    for (const match of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selectors = match[1].split(',').map((s) => s.trim())
        if (selectors.includes(`[data-part="${part}"]`)) found.push(match[2])
    }
    return found
}

describe('composer controls in the shipped chat sheets', () => {
    it.each(SLUGS)('%s fills the send button', (slug) => {
        const css = fs.readFileSync(path.join(THEMES, `${slug}.css`), 'utf8')
        expect(rulesFor(css, 'chat-send').some((body) => /background-color\s*:/.test(body)), slug).toBe(true)
    })
})

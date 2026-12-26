// @vitest-environment node
/**
 * Compatibility guard: the overlay layers share the shell controls' stacking level and win the tie by DOM order, so the source order
 * of App.svelte is part of the contract. The overlay host follows the chat screen.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const root = path.resolve(fileURLToPath(new URL('../../', import.meta.url)))
const source = readFileSync(path.join(root, 'src/App.svelte'), 'utf8')

function indexOfOnce(needle: RegExp): number {
    const hits = [...source.matchAll(new RegExp(needle.source, 'g'))]
    expect(hits, String(needle)).toHaveLength(1)
    return hits[0].index as number
}

describe('App overlay order', () => {
    test('the overlay host comes after the ChatScreen mount', () => {
        expect(indexOfOnce(/class="overlay-host"/)).toBeGreaterThan(indexOfOnce(/<ChatScreen\s*\/>/))
    })

    // Guard for the side-chat layer: it follows the compact layer inside the first alert scope and precedes the overlay host,
    // so the alert and task layers stay above it at the same stacking level.
    test('the side-chat layer mounts after the Quick Chat compact layer and before the overlay host', () => {
        const compact = indexOfOnce(/loadQuickChatCompact\(\)\s*then/)
        const sideChat = indexOfOnce(/loadSideChatLayer\(\)\s*then/)
        const host = indexOfOnce(/class="overlay-host"/)
        expect(sideChat).toBeGreaterThan(compact)
        expect(sideChat).toBeLessThan(host)
    })

    // Guard for the save status note: it takes the dialogs' level while one is open and wins the tie by coming later.
    test('SP3 the save status note mounts after the alert dialogs', () => {
        expect(indexOfOnce(/<SavePopupIconComp\s*\/>/)).toBeGreaterThan(indexOfOnce(/<AlertComp\s*\/>/))
    })
})

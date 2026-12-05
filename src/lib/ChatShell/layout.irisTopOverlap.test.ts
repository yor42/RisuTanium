/**
 * #1281 geometry contract, source-scanned because jsdom/happy-dom compute no layout (MOCKED: no layout engine; the device rows prove the rects).
 * 1. The first message row's action cluster ends left of the scrubber column, so the thumb cannot cover More actions at the top of the chat.
 * 2. The Iris novel dialogue frame reserves the Log button's row, so the dialogue text starts below it.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')

describe('#1281 top-of-chat layout', () => {
    test('first-row action cluster clears the scrubber column', () => {
        const message = read('./ShellMessage.svelte')
        const scrubber = read('./Scrubber.svelte')
        expect(message).toMatch(/data-top-row=\{idx <= 0 \? '' : undefined\}/)
        const rule = message.match(/\[data-top-row\] :global\(\[data-part="chat-message-actions"\]\) \{([^}]*)\}/)?.[1] ?? ''
        // The gutter is built from the scrubber's own right offset and width, minus the row's padding already spent.
        for (const token of ['--space-17', '--size-touch', 'safe-area-inset-right', '--space-12']) expect(rule).toContain(token)
        expect(rule).toContain('margin-inline-end')
        const scrubRule = scrubber.match(/\[data-part="chat-scrubber"\] \{([^}]*)\}/)?.[1] ?? ''
        expect(scrubRule).toContain('right: calc(var(--space-17) + env(safe-area-inset-right))')
        expect(scrubRule).toContain('width: var(--size-touch)')
    })

    test('Iris dialogue frame reserves the Log button row', () => {
        const modal = read('../Others/IrisModal.svelte')
        const frame = modal.match(/class="([^"]*)"\s+data-part="modal-frame"/)?.[1] ?? ''
        expect(frame).toMatch(/\bpt-14\b/)
        expect(frame).not.toMatch(/\bpy-5\b|\bsm:py-6\b|\bsm:pt-6\b/)
        // The button is absolute at top-2 and min-h-11 (8 + 44 = 52 px); pt-14 is 56 px, so the text starts below it.
        expect(modal).toMatch(/absolute right-2 top-2 flex min-h-11/)
    })
})

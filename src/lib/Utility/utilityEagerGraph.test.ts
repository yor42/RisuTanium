// The Utility screen is a lazy chunk: nothing the entry reaches through static imports may pull it in, nor its `yaml` consumers.
import { sep } from 'node:path'
import { describe, expect, test } from 'vitest'
import { SRC, eagerGraph } from './eagerGraphKit'

describe('Utility screen leaves the eager module graph', () => {
    // Regression reproducer: fails on a base where DefaultChatScreen statically imports UtilityScreen.svelte.
    test('no static path from the entry reaches UtilityScreen.svelte or the yaml package', () => {
        const { files, packages } = eagerGraph()
        const reached = [...files].map((f) => f.slice(SRC.length + 1).split(sep).join('/'))
        expect(reached.length).toBeGreaterThan(200)
        expect(reached).toContain('lib/ChatScreens/DefaultChatScreen.svelte')
        expect(reached).not.toContain('lib/Utility/UtilityScreen.svelte')
        // The side-chat layer pulls in the engine: the shell, the chat button and Home reach only its two light leaves.
        expect(reached).not.toContain('lib/SideChat/SideChatLayer.svelte')
        expect(reached).not.toContain('lib/SideChat/SideChatReadingChip.svelte')
        expect(reached).toContain('lib/SideChat/sideChatEntry.ts')
        expect(packages.has('yaml')).toBe(false)
    }, 60000)
})

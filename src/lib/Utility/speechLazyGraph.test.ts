// @vitest-environment node
import { join, sep } from 'node:path'
import { describe, expect, test } from 'vitest'
import { eagerGraph, SRC } from './eagerGraphKit'

const SPEECH = join(SRC, 'ts', 'process', 'utility', 'speech') + sep
const speechFiles = (files: Set<string>) => [...files].filter((file) => file.startsWith(SPEECH))

describe('T26: the Hybrid screen reaches the speech code only through the lazy load', () => {
    test('its static graph holds the reading state and the conversation module and no speech file', () => {
        const { files } = eagerGraph('lib/Utility/UtilityScreen.svelte')
        expect(files.has(join(SRC, 'lib', 'Utility', 'readAloudState.svelte.ts'))).toBe(true)
        expect(files.has(join(SRC, 'ts', 'process', 'utility', 'utilityConversation.svelte.ts'))).toBe(true)
        expect(speechFiles(files)).toEqual([])
        // Positive control: the walk does follow a static edge into the speech code.
        const entry = eagerGraph('ts/process/utility/speech/voiceUiEntry.ts')
        expect(entry.files.has(join(SPEECH, 'player.ts'))).toBe(true)
    })

    test('the Quick Chat layer\'s static graph holds the reading state and no speech file', () => {
        const { files } = eagerGraph('lib/QuickChat/QuickChatCompact.svelte')
        expect(files.has(join(SRC, 'lib', 'Utility', 'readAloudState.svelte.ts'))).toBe(true)
        expect(speechFiles(files)).toEqual([])
    })
})

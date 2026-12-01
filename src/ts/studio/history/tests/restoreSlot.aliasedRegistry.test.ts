// The restore slot over the real registry plus one synthetic alias row over `hideChatIcon`: the later row of a holder
// property is the slot of every path on it, for the real fix rows (the risky flags and the token bias list) and the synthetic one alike, and the alias rule holds.
import { describe, expect, test, vi } from 'vitest'
import { restoreSlotOf } from '../fieldAccess'
import { RESTORE_DISPLAY_ORDER, RESTORE_PATH_ORDER } from '../historyModel'
import { ALIAS_FACTS, BASE, FIX, SYNTH_ALIAS, SYNTH_BASE, UTILITY_FIX, aliasGroups, aliasRuleViolations } from './aliasRegistry.test-helpers'

vi.mock('../fieldRegistry', async (importOriginal) => {
    const { withAliasRows } = await import('./aliasRegistry.test-helpers')
    return withAliasRows(await importOriginal<typeof import('../fieldRegistry')>())
})

describe('restoreSlotOf over the aliased registry', () => {
    test('T4: the later alias is the slot of both paths, and other paths stay their own slot', () => {
        expect(restoreSlotOf(BASE)).toBe(FIX)
        expect(restoreSlotOf(FIX)).toBe(FIX)
        expect(restoreSlotOf('utilityBot')).toBe(UTILITY_FIX)
        expect(restoreSlotOf(UTILITY_FIX)).toBe(UTILITY_FIX)
        expect(restoreSlotOf(SYNTH_BASE)).toBe(SYNTH_ALIAS)
        expect(restoreSlotOf(SYNTH_ALIAS)).toBe(SYNTH_ALIAS)
        expect(restoreSlotOf('bias')).toBe('biasFix')
        expect(restoreSlotOf('biasFix')).toBe('biasFix')
        expect(restoreSlotOf('moduleLowLevelAccess')).toBe('moduleLowLevelAccess')
        expect(restoreSlotOf('desc')).toBe('desc')
    })

    test('T4: the alias groups are the twelve real pairs plus the synthetic pair, and the rule holds for them', async () => {
        // firstMessage and exampleMessage are registry rows 2 and 3, before hideChatIcon, so their pairs list first.
        expect(await aliasGroups()).toEqual([
            ['firstMessage', 'firstMessageFix'],
            ['exampleMessage', 'exampleMessageFix'],
            [SYNTH_BASE, SYNTH_ALIAS],
            ['systemPrompt', 'systemPromptFix'],
            ['replaceGlobalNote', 'replaceGlobalNoteFix'],
            ['additionalText', 'additionalTextFix'],
            ['personality', 'personalityFix'],
            ['scenario', 'scenarioFix'],
            ['depth_prompt.prompt', 'depthPromptFix'],
            [BASE, FIX],
            ['utilityBot', UTILITY_FIX],
            ['escapeOutput', 'escapeOutputFix'],
            ['bias', 'biasFix'],
        ])
        expect(await aliasRuleViolations()).toEqual([])
    })

    // Guard (#980): the display order places any alias row, synthetic ones included, directly after its base row, while the
    // stored restore order keeps the later row where the registry holds it.
    test('D4: the display order lists the synthetic alias directly after its base row, the restore order keeps it at the end', () => {
        const at = RESTORE_DISPLAY_ORDER.indexOf(SYNTH_BASE)
        expect(RESTORE_DISPLAY_ORDER[at + 1]).toBe(SYNTH_ALIAS)
        const last = RESTORE_PATH_ORDER.indexOf(SYNTH_ALIAS)
        expect(RESTORE_PATH_ORDER[last - 1]).not.toBe(SYNTH_BASE)
        expect(RESTORE_PATH_ORDER.slice(-2)[0]).toBe(SYNTH_ALIAS)
    })

    test('T4: the synthetic alias row carries every reading of the base row', () => {
        expect(ALIAS_FACTS.hideChatIconAlias).toMatchObject({ keepForeign: true, editWhenAbsent: true, absent: 'delete', holders: ['character'] })
    })
})

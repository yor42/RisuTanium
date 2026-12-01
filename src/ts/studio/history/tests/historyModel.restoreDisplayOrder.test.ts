// The restore sheet lists each field at the position of the first registry row of its alias group, while the restore ops,
// the change detection and the stored restore point keep `RESTORE_PATH_ORDER`. D1-D3 pin the display order over the real
// registry (guards of the new helper; on the base the export does not exist). PO pins the stored order: its fixture holds a
// non-alias row (`nickname`) that lies between the base row and the slot row of the system prompt alias group, so an
// iteration over the display order instead gives a different op order. PO passes before and after.
import { describe, expect, test } from 'vitest'
import { planRestorePoint, RESTORE_DISPLAY_ORDER, RESTORE_PATH_ORDER, type LiveReader, type RestorePoint, type SetPath } from '../historyModel'
import { propertyOf, restoreSlotOf } from '../fieldAccess'
import { aliasGroups } from './aliasRegistry.test-helpers'
import { asPath, textOf } from './greetingFix.records.test-helpers'

describe('D1-D3: the display order of the restore sheet', () => {
    test('D1: a permutation of the restore order that ends with the alternate first messages', () => {
        expect(RESTORE_DISPLAY_ORDER).toHaveLength(RESTORE_PATH_ORDER.length)
        expect([...RESTORE_DISPLAY_ORDER].sort()).toEqual([...RESTORE_PATH_ORDER].sort())
        expect(RESTORE_DISPLAY_ORDER[RESTORE_DISPLAY_ORDER.length - 1]).toBe('alternateGreetings')
    })

    test('D2: the literal prefix, and every alias group is contiguous in registry order at its first row', async () => {
        expect(RESTORE_DISPLAY_ORDER.slice(0, 11)).toEqual([
            'desc',
            'firstMessage', 'firstMessageFix',
            'exampleMessage', 'exampleMessageFix',
            'customModuleToggle',
            'hideChatIcon',
            'risutanium_render_when_complete',
            'note',
            'systemPrompt', 'systemPromptFix',
        ])
        const groups = await aliasGroups()
        expect(groups.length).toBeGreaterThan(10)
        for (const members of groups) {
            const at = members.map((path) => RESTORE_DISPLAY_ORDER.indexOf(path))
            expect(at.every((index) => index >= 0), members.join()).toBe(true)
            expect(at, members.join()).toEqual(at.map((_, i) => at[0] + i))
        }
    })

    test('D3: dropping every non-first group member from both orders leaves equal lists', async () => {
        const later = new Set<SetPath>()
        for (const members of await aliasGroups()) {
            for (const path of members.slice(1)) later.add(path)
        }
        const heads = (order: readonly string[]) => order.filter((path) => !later.has(asPath(path)))
        expect(heads(RESTORE_DISPLAY_ORDER)).toEqual(heads(RESTORE_PATH_ORDER))
    })
})

describe('PO: the restore ops follow the stored order, whatever the sheet shows', () => {
    const values: Record<string, string> = { desc: 'd1', systemPrompt: 's1', nickname: 'n1' }
    const live: LiveReader = {
        field: (path) => (propertyOf(path) in values ? textOf(values[propertyOf(path)]) : { had: false }),
        greetings: () => [],
        fmIndex: () => null,
    }

    test('desc, the system prompt slot and nickname restore in the order desc, nickname, systemPromptFix', () => {
        const slot = restoreSlotOf(asPath('systemPrompt'))
        const restore: RestorePoint = {
            visitId: 'v1',
            at: 1,
            fields: {
                [asPath('desc')]: { before: textOf('d0'), last: textOf('d1') },
                [slot]: { before: textOf('s0'), last: textOf('s1') },
                [asPath('nickname')]: { before: textOf('n0'), last: textOf('n1') },
            },
        }
        const plan = planRestorePoint(restore, live, new Set())
        expect(plan.ok).toBe(true)
        const paths = plan.ok ? plan.ops.filter((op) => op.op === 'set').map((op) => (op as { path: string }).path) : []
        expect(paths).toEqual(['desc', 'nickname', slot])
    })
})

/**
 * The live name source of the `.rtb` pre-export conversation confirm (`drive/exportConversations.ts`): the placeholders
 * the boot kept become the names the confirm shows. Titles: `reproducer` fails when the name source returns nothing.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import type { Database } from 'src/ts/storage/database.svelte'

const box = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => box.db as unknown as Database),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/alert'), () => ({
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/drive/exportShell'), () => ({
    confirmDuringExport: vi.fn(),
}) as unknown as typeof import('src/ts/drive/exportShell'))

import { UPSTREAM_PROMPT_NAMES_SHOWN } from 'src/ts/drive/backupUpstreamSizes'
import { confirmExportConversations, exportConversationsConfirmText, liveRtbExportConversations, unreadableConversationNames } from 'src/ts/drive/exportConversations'

const readable = (id: string) => ({ id, record: { title: 'Readable' }, turns: [] })
const placeholder = (id: string, cause: 'damaged' | 'duplicate', title?: string) => ({
    id, cause, storedEntry: { id }, ...title === undefined ? {} : { title },
})

beforeEach(() => {
    box.db = {}
})

describe('unreadableConversationNames', () => {
    test('reproducer: a damaged placeholder is named by its title', () => {
        box.db = { utilityConversations: [placeholder('a', 'damaged', 'Alpha')] }
        expect(unreadableConversationNames()).toEqual(['Alpha'])
    })

    test('reproducer: an untitled and a whitespace-only title are named as an untitled conversation', () => {
        box.db = { utilityConversations: [placeholder('a', 'damaged'), placeholder('b', 'damaged', '   ')] }
        expect(unreadableConversationNames()).toEqual([language.rtbExportConversationUntitled, language.rtbExportConversationUntitled])
    })

    test('guard: a duplicate placeholder and a readable conversation are not named, and no list names nothing', () => {
        box.db = { utilityConversations: [readable('a'), placeholder('a', 'duplicate', 'Twin'), placeholder('b', 'damaged', 'Beta')] }
        expect(unreadableConversationNames()).toEqual(['Beta'])
        box.db = {}
        expect(unreadableConversationNames()).toEqual([])
    })
})

describe('liveRtbExportConversations', () => {
    test('reproducer: its name source is the one over the page, and the confirm is the live one', () => {
        box.db = { utilityConversations: [placeholder('a', 'damaged', 'Alpha')] }
        const live = liveRtbExportConversations()
        expect(live.unreadable()).toEqual(['Alpha'])
        expect(live.confirm).toBe(confirmExportConversations)
    })
})

describe('exportConversationsConfirmText', () => {
    test('guard: no names ask nothing', () => {
        expect(exportConversationsConfirmText([])).toBeNull()
    })

    test('reproducer: the names are listed and the count is the number of names', () => {
        const text = exportConversationsConfirmText(['Alpha', 'Beta'])
        expect(text).toBe(language.rtbExportConversationsConfirm(2, ['Alpha', 'Beta']))
        expect(text).toContain('Alpha, Beta')
        expect(text).not.toContain('more')
    })

    test('reproducer: beyond the shown limit the rest is counted', () => {
        const names = Array.from({ length: UPSTREAM_PROMPT_NAMES_SHOWN + 3 }, (_, i) => `Conversation ${i}`)
        const text = exportConversationsConfirmText(names) as string
        expect(text).toContain(`Conversation ${UPSTREAM_PROMPT_NAMES_SHOWN - 1}`)
        expect(text).not.toContain(`Conversation ${UPSTREAM_PROMPT_NAMES_SHOWN},`)
        expect(text).toContain(`${names.length}`)
        expect(text).toContain('and 3 more')
    })
})

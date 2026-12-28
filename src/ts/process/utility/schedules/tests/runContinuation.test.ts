/**
 * The pure rules of a run that goes on (`runContinuation.ts`), over the real model list, the real connection judgement and a
 * real database object.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))

vi.mock('../../../../storage/database.svelte', () => ({ getDatabase: () => h.db, setDatabase: vi.fn() }))
vi.mock('../../../../stores.svelte', () => ({
    get DBState() { return { db: h.db } },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''), bodyIntercepterStore: writable(null),
}))
vi.mock('../../../../plugins/plugins.svelte', () => ({
    customProviderStore: writable([]),
    pluginV2: { providerOptions: new Map(), providers: new Map() },
}))
vi.mock('../../../../plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))
vi.mock('../../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))

import { LLMFormat } from '../../../../model/modellist'
import type { Database } from '../../../../storage/database.svelte'
import { PINNABLE_FORMATS } from '../../presetConnection'
import type { TaskPreset } from '../../taskPreset'
import type { IrisCardDraft } from '../../conversations/irisCards'
import {
    argsHashOf, argsHashOfText, continuationNote, continuedCreateNeedsYes, groupRows, namedInMessage, readStoredRun,
    repeatedChange, runFits, runFormatGoesOn, type RunRow,
} from '../runContinuation'

const HASH = 'a'.repeat(64)
const RAN: RunRow = { tool: 'folder_write', path: 'summaries/meeting.md', outcome: 'ran', args: HASH, made: true }
const DENIED: RunRow = { tool: 'folder_write', path: 'summaries/meeting.md', outcome: 'denied', byAnswer: true }

describe('the note (T24)', () => {
    const DONE_HEAD = '[Done earlier in this same task, before it waited for approval. Do not do it again:'
    const TAIL = 'Continue with what is left of the task.]'

    test('one done change and one denied change are the tested texts', () => {
        expect(continuationNote([RAN])).toBe(`[Done earlier in this same task, before it waited for approval. Do not do it again:\n- folder_write summaries/meeting.md: done\nContinue with what is left of the task.]`)
        expect(continuationNote([DENIED])).toBe('[Earlier in this same task, a change waited for approval and was not allowed. Do not try it again:\n- folder_write summaries/meeting.md: not allowed\nContinue with what is left of the task.]')
    })

    test('several changes are one line each, and a move names its source only', () => {
        expect(continuationNote([RAN, { tool: 'folder_move', path: 'inbox/report.txt', to: 'archive/report-24.txt', outcome: 'ran' }]))
            .toBe(`${DONE_HEAD}\n- folder_write summaries/meeting.md: done\n- folder_move inbox/report.txt: done\n${TAIL}`)
    })

    test('all kinds are three blocks in the order done, denied, called, with a blank line between them', () => {
        const rows: RunRow[] = [
            { tool: 'mail_send', server: 'Mail', outcome: 'called', count: 3 },
            { tool: 'folder_edit', path: 'b.md', outcome: 'denied' },
            { tool: 'folder_write', path: 'a.md', outcome: 'ran' },
        ]
        expect(continuationNote(rows)).toBe(
            `${DONE_HEAD}\n- folder_write a.md: done\n${TAIL}`
            + '\n\n[Earlier in this same task, a change waited for approval and was not allowed. Do not try it again:\n- folder_edit b.md: not allowed\nContinue with what is left of the task.]'
            + '\n\n[Called earlier in this same task, before it waited for approval. The answers were not kept. Do not repeat a call that sent or changed something:\n- mail_send Mail: called\nContinue with what is left of the task.]',
        )
        expect(continuationNote([])).toBe('')
    })

    test('a name cannot add a line or end a block, and is cut to 120 code points', () => {
        const rows: RunRow[] = [
            { tool: 'folder_write', path: 'a]\n[b\r\t c d.md', outcome: 'ran' },
            { tool: 'x\ny', server: 'M]\nail', outcome: 'called' },
        ]
        const note = continuationNote(rows)
        expect(note).toContain('\n- folder_write a   b   c d.md: done\n')
        expect(note).toContain('\n- x y M  ail: called\n')
        const long = continuationNote([{ tool: 't', path: '\u{1F600}'.repeat(200), outcome: 'ran' }])
        expect(long).toContain(`- t ${'\u{1F600}'.repeat(120)}: done`)
    })
})

describe('the note of earlier suggestions (T8)', () => {
    const HEAD = '[Suggested earlier in this same task, before it waited for approval. These suggestions are kept. Do not make them again:'
    const TAIL = 'Continue with what is left of the task.]'
    const draft = (tool: string, target: IrisCardDraft['target'], args: IrisCardDraft['args']): IrisCardDraft => ({ tool, target, args, fp: 'f' })

    test('one line per suggestion, after the other blocks, naming the target and the arguments', () => {
        const suggested = [
            draft('iris-propose-lorebook-edit', { k: 'character', id: 'C1' }, { changes: 1 }),
            draft('iris-propose-settings-edit', { k: 'settings' }, { temperature: 40 }),
        ]
        expect(continuationNote([RAN], suggested)).toBe(
            '[Done earlier in this same task, before it waited for approval. Do not do it again:\n- folder_write summaries/meeting.md: done\n' + TAIL
            + `\n\n${HEAD}\n- iris-propose-lorebook-edit C1 {"changes":1}\n- iris-propose-settings-edit settings {"temperature":40}\n${TAIL}`,
        )
        expect(continuationNote([], [])).toBe('')
    })

    test('brackets and line breaks in the arguments cannot end the block, and the arguments are cut to 400 code points', () => {
        const note = continuationNote([], [draft('iris-propose-character-edit', { k: 'character', id: 'a]\nb' }, { description: 'x]\n[y' })])
        expect(note).toBe(`${HEAD}\n- iris-propose-character-edit a  b {"description":"x \\n y"}\n${TAIL}`)
        const long = continuationNote([], [draft('t', { k: 'new-character' }, { name: '\u{1F600}'.repeat(500) })])
        expect(long).toContain(`- t new-character {"name":"${'\u{1F600}'.repeat(400 - '{"name":"'.length)}\n`)
    })
})

describe('the name in the message (T9)', () => {
    test.each<[string, string, string, boolean]>([
        ['the leaf in any case', 'summaries/Report.md', 'write REPORT.MD please', true],
        ['a path in the message', 'summaries/report.md', 'write it to summaries/report.md.', true],
        ['a full stop after it', 'report.md', 'Write report.md.', true],
        ['a Korean particle', 'report.md', 'report.md을 써줘', true],
        ['a Korean name in another Unicode form', '보고서.md', '보고서.md에 적어'.normalize('NFD'), true],
        ['inside a longer word before', 'report.md', 'write myreport.md', false],
        ['inside a longer word after', 'report.md', 'write report.mdx', false],
        ['a longer file name', 'report.md', 'write report.md.bak', false],
        ['a hyphenated name', 'report.md', 'write my-report.md', false],
        ['no extension', 'notes', 'append to notes', true],
        ['no extension inside a word', 'notes', 'footnotes', false],
        ['no extension against a file with one', 'notes', 'open notes.md', false],
        ['a later match after a wrong one', 'report.md', 'myreport.md and report.md', true],
        ['not there', 'report.md', 'write a summary', false],
        ['an empty leaf', 'folder/', 'anything', false],
    ])('%s', (_label, rel, message, named) => {
        expect(namedInMessage(rel, message)).toBe(named)
    })
})

describe('the MC-16910 rule', () => {
    const own: RunRow = { tool: 'folder_write', path: 'own.md', outcome: 'ran', made: true }
    const named: RunRow = { tool: 'folder_write', path: 'report.md', outcome: 'ran', made: true }
    const MESSAGE = 'write report.md'
    const create = { op: 'create', rels: ['other.md'] } as const

    test('a further new file of the model\'s own name needs a yes; other changes and a first such file do not', () => {
        expect(continuedCreateNeedsYes(create, MESSAGE, [own])).toBe(true)
        expect(continuedCreateNeedsYes(create, MESSAGE, [])).toBe(false)
        expect(continuedCreateNeedsYes(create, MESSAGE, [named])).toBe(false)
        expect(continuedCreateNeedsYes(create, MESSAGE, [{ tool: 'folder_write', path: 'own.md', outcome: 'ran' }])).toBe(false)
        expect(continuedCreateNeedsYes(create, MESSAGE, [{ tool: 'x', server: 's', outcome: 'called' }])).toBe(false)
        expect(continuedCreateNeedsYes({ op: 'create', rels: ['report.md'] }, MESSAGE, [own])).toBe(false)
        expect(continuedCreateNeedsYes({ op: 'replace', rels: ['other.md'] }, MESSAGE, [own])).toBe(false)
        expect(continuedCreateNeedsYes({ op: 'move', rels: ['own.md', 'other.md'] }, MESSAGE, [own])).toBe(false)
    })
})

describe('what an earlier part forbids', () => {
    const rows: RunRow[] = [
        { tool: 'folder_move', path: 'a.txt', to: 'B.txt', outcome: 'denied' },
        { tool: 'folder_write', path: 'é.md', outcome: 'ran', args: HASH },
    ]

    test('any path of a denied change, in any case and Unicode form; a done change by tool and arguments only', () => {
        for (const path of ['a.txt', 'A.TXT', 'b.txt']) {
            expect(repeatedChange('folder_write', [path], 'b'.repeat(64), rows)).toBe('denied')
            expect(repeatedChange('folder_move', ['c.txt', path], 'b'.repeat(64), rows)).toBe('denied')
        }
        expect(repeatedChange('folder_write', ['é.md'.normalize('NFD')], HASH, [{ tool: 'folder_write', path: 'é.md', outcome: 'denied' }])).toBe('denied')
        expect(repeatedChange('folder_write', ['é.md'], HASH, rows)).toBe('done')
        expect(repeatedChange('folder_edit', ['é.md'], HASH, rows)).toBeNull()
        expect(repeatedChange('folder_write', ['é.md'], 'b'.repeat(64), rows)).toBeNull()
        expect(repeatedChange('folder_write', ['é.md'], null, rows)).toBeNull()
    })

    test('equal arguments in another key order hash alike; arguments that are not plain data have no hash', () => {
        expect(argsHashOf({ path: 'a', text: 'b' })).toBe(argsHashOf({ text: 'b', path: 'a' }))
        expect(argsHashOf({ path: 'a', text: 'b' })).not.toBe(argsHashOf({ path: 'a', text: 'c' }))
        expect(argsHashOf({ path: 'a', text: 'b' })).toBe(argsHashOfText('{"path":"a","text":"b"}'))
        expect(argsHashOf({ get path() { return 'a' } })).toBeNull()
    })
})

describe('the run member', () => {
    const run = { asked: 1, rounds: 2, covers: 0, rows: [RAN, DENIED, { tool: 'mail', server: 'Mail', outcome: 'called', count: 2 }] }

    test('a usable member is read, unknown members ignored and a question number above 3 kept', () => {
        expect(readStoredRun(run)).toEqual(run)
        expect(readStoredRun({ ...run, asked: 7, later: 1, rows: [{ ...RAN, later: 1 }] })).toEqual({ ...run, asked: 7, rows: [RAN] })
    })

    test.each<[string, unknown]>([
        ['a text', 'x'], ['question 0', { ...run, asked: 0 }], ['rounds missing', { asked: 1, covers: 0, rows: [] }],
        ['covers negative', { ...run, covers: -1 }], ['rows no list', { ...run, rows: {} }], ['no tool', { ...run, rows: [{ ...RAN, tool: '' }] }],
        ['an unknown outcome', { ...run, rows: [{ ...RAN, outcome: 'sent' }] }], ['no server', { ...run, rows: [{ tool: 'x', outcome: 'called' }] }],
        ['count 0', { ...run, rows: [{ tool: 'x', server: 's', outcome: 'called', count: 0 }] }], ['no path', { ...run, rows: [{ tool: 'x', outcome: 'ran' }] }],
        ['args on a denied row', { ...run, rows: [{ ...DENIED, args: HASH }] }], ['args no hash', { ...run, rows: [{ ...RAN, args: 'x' }] }],
        ['made false', { ...run, rows: [{ ...RAN, made: false }] }], ['byAnswer 1', { ...run, rows: [{ ...RAN, byAnswer: 1 }] }],
    ])('%s makes the member unusable', (_label, value) => {
        expect(readStoredRun(value)).toBeNull()
    })

    test('the limit is 16 KiB of the serialized member', () => {
        const sized = (length: number) => ({ asked: 1, rounds: 0, covers: 0, rows: [{ tool: 't', path: 'p'.repeat(length), outcome: 'ran' as const }] })
        const base = JSON.stringify(sized(0)).length
        expect(runFits(sized(16 * 1024 - base))).toBe(true)
        expect(runFits(sized(16 * 1024 - base + 1))).toBe(false)
    })

    test('calls of one tool of one server are one row with their count', () => {
        const call: RunRow = { tool: 'send', server: 'Mail', outcome: 'called' }
        const rows: RunRow[] = [call, RAN, { ...call, count: 2 }, { ...call, server: 'Other' }]
        expect(groupRows(rows)).toEqual([{ ...call, count: 3 }, RAN, { ...call, server: 'Other' }])
        expect(rows[0]).toEqual(call)
    })
})

describe('the tested request formats (T25)', () => {
    const TESTED: number[] = [LLMFormat.Anthropic, LLMFormat.GoogleCloud, LLMFormat.OpenAICompatible, LLMFormat.OpenAIResponseAPI]
    const FORMATS = Object.values(LLMFormat).filter((value) => typeof value === 'number')

    function base(): Record<string, unknown> {
        return {
            connections: [
                { id: 'c-proxy', name: 'Proxy', provider: 'reverse_proxy', key: '', url: 'https://proxy.example/v1' },
                { id: 'c-pin', name: 'Pinned', provider: 'reverse_proxy', key: '', url: 'https://pinned.example/v1' },
                { id: 'c-custom', name: 'Custom', provider: 'custom', key: '', url: 'https://custom.example/v1' },
            ],
            proxyConnectionId: 'c-proxy', customProxyRequestModel: 'proxy-model', customAPIFormat: LLMFormat.OpenAICompatible,
            customModels: [{ id: 'xcustom:::m', name: 'm', internalId: 'm-model', format: LLMFormat.OpenAICompatible, connectionId: 'c-custom', flags: [], tokenizer: 0, params: '' }],
            openrouterRequestModel: 'or/a', nanogptRequestModel: 'nano/a', ollamaModel: 'l', ollamaCloudModel: 'lc',
            taskPresets: [],
            utilityAssistants: [],
        }
    }

    let made = 0
    const preset = (extra: Record<string, unknown> = {}): TaskPreset => {
        made += 1
        const each = { id: `p${made}`, name: 'P', instructions: 'i', model: 'reverse_proxy', ...extra } as TaskPreset
        // A pin is judged only for a preset the database still holds.
        ;(h.db.taskPresets as TaskPreset[]).push(each)
        return each
    }
    const db = () => h.db as unknown as Database

    beforeEach(() => {
        for (const key of Object.keys(h.db)) {
            delete h.db[key]
        }
        Object.assign(h.db, base())
    })

    test('the enum is read whole', () => {
        expect(FORMATS.length).toBeGreaterThan(20)
    })

    test.each(FORMATS)('format %i, as the global route, a custom model and a preset\'s own connection', (format) => {
        const expected = TESTED.includes(format)
        h.db.customAPIFormat = format
        expect(runFormatGoesOn(db(), preset())).toBe(expected)
        ;(h.db.customModels as { format: number }[])[0].format = format
        expect(runFormatGoesOn(db(), preset({ model: 'xcustom:::m' }))).toBe(expected)
        h.db.customAPIFormat = LLMFormat.Mistral
        // A connection cannot carry every format; one it cannot carry is a refused pin, which never runs.
        expect(runFormatGoesOn(db(), preset({ connectionId: 'c-pin', proxyRequestModel: 'pin', proxyFormat: format }))).toBe(expected && PINNABLE_FORMATS.includes(format))
    })

    test('a preset with its own Mistral connection is judged by it, not by the global route', () => {
        h.db.customAPIFormat = LLMFormat.Anthropic
        expect(runFormatGoesOn(db(), preset({ connectionId: 'c-pin', proxyRequestModel: 'pin', proxyFormat: LLMFormat.Mistral }))).toBe(false)
    })

    test('a model of the list follows its own format, and a refused pin does not go on', () => {
        expect(runFormatGoesOn(db(), preset({ model: 'gpt4o' }))).toBe(true)
        expect(runFormatGoesOn(db(), preset({ model: 'mistral-large-latest' }))).toBe(false)
        expect(runFormatGoesOn(db(), preset({ connectionId: 'gone', proxyFormat: LLMFormat.Anthropic }))).toBe(false)
    })
})

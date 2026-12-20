/**
 * `createAssistantFromCharacter` and `checkCharacterImage`: the snapshot create. Characters come from `createBlankChar()` with
 * fields filled as an import fills them, and the selection is built from the real mapping. Image bytes come from
 * `imageHeader.testKit`. The decoder, the canvas and the asset store are fakes: the fake store keys files by the SHA-256 of the
 * stored bytes (`assets/<hex>.<ext>`) like `saveAsset`, so identical prepared bytes share a key. A pass here says nothing about a
 * WebView decoder or the native store. All of this is new API, so each test is a guard; the scratch mutants named in the plan are
 * the evidence that each can fail. Every failure test checks that no saved key is referenced and, where nothing else changed the
 * list, that the live list is the same reference and JSON-equal to its state before the call.
 */
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../translator/translator', () => ({}))
vi.mock('../../../../parser/parser.svelte', () => ({ risuChatParser: vi.fn() }))
vi.mock('../../../modules', () => ({ moduleUpdate: vi.fn() }))

const hooks = vi.hoisted(() => ({
    factoryLoads: 0,
    prepareCalls: 0,
    prepare: null as null | ((real: (...args: unknown[]) => Promise<unknown>, args: unknown[]) => Promise<unknown>),
}))
vi.mock('../assistantImages', async (importOriginal) => {
    hooks.factoryLoads += 1
    const real = await importOriginal<typeof import('../assistantImages')>()
    return {
        ...real,
        prepareAssistantImage: (...args: Parameters<typeof real.prepareAssistantImage>) => {
            hooks.prepareCalls += 1
            const call = real.prepareAssistantImage as unknown as (...rest: unknown[]) => Promise<unknown>
            return (hooks.prepare === null ? call(...args) : hooks.prepare(call, args)) as ReturnType<typeof real.prepareAssistantImage>
        },
    }
})

import { createBlankChar } from '../../../../characters'
import { CARD_IMAGE_MAX_SOURCE_BYTES as SOURCE_MAX_BYTES } from '../../../../chatCardReadGate'
import { getUncleanablesSync } from '../../../../globalApi.svelte'
import { animatedWebp, ascii, bytesOf, gif, png } from '../../../../media/imageHeader.testKit'
import type { character, Database } from '../../../../storage/database.svelte'
import { DBState } from '../../../../stores.svelte'
import { MAX_ASSISTANT_STATE_IMAGES, MAX_ASSISTANTS } from '../assistantModel'
import { composePersona, mapCharacterToAssistant } from '../assistantFromCharacter'
import type { AssistantImageExt } from '../assistantImages'
import { checkCharacterImage, createAssistantFromCharacter, type SnapshotDeps, type SnapshotSelection } from '../assistantSnapshotCreate'
import { createAssistant, renameAssistant } from '../assistantStore'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const FRAME = (width: number, height: number) => ({ left: 0, top: 0, width, height })
const BAD_DECODE = png({ width: 7, height: 7 })

function sha(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex')
}

function keyOf(bytes: Uint8Array, ext: string): string {
    return `assets/${sha(bytes)}.${ext}`
}

function baseOf(key: string): string {
    return key.slice(key.lastIndexOf('/') + 1)
}

function sizeOf(bytes: Uint8Array): { width: number, height: number } {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (bytes[0] === 0x89) {
        return { width: view.getUint32(16), height: view.getUint32(20) }
    }
    if (bytes[0] === 0x47) {
        return { width: view.getUint16(6, true), height: view.getUint16(8, true) }
    }
    if (bytes[0] === 0x52) {
        const le24 = (at: number) => bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)
        return { width: le24(24) + 1, height: le24(27) + 1 }
    }
    return { width: 10, height: 10 }
}

interface Rig {
    sources: Map<string, Uint8Array | 'throw'>
    files: Map<string, Uint8Array>
    loads: string[]
    saves: string[]
    saveAttempts: number
    decodes: number
    /** Replaces the result of load number `n` (1-based) when it returns something other than undefined. */
    onLoad?: (n: number, key: string) => Uint8Array | null | 'throw' | undefined
    /** Runs at decode number `n`; returning true makes that decode fail. */
    onDecode?: (n: number) => boolean | void
    /** Makes save number `n` throw before anything is stored. */
    failSaveAt?: number
    /** Runs after save number `n` stored its file. */
    afterSave?: (n: number, key: string) => void
    deps: SnapshotDeps
}

function rig(): Rig {
    const state: Rig = {
        sources: new Map(),
        files: new Map(),
        loads: [],
        saves: [],
        saveAttempts: 0,
        decodes: 0,
        deps: {
            load: async (key) => {
                state.loads.push(key)
                const override = state.onLoad?.(state.loads.length, key)
                if (override !== undefined) {
                    if (override === 'throw') {
                        throw new Error('read failed')
                    }
                    return override
                }
                const found = state.sources.get(key)
                if (found === 'throw') {
                    throw new Error('read failed')
                }
                return found ?? null
            },
            image: {
                decode: async (blob) => {
                    state.decodes += 1
                    const bytes = new Uint8Array(await blob.arrayBuffer())
                    const failed = state.onDecode?.(state.decodes) === true
                    if (failed || (bytes.length === BAD_DECODE.length && bytes.every((byte, at) => byte === BAD_DECODE[at]))) {
                        return null
                    }
                    return { source: bytes as unknown as CanvasImageSource, ...sizeOf(bytes), release: () => { } }
                },
                draw: (source) => ({
                    opaque: true,
                    encode: () => new Uint8Array(source as unknown as Uint8Array),
                    release: () => { },
                }),
                save: async (bytes: Uint8Array, ext: AssistantImageExt) => {
                    state.saveAttempts += 1
                    const n = state.saveAttempts
                    if (state.failSaveAt === n) {
                        throw new Error('disk full')
                    }
                    const key = keyOf(bytes, ext)
                    state.files.set(key, bytes)
                    state.saves.push(key)
                    state.afterSave?.(n, key)
                    return key
                },
            },
        },
    }
    return state
}

/** Registers source bytes under their content-addressed key, as an import's saved asset has one. */
function source(r: Rig, bytes: Uint8Array, ext = 'png'): string {
    const key = keyOf(bytes, ext)
    r.sources.set(key, bytes)
    return key
}

const still = (width: number) => png({ width, height: 20 })

function selection(over: Partial<SnapshotSelection> = {}): SnapshotSelection {
    return { presetId: 'p-1', name: 'Mira', persona: 'P', icon: null, states: [], ...over }
}

function list(): Array<Record<string, unknown>> {
    return DBState.db.utilityAssistants as unknown as Array<Record<string, unknown>>
}

function recordOf(id: string): Record<string, unknown> {
    return list().find((entry) => entry.id === id)!
}

function kept(): Set<string> {
    return new Set(getUncleanablesSync(DBState.db))
}

interface Capture {
    reference: unknown
    json: string | undefined
}

function capture(): Capture {
    return { reference: DBState.db.utilityAssistants, json: JSON.stringify(DBState.db.utilityAssistants) }
}

/** The failure postcondition: the live list is untouched and nothing the create saved is referenced. */
function expectNoReference(before: Capture, r: Rig): void {
    expect(DBState.db.utilityAssistants).toBe(before.reference)
    expect(JSON.stringify(DBState.db.utilityAssistants)).toBe(before.json)
    const live = kept()
    for (const key of r.files.keys()) {
        expect(live.has(baseOf(key)), key).toBe(false)
    }
}

function page(): void {
    DBState.db = {
        taskPresets: [
            { id: 'p-1', name: 'One', instructions: 'x', model: 'm' },
            { id: 'p-2', name: 'Two', instructions: 'x', model: 'm' },
        ],
        characters: [],
    } as unknown as Database
    expect(createAssistant({ presetId: 'p-1', name: 'Neighbour' }).ok).toBe(true)
}

function blank(fields: Partial<character> = {}): character {
    return Object.assign(createBlankChar(), fields)
}

const signal = () => new AbortController().signal

beforeEach(() => {
    page()
    hooks.prepare = null
    hooks.prepareCalls = 0
})
afterEach(() => {
    DBState.db = {} as unknown as Database
})

describe('T9: a text-only create', () => {
    // First in the file: the image module has not been loaded by anything else yet when this runs.
    test('writes one record and loads, prepares and saves nothing, and does not load the image module', async () => {
        const r = rig()
        const before = list()
        const result = await createAssistantFromCharacter(selection({ name: '  Mira  ', persona: 'D\n\nP' }), signal())
        expect(result.ok).toBe(true)
        const id = (result as { id: string }).id
        expect(result).toEqual({ ok: true, id, skipped: [] })
        expect(Object.keys(recordOf(id)).sort()).toEqual(['id', 'name', 'persona', 'presetId', 'v'])
        expect(recordOf(id)).toMatchObject({ v: 1, presetId: 'p-1', name: 'Mira', persona: 'D\n\nP' })
        expect(list()).toHaveLength(before.length + 1)
        expect(list()[0]).toBe(before[0])
        expect(r.loads).toEqual([])
        expect(r.saveAttempts).toBe(0)
        expect(hooks.prepareCalls).toBe(0)
        expect(hooks.factoryLoads).toBe(0)
    })

    test('the record carries the chosen text literally and no excluded field of the character', async () => {
        const char = blank({
            name: 'Mira',
            desc: '{{char}} {{random::a::b}} <script>x</script>',
            personality: 'p',
            scenario: 'CANARY-scenario',
            systemPrompt: 'CANARY-systemPrompt',
            creatorNotes: 'CANARY-creatorNotes',
            firstMessage: 'CANARY-firstMessage',
            exampleMessage: 'CANARY-exampleMessage',
            notes: 'CANARY-notes',
            backgroundHTML: 'CANARY-backgroundHTML',
            creator: 'CANARY-creator',
            chaId: 'CANARY-chaId',
        })
        const mapping = mapCharacterToAssistant(char)
        const result = await createAssistantFromCharacter(selection({ name: mapping.name, persona: composePersona(mapping.persona) }), signal())
        expect(result.ok).toBe(true)
        const record = recordOf((result as { id: string }).id)
        expect(record.persona).toBe('{{char}} {{random::a::b}} <script>x</script>\n\np')
        expect(JSON.stringify(list())).not.toContain('CANARY')
        expect(Object.keys(record).sort()).toEqual(['id', 'name', 'persona', 'presetId', 'v'])
    })
})

describe('T10: images that cannot be used are skipped and reported', () => {
    test('an unsupported image between two good ones does not stop either, and every skip reason is reported in order', async () => {
        const r = rig()
        const good1 = source(r, still(20))
        const unsupported = source(r, bytesOf(ascii('BM'), new Array<number>(64).fill(1)))
        const good2 = source(r, still(30))
        const oversize = source(r, new Uint8Array(SOURCE_MAX_BYTES + 1), 'bin')
        const undecodable = source(r, BAD_DECODE)
        const huge = source(r, png({ width: 5000, height: 4000 }))
        const missing = `assets/${'e'.repeat(64)}.png`
        const throwing = `assets/${'f'.repeat(64)}.png`
        r.sources.set(throwing, 'throw')
        const states = [
            { name: 'unsupported', key: unsupported },
            { name: 'good2', key: good2 },
            { name: 'oversize', key: oversize },
            { name: 'undecodable', key: undecodable },
            { name: 'huge', key: huge },
            { name: 'missing', key: missing },
            { name: 'throwing', key: throwing },
            { name: 'badkey', key: 'not-a-key' },
        ]
        const result = await createAssistantFromCharacter(selection({ icon: good1, states }), signal(), r.deps)
        expect(result.ok).toBe(true)
        const record = recordOf((result as { id: string }).id)
        expect(Object.keys(record.states as object)).toEqual(['good2'])
        expect(r.files.has(record.icon as string)).toBe(true)
        expect(r.files.has((record.states as Record<string, string>).good2)).toBe(true)
        expect(r.files.size).toBe(2)
        expect((result as { skipped: unknown }).skipped).toEqual([
            { slot: 'state', key: unsupported, name: 'unsupported', reason: 'unsupported' },
            { slot: 'state', key: oversize, name: 'oversize', reason: 'source-too-large' },
            { slot: 'state', key: undecodable, name: 'undecodable', reason: 'undecodable' },
            { slot: 'state', key: huge, name: 'huge', reason: 'too-many-pixels' },
            { slot: 'state', key: missing, name: 'missing', reason: 'missing' },
            { slot: 'state', key: throwing, name: 'throwing', reason: 'missing' },
            { slot: 'state', key: 'not-a-key', name: 'badkey', reason: 'bad-key' },
        ])
        expect(r.loads).not.toContain('not-a-key')
        const live = kept()
        for (const key of r.files.keys()) {
            expect(live.has(baseOf(key))).toBe(true)
        }
    })

    test('an icon that is skipped leaves the icon off and the states in', async () => {
        const r = rig()
        const good = source(r, still(20))
        const result = await createAssistantFromCharacter(selection({ icon: `assets/${'9'.repeat(64)}.png`, states: [{ name: 'idle', key: good }] }), signal(), r.deps)
        expect(result.ok).toBe(true)
        const record = recordOf((result as { id: string }).id)
        expect(Object.hasOwn(record, 'icon')).toBe(false)
        expect(Object.keys(record.states as object)).toEqual(['idle'])
        expect((result as { skipped: unknown }).skipped).toEqual([{ slot: 'icon', key: `assets/${'9'.repeat(64)}.png`, reason: 'missing' }])
    })

    test('a key-form file that is not an image is unsupported and nothing is saved', async () => {
        const r = rig()
        const zip = source(r, bytesOf([0x50, 0x4b, 3, 4], new Array<number>(80).fill(2)), 'zip')
        const result = await createAssistantFromCharacter(selection({ states: [{ name: 'idle', key: zip }] }), signal(), r.deps)
        expect(result.ok).toBe(true)
        expect((result as { skipped: unknown }).skipped).toEqual([{ slot: 'state', key: zip, name: 'idle', reason: 'unsupported' }])
        expect(r.saveAttempts).toBe(0)
        expect(Object.hasOwn(recordOf((result as { id: string }).id), 'states')).toBe(false)
    })

    test('bytes that arrive as a Node Buffer are used; a zero-length load is missing', async () => {
        const r = rig()
        const bytes = still(25)
        const key = keyOf(bytes, 'png')
        r.sources.set(key, Buffer.from(bytes))
        const empty = `assets/${'d'.repeat(64)}.png`
        r.sources.set(empty, new Uint8Array(0))
        const result = await createAssistantFromCharacter(selection({ icon: key, states: [{ name: 'empty', key: empty }] }), signal(), r.deps)
        expect(result.ok).toBe(true)
        expect(r.files.size).toBe(1)
        expect(recordOf((result as { id: string }).id).icon).toBeDefined()
        expect((result as { skipped: unknown }).skipped).toEqual([{ slot: 'state', key: empty, name: 'empty', reason: 'missing' }])
    })

    test('a load that returns nothing after the first image succeeded skips only that image', async () => {
        const r = rig()
        const a = source(r, still(21))
        const b = source(r, still(22))
        const c = source(r, still(23))
        r.onLoad = (n) => (n === 2 ? null : undefined)
        const result = await createAssistantFromCharacter(selection({ icon: a, states: [{ name: 'b', key: b }, { name: 'c', key: c }] }), signal(), r.deps)
        expect(result.ok).toBe(true)
        expect((result as { skipped: unknown }).skipped).toEqual([{ slot: 'state', key: b, name: 'b', reason: 'missing' }])
        expect(Object.keys(recordOf((result as { id: string }).id).states as object)).toEqual(['c'])
        expect(r.files.size).toBe(2)
    })

    test('the same source chosen for the icon and a state is saved under one key that both refer to', async () => {
        const r = rig()
        const same = source(r, still(24))
        const result = await createAssistantFromCharacter(selection({ icon: same, states: [{ name: 'idle', key: same }] }), signal(), r.deps)
        expect(result.ok).toBe(true)
        const record = recordOf((result as { id: string }).id)
        expect((record.states as Record<string, string>).idle).toBe(record.icon)
        expect(r.files.size).toBe(1)
        expect(r.saveAttempts).toBe(2)
    })

    test('an animated WebP within the caps is stored as it is under its own extension', async () => {
        const r = rig()
        const key = source(r, animatedWebp(16, 16, [10, 10]), 'webp')
        const result = await createAssistantFromCharacter(selection({ states: [{ name: 'idle', key }] }), signal(), r.deps)
        expect(result.ok).toBe(true)
        expect((recordOf((result as { id: string }).id).states as Record<string, string>).idle).toBe(key)
    })
})

describe('T11: a failed save', () => {
    test('a save that throws mid-way returns save-failed, writes no record and leaves the earlier file unreferenced', async () => {
        const r = rig()
        const a = source(r, still(21))
        const b = source(r, still(22))
        const c = source(r, still(23))
        r.failSaveAt = 2
        const before = capture()
        const result = await createAssistantFromCharacter(selection({ icon: a, states: [{ name: 'b', key: b }, { name: 'c', key: c }] }), signal(), r.deps)
        expect(result).toMatchObject({ ok: false, reason: 'save-failed' })
        expect((result as { error: unknown }).error).toBeInstanceOf(Error)
        expect(r.files.size).toBe(1)
        expect(r.loads).toEqual([a, b])
        expectNoReference(before, r)
    })
})

describe('T12: the write reads the live list and preset after the saves', () => {
    async function withOneImage(r: Rig): Promise<SnapshotSelection> {
        return selection({ icon: source(r, still(21)) })
    }

    test('an assistant created while the saves ran survives the write', async () => {
        const r = rig()
        const chosen = await withOneImage(r)
        let other = ''
        r.afterSave = () => {
            const made = createAssistant({ presetId: 'p-1', name: 'Concurrent' })
            other = (made as { id: string }).id
        }
        const before = list().length
        const result = await createAssistantFromCharacter(chosen, signal(), r.deps)
        expect(result.ok).toBe(true)
        expect(list()).toHaveLength(before + 2)
        expect(recordOf(other)).toMatchObject({ name: 'Concurrent' })
        expect(recordOf((result as { id: string }).id)).toBeDefined()
    })

    test('a list that filled up while the saves ran refuses the write as limit', async () => {
        const r = rig()
        const chosen = await withOneImage(r)
        r.afterSave = () => {
            while (list().length < MAX_ASSISTANTS) {
                createAssistant({ presetId: 'p-1' })
            }
        }
        const result = await createAssistantFromCharacter(chosen, signal(), r.deps)
        expect(result).toEqual({ ok: false, reason: 'limit' })
        expect(list()).toHaveLength(MAX_ASSISTANTS)
        for (const key of r.files.keys()) {
            expect(kept().has(baseOf(key))).toBe(false)
        }
    })

    test('a preset deleted while the saves ran refuses the write as preset-gone', async () => {
        const r = rig()
        const chosen = await withOneImage(r)
        const before = capture()
        r.afterSave = () => {
            DBState.db.taskPresets = DBState.db.taskPresets.filter((preset) => preset.id !== 'p-1')
        }
        const result = await createAssistantFromCharacter(chosen, signal(), r.deps)
        expect(result).toEqual({ ok: false, reason: 'preset-gone' })
        expectNoReference(before, r)
    })

    test('a container replaced while the saves ran refuses the write as container and is kept as stored', async () => {
        const r = rig()
        const chosen = await withOneImage(r)
        r.afterSave = () => {
            DBState.db.utilityAssistants = { v: 9, keep: [1] } as unknown as typeof DBState.db.utilityAssistants
        }
        const result = await createAssistantFromCharacter(chosen, signal(), r.deps)
        expect(result).toEqual({ ok: false, reason: 'container' })
        expect(DBState.db.utilityAssistants as unknown).toEqual({ v: 9, keep: [1] })
    })

    test('a refusal found before any load returns without loading, preparing or saving', async () => {
        const r = rig()
        const key = source(r, still(21))
        const before = capture()
        expect(await createAssistantFromCharacter(selection({ presetId: 'gone', icon: key }), signal(), r.deps)).toEqual({ ok: false, reason: 'preset-gone' })
        DBState.db.utilityAssistants = { v: 9 } as unknown as typeof DBState.db.utilityAssistants
        expect(await createAssistantFromCharacter(selection({ icon: key }), signal(), r.deps)).toEqual({ ok: false, reason: 'container' })
        DBState.db.utilityAssistants = before.reference as typeof DBState.db.utilityAssistants
        while (list().length < MAX_ASSISTANTS) {
            createAssistant({ presetId: 'p-1' })
        }
        expect(await createAssistantFromCharacter(selection({ icon: key }), signal(), r.deps)).toEqual({ ok: false, reason: 'limit' })
        expect(r.loads).toEqual([])
        expect(r.saveAttempts).toBe(0)
        expect(hooks.prepareCalls).toBe(0)
    })
})

describe('T13: cancel at each stage', () => {
    function three(r: Rig): SnapshotSelection {
        return selection({
            icon: source(r, still(21)),
            states: [{ name: 'b', key: source(r, still(22)) }, { name: 'c', key: source(r, still(23)) }],
        })
    }

    test('a signal that is already aborted does nothing at all', async () => {
        const r = rig()
        const chosen = three(r)
        const controller = new AbortController()
        controller.abort()
        const before = capture()
        expect(await createAssistantFromCharacter(chosen, controller.signal, r.deps)).toEqual({ ok: false, reason: 'aborted' })
        expect(r.loads).toEqual([])
        expect(r.saveAttempts).toBe(0)
        expect(hooks.prepareCalls).toBe(0)
        expectNoReference(before, r)
    })

    test.each([1, 2, 3])('an abort during load %i stops every later load, prepare and save and writes no record', async (k) => {
        const r = rig()
        const chosen = three(r)
        const controller = new AbortController()
        r.onLoad = (n) => {
            if (n === k) {
                controller.abort()
            }
            return undefined
        }
        const before = capture()
        expect(await createAssistantFromCharacter(chosen, controller.signal, r.deps)).toEqual({ ok: false, reason: 'aborted' })
        expect(r.loads).toHaveLength(k)
        expect(r.saveAttempts).toBe(k - 1)
        expect(hooks.prepareCalls).toBeLessThanOrEqual(k)
        expectNoReference(before, r)
    })

    test.each([1, 2, 3])('an abort during decode %i stops every later load, prepare and save and writes no record', async (k) => {
        const r = rig()
        const chosen = three(r)
        const controller = new AbortController()
        r.onDecode = (n) => {
            if (n === k) {
                controller.abort()
                return true
            }
        }
        const before = capture()
        expect(await createAssistantFromCharacter(chosen, controller.signal, r.deps)).toEqual({ ok: false, reason: 'aborted' })
        expect(r.loads).toHaveLength(k)
        expect(hooks.prepareCalls).toBe(k)
        expect(r.saveAttempts).toBe(k - 1)
        expectNoReference(before, r)
    })

    test.each([1, 2, 3])('an abort right after save %i stops every later load, prepare and save and writes no record', async (k) => {
        const r = rig()
        const chosen = three(r)
        const controller = new AbortController()
        r.afterSave = (n) => {
            if (n === k) {
                controller.abort()
            }
        }
        const before = capture()
        expect(await createAssistantFromCharacter(chosen, controller.signal, r.deps)).toEqual({ ok: false, reason: 'aborted' })
        expect(r.loads).toHaveLength(k)
        expect(hooks.prepareCalls).toBe(k)
        expect(r.saveAttempts).toBe(k)
        expect(r.files.size).toBe(k)
        expectNoReference(before, r)
    })

    test('a prepare that reports aborted without the signal firing ends the create with no later load, prepare or save', async () => {
        const r = rig()
        const chosen = three(r)
        hooks.prepare = async () => ({ ok: false, reason: 'aborted' })
        const before = capture()
        expect(await createAssistantFromCharacter(chosen, signal(), r.deps)).toEqual({ ok: false, reason: 'aborted' })
        expect(r.loads).toHaveLength(1)
        expect(hooks.prepareCalls).toBe(1)
        expect(r.saveAttempts).toBe(0)
        expectNoReference(before, r)
    })

    test('a prepare that reports aborted after a good first image keeps the first file unreferenced and stops', async () => {
        const r = rig()
        const chosen = three(r)
        hooks.prepare = async (real, args) => (hooks.prepareCalls === 2 ? { ok: false, reason: 'aborted' } : real(...args))
        const before = capture()
        expect(await createAssistantFromCharacter(chosen, signal(), r.deps)).toEqual({ ok: false, reason: 'aborted' })
        expect(r.loads).toHaveLength(2)
        expect(r.saveAttempts).toBe(1)
        expectNoReference(before, r)
    })

    test('an abort during the load of a last image that is then skipped still stops the create before the write', async () => {
        const r = rig()
        const good = source(r, still(21))
        const last = `assets/${'c'.repeat(64)}.png`
        const controller = new AbortController()
        r.onLoad = (_n, key) => {
            if (key === last) {
                controller.abort()
                return null
            }
            return undefined
        }
        const before = capture()
        expect(await createAssistantFromCharacter(selection({ icon: good, states: [{ name: 'last', key: last }] }), controller.signal, r.deps)).toEqual({ ok: false, reason: 'aborted' })
        expect(r.saveAttempts).toBe(1)
        expectNoReference(before, r)
    })
})

describe('T14: two snapshots from one character', () => {
    test('get distinct new ids and their own records, sharing the content-addressed keys', async () => {
        const r = rig()
        const char = blank({ chaId: 'cha-fixed', name: 'Mira', desc: 'D', image: source(r, still(21)), emotionImages: [['idle', source(r, still(22))]] })
        const mapping = mapCharacterToAssistant(char)
        const chosen = (presetId: string): SnapshotSelection => ({
            presetId,
            name: mapping.name,
            persona: composePersona(mapping.persona),
            icon: mapping.portrait!.key,
            states: mapping.states.map(({ name, key }) => ({ name, key })),
        })
        const one = await createAssistantFromCharacter(chosen('p-1'), signal(), r.deps)
        const two = await createAssistantFromCharacter(chosen('p-2'), signal(), r.deps)
        expect(one.ok && two.ok).toBe(true)
        const idOne = (one as { id: string }).id
        const idTwo = (two as { id: string }).id
        expect(idOne).not.toBe(idTwo)
        for (const id of [idOne, idTwo]) {
            expect(id).toMatch(UUID_V4)
            expect(id).not.toBe('cha-fixed')
        }
        expect(recordOf(idOne).icon).toBe(recordOf(idTwo).icon)
        expect(recordOf(idOne).states).toEqual(recordOf(idTwo).states)
        expect(recordOf(idOne).presetId).toBe('p-1')
        expect(recordOf(idTwo).presetId).toBe('p-2')
        expect(JSON.stringify(recordOf(idOne))).not.toContain('cha-fixed')
        const untouched = JSON.stringify(recordOf(idTwo))
        expect(renameAssistant(idOne, 'Renamed').ok).toBe(true)
        expect(JSON.stringify(recordOf(idTwo))).toBe(untouched)
        expect(recordOf(idOne).name).toBe('Renamed')
    })

    test('the source character is deep-equal before and after a create', async () => {
        const r = rig()
        const char = blank({ chaId: 'cha-fixed', name: 'Mira', desc: 'D', image: source(r, still(21)), emotionImages: [['idle', source(r, still(22))]] })
        DBState.db.characters = [char]
        const before = structuredClone(char)
        const mapping = mapCharacterToAssistant(char)
        const result = await createAssistantFromCharacter(selection({ icon: mapping.portrait!.key, states: [{ name: 'idle', key: mapping.states[0].key }] }), signal(), r.deps)
        expect(result.ok).toBe(true)
        expect(char).toEqual(before)
        expect(DBState.db.characters).toEqual([before])
    })
})

describe('T15: deleting the source', () => {
    test('keeps two snapshots and their keys in the keep-set, an animated passthrough key included', async () => {
        const r = rig()
        const portrait = source(r, still(21))
        const animated = source(r, gif(16, 16, [FRAME(16, 16), FRAME(16, 16)]), 'gif')
        const spare = `assets/${'b'.repeat(64)}.png`
        const char = blank({ image: portrait, emotionImages: [['run', animated], ['spare', spare]] })
        DBState.db.characters = [char]
        expect(kept().has(baseOf(portrait))).toBe(true)
        expect(kept().has(baseOf(spare))).toBe(true)

        const result = await createAssistantFromCharacter(selection({ icon: portrait, states: [{ name: 'run', key: animated }] }), signal(), r.deps)
        expect(result.ok).toBe(true)
        const record = recordOf((result as { id: string }).id)
        expect((record.states as Record<string, string>).run).toBe(animated)
        const second = await createAssistantFromCharacter(selection({ icon: portrait, states: [{ name: 'run', key: animated }] }), signal(), r.deps)
        expect(second.ok).toBe(true)
        const secondRecord = recordOf((second as { id: string }).id)
        expect((second as { id: string }).id).not.toBe((result as { id: string }).id)

        DBState.db.characters = []
        const live = kept()
        expect(live.has(baseOf(spare)), 'the walk ran: the character\'s own keys are gone').toBe(false)
        expect(live.has(baseOf(portrait))).toBe(false)
        expect(live.has(baseOf(record.icon as string))).toBe(true)
        expect(live.has(baseOf(animated))).toBe(true)
        expect(recordOf((result as { id: string }).id)).toBe(record)
        expect(recordOf((second as { id: string }).id)).toBe(secondRecord)
        expect(secondRecord.icon).toBe(record.icon)
    })
})

describe('T16: selection limits are checked before any load', () => {
    const key = `assets/${'a'.repeat(64)}.png`
    const states = (names: string[]) => names.map((name) => ({ name, key }))

    test('more than the state limit is refused as state-limit and exactly the limit is accepted', async () => {
        const r = rig()
        const many = Array.from({ length: MAX_ASSISTANT_STATE_IMAGES + 1 }, (_, at) => `s${at}`)
        expect(await createAssistantFromCharacter(selection({ states: states(many) }), signal(), r.deps)).toEqual({ ok: false, reason: 'state-limit' })
        expect(r.loads).toEqual([])
        const exact = await createAssistantFromCharacter(selection({ states: states(many.slice(0, MAX_ASSISTANT_STATE_IMAGES)) }), signal(), r.deps)
        expect(exact.ok).toBe(true)
        expect(r.loads).toHaveLength(MAX_ASSISTANT_STATE_IMAGES)
    })

    test('a name that is not valid or is repeated refuses the whole create as bad-name', async () => {
        const r = rig()
        const before = capture()
        for (const bad of ['', ' x', 'x ', 'a\nb', 'x'.repeat(65), '__proto__', 'constructor', 'prototype']) {
            expect(await createAssistantFromCharacter(selection({ states: states(['ok', bad]) }), signal(), r.deps), JSON.stringify(bad)).toEqual({ ok: false, reason: 'bad-name' })
        }
        expect(await createAssistantFromCharacter(selection({ states: states(['same', 'other', 'same']) }), signal(), r.deps)).toEqual({ ok: false, reason: 'bad-name' })
        expect(r.loads).toEqual([])
        expect(r.saveAttempts).toBe(0)
        expectNoReference(before, r)
    })
})

describe('checkCharacterImage', () => {
    test('reports ok for a usable image and the reason for each unusable one, and stores nothing', async () => {
        const r = rig()
        const good = source(r, still(21))
        const unsupported = source(r, bytesOf(ascii('BM'), new Array<number>(64).fill(1)))
        expect(await checkCharacterImage(good, 'state', signal(), r.deps)).toEqual({ ok: true })
        expect(await checkCharacterImage(unsupported, 'state', signal(), r.deps)).toEqual({ ok: false, reason: 'unsupported' })
        expect(await checkCharacterImage(`assets/${'7'.repeat(64)}.png`, 'icon', signal(), r.deps)).toEqual({ ok: false, reason: 'missing' })
        expect(await checkCharacterImage('nope', 'icon', signal(), r.deps)).toEqual({ ok: false, reason: 'bad-key' })
        const controller = new AbortController()
        controller.abort()
        expect(await checkCharacterImage(good, 'icon', controller.signal, r.deps)).toEqual({ ok: false, reason: 'aborted' })
        expect(r.saveAttempts).toBe(0)
    })

    test('an abort during the check is reported as aborted', async () => {
        const r = rig()
        const good = source(r, still(21))
        const controller = new AbortController()
        r.onDecode = () => {
            controller.abort()
            return true
        }
        expect(await checkCharacterImage(good, 'icon', controller.signal, r.deps)).toEqual({ ok: false, reason: 'aborted' })
    })
})

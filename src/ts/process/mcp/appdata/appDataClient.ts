/**
 * The app-data client: read tools over the characters, modules, presets and personas of the user's app, and one that moves the run's target. The
 * client lists no tools itself (`getToolList` is empty); a run offers the read tools only through the `appData` flag of
 * `advertisedFor`. A call reads only through the run's registration (`registerAppDataRun`): a loop
 * with none, or one whose requests are not guarded from plugin interceptors, or a call with no loop (the Playground), or one whose run
 * was revoked, is refused before any argument is read. A private character's content, its chat and its attached modules
 * are read only after the user confirmed that character in the run. The remembered permissions are read afresh before each
 * call. Every character, module and preset field reaches the model through `partText`, which takes only an
 * admitted source. A module is readable only when the open character holds it; every module and preset with its own id is listed.
 */
import { MCPClientLike } from '../internalmcp'
import type { MCPTool, RPCToolCallContent } from '../mcplib'
import type { RunSubject } from '../../chatOrigin'
import type { ToolLoopState } from '../../request/toolLoop'
import { interceptorsSuppressed } from '../../request/interceptorSuppression'
import { irisTargetOf, registerIrisTarget, type IrisTarget } from '../../../iris/irisTarget'
import { DBState } from '../../../stores.svelte'
import type { ColdCopyOutcome } from '../../coldCharacterRestore'
import {
    admitItem, listableItems, listableModules, listablePersonas, listablePresets, loadAdmitted, loadAdmittedModule, loadAdmittedPersona, loadAdmittedPreset,
    type AdmittedCharacterSource, type AdmittedItem, type AdmittedModule, type AdmittedSource, type AppDataPart, type LoadOptions, type LoadResult, type Slot,
} from './appDataAdmit'
import { moduleScopeDetail } from './appDataModules'
import { buildRedactor } from './appDataRedact'
import { entryCount, isTextPart, partText, searchOffsets } from './appDataText'
import {
    CLIP_ID_NAME_BYTES, CLIP_PREVIEW_BYTES, CLIP_SNIPPET_CODE_POINTS, PAGE_BUDGET, clipBytes, clipCodePoints, takeEntriesWithinBytes, takeWithinBytes,
} from './appDataPage'
import { resolveCharacter, resolveModule, resolvePersona, resolvePreset } from './appDataResolve'
import {
    APPDATA_URL, CHAT_NOT_LOADED, FAILED, MODULE_PRIVATE, MODULE_SCOPE, NOT_LOADED, PRIVATE, REFUSAL, SCOPE, UNAVAILABLE,
    askerOf, auditAppData, auditRefusalOnce, canRemember, finishResult, grantForConversation, grantOnce, grantPrivateOnce, initialTargetOf, isAppDataRun, noteRememberedRead, privateGrantsOf, refreshReadGrants,
    refusal, rememberReadGrant, reportRefusal, scopeOf, stillAllowed, targetChaIdOf, UNATTENDED_MODULE_PRIVATE, UNATTENDED_PRIVATE, UNATTENDED_SCOPE, type AppDataQuestion,
} from './appDataRun'
import { isModuleStub } from '../../../storage/moduleStub'

export { APPDATA_URL }

export const APPDATA_LIST_TOOL = 'app_list'
export const APPDATA_SEARCH_TOOL = 'app_search'
export const APPDATA_READ_TOOL = 'app_read'
export const APPDATA_READ_CHAT_TOOL = 'app_read_chat'
export const APPDATA_READ_SETTINGS_TOOL = 'app_read_settings'
export const APPDATA_OPEN_TOOL = 'app_open_character'

/** The tools whose class is `read`; opening a character only moves the run's target and is `free`. */
export const APPDATA_READ_TOOLS: readonly string[] = [APPDATA_LIST_TOOL, APPDATA_SEARCH_TOOL, APPDATA_READ_TOOL, APPDATA_READ_CHAT_TOOL, APPDATA_READ_SETTINGS_TOOL]

const CHARACTER_PARTS = ['info', 'greetings', 'creator_notes', 'background', 'lorebook', 'regex', 'scripts'] as const
const MODULE_PARTS = ['info', 'lorebook', 'regex', 'scripts', 'background'] as const
const PRESET_PARTS = ['info', 'prompt_template', 'regex'] as const
const READ_PARTS = [...CHARACTER_PARTS, 'prompt_template'] as const
const SEARCH_PARTS: readonly AppDataPart[] = CHARACTER_PARTS

type AppDataKind = 'character' | 'module' | 'preset' | 'persona'

const PERSONA_PARTS = ['info'] as const

const PARTS_OF_KIND: Readonly<Record<AppDataKind, readonly string[]>> = { character: CHARACTER_PARTS, module: MODULE_PARTS, preset: PRESET_PARTS, persona: PERSONA_PARTS }

const KIND_PROPERTY = { type: 'string', enum: ['character', 'module', 'preset', 'persona'], description: 'What to list or read: "character", "module", "preset" or "persona".' }
const OFFSET_PROPERTY = { type: 'integer', description: 'Where the page starts, as returned in "next" of the previous page.' }

export const APPDATA_TOOLS: readonly MCPTool[] = [
    {
        name: APPDATA_LIST_TOOL,
        description: 'List the characters, modules, presets or personas of the app by name and id. Content is not shown.',
        inputSchema: { type: 'object', properties: { kind: KIND_PROPERTY, query: { type: 'string', description: 'Only names containing this text.' }, offset: OFFSET_PROPERTY }, required: ['kind'] },
    },
    {
        name: APPDATA_SEARCH_TOOL,
        description: 'Search the text of the characters this run may read. Each hit gives the part, the entry and an offset to read from.',
        inputSchema: { type: 'object', properties: { query: { type: 'string', description: '1 to 200 characters.' }, offset: OFFSET_PROPERTY }, required: ['query'] },
    },
    {
        name: APPDATA_READ_TOOL,
        description: 'Read one part of a character, module, preset or persona. A character has info, greetings, creator_notes, background, lorebook, regex and scripts; a module has info, lorebook, regex, scripts and background and is readable only when the open character holds it; a preset has info, prompt_template and regex; a persona has info (name, description and note). A list part returns previews; give "index" for one entry.',
        inputSchema: {
            type: 'object',
            properties: {
                kind: KIND_PROPERTY,
                id: { type: 'string', description: 'The id or name of the character, module, preset or persona.' },
                part: { type: 'string', enum: [...READ_PARTS] },
                index: { type: 'integer', description: 'One entry of a list part.' },
                offset: OFFSET_PROPERTY,
            },
            required: ['kind', 'id', 'part'],
        },
    },
    {
        name: APPDATA_READ_CHAT_TOOL,
        description: 'Read the chat of the open character, newest message first. Give "index" for one message.',
        inputSchema: { type: 'object', properties: { index: { type: 'integer', description: 'One message, by the index a page returned.' }, offset: OFFSET_PROPERTY } },
    },
    {
        name: APPDATA_READ_SETTINGS_TOOL,
        description: 'Read the general settings of the app (its look, how chats behave, reply values, the models), including the ids of the modules enabled for all chats.',
        inputSchema: { type: 'object', properties: {} },
    },
    {
        name: APPDATA_OPEN_TOOL,
        description: 'Make a character the open one for this run. It may ask the user first. It changes nothing else.',
        inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'The id or name of the character.' } }, required: ['id'] },
    },
]

const BAD_ARGS = 'Error: the arguments are not valid for this tool.'
const NO_ENTRY = 'Error: there is no such entry.'
const AMBIGUOUS_IDS_MAX = 20
const AMBIGUOUS_ID_POINTS = 128
const SEARCH_COLLECT_MAX = 1000
const ENTRY_CANDIDATES_MAX = 256
const ENABLED_MODULES_MAX = 100

/** The plain settings the model may read, besides the enabled module ids; each has the one type below, anything else reads as absent. */
const SETTING_KEYS: ReadonlyArray<readonly [string, 'string' | 'number' | 'boolean']> = [
    ['language', 'string'], ['theme', 'string'], ['textTheme', 'string'], ['zoomsize', 'number'], ['lineHeight', 'number'],
    ['temperature', 'number'], ['maxContext', 'number'], ['maxResponse', 'number'], ['frequencyPenalty', 'number'],
    ['PresensePenalty', 'number'], ['top_p', 'number'], ['top_k', 'number'], ['min_p', 'number'], ['top_a', 'number'],
    ['repetition_penalty', 'number'], ['reasoningEffort', 'number'], ['verbosity', 'number'], ['loreBookDepth', 'number'],
    ['loreBookToken', 'number'], ['aiModel', 'string'], ['subModel', 'string'], ['iconsize', 'number'], ['textAreaSize', 'number'],
    ['textAreaTextSize', 'number'], ['sideBarSize', 'number'], ['assetWidth', 'number'], ['animationSpeed', 'number'],
    ['waifuWidth', 'number'], ['waifuWidth2', 'number'], ['font', 'string'], ['newMessageButtonStyle', 'string'],
    ['roundIcons', 'boolean'], ['textBorder', 'boolean'], ['textScreenRounded', 'boolean'], ['sendWithEnter', 'boolean'],
    ['swipe', 'boolean'], ['fixedChatTextarea', 'boolean'], ['clickToEdit', 'boolean'], ['autoScrollToNewMessage', 'boolean'],
    ['alwaysScrollToNewMessage', 'boolean'], ['showMemoryLimit', 'boolean'], ['showFirstMessagePages', 'boolean'],
    ['hideAllImages', 'boolean'], ['showFolderName', 'boolean'], ['useChatCopy', 'boolean'], ['playMessage', 'boolean'],
]

type CallContext = { subject?: RunSubject, toolLoop?: ToolLoopState }

export interface AppDataClientDeps {
    /** Reads a cold character as an independent copy; defaults to `readColdCharacterCopy`. */
    readonly readCold?: (stub: Slot) => Promise<ColdCopyOutcome>
}

type Parsed<T> = { ok: true, value: T } | { ok: false }

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function wholeNumber(value: unknown, absent: number | undefined): Parsed<number | undefined> {
    if (value === undefined) {
        return { ok: true, value: absent }
    }
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? { ok: true, value } : { ok: false }
}

function pointsOf(text: string): number {
    let count = 0
    for (const _ of text) {
        count++
    }
    return count
}

function kindOf(value: unknown): AppDataKind | null {
    return value === 'character' || value === 'module' || value === 'preset' || value === 'persona' ? value : null
}

/** Whether the reply was stopped; asked anew after every wait. */
function stopped(loop: ToolLoopState): boolean {
    return loop.signal?.aborted === true
}

function loadFailure(status: Exclude<LoadResult['status'], 'ok'>): RPCToolCallContent[] {
    switch (status) {
        case 'private': return refusal(PRIVATE)
        case 'group': return refusal(REFUSAL)
        case 'no-chat': return refusal(CHAT_NOT_LOADED)
        default: return refusal(NOT_LOADED)
    }
}

type Admission = { item: AdmittedItem } | { answer: RPCToolCallContent[] }

export class AppDataClient extends MCPClientLike {
    private readonly deps: AppDataClientDeps

    constructor(deps: AppDataClientDeps = {}) {
        super(APPDATA_URL)
        this.deps = deps
        this.serverInfo.serverInfo.name = 'App data'
        this.serverInfo.serverInfo.version = '1.0.0'
        this.serverInfo.instructions = 'Read characters, modules, presets and general settings of the app.'
    }

    async getToolList(): Promise<MCPTool[]> {
        return []
    }

    async callTool(toolName: string, args: unknown, ctx?: CallContext): Promise<RPCToolCallContent[]> {
        try {
            return await this.handle(toolName, args, ctx)
        } catch {
            return refusal(FAILED)
        }
    }

    /** The load options of a call on `loop`: the private characters the user confirmed in this run are readable. */
    private loadOptions(loop: ToolLoopState): LoadOptions {
        return { db: DBState.db, readCold: this.deps.readCold, privateGranted: privateGrantsOf(loop) }
    }

    private async handle(toolName: string, args: unknown, ctx?: CallContext): Promise<RPCToolCallContent[]> {
        const loop = ctx?.toolLoop
        // Steps 1 and 2: a registered run whose requests are also guarded from plugins the user did not allow; nothing else is read first.
        if (!isAppDataRun(loop) || !interceptorsSuppressed(loop.signal)) {
            return refusal(UNAVAILABLE)
        }
        // Step 3: a run whose switch was turned off, or whose assistant is gone, reads nothing more.
        if (!stillAllowed(loop) || !await refreshReadGrants(loop)) {
            return refusal(UNAVAILABLE)
        }
        const given = isRecord(args) ? args : {}
        switch (toolName) {
            case APPDATA_LIST_TOOL: return this.list(given)
            case APPDATA_SEARCH_TOOL: return await this.search(loop, given)
            case APPDATA_READ_TOOL: return await this.read(loop, given)
            case APPDATA_READ_CHAT_TOOL: return await this.readChat(loop, given)
            case APPDATA_READ_SETTINGS_TOOL: return this.readSettings()
            case APPDATA_OPEN_TOOL: return await this.open(loop, given)
            default: return refusal(REFUSAL)
        }
    }

    // ---- shared ----

    private slots(): Slot[] {
        return DBState.db.characters
    }

    /** Resolves `given` over phase 1, asking the run's asker when it names a listable character outside the scope. */
    private async admitGiven(loop: ToolLoopState, tool: string, given: unknown): Promise<Admission> {
        if (typeof given !== 'string' || given === '') {
            return { answer: refusal(REFUSAL) }
        }
        const slots = this.slots()
        const resolved = resolveCharacter(given, slots, scopeOf(loop))
        switch (resolved.status) {
            case 'none':
                return { answer: refusal(REFUSAL) }
            case 'in-scope':
                noteRememberedRead(loop, tool, resolved.item.chaId)
                return { item: resolved.item }
            case 'ambiguous':
            case 'ambiguous-listed':
                return { answer: this.ambiguous('characters', resolved.ids) }
            case 'out-of-scope': {
                const listed = resolved.listed
                const asker = askerOf(loop)
                if (asker === undefined) {
                    auditRefusalOnce(loop, tool, { kind: 'character', id: listed.chaId })
                    reportRefusal(loop, tool)
                    return { answer: refusal(loop.unattended === undefined ? SCOPE : UNATTENDED_SCOPE) }
                }
                // A character loaded and marked private is never offered "always"; a stub carries no licence to check.
                const rememberable = canRemember(loop) && listed.slot.license !== 'private'
                const granted = await this.ask(loop, tool, asker, { kind: 'character', id: listed.chaId, name: listed.name, ...(rememberable ? { rememberable: true } : {}) })
                if (granted === false) {
                    return { answer: refusal(SCOPE) }
                }
                // A saved "always" is read from the file alone, so a removal anywhere ends it from the next call.
                if (granted !== 'always') {
                    grantOnce(loop, listed.chaId, granted === 'auto')
                }
                const admitted = admitItem(listed.slot, this.slots(), scopeOf(loop))
                return admitted ? { item: admitted } : { answer: refusal(REFUSAL) }
            }
        }
    }

    /**
     * Puts one question to the run's asker and audits the decision. An answer that arrives after the run was aborted or
     * revoked is a refusal, audited as such, whatever it says. `'conversation'` counts only on a `character` question; the
     * grant is recorded here, in the step after the answer, and audited `session` only when it was recorded. `'always'`
     * counts only on a rememberable question; it is saved first, and abort and revocation are checked again after the save,
     * before anything is read. A save that fails gives this run only, says so, and is audited `once`.
     */
    private async ask(loop: ToolLoopState, tool: string, asker: NonNullable<ReturnType<typeof askerOf>>, question: AppDataQuestion): Promise<false | 'auto' | 'run' | 'conversation' | 'always'> {
        let answer: false | 'auto' | 'run' | 'conversation' | 'always' = false
        try {
            const given = await asker(question)
            if (given === true) {
                answer = 'run'
            } else if (given === 'auto') {
                answer = 'auto'
            } else if (given === 'conversation' && question.kind === 'character') {
                answer = 'conversation'
            } else if (given === 'always' && question.kind === 'character' && question.rememberable === true) {
                answer = 'always'
            }
        } catch {
            answer = false
        }
        const target = { kind: 'character' as const, id: question.id }
        if (stopped(loop) || !stillAllowed(loop)) {
            auditAppData(loop, tool, target, { dec: 'refused', src: 'run' })
            return false
        }
        if (answer === 'conversation') {
            const recorded = grantForConversation(loop, question.id)
            auditAppData(loop, tool, target, { dec: recorded ? 'session' : 'once', src: 'dialog' })
            return recorded ? 'conversation' : 'run'
        }
        if (answer === 'always') {
            const saved = await rememberReadGrant(loop, question.id)
            const stands = !stopped(loop) && stillAllowed(loop)
            if (saved) {
                auditAppData(loop, tool, target, { dec: 'always', src: 'dialog' })
                return stands ? 'always' : false
            }
            auditAppData(loop, tool, target, stands ? { dec: 'once', src: 'dialog' } : { dec: 'refused', src: 'run' })
            if (!stands) {
                return false
            }
            const [{ alertToast }, { language }] = await Promise.all([import('../../../alert'), import('../../../../lang')])
            alertToast(language.utility.appDataAskNotSaved)
            return 'run'
        }
        auditAppData(loop, tool, target, answer === 'auto' ? { dec: 'auto', src: 'settings' } : answer === 'run' ? { dec: 'once', src: 'dialog' } : { dec: 'deny', src: 'dialog' })
        return answer
    }

    /** Asks whether the run may read the content of the private character `item`; with no asker, or on a no, it may not. */
    private async confirmPrivate(loop: ToolLoopState, tool: string, item: AdmittedItem): Promise<boolean> {
        const asker = askerOf(loop)
        if (asker === undefined) {
            auditRefusalOnce(loop, tool, { kind: 'character', id: item.chaId })
            reportRefusal(loop, tool)
            return false
        }
        const answer = await this.ask(loop, tool, asker, { kind: 'private-character', id: item.chaId, name: item.name })
        if (answer !== 'run' && answer !== 'auto') {
            return false
        }
        grantPrivateOnce(loop, item.chaId, answer === 'auto')
        return true
    }

    private ambiguous(what: string, candidates: readonly string[]): RPCToolCallContent[] {
        const names = buildRedactor(DBState.db, null)
        const ids = candidates.slice(0, AMBIGUOUS_IDS_MAX).map((id) => clipCodePoints(names(id), AMBIGUOUS_ID_POINTS).text)
        return refusal(`Error: several ${what} match that name; use the id of one of: ${ids.join(', ')}`)
    }

    private moduleList(): readonly unknown[] {
        const modules: unknown = DBState.db.modules
        return Array.isArray(modules) ? modules : []
    }

    private presetList(): readonly unknown[] {
        const presets: unknown = DBState.db.botPresets
        return Array.isArray(presets) ? presets : []
    }

    /** The slot the working settings are saved into, or -1 when none is. */
    private activePresetIndex(): number {
        const at: unknown = DBState.db.botPresetsId
        return typeof at === 'number' && Number.isInteger(at) ? at : -1
    }

    /**
     * Resolves `given` over the listable modules and the module scope of the run's targets; an unattached module is refused,
     * never asked about. A run nobody watches loads a module that is a store2 stub; `release` ends that hold.
     */
    private async moduleSourceOf(loop: ToolLoopState, tool: string, given: unknown): Promise<{ source: AdmittedSource, release?: () => void } | { answer: RPCToolCallContent[] }> {
        if (typeof given !== 'string' || given === '') {
            return { answer: refusal(REFUSAL) }
        }
        const modules = this.moduleList()
        const detail = await moduleScopeDetail(loop, this.slots(), modules, this.loadOptions(loop))
        const resolved = resolveModule(given, modules, detail.scope)
        switch (resolved.status) {
            case 'none':
                return { answer: refusal(REFUSAL) }
            case 'ambiguous':
            case 'ambiguous-listed':
                return { answer: this.ambiguous('modules', resolved.ids) }
            case 'out-of-scope':
                auditRefusalOnce(loop, tool, { kind: 'module', id: resolved.listed.id })
                // An unconfirmed private target may hold this module; the answer never says whether it does.
                return { answer: refusal(detail.privatePending ? (loop.unattended === undefined ? MODULE_PRIVATE : UNATTENDED_MODULE_PRIVATE) : MODULE_SCOPE) }
            case 'in-scope': {
                let item = resolved.item
                let release: (() => void) | undefined
                if (loop.unattended !== undefined && isModuleStub(item.module)) {
                    const { acquireModule } = await import('../../../storage/store2/moduleAcquire')
                    // A load that fails rejects and holds nothing; the call answers with the fixed failure text.
                    const held = await acquireModule(item.id)
                    if (held !== null) {
                        item = { ...item, module: held.module }
                        release = held.release
                    }
                }
                let loaded: ReturnType<typeof loadAdmittedModule>
                try {
                    loaded = loadAdmittedModule(item, this.loadOptions(loop))
                } catch (error) {
                    release?.()
                    throw error
                }
                if (loaded.status !== 'ok') {
                    release?.()
                    return { answer: loadFailure(loaded.status) }
                }
                return { source: loaded.source, release }
            }
        }
    }

    /** Every preset is readable; the active slot is composed from the working settings as a save would store them. */
    private async presetSourceOf(given: unknown): Promise<{ source: AdmittedSource } | { answer: RPCToolCallContent[] }> {
        if (typeof given !== 'string' || given === '') {
            return { answer: refusal(REFUSAL) }
        }
        const resolved = resolvePreset(given, this.presetList(), this.activePresetIndex())
        switch (resolved.status) {
            case 'none':
                return { answer: refusal(REFUSAL) }
            case 'ambiguous':
                return { answer: this.ambiguous('presets', resolved.ids) }
            case 'one': {
                const loaded = await loadAdmittedPreset(resolved.item, { db: DBState.db, working: resolved.item.active ? DBState.db : null })
                return loaded.status === 'ok' ? { source: loaded.source } : { answer: loadFailure(loaded.status) }
            }
        }
    }

    /** Every persona is readable: name, description and note, the selected one from the mirror. Nothing is asked per item. */
    private personaSourceOf(given: unknown): { source: AdmittedSource } | { answer: RPCToolCallContent[] } {
        if (typeof given !== 'string' || given === '') {
            return { answer: refusal(REFUSAL) }
        }
        const resolved = resolvePersona(given, DBState.db)
        switch (resolved.status) {
            case 'none':
                return { answer: refusal(REFUSAL) }
            case 'ambiguous':
                return { answer: this.ambiguous('personas', resolved.ids) }
            case 'one':
                return { source: loadAdmittedPersona(resolved.item, { db: DBState.db }).source }
        }
    }

    /** Loads `item` for `part`; a private character is loaded again after the user confirms it in this run. */
    private async sourceOf(loop: ToolLoopState, tool: string, item: AdmittedItem, part: AppDataPart, chatOf?: LoadOptions['chatOf']): Promise<{ source: AdmittedCharacterSource } | { answer: RPCToolCallContent[] }> {
        let loaded = await loadAdmitted(item, part, { ...this.loadOptions(loop), chatOf })
        if (loaded.status === 'private' && await this.confirmPrivate(loop, tool, item)) {
            loaded = await loadAdmitted(item, part, { ...this.loadOptions(loop), chatOf })
        }
        if (loaded.status === 'private' && loop.unattended !== undefined) {
            return { answer: refusal(UNATTENDED_PRIVATE) }
        }
        return loaded.status === 'ok' ? { source: loaded.source } : { answer: loadFailure(loaded.status) }
    }

    private clipped(text: string): { text: string, truncated: boolean } {
        return clipBytes(text, CLIP_ID_NAME_BYTES)
    }

    // ---- tools ----

    private list(args: Record<string, unknown>): RPCToolCallContent[] {
        const kind = kindOf(args.kind)
        if (kind === null) {
            return refusal(REFUSAL)
        }
        const query = args.query
        const offset = wholeNumber(args.offset, 0)
        if ((query !== undefined && typeof query !== 'string') || !offset.ok) {
            return refusal(BAD_ARGS)
        }
        const names = buildRedactor(DBState.db, null)
        const wanted = typeof query === 'string' ? query.toLowerCase() : ''
        const entries: Array<{ kind: AppDataKind, id: string, name: string, truncated?: true }> = []
        for (const item of this.listedOf(kind)) {
            const name = names(item.name)
            if (wanted !== '' && !name.toLowerCase().includes(wanted)) {
                continue
            }
            const id = this.clipped(names(item.id))
            const shown = this.clipped(name)
            entries.push({ kind, id: id.text, name: shown.text, ...(id.truncated || shown.truncated ? { truncated: true as const } : {}) })
        }
        const page = takeEntriesWithinBytes(entries, offset.value ?? 0, PAGE_BUDGET)
        return finishResult({ items: page.taken, next: page.next })
    }

    /** Every listable item of `kind` by raw id and name, in database order, regardless of scope. */
    private listedOf(kind: AppDataKind): Array<{ id: string, name: string }> {
        switch (kind) {
            case 'character': return listableItems(this.slots()).map((item) => ({ id: item.chaId, name: item.name }))
            case 'module': return listableModules(this.moduleList()).map((item) => ({ id: item.id, name: item.name }))
            case 'preset': return listablePresets(this.presetList(), this.activePresetIndex()).map((item) => ({ id: item.id, name: item.name }))
            case 'persona': return listablePersonas(DBState.db).map((item) => ({ id: item.id, name: item.name }))
        }
    }

    private async search(loop: ToolLoopState, args: Record<string, unknown>): Promise<RPCToolCallContent[]> {
        const query = args.query
        const offset = wholeNumber(args.offset, 0)
        if (typeof query !== 'string' || !offset.ok) {
            return refusal(BAD_ARGS)
        }
        const length = pointsOf(query)
        if (length < 1 || length > 200) {
            return refusal(BAD_ARGS)
        }
        const start = offset.value ?? 0
        const names = buildRedactor(DBState.db, null)
        const slots = this.slots()
        const scope = scopeOf(loop)
        const collected: Array<Record<string, unknown>> = []
        let seen = 0
        let done = false
        const emit = (hit: Record<string, unknown>): void => {
            if (seen++ >= start) {
                collected.push(hit)
                if (collected.length > SEARCH_COLLECT_MAX) {
                    done = true
                }
            }
        }
        for (const listed of listableItems(slots)) {
            if (done) {
                break
            }
            const item = admitItem(listed.slot, slots, scope)
            if (!item) {
                continue
            }
            const loaded = await loadAdmitted(item, 'info', this.loadOptions(loop))
            if (loaded.status === 'private' || loaded.status === 'group') {
                continue
            }
            const id = this.clipped(names(item.chaId)).text
            if (loaded.status !== 'ok') {
                emit({ kind: 'character', id, notLoaded: true })
                continue
            }
            noteRememberedRead(loop, APPDATA_SEARCH_TOOL, item.chaId)
            const source = loaded.source
            for (const part of SEARCH_PARTS) {
                const count = entryCount(source, part)
                const indexes: Array<number | undefined> = count === null ? [undefined] : Array.from({ length: count }, (_, at) => at)
                for (const index of indexes) {
                    if (done) {
                        break
                    }
                    const points = Array.from(partText(source, part, index))
                    const needed = Math.max(0, start - seen) + (SEARCH_COLLECT_MAX + 1 - collected.length)
                    for (const at of searchOffsets(points.join(''), query, needed)) {
                        const snippet = clipCodePoints(points.slice(at, at + CLIP_SNIPPET_CODE_POINTS + 1).join(''), CLIP_SNIPPET_CODE_POINTS)
                        emit({
                            kind: 'character', id, part, ...(index === undefined ? {} : { index }), at, snippet: snippet.text,
                            ...(snippet.truncated ? { truncated: true } : {}),
                        })
                        if (done) {
                            break
                        }
                    }
                }
            }
        }
        const page = takeEntriesWithinBytes(collected, 0, PAGE_BUDGET)
        const next = page.taken.length < collected.length ? start + page.taken.length : null
        return finishResult({ hits: page.taken, next })
    }

    private async read(loop: ToolLoopState, args: Record<string, unknown>): Promise<RPCToolCallContent[]> {
        const kind = kindOf(args.kind)
        if (kind === null) {
            return refusal(REFUSAL)
        }
        const part = args.part
        const index = wholeNumber(args.index, undefined)
        const offset = wholeNumber(args.offset, 0)
        if (typeof part !== 'string' || !(READ_PARTS as readonly string[]).includes(part) || !PARTS_OF_KIND[kind].includes(part) || !index.ok || !offset.ok) {
            return refusal(BAD_ARGS)
        }
        const readPart = part as AppDataPart
        const sourced = await this.readSourceOf(loop, kind, readPart, args.id)
        if ('answer' in sourced) {
            return sourced.answer
        }
        try {
            return this.readPage(sourced.source, readPart, index.value, offset.value ?? 0)
        } finally {
            sourced.release?.()
        }
    }

    private readPage(source: AdmittedSource, readPart: AppDataPart, index: number | undefined, start: number): RPCToolCallContent[] {
        const count = entryCount(source, readPart)
        if (isTextPart(readPart) || index !== undefined) {
            if (count !== null && (index ?? 0) >= count) {
                return refusal(NO_ENTRY)
            }
            const page = takeWithinBytes(partText(source, readPart, index), start, PAGE_BUDGET)
            return finishResult({ text: page.text, offset: page.offset, next: page.next, total: page.total })
        }
        const total = count ?? 0
        const previews: Array<{ index: number, preview: string, truncated: boolean }> = []
        for (let at = Math.min(start, total); at < total && previews.length < ENTRY_CANDIDATES_MAX; at++) {
            const preview = clipBytes(partText(source, readPart, at), CLIP_PREVIEW_BYTES)
            previews.push({ index: at, preview: preview.text, truncated: preview.truncated })
        }
        const first = Math.min(start, total)
        const page = takeEntriesWithinBytes(previews, 0, PAGE_BUDGET)
        const next = first + page.taken.length < total ? first + page.taken.length : null
        return finishResult({ entries: page.taken, next, total })
    }

    private async readSourceOf(loop: ToolLoopState, kind: AppDataKind, part: AppDataPart, given: unknown): Promise<{ source: AdmittedSource, release?: () => void } | { answer: RPCToolCallContent[] }> {
        switch (kind) {
            case 'module': return await this.moduleSourceOf(loop, APPDATA_READ_TOOL, given)
            case 'preset': return await this.presetSourceOf(given)
            case 'persona': return this.personaSourceOf(given)
            case 'character': {
                const admitted = await this.admitGiven(loop, APPDATA_READ_TOOL, given)
                return 'answer' in admitted ? admitted : await this.sourceOf(loop, APPDATA_READ_TOOL, admitted.item, part)
            }
        }
    }

    private async readChat(loop: ToolLoopState, args: Record<string, unknown>): Promise<RPCToolCallContent[]> {
        const index = wholeNumber(args.index, undefined)
        const offset = wholeNumber(args.offset, 0)
        if (!index.ok || !offset.ok) {
            return refusal(BAD_ARGS)
        }
        const target = irisTargetOf({ toolLoop: loop })
        const chaId = targetChaIdOf(target)
        if (target === null || chaId === null) {
            return refusal(REFUSAL)
        }
        const slots = this.slots()
        const holder = slots.find((slot) => slot?.chaId === chaId)
        const item = holder ? admitItem(holder, slots, scopeOf(loop)) : null
        if (!item) {
            return refusal(REFUSAL)
        }
        // A `character` target reads the chat its subject is on now; a `character-id` target reads the page the holder shows.
        const chatOf: LoadOptions['chatOf'] = target.kind === 'character'
            ? (loaded) => {
                const resolved = target.subject.resolve()
                return resolved && resolved.owner === loaded ? resolved.chat : null
            }
            : undefined
        const sourced = await this.sourceOf(loop, APPDATA_READ_CHAT_TOOL, item, 'chat', chatOf)
        if ('answer' in sourced) {
            return sourced.answer
        }
        const source = sourced.source
        const { isColdChat } = await import('../../coldstorageData')
        if (source.chat === null || isColdChat(source.chat)) {
            return refusal(CHAT_NOT_LOADED)
        }
        const messages = source.chat.message
        const total = messages.length
        if (index.value !== undefined) {
            if (index.value >= total) {
                return refusal(NO_ENTRY)
            }
            const role = messages[index.value]?.role
            const page = takeWithinBytes(partText(source, 'chat', index.value), offset.value ?? 0, PAGE_BUDGET)
            return finishResult({ index: index.value, role: role === 'user' || role === 'char' ? role : '', text: page.text, offset: page.offset, next: page.next, total: page.total })
        }
        const start = Math.min(offset.value ?? 0, total)
        const previews: Array<{ index: number, role: string, preview: string, truncated: boolean }> = []
        for (let from = start; from < total && previews.length < ENTRY_CANDIDATES_MAX; from++) {
            const position = total - 1 - from
            const role = messages[position]?.role
            const preview = clipBytes(partText(source, 'chat', position), CLIP_PREVIEW_BYTES)
            previews.push({ index: position, role: role === 'user' || role === 'char' ? role : '', preview: preview.text, truncated: preview.truncated })
        }
        const page = takeEntriesWithinBytes(previews, 0, PAGE_BUDGET)
        const next = start + page.taken.length < total ? start + page.taken.length : null
        return finishResult({ entries: page.taken, next, total })
    }

    private readSettings(): RPCToolCallContent[] {
        const db: Record<string, unknown> = DBState.db as unknown as Record<string, unknown>
        const names = buildRedactor(DBState.db, null)
        const settings: Record<string, string | number | boolean | string[]> = {}
        for (const [key, type] of SETTING_KEYS) {
            const value = db[key]
            if (type === 'string' && typeof value === 'string') {
                settings[key] = clipBytes(names(value), CLIP_ID_NAME_BYTES).text
            } else if (type === 'number' && typeof value === 'number' && Number.isFinite(value)) {
                settings[key] = value
            } else if (type === 'boolean' && typeof value === 'boolean') {
                settings[key] = value
            }
        }
        const enabled: unknown = db.enabledModules
        if (Array.isArray(enabled)) {
            const ids = enabled.filter((id): id is string => typeof id === 'string')
            settings.enabledModules = ids.slice(0, ENABLED_MODULES_MAX).map((id) => clipBytes(names(id), CLIP_ID_NAME_BYTES).text)
            if (ids.length > ENABLED_MODULES_MAX) {
                settings.enabledModulesTruncated = true
            }
        }
        return finishResult({ settings, next: null })
    }

    private async open(loop: ToolLoopState, args: Record<string, unknown>): Promise<RPCToolCallContent[]> {
        const admitted = await this.admitGiven(loop, APPDATA_OPEN_TOOL, args.id)
        if ('answer' in admitted) {
            return admitted.answer
        }
        const chaId = admitted.item.chaId
        // Re-opening the current target changes nothing.
        if (targetChaIdOf(irisTargetOf({ toolLoop: loop })) !== chaId) {
            const initial = initialTargetOf(loop)
            const target: IrisTarget = initial !== null && targetChaIdOf(initial) === chaId ? initial : Object.freeze({ kind: 'character-id', chaId })
            registerIrisTarget(loop, target)
        }
        const names = buildRedactor(DBState.db, null)
        return finishResult({ opened: { kind: 'character', id: this.clipped(names(chaId)).text, name: this.clipped(names(admitted.item.name)).text }, next: null })
    }
}

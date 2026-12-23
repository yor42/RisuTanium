/**
 * Admission of app-data items in two phases. Phase 1 works on slot metadata alone and never loads anything: it decides
 * which characters are listable (`listableItems`) and which are also in scope (`admitItem`). Phase 2, `loadAdmitted`,
 * loads an admitted item and refuses private characters for every part, chat included; a cold stub carries no licence,
 * so that check can only follow the load. The `AdmittedSource` it returns is branded by a symbol this module does not
 * export, so nothing else can make one and `partText` cannot be handed a raw character, module or preset.
 *
 * Modules and presets follow the same two phases. A module is listable by id and name; it is admitted only when its id is
 * in the module scope the run's admitted targets give, and a stub is never loaded. Every preset with its own id is listable and
 * readable, and the active one is composed from what a save would store now. Neither carries a licence.
 */
import type { Chat, Database, botPreset, character, WorkingPresetSource } from '../../../storage/database.svelte'
import { applyCharacterDefaults } from '../../../storage/characterDefaults'
import { isModuleStub } from '../../../storage/moduleStub'
import type { RisuModule } from '../../modules'
import type { ColdCopyOutcome } from '../../coldCharacterRestore'
import { buildRedactor, type Redactor } from './appDataRedact'

export type Slot = Database['characters'][number]

export type AppDataPart = 'info' | 'greetings' | 'creator_notes' | 'background' | 'lorebook' | 'regex' | 'scripts' | 'chat' | 'prompt_template'

/** The chaIds the run may read. */
export type AppDataScope = ReadonlySet<string>

const LISTED = Symbol('appdata.listed')
const ADMITTED_ITEM = Symbol('appdata.admittedItem')
const ADMITTED_SOURCE = Symbol('appdata.admittedSource')
const LISTED_MODULE = Symbol('appdata.listedModule')
const ADMITTED_MODULE = Symbol('appdata.admittedModule')
const LISTED_PRESET = Symbol('appdata.listedPreset')
const LISTED_PERSONA = Symbol('appdata.listedPersona')

/** A listable character: shown by name and id, readable only once admitted. */
export interface ListedItem {
    readonly [LISTED]: true
    readonly kind: 'character'
    readonly chaId: string
    /** The raw name, for selecting; output must go through a redactor. */
    readonly name: string
    readonly slot: character
}

/** A listable character inside the run's scope. */
export interface AdmittedItem extends Omit<ListedItem, typeof LISTED> {
    readonly [ADMITTED_ITEM]: true
}

/** A listable module: shown by name and id, readable only once admitted into the module scope. */
export interface ListedModule {
    readonly [LISTED_MODULE]: true
    readonly kind: 'module'
    readonly id: string
    /** The raw name, for selecting; output must go through a redactor. */
    readonly name: string
    readonly module: RisuModule
}

/** A listable module inside the module scope of the run. */
export interface AdmittedModule extends Omit<ListedModule, typeof LISTED_MODULE> {
    readonly [ADMITTED_MODULE]: true
}

/** A listable preset; every one is readable. `active` marks the slot the working settings are saved into. */
export interface ListedPreset {
    readonly [LISTED_PRESET]: true
    readonly kind: 'preset'
    readonly id: string
    /** The raw name, for selecting; output must go through a redactor. */
    readonly name: string
    readonly preset: botPreset
    readonly active: boolean
}

/** A listable persona; every one is readable. `name` is the name the app shows for it. */
export interface ListedPersona {
    readonly [LISTED_PERSONA]: true
    readonly kind: 'persona'
    readonly id: string
    /** The raw shown name, for selecting; output must go through a redactor. */
    readonly name: string
    readonly persona: PersonaFacts
}

/** A loaded, non-private character (and, for the chat part, its resolved chat) with the redactor of its known values. */
export interface AdmittedCharacterSource {
    readonly [ADMITTED_SOURCE]: true
    readonly kind: 'character'
    readonly character: character
    readonly chat: Chat | null
    readonly redact: Redactor
}

/** A loaded module that is not a stub, with the redactor of the database's known values. */
export interface AdmittedModuleSource {
    readonly [ADMITTED_SOURCE]: true
    readonly kind: 'module'
    readonly module: RisuModule
    readonly redact: Redactor
}

/** A preset as a save would store it now (the active one) or as stored, with the redactor of the database's known values. */
export interface AdmittedPresetSource {
    readonly [ADMITTED_SOURCE]: true
    readonly kind: 'preset'
    readonly preset: botPreset
    readonly redact: Redactor
}

/** What the model may read of one persona: its name, id, description and note, never the icon, the portrait flag or a module set. */
export interface PersonaFacts {
    readonly id: string
    readonly name: string
    readonly description: string
    readonly note: string
}

/** A persona as the app shows it now, with the redactor of the database's known values. */
export interface AdmittedPersonaSource {
    readonly [ADMITTED_SOURCE]: true
    readonly kind: 'persona'
    readonly persona: PersonaFacts
    readonly redact: Redactor
}

export type AdmittedSource = AdmittedCharacterSource | AdmittedModuleSource | AdmittedPresetSource | AdmittedPersonaSource

function holders(slots: readonly Slot[], chaId: string): number {
    let count = 0
    for (const candidate of slots) {
        if (candidate?.chaId === chaId) {
            count++
        }
    }
    return count
}

/** Phase 1: a character, not trashed, not a group, and the only holder of its chaId. */
export function listable(slot: Slot | null | undefined, slots: readonly Slot[]): slot is character {
    if (!slot || slot.type === 'group' || slot.trashTime || typeof slot.chaId !== 'string' || slot.chaId === '') {
        return false
    }
    return holders(slots, slot.chaId) === 1
}

function listedOf(slot: character): ListedItem {
    return { [LISTED]: true, kind: 'character', chaId: slot.chaId, name: typeof slot.name === 'string' ? slot.name : '', slot }
}

/** Every listable character, in database order, regardless of scope. */
export function listableItems(slots: readonly Slot[]): ListedItem[] {
    const items: ListedItem[] = []
    for (const slot of slots) {
        if (listable(slot, slots)) {
            items.push(listedOf(slot))
        }
    }
    return items
}

/** Phase 1 with scope: the listable item for `slot` when its chaId is in `scope`, else null. */
export function admitItem(slot: Slot | null | undefined, slots: readonly Slot[], scope: AppDataScope): AdmittedItem | null {
    if (!listable(slot, slots) || !scope.has(slot.chaId)) {
        return null
    }
    const { [LISTED]: _listed, ...rest } = listedOf(slot)
    return { ...rest, [ADMITTED_ITEM]: true }
}

export interface LoadOptions {
    /** The database whose configured credentials the redactor hides. */
    db: object
    /** Defaults to `readColdCharacterCopy`, which installs nothing and shows nothing. */
    readCold?: (stub: Slot) => Promise<ColdCopyOutcome>
    /** The chat of the `chat` part in the loaded character; defaults to the page the character shows. */
    chatOf?: (loaded: character) => Chat | null
    /** The chaIds of private characters the user confirmed for this run; matched by the admitted item's phase-1 chaId, never by the loaded copy's. */
    privateGranted?: ReadonlySet<string>
}

export type LoadResult =
    | { status: 'ok', source: AdmittedCharacterSource }
    | { status: 'private' | 'group' | 'not-loaded' | 'no-chat' }

async function readColdCopyOnly(stub: Slot): Promise<ColdCopyOutcome> {
    const { readColdCharacterCopy } = await import('../../coldCharacterRestore')
    return readColdCharacterCopy(stub)
}

function shownChat(loaded: character): Chat | null {
    const chat = Array.isArray(loaded.chats) ? loaded.chats[loaded.chatPage] : undefined
    return chat ?? null
}

/**
 * Phase 2: the loaded copy of an admitted item. A cold stub is read as an independent copy (nothing is installed);
 * a live slot is read in place. A group is refused whatever the part, and a private character unless `privateGranted` names it.
 */
export async function loadAdmitted(item: AdmittedItem, part: AppDataPart, options: LoadOptions): Promise<LoadResult> {
    let source: Slot = item.slot
    if (typeof source.coldstorage === 'string' && source.coldstorage !== '') {
        let outcome: ColdCopyOutcome
        try {
            outcome = await (options.readCold ?? readColdCopyOnly)(source)
        } catch {
            return { status: 'not-loaded' }
        }
        if (outcome.status !== 'ok') {
            return { status: 'not-loaded' }
        }
        source = applyCharacterDefaults(outcome.character)
    }
    if (source.type === 'group') {
        return { status: 'group' }
    }
    if (source.license === 'private' && options.privateGranted?.has(item.chaId) !== true) {
        return { status: 'private' }
    }
    let chat: Chat | null = null
    if (part === 'chat') {
        chat = (options.chatOf ?? shownChat)(source)
        if (!chat) {
            return { status: 'no-chat' }
        }
    }
    return { status: 'ok', source: { [ADMITTED_SOURCE]: true, kind: 'character', character: source, chat, redact: buildRedactor(options.db, source) } }
}

/** The string refs of the loaded character's own `modules` list: the one non-output read of a character field, used only for module scope. */
export function attachedModuleRefs(source: AdmittedCharacterSource): string[] {
    return moduleRefsOf(source.character.modules)
}

/** The string entries of a `modules` list; a value that is not an array, and entries that are not strings, give nothing and never throw. */
export function moduleRefsOf(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((ref): ref is string => typeof ref === 'string') : []
}

// ---- modules ----

function moduleOf(value: unknown): RisuModule | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return null
    }
    const id: unknown = (value as { id?: unknown }).id
    return typeof id === 'string' && id !== '' ? value as RisuModule : null
}

function moduleHolders(modules: readonly unknown[], id: string): number {
    let count = 0
    for (const candidate of modules) {
        if (moduleOf(candidate)?.id === id) {
            count++
        }
    }
    return count
}

/** Phase 1 for modules, by id and name only: an object with a non-empty string id that no other module holds. Stubs are listable. */
export function listableModules(modules: readonly unknown[]): ListedModule[] {
    const items: ListedModule[] = []
    for (const candidate of modules) {
        const module = moduleOf(candidate)
        if (module && moduleHolders(modules, module.id) === 1) {
            items.push({ [LISTED_MODULE]: true, kind: 'module', id: module.id, name: typeof module.name === 'string' ? module.name : '', module })
        }
    }
    return items
}

/** Phase 1 with scope: the module when its id is in the module scope, else null. */
export function admitModule(listed: ListedModule, scope: AppDataScope): AdmittedModule | null {
    if (!scope.has(listed.id)) {
        return null
    }
    const { [LISTED_MODULE]: _listed, ...rest } = listed
    return { ...rest, [ADMITTED_MODULE]: true }
}

export type ModuleLoadResult =
    | { status: 'ok', source: AdmittedModuleSource }
    | { status: 'not-loaded' }

/** Phase 2 for modules: a stub is not loaded and nothing is installed to load it. */
export function loadAdmittedModule(item: AdmittedModule, options: { db: object }): ModuleLoadResult {
    if (isModuleStub(item.module)) {
        return { status: 'not-loaded' }
    }
    return { status: 'ok', source: { [ADMITTED_SOURCE]: true, kind: 'module', module: item.module, redact: buildRedactor(options.db, null) } }
}

// ---- presets ----

function presetOf(value: unknown): botPreset | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return null
    }
    const id: unknown = (value as { id?: unknown }).id
    return typeof id === 'string' && id !== '' ? value as botPreset : null
}

/** Every preset that is an object with a non-empty string id no other preset holds; `activeIndex` is the slot of the working settings. */
export function listablePresets(presets: readonly unknown[], activeIndex: number): ListedPreset[] {
    const items: ListedPreset[] = []
    presets.forEach((candidate, at) => {
        const preset = presetOf(candidate)
        if (!preset) {
            return
        }
        const id = preset.id as string
        if (presets.filter((other) => presetOf(other)?.id === id).length === 1) {
            items.push({ [LISTED_PRESET]: true, kind: 'preset', id, name: typeof preset.name === 'string' ? preset.name : '', preset, active: at === activeIndex })
        }
    })
    return items
}

export interface PresetLoadOptions {
    db: object
    /** The working settings; the active preset is composed from them as a save would store it. */
    working: WorkingPresetSource | null
}

export type PresetLoadResult =
    | { status: 'ok', source: AdmittedPresetSource }
    | { status: 'not-loaded' }

/** Phase 2 for presets: the active slot is what a save would store now (a new object, nothing written); any other is read as stored. */
export async function loadAdmittedPreset(item: ListedPreset, options: PresetLoadOptions): Promise<PresetLoadResult> {
    let preset = item.preset
    if (item.active && options.working !== null) {
        try {
            const { savedPresetFor } = await import('../../../storage/database.svelte')
            preset = savedPresetFor(options.working, item.preset)
        } catch {
            return { status: 'not-loaded' }
        }
    }
    return { status: 'ok', source: { [ADMITTED_SOURCE]: true, kind: 'preset', preset, redact: buildRedactor(options.db, null) } }
}

// ---- personas ----

/** The fields of the database the persona kind reads: the entry list, the selected index and the mirror of the selected entry. */
export interface PersonaDb {
    readonly personas: unknown
    readonly selectedPersona: unknown
    readonly username: unknown
    readonly personaPrompt: unknown
    readonly userNote: unknown
}

function personaEntryOf(value: unknown): Record<string, unknown> | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return null
    }
    const id: unknown = (value as { id?: unknown }).id
    return typeof id === 'string' && id !== '' ? value as Record<string, unknown> : null
}

function textOf(value: unknown): string {
    return typeof value === 'string' ? value : ''
}

/**
 * The name, description and note of the persona at `index`. The selected entry's values live in the mirror until the legacy page
 * copies them, so for the selected index they are read from the mirror; every other entry reads its own, with an absent note as ''.
 */
export function personaFactsAt(db: PersonaDb, index: number): PersonaFacts | null {
    const list: unknown = db.personas
    const entry = Array.isArray(list) ? personaEntryOf(list[index]) : null
    if (entry === null) {
        return null
    }
    const mirrored = index === db.selectedPersona
    return {
        id: entry.id as string,
        name: textOf(mirrored ? db.username : entry.name),
        description: textOf(mirrored ? db.personaPrompt : entry.personaPrompt),
        note: textOf(mirrored ? db.userNote : entry.note),
    }
}

/** Every persona that is an object with a non-empty string id no other entry holds, in list order, by id and shown name. */
export function listablePersonas(db: PersonaDb): ListedPersona[] {
    const list: unknown = db.personas
    const items: ListedPersona[] = []
    if (!Array.isArray(list)) {
        return items
    }
    list.forEach((candidate, at) => {
        const entry = personaEntryOf(candidate)
        if (entry === null || list.filter((other) => personaEntryOf(other)?.id === entry.id).length !== 1) {
            return
        }
        const persona = personaFactsAt(db, at)
        if (persona !== null) {
            items.push({ [LISTED_PERSONA]: true, kind: 'persona', id: persona.id, name: persona.name, persona })
        }
    })
    return items
}

/** Phase 2 for personas: nothing is loaded and nothing asked; the text the model gets is redacted. */
export function loadAdmittedPersona(item: ListedPersona, options: { db: object }): { status: 'ok', source: AdmittedPersonaSource } {
    return { status: 'ok', source: { [ADMITTED_SOURCE]: true, kind: 'persona', persona: item.persona, redact: buildRedactor(options.db, null) } }
}

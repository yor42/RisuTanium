import { repairDatabaseIds } from '../../../process/chatIds'
import type { TaskPreset } from '../../../process/utility/taskPreset'
import { builtinReadsOffAfterImport } from '../../../process/utility/assistants/builtinIrisImport'
import type { UtilityHistoryLimits } from '../../../process/utility/conversations/conversationLimits'
import type { SavedConversation } from '../../../process/utility/conversations/conversationModel'
import type { JsonObject, JsonValue } from '../../blockFrame'
import type { ChatDraftEntry, Database, UtilityWorkspace } from '../../database.svelte'
import { repairBotPresetsId } from '../../botPresetRepair'
import { repairCharacterTree, summarizeRepair, type RepairRefusal } from '../../characterTreeRepair'
import { completeRestoredTree } from '../../treeToBlockSet'
import { Store2BackendError } from '../backend/errors'
import type { Store2Backend, Store2Read } from '../backend/types'
import { readBaseContentIndex, type BaseContentIndex, type BaseContentOptions } from '../baseContent'
import { IMPORT_REPLACES_BASE, type BuildContext, type BuiltCommit, type Carry, type Committer, type CommitResult } from '../commit'
import { classifyCommitRead } from '../commitKey'
import { builtCommitOf, planScopedEncode, type ScopedPlan } from '../codec/scoped'
import { carryManifest } from '../codec/manifest'
import { CodecError, type EncodedTree, type ListDerivation } from '../codec/types'
import {
    defaultKeyEnv, readUnit, UNIT_TYPE, type KeyEnv, type LegacyList, type Manifest,
} from '../format'
import { withPageUsage } from '../../../usage/usageLedger'
import { withLegacyKeep } from './convert'
import {
    LegacyReadError, readLegacyUnit, resolveLegacyTree, type IncompleteItem, type LegacyEntryReader, type ResolvedLegacyTree,
    type ResolveOptions,
} from './resolve'

/**
 * Importing a decoded legacy-shaped tree (a `.bin` database entry, an old numbered backup) over the profile a store2
 * page already holds. This is the library core of the Settings import, without any page, prompt or string:
 *
 *   1. repairs, in the order the restore has always run them, with the unit of an archived character read through the
 *      injected reader and never through the device store;
 *   2. `resolveLegacyTree` through the same reader; what it could not bring in goes to `hooks.confirmIncomplete`,
 *      and a decline writes nothing;
 *   3. `planScopedEncode` of the whole resolved tree with no `previous`, so every entity id is new and no imported
 *      character takes over an identity of the current profile. A unit whose type, framed length, CRC and digest equal a
 *      unit of the base index takes that unit's key instead of a new one, each base key at most once per encode;
 *   4. one `commit()` over a fresh read of the commit key, `label: 'import'` and `force: true`, so the replaced
 *      `current` always enters `retained`.
 *
 * Invariants:
 *  - Nothing is written before every question is answered and the plan exists. Every refusal before `commit()`
 *    (repair refusal, read failure, decline, unsavable tree, unreadable base) leaves the store as it was.
 *  - The imported manifest carries what the replaced one must not lose (`carryManifest`): `fixed.legacyKeep` (the
 *    stage 5 asset sweep reads it from every manifest the commit key names), fields this build does not know, and the
 *    `req` union. The manifest it is carried from is the one named by `current` of the very read handed to
 *    `commit()`; with a different read the new manifest could name a keep-list unit only an older manifest names,
 *    which an ordinary commit must not do. A base that cannot be read stops the import.
 *  - A commit that names any unit of the base index carries `{ from, units }`, `from` being the manifest the index was
 *    read from, so it lands only while the commit key still names `from`. A commit that names none replaces its base
 *    (`IMPORT_REPLACES_BASE`). The base index is read before the plan; the manifest whose keep is carried is still the
 *    one named by the read handed to `commit()`. An index that cannot be read, or is partial, only removes candidates.
 *  - The decoded tree is released (`ImportSource.tree` set to null) as soon as it is resolved; the plan holds the
 *    encoded units, not the tree, so the commit's build needs nothing of it.
 *
 * The build is `buildImport`, shared with the boot-time installer, which has no `current` to commit over.
 */

export type RepairSummary = ReturnType<typeof summarizeRepair>

/** The decoded tree; the import sets `tree` to null once it no longer needs it. */
export interface ImportSource {
    tree: Database | null
}

export interface ImportRequest {
    source: ImportSource
    /** Reads the cold-storage units the tree's pointers name (the `.bin` entries, or the page's legacy units). */
    reader: LegacyEntryReader
    committer: Committer
    backend: Store2Backend
    lists: ListDerivation
    env?: KeyEnv
    resolve?: ResolveOptions
    /**
     * A keep list for old files the profile still holds (built with `LegacyListBuilder`), written as the imported
     * manifest's `fixed.legacyKeep` in place of the carried one. Absent, the replaced manifest's keep set is carried.
     */
    legacyKeep?: LegacyList
    /**
     * The page's own task presets, kept by value: a `.bin` carries none, so the list the page holds is set on the imported
     * tree. Absent or empty: the imported profile has none. The tree's own `taskPresets` key is removed either way.
     */
    taskPresets?: readonly JsonObject[]
    /**
     * The page's own utility workspaces, kept by value: a `.bin` carries none, so the list the page holds is set on the imported
     * tree. Absent or empty: the imported profile has none. The tree's own `utilityWorkspaces` key is removed either way.
     */
    utilityWorkspaces?: readonly JsonObject[]
    /**
     * The page's own saved Utility conversations (readable ones and placeholders, a placeholder's `storedEntry` already taken
     * from the base), kept by value: a `.bin` carries none. Absent or empty: the imported profile has none. The tree's own
     * `utilityConversations` key is removed either way.
     */
    utilityConversations?: readonly JsonObject[]
    /** The page's own history limits, kept by value. Absent: the imported profile has none; the tree's own key is removed either way. */
    utilityHistoryLimits?: JsonObject
    /** The page's own tool rounds per reply, kept by value and verbatim (a junk or out-of-range value included): a `.bin` carries none. Absent: the imported profile has none; the tree's own key is removed either way. */
    utilityToolRounds?: JsonValue
    /** The page's own Iris limits, kept by value and verbatim (junk included): a `.bin` carries none. Absent: the imported profile has none; the tree's own keys are removed either way. */
    irisToolRounds?: JsonValue
    irisCardLimit?: JsonValue
    irisHigherLimits?: JsonValue
    irisPendingDeleteLimit?: JsonValue
    irisPendingCreateLimit?: JsonValue
    /**
     * The page's own skill library container, kept by value and verbatim (a container that is not an array, and a record this
     * build cannot read, included): a `.bin` carries none. Absent: the imported profile has none; the tree's own key is removed
     * either way.
     */
    utilityLibrary?: JsonValue
    /** The page's own library limits value, kept by value and verbatim. Absent: the imported profile has none; the tree's own key is removed either way. */
    utilityLibraryLimits?: JsonValue
    /** The page's own MCP server container, kept by value and verbatim (a non-array container and a record this build cannot read included): a `.bin` carries none. Absent: the imported profile has none; the tree's own key is removed either way. */
    utilityMcpServers?: JsonValue
    /** The page's own custom slash command container, kept by value and verbatim (a non-array container and a record this build cannot read included): a `.bin` carries none. Absent: the imported profile has none; the tree's own key is removed either way. */
    slashCommands?: JsonValue
    /** The page's own Hybrid assistant list, kept by value and verbatim (a non-array container and a record this build cannot read included): a `.bin` carries none. Absent: the imported profile has none; the tree's own key is removed either way. */
    utilityAssistants?: JsonValue
    /** The page's own default Hybrid assistant id, kept by value and verbatim: a `.bin` carries none. Absent: the imported profile has none; the tree's own key is removed either way. */
    defaultUtilityAssistantId?: JsonValue
    /** The page's own side-chat assistant id, kept by value and verbatim: a `.bin` carries none. Absent: the imported profile has none; the tree's own key is removed either way. */
    sideChatAssistantId?: JsonValue
    /** The page's own record of removed Iris history imports, kept by value and verbatim (a container this build cannot read included): a `.bin` carries none. Absent: the imported profile has none; the tree's own key is removed either way. */
    irisHistoryImports?: JsonValue
    /** The page's own assistant memory container, kept by value and verbatim (an inert container and an unreadable entry included): a `.bin` carries none. Absent: the imported profile has none; the tree's own key is removed either way. */
    utilityMemory?: JsonValue
    /** The page's own schedule list, kept by value and verbatim (a non-array container, an inert entry and an unreadable entry included): a `.bin` carries none. Absent: the imported profile has none; the tree's own key is removed either way. */
    utilitySchedules?: JsonValue
    /**
     * The page's own installed theme packs, kept by value: a `.bin` carries none, so the list the page holds is set on the
     * imported tree. Absent or empty: the imported profile has none. The tree's own `themePacks` key is removed either way.
     */
    themePacks?: readonly JsonValue[]
    /**
     * The page's own active theme pack id (a record id or a `builtin:<slug>`), kept as it is. Carried on its own: it is set
     * whether or not the page holds any record. Absent: the imported profile has none; the tree's own key is removed either way.
     */
    activeThemePack?: string
    /**
     * The page's own usage ledger keys (`u1|...`, values as they are), kept by value: a `.bin` carries none, so they are set
     * beside the imported file's own non-usage `statics` keys. Absent: the imported profile has none. The file's own usage
     * keys, of any version, are removed either way.
     */
    usageStatics?: JsonObject
    /**
     * The page's own per-model price overrides, kept by value: a `.bin` carries none. Absent: the imported profile has none.
     * The tree's own `usagePriceOverrides` key is removed either way.
     */
    usagePriceOverrides?: JsonObject
    /** The page's own ChroMemory choice, carried as it is: a `.bin` has none. Absent: the imported profile has none; the tree's own key is removed either way. */
    ltmEngine?: boolean
    /** The page's own ChroMemory settings, kept by value. Absent: the imported profile has none; the tree's own key is removed either way. */
    ltmSettings?: JsonValue
    /**
     * The page's own unsent message edits and hint flags (chatDrafts entries), kept by value: a `.bin` carries none, so the list
     * the page holds is set on the imported tree. Absent or empty: the imported profile has none. The tree's own key is removed
     * either way.
     */
    chatDrafts?: readonly JsonObject[]
    /**
     * The content index of the base the import is built over, read before the plan. `importLegacyTree` reads one from the
     * commit key when absent, so a page import always reuses by content; the boot installer never passes one (it judges no
     * carry), so a boot import writes every unit under a fresh key.
     */
    baseContent?: () => Promise<BaseContentIndex>
}

export interface ImportHooks {
    /** What the resolve could not bring in. `false` declines: nothing is written. */
    confirmIncomplete(items: readonly IncompleteItem[]): Promise<boolean>
    /** Observes the import's phases. Synchronous and return value ignored: it can neither delay nor fail the import. */
    onPhase?(phase: string): void
}

/** Calls `hooks.onPhase` without awaiting it and without letting it throw: an observer never decides the import's outcome. */
export function notePhase(hooks: ImportHooks, phase: string): void {
    try {
        hooks.onPhase?.(phase)
    } catch {
        // An observer that fails is ignored.
    }
}

/**
 * What the import came to. The commit's own outcomes pass through unchanged (`conflict`, `unknown`, `failed`,
 * `refused` with `marker-present` among its reasons, `abandoned` with its cause); the rest were decided before
 * any write. A `build` that throws propagates out of `commit()` as the committer defines (`Store2BulkAbortError` on
 * the bulk path).
 */
export type ImportOutcome =
    | (Extract<CommitResult, { status: 'committed' }> & { repair: RepairSummary })
    | Exclude<CommitResult, { status: 'committed' }>
    | { status: 'declined' }
    /** A unit could not be read (as opposed to being absent): the file changed or the store failed. */
    | { status: 'read-failed', error: LegacyReadError }
    /** An archived character cannot be given a usable, unique id. */
    | { status: 'repair-refused', refusals: readonly RepairRefusal[] }
    /** The codec cannot hold the tree (a container that is not a list, a character that is not an object). */
    | { status: 'unsavable', detail: string }
    /** The manifest `current` names is absent, damaged or unreadable, so its keep set cannot be carried. */
    | { status: 'base-unreadable', detail: string }

/** What the imported manifest keeps of the one it replaces, or an explicit keep list. */
export interface ImportKeep {
    /** The manifest named by `current` of the read the build is committed over. */
    base?: Manifest
    list?: LegacyList
}

export interface ImportBuild {
    newUnits: number
    build(context: BuildContext): Promise<BuiltCommit> | BuiltCommit
}

/**
 * What `buildImport` builds from: the number of units the commit writes (the manifest included) and the step that
 * produces them under the attempt's context. A `ScopedPlan` satisfies it (`finalize` returns the planned tree); a
 * streamed import returns the built commit itself, after uploading its other units through the context. Either way
 * `finalize` is called once per attempt, and `newUnits` is known before any key exists.
 */
export interface ImportUnits {
    newUnits: number
    finalize(context: BuildContext): EncodedTree | BuiltCommit | Promise<BuiltCommit>
}

/**
 * The commit build of an import: the plan's tree under the attempt's mint, its manifest carrying `keep.base`
 * (`carryManifest`), and, with `keep.list`, the list as one more unit that the manifest's `legacyKeep` names (the
 * shape the conversion gives its own keep list). The same object serves the commit of a page and the installer of a
 * boot, which add their own `convertedFrom` or label.
 */
export function buildImport(plan: ImportUnits, keep: ImportKeep = {}): ImportBuild {
    const carry = (built: BuiltCommit): BuiltCommit => {
        built.manifest.body = carryManifest(keep.base, built.manifest.body)
        return built
    }
    const carried: ImportBuild = {
        newUnits: plan.newUnits,
        build(context) {
            const made = plan.finalize(context)
            if (made instanceof Promise) {
                return made.then(carry)
            }
            return carry('manifestKey' in made ? builtCommitOf(made) : made)
        },
    }
    // An explicit list replaces the carried keep set (it is written after the carry), through the conversion's own wrapper.
    return keep.list === undefined ? carried : withLegacyKeep(carried, keep.list)
}

/** The character an archived character's unit holds, read through `reader`; null when the unit cannot supply one. A failed read rejects. */
async function readStubCharacter(reader: LegacyEntryReader, stub: Record<string, unknown>): Promise<unknown> {
    const key = stub.coldstorage
    if (typeof key !== 'string' || key === '') {
        return null
    }
    const read = await readLegacyUnit(reader, key, 'stub')
    if (read.status !== 'ok') {
        return null
    }
    const value = read.value as { character?: unknown } | null | undefined
    return value?.character ?? null
}

export type TreeRepairResult =
    | { status: 'repaired', summary: RepairSummary, replacedIds: ReadonlyMap<string, string> }
    | { status: 'refused', refusals: readonly RepairRefusal[] }

/**
 * Makes a decoded tree one the codec can hold, in the order the restore has always run the repairs: the character
 * list (an archived character takes back the id its unit records, read through `reader`), chat and character ids, the
 * containers the encoder reads, then a preset id that names no preset. The tree is changed in place; the caller owns
 * it. A read failure of the reader rejects (`LegacyReadError`).
 */
export async function repairImportTree(tree: Database, reader: LegacyEntryReader): Promise<TreeRepairResult> {
    const replacedIds = new Map<string, string>()
    const repaired = await repairCharacterTree(tree, 'restore', { readUnitCharacter: stub => readStubCharacter(reader, stub), replacedIds })
    if (repaired.refusals.length > 0) {
        return { status: 'refused', refusals: repaired.refusals }
    }
    repairDatabaseIds(tree)
    repairImportRoot(tree)
    return { status: 'repaired', summary: summarizeRepair(repaired.notices), replacedIds }
}

/**
 * The repairs of everything outside the character list, run after the character and id repairs: the containers the
 * encoder reads (`completeRestoredTree`), then a preset id that names no preset (`repairBotPresetsId`), in that order.
 * Shared by the whole and the streamed prepare, so neither can run one without the other. The tree is changed in place.
 */
export function repairImportRoot(tree: Database): void {
    completeRestoredTree(tree)
    repairBotPresetsId(tree)
}

/**
 * Sets the page's own task presets, installed theme packs, active theme pack, usage keys, price overrides, ChroMemory
 * choice and settings, and unsent message edits and hint flags on a resolved database, which holds a copy of the file's root: a `.bin` carries none of them (its export leaves them out), so
 * a key of that name in the file is dropped (for `statics`, its usage keys only), and only what `request` passes is set.
 * `resolveLegacyTree` has already removed `taskPresets`. Shared by the whole and the streamed prepare.
 *
 * One rule on the carried assistants: when the tree's `irisEnabled` is not `true` (a `.bin` never carries it), the built-in
 * Iris record's `readsAppData` is set off, `builtinReadsOffAfterImport`. The record, its preset and its conversations stay.
 */
export function applyImportOverlay(
    database: Database, request: Pick<ImportRequest, 'taskPresets' | 'utilityWorkspaces' | 'utilityConversations' | 'utilityHistoryLimits' | 'utilityToolRounds' | 'irisToolRounds' | 'irisCardLimit' | 'irisHigherLimits' | 'irisPendingDeleteLimit' | 'irisPendingCreateLimit' | 'utilityLibrary' | 'utilityLibraryLimits' | 'utilityMcpServers' | 'slashCommands' | 'utilityAssistants' | 'defaultUtilityAssistantId' | 'sideChatAssistantId' | 'irisHistoryImports' | 'utilityMemory' | 'utilitySchedules' | 'themePacks' | 'activeThemePack' | 'usageStatics' | 'usagePriceOverrides' | 'ltmEngine' | 'ltmSettings' | 'chatDrafts'>,
): void {
    if (request.taskPresets !== undefined && request.taskPresets.length > 0) {
        // The objects stay open: the type names the fields this build reads, the stored object keeps every key.
        database.taskPresets = request.taskPresets.map(preset => structuredClone(preset) as unknown as TaskPreset)
    }
    if (request.utilityWorkspaces !== undefined && request.utilityWorkspaces.length > 0) {
        // Plain JSON the codec reads field by field; the stored object keeps every key.
        database.utilityWorkspaces = request.utilityWorkspaces.map(workspace => structuredClone(workspace) as unknown as UtilityWorkspace)
    }
    // Deleted first, so the file's own keys never survive a page that holds none; the history limits sit in the config root, so
    // the page's limits are set whole and no key of the file's survives beside them.
    delete database.utilityConversations
    delete database.utilityHistoryLimits
    if (request.utilityConversations !== undefined && request.utilityConversations.length > 0) {
        // Plain JSON the codec reads field by field; the stored objects keep every key.
        database.utilityConversations = request.utilityConversations.map(item => structuredClone(item) as unknown as SavedConversation)
    }
    if (request.utilityHistoryLimits !== undefined) {
        database.utilityHistoryLimits = structuredClone(request.utilityHistoryLimits) as UtilityHistoryLimits
    }
    // The tool rounds sit in the config root as well: the file's own key is removed, then the page's value is set as it is.
    delete database.utilityToolRounds
    if (request.utilityToolRounds !== undefined) {
        database.utilityToolRounds = structuredClone(request.utilityToolRounds) as unknown as Database['utilityToolRounds']
    }
    // The Iris limits sit in the config root as well: the file's own keys are removed, then the page's values are set as they are.
    delete database.irisToolRounds
    delete database.irisCardLimit
    delete database.irisHigherLimits
    delete database.irisPendingDeleteLimit
    delete database.irisPendingCreateLimit
    if (request.irisToolRounds !== undefined) {
        database.irisToolRounds = structuredClone(request.irisToolRounds) as unknown as Database['irisToolRounds']
    }
    if (request.irisCardLimit !== undefined) {
        database.irisCardLimit = structuredClone(request.irisCardLimit) as unknown as Database['irisCardLimit']
    }
    if (request.irisHigherLimits !== undefined) {
        database.irisHigherLimits = structuredClone(request.irisHigherLimits) as unknown as Database['irisHigherLimits']
    }
    if (request.irisPendingDeleteLimit !== undefined) {
        database.irisPendingDeleteLimit = structuredClone(request.irisPendingDeleteLimit) as unknown as Database['irisPendingDeleteLimit']
    }
    if (request.irisPendingCreateLimit !== undefined) {
        database.irisPendingCreateLimit = structuredClone(request.irisPendingCreateLimit) as unknown as Database['irisPendingCreateLimit']
    }
    // The skill library and its limits sit in the config root too: the file's own keys are removed, then the page's values are
    // set as they are, so a container this build cannot read survives the import.
    delete database.utilityLibrary
    delete database.utilityLibraryLimits
    // The Database type names the readable shape, not every value kept verbatim (a non-array container stays as the page held it).
    if (request.utilityLibrary !== undefined) {
        database.utilityLibrary = structuredClone(request.utilityLibrary) as unknown as Database['utilityLibrary']
    }
    if (request.utilityLibraryLimits !== undefined) {
        database.utilityLibraryLimits = structuredClone(request.utilityLibraryLimits) as unknown as Database['utilityLibraryLimits']
    }
    // The MCP servers sit in the config root as well: the file's own key is removed, then the page's value is set as it is.
    delete database.utilityMcpServers
    if (request.utilityMcpServers !== undefined) {
        database.utilityMcpServers = structuredClone(request.utilityMcpServers) as unknown as Database['utilityMcpServers']
    }
    // The custom slash commands sit in the config root too: the file's own key is removed, then the page's value is set as it is.
    delete database.slashCommands
    if (request.slashCommands !== undefined) {
        database.slashCommands = structuredClone(request.slashCommands) as unknown as Database['slashCommands']
    }
    // The Hybrid assistants and the default's id sit in the config root too: the file's own keys are removed, then the page's values are set as they are.
    delete database.utilityAssistants
    delete database.defaultUtilityAssistantId
    delete database.sideChatAssistantId
    if (request.utilityAssistants !== undefined) {
        database.utilityAssistants = structuredClone(request.utilityAssistants) as unknown as Database['utilityAssistants']
        // Iris ends off whenever the imported tree does not turn it on, and an Iris that is off reads nothing: the built-in's
        // app-data switch goes off and everything else of the record stays. The import commit writes this value itself.
        if (database.irisEnabled !== true) {
            database.utilityAssistants = builtinReadsOffAfterImport(database.utilityAssistants) as Database['utilityAssistants']
        }
    }
    if (request.defaultUtilityAssistantId !== undefined) {
        database.defaultUtilityAssistantId = structuredClone(request.defaultUtilityAssistantId) as unknown as Database['defaultUtilityAssistantId']
    }
    if (request.sideChatAssistantId !== undefined) {
        database.sideChatAssistantId = structuredClone(request.sideChatAssistantId) as unknown as Database['sideChatAssistantId']
    }
    // The record of removed Iris history imports sits in the config root too: the file's own key is removed, then the page's value is set as it is.
    delete database.irisHistoryImports
    if (request.irisHistoryImports !== undefined) {
        database.irisHistoryImports = structuredClone(request.irisHistoryImports) as unknown as Database['irisHistoryImports']
    }
    // The assistant memory container sits in the config root too: the file's own key is removed, then the page's value is set as it is.
    delete database.utilityMemory
    if (request.utilityMemory !== undefined) {
        database.utilityMemory = structuredClone(request.utilityMemory) as unknown as Database['utilityMemory']
    }
    // The schedule list sits in the config root too: the file's own key is removed, then the page's value is set as it is.
    delete database.utilitySchedules
    if (request.utilitySchedules !== undefined) {
        database.utilitySchedules = structuredClone(request.utilitySchedules) as unknown as Database['utilitySchedules']
    }
    delete database.themePacks
    delete database.activeThemePack
    if (request.activeThemePack !== undefined) {
        database.activeThemePack = request.activeThemePack
    }
    if (request.themePacks !== undefined && request.themePacks.length > 0) {
        database.themePacks = request.themePacks.map(pack => structuredClone(pack))
    }
    const statics = withPageUsage(database.statics as JsonValue | undefined, request.usageStatics)
    if (statics !== (database.statics as JsonValue | undefined)) {
        // The file's statics is JSON read from a file, so it is not checked against the field's type; a value that is not an
        // object is replaced by the defaults whenever the page has usage, and is otherwise returned as it was.
        database.statics = statics as Database['statics']
    }
    delete database.usagePriceOverrides
    if (request.usagePriceOverrides !== undefined) {
        // Stored overrides are plain JSON whose shape this build reads leniently, as the task presets above.
        database.usagePriceOverrides = structuredClone(request.usagePriceOverrides) as unknown as Database['usagePriceOverrides']
    }
    delete database.ltmEngine
    delete database.ltmSettings
    if (request.ltmEngine !== undefined) {
        database.ltmEngine = request.ltmEngine
    }
    if (request.ltmSettings !== undefined) {
        // The settings are plain JSON the reader narrows; the stored object keeps every key.
        database.ltmSettings = structuredClone(request.ltmSettings)
    }
    // Deleted first, so the file's own key never survives a page that holds none, on the whole and the streamed path alike.
    delete database.chatDrafts
    if (request.chatDrafts !== undefined && request.chatDrafts.length > 0) {
        // Plain JSON the codec reads field by field; the stored entries keep every key.
        database.chatDrafts = request.chatDrafts.map(entry => structuredClone(entry) as unknown as ChatDraftEntry)
    }
}

/**
 * The incomplete-data question of an import. True when nothing is incomplete or the caller confirmed; false is the
 * decline, after which nothing is written. Shared by the whole and the streamed prepare, which ask it at most once.
 */
export async function confirmImportIncomplete(incomplete: readonly IncompleteItem[], hooks: Pick<ImportHooks, 'confirmIncomplete'>): Promise<boolean> {
    return incomplete.length === 0 || await hooks.confirmIncomplete(incomplete)
}

async function planResolved(
    hold: { resolved: ResolvedLegacyTree | null }, options: { lists: ListDerivation, env: KeyEnv, content: BaseContentIndex | null },
): Promise<ScopedPlan | { status: 'unsavable', detail: string }> {
    const database = hold.resolved?.database
    hold.resolved = null
    if (database === undefined) {
        throw new TypeError('The resolved tree was already released.')
    }
    try {
        return await planScopedEncode(
            database,
            { env: options.env, lists: options.lists, seq: 0, createdAt: options.env.now(), ...(options.content === null ? {} : { content: options.content }) },
            { modules: true, characters: 'all' },
        )
    } catch (error) {
        if (error instanceof CodecError) {
            return { status: 'unsavable', detail: error.message }
        }
        throw error
    }
}

export type BaseManifest =
    | { status: 'none' }
    | { status: 'ok', manifest: Manifest }
    | { status: 'unreadable', detail: string }
    | { status: 'failed', cause: Store2BackendError }

/**
 * The manifest `current` of `read` names. `none` when `read` is not a parsed key naming a current: the commit itself
 * refuses such a read, and nothing is built.
 */
export async function baseManifestOf(backend: Store2Backend, read: Store2Read): Promise<BaseManifest> {
    const classified = classifyCommitRead(read)
    if (classified.status !== 'parsed' || classified.value.current === null) {
        return { status: 'none' }
    }
    const key = classified.value.current.key
    let bytes: Uint8Array | null
    try {
        bytes = (await backend.readUnits([key])).get(key) ?? null
    } catch (error) {
        if (error instanceof Store2BackendError) {
            return { status: 'failed', cause: error }
        }
        throw error
    }
    if (bytes === null) {
        return { status: 'unreadable', detail: `The current manifest ${key} is absent.` }
    }
    const unit = readUnit(bytes, UNIT_TYPE.manifest)
    if (unit.status !== 'ok' && unit.status !== 'stale') {
        return { status: 'unreadable', detail: `The current manifest ${key} cannot be read: ${unit.reason}` }
    }
    return { status: 'ok', manifest: unit.value.body as Manifest }
}

/** The plan of a tree that was repaired, resolved and confirmed, with the summary of the repairs. */
export interface PreparedImport {
    plan: ScopedPlan
    repair: RepairSummary
    /** The base index the plan reused from; null when the request passed none. */
    content: BaseContentIndex | null
}

/** What `prepareImport` ends in before any write: everything of `ImportOutcome` that is decided without the commit key. */
export type PrepareStop = Extract<ImportOutcome, { status: 'declined' | 'read-failed' | 'repair-refused' | 'unsavable' }>

/**
 * Steps 1 to 3 of the import, shared by the page commit and the boot installer: repairs, resolve, the incomplete-data
 * question, the plan. Nothing is written. The decoded tree is released once resolved.
 *
 * Invariant: a streamed prepare (`prepareImportStream`) runs the same steps over a file it reads in pieces. Every
 * step here that is not tied to the whole tree being resident is one shared function (`repairCharacterIds`,
 * `resolveLegacyCharacter`, `repairImportRoot`, `resolveLegacyRoot`, `applyImportOverlay`, `confirmImportIncomplete`)
 * that both prepares call. A step added to this prepare must be added to the streamed prepare through a shared
 * function, or the streamed prepare must return 'whole' for the files it affects, so the two never drift.
 * `replacedIds` needs no streamed counterpart: the streamed prepare returns 'whole' for every file holding an id the
 * repair would replace.
 */
export async function prepareImport(
    request: Pick<ImportRequest, 'source' | 'reader' | 'lists' | 'env' | 'resolve' | 'taskPresets' | 'utilityWorkspaces' | 'utilityConversations' | 'utilityHistoryLimits' | 'utilityToolRounds' | 'irisToolRounds' | 'irisCardLimit' | 'irisHigherLimits' | 'irisPendingDeleteLimit' | 'irisPendingCreateLimit' | 'utilityLibrary' | 'utilityLibraryLimits' | 'utilityMcpServers' | 'slashCommands' | 'utilityAssistants' | 'defaultUtilityAssistantId' | 'sideChatAssistantId' | 'irisHistoryImports' | 'utilityMemory' | 'utilitySchedules' | 'themePacks' | 'activeThemePack' | 'usageStatics' | 'usagePriceOverrides' | 'ltmEngine' | 'ltmSettings' | 'chatDrafts' | 'baseContent'>, hooks: ImportHooks,
): Promise<PreparedImport | PrepareStop> {
    let tree = request.source.tree
    if (tree === null) {
        throw new TypeError('The decoded tree was already released.')
    }
    const hold: { resolved: ResolvedLegacyTree | null } = { resolved: null }
    let repair: RepairSummary
    let incomplete: readonly IncompleteItem[]
    try {
        const repaired = await repairImportTree(tree, request.reader)
        if (repaired.status === 'refused') {
            return { status: 'repair-refused', refusals: repaired.refusals }
        }
        repair = repaired.summary
        notePhase(hooks, 'import repaired')
        const resolved = await resolveLegacyTree(tree, request.reader, { ...request.resolve, replacedIds: repaired.replacedIds })
        notePhase(hooks, 'import resolved')
        applyImportOverlay(resolved.database, request)
        incomplete = resolved.incomplete
        hold.resolved = resolved
    } catch (error) {
        if (error instanceof LegacyReadError) {
            return { status: 'read-failed', error }
        }
        throw error
    }
    tree = null
    request.source.tree = null

    if (!(await confirmImportIncomplete(incomplete, hooks))) {
        return { status: 'declined' }
    }
    const env: KeyEnv = request.env ?? defaultKeyEnv
    let content: BaseContentIndex | null = null
    if (request.baseContent !== undefined) {
        notePhase(hooks, 'import base index start')
        content = await request.baseContent()
        notePhase(hooks, `import base indexed, ${content.stats.units} units, ${content.stats.bytes} bytes, ${content.stats.skipped} skipped`)
    }
    const plan = await planResolved(hold, { lists: request.lists, env, content })
    if ('status' in plan) {
        return plan
    }
    notePhase(hooks, `import planned, ${plan.newUnits} units`)
    return { plan, repair, content }
}

/**
 * The carry of an import commit: the base units the new tree names (`reused`, counted by the plan or the streamed
 * encode) under the manifest the index was read from, or the sentinel when it names none. A count above zero without a
 * manifest to carry from cannot arise (an index with no `from` is empty) and is a programming error.
 */
export function importCarry(content: BaseContentIndex | null, reused: number): Carry | typeof IMPORT_REPLACES_BASE {
    if (reused === 0) {
        return IMPORT_REPLACES_BASE
    }
    if (content === null || content.from === null) {
        throw new TypeError('An import reused base units without a base index to carry from.')
    }
    return { from: content.from, units: reused }
}

/** The index of the commit key `committer` holds now. A commit key that cannot be read gives an empty index: no candidates, never a refusal. */
export async function indexOfCommitKey(request: Pick<ImportRequest, 'committer' | 'backend'>, options?: BaseContentOptions): Promise<BaseContentIndex> {
    let read: Store2Read
    try {
        read = await request.committer.readCommit()
    } catch (error) {
        if (error instanceof Store2BackendError) {
            return { from: null, units: new Map(), stats: { units: 0, bytes: 0, skipped: 0, backendError: true } }
        }
        throw error
    }
    return readBaseContentIndex(request.backend, read, options)
}

export async function importLegacyTree(request: ImportRequest, hooks: ImportHooks): Promise<ImportOutcome> {
    const prepared = await prepareImport({ ...request, baseContent: request.baseContent ?? (() => indexOfCommitKey(request)) }, hooks)
    if ('status' in prepared) {
        return prepared
    }
    const { plan, repair, content } = prepared

    // The base is read from the very commit-key read the commit is made over.
    let read: Store2Read
    let base: BaseManifest
    try {
        read = await request.committer.readCommit()
        base = await baseManifestOf(request.backend, read)
    } catch (error) {
        if (error instanceof Store2BackendError) {
            return { status: 'failed', cause: error }
        }
        throw error
    }
    if (base.status === 'failed') {
        return { status: 'failed', cause: base.cause }
    }
    if (base.status === 'unreadable') {
        return { status: 'base-unreadable', detail: base.detail }
    }
    const built = buildImport(plan, { base: base.status === 'ok' ? base.manifest : undefined, list: request.legacyKeep })
    notePhase(hooks, 'import commit start')
    const result = await request.committer.commit(read, { newUnits: built.newUnits, build: built.build, label: 'import', force: true, carry: importCarry(content, plan.carried.units) })
    return result.status === 'committed' ? { ...result, repair } : result
}

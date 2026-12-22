/**
 * The opt-in startup resume: with the device preference on, the launch opens the default assistant's newest saved
 * workspace-free Hybrid chat that is never a side chat (MC-15371), else a fresh Hybrid chat bound to it. It is only ever loaded dynamically by the launch
 * (`startLaunchNavigation`, when the preference is on), so the conversation engine it imports costs a boot with the
 * preference off nothing.
 *
 * `planStartupResume` decides synchronously and changes nothing; null leaves the boot exactly as it was. A plan that
 * will run claims the launch (the restore then does not pick), so every guard sits in the plan and none after the claim.
 * `applyStartupResume` then opens the plan through the Home entries with a confirm that always declines and a final
 * `stillIdle` check just before the screen. The launch never sends, continues, compacts, binds a workspace or asks.
 *
 * After the claim the apply can still end without a screen, each leaving Home with no restore pick (accepted): the
 * assistant went away or began deleting before the bind, the mode change was refused, `stillIdle` found the user had
 * already moved or the engine was no longer idle, or the saved chat vanished before it opened.
 */
import { homeIdleAtLaunch, productionHomeIdleDeps, type HomeIdleDeps } from '../../ts/lastCharacterRestore'
// Loaded with this module, so the entries' own dynamic imports resolve without a chunk fetch while the user may be tapping.
import '../../ts/alert'
import './workspacePick'
import { defaultAssistant, assistantAcceptsWork } from '../../ts/process/utility/assistants/assistantModel'
import { canStartHybrid } from '../../ts/process/utility/assistants/hybridPersona'
import { isSideChatRecord, readAssistantBinding, readOnlyReason, type Conversation } from '../../ts/process/utility/conversations/conversationModel'
import { getSavedConversation, readableConversations } from '../../ts/process/utility/conversations/conversationStore'
import { utilityEngineIdle } from '../../ts/process/utility/utilityConversation.svelte'
import { getPageStorageMode } from '../../ts/storage/pageStorageMode'
import { DBState } from '../../ts/stores.svelte'
import { hybridEntryVisible, openHomeConversation, startHomeConversation, type HomeEntryOptions } from './hybridEntry'
import { readStartupResume } from './startupResumePref'

export type ResumePlan =
    | { kind: 'open', id: string }
    | { kind: 'fresh', assistantId: string }

/** The default assistant as far as the resume looks at it. */
export interface ResumeAssistant {
    id: string
    presetId: string
}

/** Everything the plan reads or does, so a test can drive each clause. */
export interface StartupResumeDeps {
    preference(): boolean
    home: HomeIdleDeps
    readOnlyPage(): boolean
    hybridVisible(): boolean
    defaultAssistant(): ResumeAssistant | undefined
    acceptsWork(id: string): boolean
    canStartHybrid(id: string): boolean
    presetExists(id: string): boolean
    conversations(): readonly Conversation[]
    savedConversation(id: string): Conversation | undefined
    engineIdle(): boolean
    openSaved(id: string, options: HomeEntryOptions): Promise<boolean>
    startFresh(assistantId: string, options: HomeEntryOptions): Promise<boolean>
}

/** A confirm that shows nothing and declines, so the launch never replaces unsaved work. */
export const NEVER_ASK = (): Promise<boolean> => Promise.resolve(false)

export function productionStartupResumeDeps(): StartupResumeDeps {
    return {
        preference: () => readStartupResume(),
        home: productionHomeIdleDeps(),
        readOnlyPage: () => getPageStorageMode().kind === 'read-only',
        hybridVisible: () => hybridEntryVisible({ visibleModes: DBState.db.visibleModes, hideUnusedModes: DBState.db.hideUnusedModes }, getPageStorageMode()),
        defaultAssistant: () => {
            const view = defaultAssistant()
            return view !== undefined && view.id !== null && view.presetId !== null ? { id: view.id, presetId: view.presetId } : undefined
        },
        acceptsWork: (id) => assistantAcceptsWork(id),
        canStartHybrid: (id) => canStartHybrid(id),
        presetExists: (id) => (DBState.db.taskPresets ?? []).some((preset) => preset.id === id),
        conversations: () => readableConversations(),
        savedConversation: (id) => getSavedConversation(id),
        engineIdle: () => utilityEngineIdle(),
        openSaved: (id, options) => openHomeConversation(id, options),
        startFresh: (assistantId, options) => startHomeConversation('hybrid', { assistantId }, options),
    }
}

/** A record time as a sortable number; anything that is not a finite number sorts as the oldest. */
function timeOf(conversation: Conversation): number {
    const at: unknown = conversation.record.updatedAt
    return typeof at === 'number' && Number.isFinite(at) ? at : Number.NEGATIVE_INFINITY
}

function newestEligible(assistantId: string, deps: StartupResumeDeps): string | null {
    let best: Conversation | null = null
    for (const conversation of deps.conversations()) {
        const record = conversation.record
        if (record.mode !== 'hybrid') {
            continue
        }
        const binding = readAssistantBinding(record)
        if (binding.kind !== 'bound' || binding.id !== assistantId) {
            continue
        }
        if (record.workspaceId !== null && record.workspaceId !== undefined) {
            continue
        }
        // A side chat is continued only from its own entry, readable key or not: the launch never lands on one (MC-15371).
        if (isSideChatRecord(record)) {
            continue
        }
        if (readOnlyReason(conversation) !== null || deps.savedConversation(conversation.id) === undefined) {
            continue
        }
        // Strictly newer only, so a tie keeps the earlier one in stored order.
        if (best === null || timeOf(conversation) > timeOf(best)) {
            best = conversation
        }
    }
    return best === null ? null : best.id
}

/** What the launch would resume, or null for no resume. Synchronous, changes nothing, never throws. */
export function planStartupResume(deps: StartupResumeDeps): ResumePlan | null {
    try {
        if (!deps.preference()
            || deps.readOnlyPage()
            || !deps.hybridVisible()
            || !homeIdleAtLaunch(deps.home)
            || !deps.engineIdle()) {
            return null
        }
        const assistant = deps.defaultAssistant()
        if (assistant === undefined || !deps.acceptsWork(assistant.id) || !deps.presetExists(assistant.presetId) || !deps.canStartHybrid(assistant.id)) {
            // A default without a persona behaves as if the switch were off: no plan, so the launch is not claimed.
            return null
        }
        const id = newestEligible(assistant.id, deps)
        return id !== null ? { kind: 'open', id } : { kind: 'fresh', assistantId: assistant.id }
    } catch (error) {
        console.error(error)
        return null
    }
}

/** Opens `plan` through the Home entries. Never throws and never rejects; resolves whether a screen opened. */
export async function applyStartupResume(plan: ResumePlan, deps: StartupResumeDeps): Promise<boolean> {
    try {
        const options: HomeEntryOptions = {
            ask: NEVER_ASK,
            stillIdle: () => homeIdleAtLaunch(deps.home) && deps.engineIdle(),
        }
        return plan.kind === 'open'
            ? await deps.openSaved(plan.id, options)
            : await deps.startFresh(plan.assistantId, options)
    } catch (error) {
        console.error(error)
        return false
    }
}

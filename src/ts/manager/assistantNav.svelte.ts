import { SvelteSet } from 'svelte/reactivity'
import type { SnapshotSkip } from '../process/utility/assistants/assistantSnapshotCreate'
import type { FromCharacterDraft } from './assistantFromCharacterDraft'

export type AssistantPane = 'list' | 'detail' | 'create'

/** The layers of the create view: the two-way start, the blank form, the choice of a source character and the preview. */
export type CreateStep = 'start' | 'blank' | 'source' | 'preview'

/** The dialogs the manager hosts at its root: the duplicate dialog, and the device voices dialog opened from one assistant's Voice section. */
export type AssistantDialog = { kind: 'duplicate', id: string } | { kind: 'voices', from: string }

/**
 * Where the assistants tab is. The manager screen owns one of these, so the place survives a switch to the presets tab and
 * the "New preset" round trip of the create view. Back steps outward: dialog, note editor, notes view, detail or create, list.
 */
export class AssistantNav {
    view = $state<AssistantPane>('list')
    selectedId = $state<string | null>(null)
    /** The notes view of one assistant (the slot the memory screens mount into); null when it is not open. */
    notesFor = $state<string | null>(null)
    /** The note editor of the open notes view: `'new'` for Add, a note id for Edit, null when closed. Implies `notesFor !== null`. */
    editing = $state<string | null>(null)
    /**
     * Unsaved editor text by `'new'` or note id. It lives here, not in the notes view, so a switch to the presets tab and back
     * finds the open editor and its text; `closeNotes` and a change of assistant clear it. Read only when an editor opens.
     */
    readonly drafts = new Map<string, string>()
    /** The assistant whose notes view Back just closed; its "Memory notes" entry takes focus once. */
    notesReturnFor = $state<string | null>(null)
    /** A request to scroll to and focus the profile-wide memory section on the list view; the section clears it. */
    profileFocus = $state(false)
    /** A request to focus the Voice section's heading of the open assistant once; the section clears it. */
    voiceFocus = $state(false)
    /** A request to focus the folder access section's heading of the open assistant once; the section clears it. */
    foldersFocus = $state(false)
    /** The preset the create view has chosen. */
    createPresetId = $state<string | null>(null)
    createName = $state('')
    /** The create view sent the person to the preset editor; Back there returns to the create view. */
    returnToCreate = $state(false)
    dialog = $state<AssistantDialog | null>(null)
    /** Assistants whose delete has been asked or is running; their controls stay off. */
    readonly deleting = new SvelteSet<string>()
    /** The layer of the create view. */
    createStep = $state<CreateStep>('start')
    /** The preview's draft; it lives here so a switch to the presets tab and the "New preset" round trip keep the edits. */
    fromChar = $state<FromCharacterDraft | null>(null)
    /** The assistant just made from a character, with what was left out; drawn above its detail until dismissed or left. */
    createdNotice = $state<{ id: string, skipped: SnapshotSkip[] } | null>(null)
    /** The refusal of the source step (a read that failed, a character that is gone). */
    sourceMessage = $state('')
    /** The chaId whose archived copy is being read, or null. */
    sourceReading = $state<string | null>(null)
    /** A request for the source step to pick this character once, consumed by the step. */
    autoPick = $state<{ chaId: string } | null>(null)
    /**
     * Bumped by every change of step, so a card read or an archived read that is still running is dropped when it resolves.
     * Plain, not state: only the closures that saved it read it.
     */
    sourceGeneration = 0

    openDetail(id: string): void {
        this.createdNotice = null
        this.selectedId = id
        this.closeNotes()
        this.view = 'detail'
    }

    openCreate(): void {
        this.createName = ''
        this.view = 'create'
        this.toStep('start')
        this.createdNotice = null
        this.sourceMessage = ''
        this.autoPick = null
    }

    /** Moves the create view to `step`: the draft goes unless the step is the preview, and a read still running is abandoned. */
    private toStep(step: CreateStep): void {
        this.sourceGeneration++
        this.sourceReading = null
        if (step !== 'preview') {
            this.fromChar = null
        }
        this.createStep = step
    }

    chooseBlank(): void {
        this.toStep('blank')
    }

    chooseFromCharacter(): void {
        this.sourceMessage = ''
        this.toStep('source')
    }

    openPreview(draft: FromCharacterDraft): void {
        this.sourceGeneration++
        this.sourceReading = null
        this.sourceMessage = ''
        this.fromChar = draft
        this.createStep = 'preview'
    }

    /** The preview of `draft` from a grid entry: Back from it goes straight to the list. */
    openFromCharacter(draft: FromCharacterDraft): void {
        this.openCreate()
        draft.entry = 'grid'
        this.openPreview(draft)
    }

    /** The source step with `chaId` already picked: the step reads the archived copy and opens the preview from the grid. */
    openFromArchived(chaId: string): void {
        this.openCreate()
        this.chooseFromCharacter()
        this.autoPick = { chaId }
    }

    /** The assistant made from a character: its detail opens, with a notice when images were left out. */
    finishFromCharacter(id: string, skipped: SnapshotSkip[]): void {
        this.createPresetId = null
        this.toStep('start')
        this.openDetail(id)
        this.createdNotice = skipped.length > 0 ? { id, skipped } : null
    }

    /** Opens the notes view of `id`; a different assistant than the open one starts with no editor and no drafts. */
    openNotes(id: string): void {
        if (id !== this.notesFor) {
            this.editing = null
            this.drafts.clear()
        }
        this.notesFor = id
    }

    /**
     * The one place the notes view closes: the editor closes with it and the drafts go. Every write that changes `notesFor`
     * to null or to another assistant runs this (or `openNotes`' own check), so a draft never reaches another assistant.
     */
    closeNotes(): void {
        this.editing = null
        this.drafts.clear()
        this.notesFor = null
    }

    /** The list view, scrolled to and focused on the profile-wide memory section once. */
    openProfile(): void {
        this.closeNotes()
        this.view = 'list'
        this.profileFocus = true
    }

    /** Everything a Back press could still close here. */
    get depth(): string {
        return `${this.dialog === null ? '' : 'dialog'}|${this.editing ?? ''}|${this.notesFor ?? ''}|${this.view}|${this.view === 'create' ? this.createStep : ''}`
    }

    /** Closes the innermost open layer; false when only the list is left. */
    back(): boolean {
        if (this.dialog !== null) {
            this.dialog = null
            return true
        }
        if (this.editing !== null) {
            this.editing = null
            return true
        }
        if (this.notesFor !== null) {
            this.notesReturnFor = this.notesFor
            this.closeNotes()
            return true
        }
        if (this.view === 'create') {
            if (this.createStep === 'preview') {
                if (this.fromChar?.entry === 'grid') {
                    this.toStep('start')
                    this.view = 'list'
                }
                else {
                    this.toStep('source')
                }
            }
            else if (this.createStep === 'source' || this.createStep === 'blank') {
                this.toStep('start')
            }
            else {
                this.view = 'list'
            }
            return true
        }
        if (this.view !== 'list') {
            this.createdNotice = null
            this.view = 'list'
            return true
        }
        return false
    }
}

export function createAssistantNav(): AssistantNav {
    return new AssistantNav()
}

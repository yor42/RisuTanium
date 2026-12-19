import { SvelteSet } from 'svelte/reactivity'

export type AssistantPane = 'list' | 'detail' | 'create'

/** The dialogs the manager hosts at its root. Only the duplicate dialog exists in this stage. */
export type AssistantDialog = { kind: 'duplicate', id: string }

/**
 * Where the assistants tab is. The manager screen owns one of these, so the place survives a switch to the presets tab and
 * the "New preset" round trip of the create view. Back steps outward: dialog, notes view, detail or create, list.
 */
export class AssistantNav {
    view = $state<AssistantPane>('list')
    selectedId = $state<string | null>(null)
    /** The notes view of one assistant (the slot the memory screens mount into); null when it is not open. */
    notesFor = $state<string | null>(null)
    /** The preset the create view has chosen. */
    createPresetId = $state<string | null>(null)
    createName = $state('')
    /** The create view sent the person to the preset editor; Back there returns to the create view. */
    returnToCreate = $state(false)
    dialog = $state<AssistantDialog | null>(null)
    /** Assistants whose delete has been asked or is running; their controls stay off. */
    readonly deleting = new SvelteSet<string>()

    openDetail(id: string): void {
        this.selectedId = id
        this.notesFor = null
        this.view = 'detail'
    }

    openCreate(): void {
        this.createName = ''
        this.view = 'create'
    }

    openNotes(id: string): void {
        this.notesFor = id
    }

    /** Everything a Back press could still close here. */
    get depth(): string {
        return `${this.dialog === null ? '' : 'dialog'}|${this.notesFor ?? ''}|${this.view}`
    }

    /** Closes the innermost open layer; false when only the list is left. */
    back(): boolean {
        if (this.dialog !== null) {
            this.dialog = null
            return true
        }
        if (this.notesFor !== null) {
            this.notesFor = null
            return true
        }
        if (this.view !== 'list') {
            this.view = 'list'
            return true
        }
        return false
    }
}

export function createAssistantNav(): AssistantNav {
    return new AssistantNav()
}

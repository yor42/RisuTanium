import { beginBusy } from '../process/memory/busyActions'
import { pickAssistantIcon, pickAssistantStateImage, type AssistantImagePick } from '../process/utility/assistants/assistantImages'
import { setAssistantIcon, setAssistantStateImage } from '../process/utility/assistants/assistantStore'
import { selectSingleFileObject } from '../util'
import { assistantImagePickText } from './assistantImageText'

/** The image a pick or clear targets: the assistant's icon, or the image of one named status. */
export type ImageSlot = { kind: 'icon' } | { kind: 'state', name: string }

/** The key that tells slots apart in the editor's notice and busy state; a status name cannot collide with `icon`. */
export function imageSlotKey(slot: ImageSlot): string {
    return slot.kind === 'icon' ? 'icon' : `state:${slot.name}`
}

export type ImagePickOutcome =
    | { kind: 'ok' }
    | { kind: 'cancelled' }
    /** `text` is null for an aborted pick, which shows no notice. */
    | { kind: 'refused', text: string | null }

export interface ImagePickDeps {
    choose: () => Promise<File | null>
    pickIcon: (id: string, file: Blob) => Promise<AssistantImagePick>
    pickState: (id: string, name: string, file: Blob) => Promise<AssistantImagePick>
    /** Called with true once a file has arrived and with false when the pick is over, so the editor can show it as busy. */
    picking?: (on: boolean) => void
}

export const defaultImagePickDeps: ImagePickDeps = {
    choose: () => selectSingleFileObject(['png', 'apng', 'jpg', 'jpeg', 'gif', 'webp']),
    pickIcon: (id, file) => pickAssistantIcon(id, file),
    pickState: (id, name, file) => pickAssistantStateImage(id, name, file),
}

/**
 * Lets the user choose a file and stores it as the slot's image. Nothing is busy and nothing is written while the chooser is
 * open or when it is cancelled; the busy entry starts only after a file arrived (a cancelled chooser never resolves on every
 * platform) and ends in a `finally`.
 */
export async function runImagePick(slot: ImageSlot, id: string, deps: ImagePickDeps = defaultImagePickDeps): Promise<ImagePickOutcome> {
    const file = await deps.choose()
    if (file === null) {
        return { kind: 'cancelled' }
    }
    const busy = beginBusy('imageAdd')
    deps.picking?.(true)
    try {
        const result = slot.kind === 'icon' ? await deps.pickIcon(id, file) : await deps.pickState(id, slot.name, file)
        return result.ok === false ? { kind: 'refused', text: assistantImagePickText(result.reason) } : { kind: 'ok' }
    }
    finally {
        deps.picking?.(false)
        busy.end()
    }
}

/** Clears the slot's image. The refusal is worded like a pick's. */
export function clearImage(slot: ImageSlot, id: string): ImagePickOutcome {
    const write = slot.kind === 'icon' ? setAssistantIcon(id, null) : setAssistantStateImage(id, slot.name, null)
    return write.ok === false ? { kind: 'refused', text: assistantImagePickText(write.reason) } : { kind: 'ok' }
}

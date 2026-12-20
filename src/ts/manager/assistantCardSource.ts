import { language } from '../../lang'
import type { character } from '../storage/database.svelte'

/**
 * Reads one card file as the source of an assistant, without importing it: the character the reader returns is handed back to
 * the caller and never added to the library. Modelled on the card update's read (`runCardUpdate`): a one-item import batch whose
 * item ends as declined once the character is captured, so the batch records no "Imported" result and no Undo.
 */

export interface CardSourceDeps {
    /** The file chooser; null when nothing was chosen. */
    choose(): Promise<File | null>
    /** Reads the card; null when it was refused, failed, declined or cancelled (the batch has told the person). */
    read(file: File): Promise<character | null>
}

async function chooseCardFile(): Promise<File | null> {
    const { selectSingleFileObject } = await import('../util')
    return selectSingleFileObject(['*'])
}

async function readCardCharacter(file: File): Promise<character | null> {
    const [{ importCharacterFile }, { runImportBatch }] = await Promise.all([import('../characterCards'), import('../importBatch')])
    let captured: character | null = null
    const batch = await runImportBatch([{
        name: file.name,
        size: file.size,
        run: async (progress) => {
            const outcome = await importCharacterFile({ name: file.name, data: file, returnCharacter: true }, progress)
            if (outcome.kind !== 'imported') {
                return outcome
            }
            if (!outcome.character) {
                return { kind: 'refused', reason: language.importNotCardFile }
            }
            captured = outcome.character
            // Declined, not imported: the card closes silently and the library stays as it was.
            return { kind: 'declined' }
        },
    }], { task: { title: language.cardUpdate.taskTitle, steps: ['read', 'check', 'assets'] }, failedHeadline: language.cardUpdate.readFailed })
    if (batch.cancelled || batch.notStarted) {
        return null
    }
    return captured
}

export const defaultCardSourceDeps: CardSourceDeps = { choose: chooseCardFile, read: readCardCharacter }

/** The character of the chosen card file, or null when no file was chosen or the card could not be read. */
export async function readCardSource(deps: CardSourceDeps = defaultCardSourceDeps): Promise<character | null> {
    const file = await deps.choose()
    if (file === null) {
        return null
    }
    return deps.read(file)
}

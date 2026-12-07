import { SettingsMenuIndex, DBState, settingsOpen } from 'src/ts/stores.svelte'
import { firstIndexOf } from 'src/ts/settingsShell/settingsPages'

// The character modules are imported on demand: they pull in most of the app, and Home only needs
// them once an action runs.

/**
 * Creates a blank character and selects it. The selection is awaited here, not left to the hero:
 * the hero unmounts as soon as the new slot is pushed, and that must not skip the selection.
 * Resolves true only when the selection happened, so a caller closes its screen on that and on nothing else.
 */
export async function createCharacterFromHome(): Promise<boolean> {
    const { createNewCharacter, changeChar } = await import('src/ts/characters')
    const index = createNewCharacter()
    return (await changeChar(index)) === 'selected'
}

/**
 * Imports the files `picking` resolves to and selects the slot it added, found again by identity because the list can
 * change during an import (another import may push after it). The caller opens the chooser inside the user's press and
 * hands the pending pick here: WebKit and iOS refuse a chooser opened after an await. A cancelled pick, or a preset or
 * module file, adds none, and selecting then would open a trashed or hidden slot. An import that was sent to the
 * background selects nothing when it ends.
 */
export async function importCharacterFromHome(picking: Promise<File[] | null>): Promise<boolean> {
    const files = await picking
    if (!files || files.length === 0) {
        return false
    }
    const { importCharacter } = await import('src/ts/characterCards')
    const report: { backgrounded?: boolean } = {}
    const added = (await importCharacter(report, files)).at(-1)
    if (!added || report.backgrounded) {
        return false
    }
    const index = DBState.db.characters.indexOf(added)
    if (index === -1) {
        return false
    }
    const { changeChar } = await import('src/ts/characters')
    return (await changeChar(index)) === 'selected'
}

/**
 * Opens Settings at the Personas page. This is a plain open, not the fix route: it marks no return to
 * the chat, so Back is the standard page, index, close sequence and the opener's focus is restored.
 */
export function openPersonaSettings(): void {
    SettingsMenuIndex.set(firstIndexOf('personas'))
    settingsOpen.set(true)
}

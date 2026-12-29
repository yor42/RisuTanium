/** The decisions of the set-up of a sync folder that need no page: the PC name rule, the pick flags and what the folder holds. */
import type { InitBeginState } from '../drive/sync/syncNative'
import type { SetupMode } from './hostState.svelte'
import { INIT_TEXTS, PICK_WARNINGS, type InitState, type PickFlag } from './texts'

export const PC_NAME_MAX = 64

/** The rule of the record: trimmed, 1 to 64 characters, no control characters. Null when the name breaks it. */
export function cleanPcName(raw: string): string | null {
    const name = raw.trim()
    const length = [...name].length
    return length >= 1 && length <= PC_NAME_MAX && !/\p{Cc}/u.test(name) ? name : null
}

/** The warnings of a picked folder, in the order they are shown. */
export function pickWarnings(flags: Readonly<Record<PickFlag, boolean>>): string[] {
    return (['driveRoot', 'overlap', 'pageReach'] as const).filter(flag => flags[flag]).flatMap(flag => PICK_WARNINGS[flag]())
}

export type FolderContent =
    | { readonly kind: 'form', readonly mode: Exclude<SetupMode, 'name'> }
    | { readonly kind: 'message', readonly text: string }

/** What the form asks for a folder the begin found in `state`; a folder that takes no set-up gives its message. */
export function folderContent(state: InitBeginState): FolderContent {
    if (state === 'fresh') {
        return { kind: 'form', mode: 'new' }
    }
    const text = INIT_TEXTS[state]
    return text === null ? { kind: 'form', mode: 'join' } : { kind: 'message', text: text() }
}

/** The message of a commit that did not create the folder, or null to go on as a join. */
export function commitMessage(state: InitState): string | null {
    const text = INIT_TEXTS[state]
    return text === null ? null : text()
}

// The memo, change log and library-thumbnail entries of the Grid bulk menu, as a pure function of the selection so the rule is tested
// without a component: they are offered only for exactly one pick, and only when that pick is a character or a group.

import type { CharMetaIndex } from '../../ts/characterMeta'

/** The thumbnail path to hand a library avatar: the entry's path when the meta is readable, else undefined (the avatar shows). */
export function libraryThumbOf(index: CharMetaIndex, chaId: string): string | undefined {
    return index.kind === 'readable' ? index.entry(chaId)?.thumb : undefined
}

export type CharMetaMenuAction = 'memo' | 'log' | 'thumbSet' | 'thumbClear'

export interface CharMetaMenuInput {
    /** How many tiles are picked. */
    pickCount: number
    /** Whether the one pick is a character or a group (a folder is neither). */
    pickIsCharacter: boolean
    /** Whether that character's meta entry holds a thumbnail path in the accepted form. */
    hasThumb: boolean
}

export function metaMenuActions(input: CharMetaMenuInput): CharMetaMenuAction[] {
    if (input.pickCount !== 1 || !input.pickIsCharacter) {
        return []
    }
    return input.hasThumb ? ['memo', 'log', 'thumbSet', 'thumbClear'] : ['memo', 'log', 'thumbSet']
}

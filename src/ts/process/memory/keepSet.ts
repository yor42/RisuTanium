/**
 * The characters that must stay as they are in memory: the one on screen, the one a question about an
 * unfinished chat is about, and, for a group, its members. The put-back leaves them loaded
 * (`characterPutBack.ts` adds the previous selection).
 */

import { get } from 'svelte/store'
import { pendingChatQuestion } from '../../chatOpeningState.svelte'
import { DBState, selectedCharID } from '../../stores.svelte'

/** Adds the members of `cha` to `keep` when it is a group. */
export function addGroupMembers(keep: Set<string>, cha: { type?: string, characters?: unknown } | null | undefined): void {
    if (cha?.type === 'group' && Array.isArray(cha.characters)) {
        for (const member of cha.characters) {
            if (typeof member === 'string') {
                keep.add(member)
            }
        }
    }
}

/** The selected character, the one asked about and, for a group, their members. */
export function baseKeepInline(): Set<string> {
    const keep = new Set<string>()
    const selected = DBState.db?.characters?.[get(selectedCharID)]
    if (selected) {
        if (typeof selected.chaId === 'string' && selected.chaId !== '') {
            keep.add(selected.chaId)
        }
        addGroupMembers(keep, selected)
    }
    const asked = pendingChatQuestion()?.chaId
    if (asked) {
        keep.add(asked)
        addGroupMembers(keep, DBState.db?.characters?.find((cha) => cha?.chaId === asked))
    }
    return keep
}

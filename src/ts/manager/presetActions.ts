import { v4 } from 'uuid'
import { language } from '../../lang'
import { alertConfirm } from '../alert'
import { copyNameFor } from '../storage/store2/fastForward/chatCopy'
import { isJsonObject, toPlainJson } from '../storage/store2/codec/normalize'
import { DBState } from '../stores.svelte'
import type { TaskPreset } from '../process/utility/taskPreset'
import { presetDeleteConfirmText } from './presetUsage'

// Every edit of a preset assigns one field of the stored object in place, so a key this build does not know stays on the
// object. Adding, duplicating and deleting change only the list.

/** Adds one empty preset and returns its id. */
export function addPreset(): string {
    const preset: TaskPreset = {
        id: v4(),
        name: '',
        instructions: '',
        model: '',
    }
    if (!DBState.db.taskPresets) {
        DBState.db.taskPresets = []
    }
    DBState.db.taskPresets.push(preset)
    return preset.id
}

/** Whether any stored object entry of the preset list carries exactly this id, readable by this version or not. */
export function taskPresetCarriesId(id: string): boolean {
    const stored: unknown = DBState.db.taskPresets
    return Array.isArray(stored) && stored.some((entry: unknown) => typeof entry === 'object' && entry !== null && (entry as { id?: unknown }).id === id)
}

/**
 * Adds a preset under a given id with the given model, no persona and no instructions (the built-in Iris seed). Writes
 * nothing and returns false when the stored `taskPresets` is neither absent nor an array; an absent list is created.
 */
export function addSeededPreset(id: string, model: string): boolean {
    const stored: unknown = DBState.db.taskPresets
    if (stored !== undefined && !Array.isArray(stored)) {
        return false
    }
    const preset: TaskPreset = { id, name: 'Iris', instructions: '', model }
    if (!DBState.db.taskPresets) {
        DBState.db.taskPresets = []
    }
    DBState.db.taskPresets.push(preset)
    return true
}

/**
 * Copies preset `id` right after it, every key but `id` (a key this build does not know included), and returns the new id.
 * The copy's name is the original's with " (Copy)". Undefined when the preset does not exist.
 */
export function duplicatePreset(id: string): string | undefined {
    const list = DBState.db.taskPresets
    const index = list ? list.findIndex((candidate) => candidate.id === id) : -1
    if (!list || index < 0) {
        return undefined
    }
    const plain = toPlainJson(list[index])
    if (plain === undefined || !isJsonObject(plain)) {
        return undefined
    }
    const taken = new Set(list.map((candidate) => candidate.name))
    const original = typeof plain.name === 'string' && plain.name !== '' ? plain.name : language.utility.editor.untitled
    const copy: TaskPreset = Object.assign({ id: '', name: '', instructions: '', model: '' }, plain, {
        id: v4(),
        name: copyNameFor(original, taken),
    })
    list.splice(index + 1, 0, copy)
    return copy.id
}

/**
 * Asks, naming the assistants that use the preset, then removes only the preset. An assistant that pointed at it stays and
 * refuses to send until it is pointed at another one. True when the preset was removed.
 */
export async function deletePreset(id: string): Promise<boolean> {
    const preset = DBState.db.taskPresets?.find((candidate) => candidate.id === id)
    if (preset === undefined || !await alertConfirm(presetDeleteConfirmText(preset))) {
        return false
    }
    // Read again after the answer: the list may have changed while the question was open.
    const list = DBState.db.taskPresets
    const index = list ? list.findIndex((candidate) => candidate.id === id) : -1
    if (!list || index < 0) {
        return false
    }
    list.splice(index, 1)
    return true
}

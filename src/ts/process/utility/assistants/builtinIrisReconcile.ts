import { language } from 'src/lang'
import { alertToast } from '../../../alert'
import { queueNotice } from '../../../alertPrompts'
import { markBootWrite } from '../../../bootWindow'
import { restoreInProgress } from '../../../drive/restoreInProgress'
import { irisModelId } from '../../../iris/irisModel'
import { addSeededPreset, taskPresetCarriesId } from '../../../manager/presetActions'
import { getPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { utilityAvailable } from '../utilityAvailable'
import { MAX_ASSISTANTS, readAssistants } from './assistantModel'
import { precheckCreateAssistant, seedBuiltinIris, setAssistantReadsAppData } from './assistantStore'
import { BUILTIN_IRIS_ID, BUILTIN_IRIS_PRESET_ID } from './builtinIris'

/**
 * Keeps the built-in Iris assistant and its bundled preset in the page's lists while Iris is on.
 *
 * `reconcileBuiltinIris` is one synchronous stretch from the first read of the lists to the last write, so no other edit
 * lands between a check and the write it guards. Presence means any stored entry that carries the fixed id, readable or
 * not: an unreadable entry is kept as stored and nothing is seeded over it. A toggle seeds with the app-data switch on
 * and a boot seeds with it off; neither ever changes the switch of a record that is already there.
 */

export type BuiltinIrisRefusal = 'container' | 'limit' | 'preset-gone' | 'presets-unreadable'
export type BuiltinIrisResult =
    | { kind: 'off' | 'unavailable' | 'restoring' | 'present' | 'repaired' | 'seeded' }
    | { kind: 'refused', reason: BuiltinIrisRefusal }

export type BuiltinIrisSource = 'toggle' | 'boot'

function carriesBuiltinId(entry: unknown): boolean {
    return typeof entry === 'object' && entry !== null && (entry as { id?: unknown }).id === BUILTIN_IRIS_ID
}

export function reconcileBuiltinIris(source: BuiltinIrisSource): BuiltinIrisResult {
    if (DBState.db.irisEnabled !== true) {
        return { kind: 'off' }
    }
    if (!utilityAvailable() || getPageStorageMode().kind === 'read-only') {
        return { kind: 'unavailable' }
    }
    if (restoreInProgress()) {
        return { kind: 'restoring' }
    }
    const stored: unknown = DBState.db.utilityAssistants
    if (stored !== undefined && !Array.isArray(stored)) {
        return { kind: 'refused', reason: 'container' }
    }
    const presetsStored: unknown = DBState.db.taskPresets
    const presetsUsable = presetsStored === undefined || Array.isArray(presetsStored)
    const entries: unknown[] = Array.isArray(stored) ? stored : []
    if (entries.some(carriesBuiltinId)) {
        const view = readAssistants(stored).find((candidate) => candidate.readable && candidate.id === BUILTIN_IRIS_ID)
        if (view !== undefined && view.presetId === BUILTIN_IRIS_PRESET_ID && presetsUsable && !taskPresetCarriesId(BUILTIN_IRIS_PRESET_ID)) {
            addSeededPreset(BUILTIN_IRIS_PRESET_ID, irisModelId())
            return { kind: 'repaired' }
        }
        return { kind: 'present' }
    }
    if (!presetsUsable) {
        return { kind: 'refused', reason: 'presets-unreadable' }
    }
    const refusal = precheckCreateAssistant(BUILTIN_IRIS_PRESET_ID)
    if (refusal === 'container' || refusal === 'limit') {
        return { kind: 'refused', reason: refusal }
    }
    if (!taskPresetCarriesId(BUILTIN_IRIS_PRESET_ID) && !addSeededPreset(BUILTIN_IRIS_PRESET_ID, irisModelId())) {
        return { kind: 'refused', reason: 'presets-unreadable' }
    }
    const seeded = seedBuiltinIris({ readsAppData: source === 'toggle' })
    if ('reason' in seeded) {
        return { kind: 'refused', reason: seeded.reason === 'present' ? 'container' : seeded.reason }
    }
    return { kind: 'seeded' }
}

function refusalText(reason: BuiltinIrisRefusal): string {
    const text = language.utility.manager
    switch (reason) {
        case 'container':
            return text.refusalContainer
        case 'limit': {
            const unreadable = readAssistants(DBState.db.utilityAssistants).filter((view) => !view.readable).length
            return text.refusalLimit(MAX_ASSISTANTS, unreadable)
        }
        case 'preset-gone':
            return text.refusalPresetGone
        case 'presets-unreadable':
            return language.iris.builtinSeedPresetsUnreadable
    }
}

function toastRefusal(result: BuiltinIrisResult): void {
    if (result.kind === 'refused') {
        alertToast(language.iris.builtinSeedFailed(refusalText(result.reason)))
    }
}

/**
 * The Iris toggle changed. On seeds (a refusal toasts; Iris stays on) and, once the built-in is there, starts the Iris history
 * import through a dynamic import (that module reaches the browser store and the save loop, which this one must not load);
 * off turns only the built-in's app-data switch off.
 */
export function irisToggled(on: boolean): void {
    if (on) {
        const result = reconcileBuiltinIris('toggle')
        toastRefusal(result)
        if (result.kind === 'seeded' || result.kind === 'repaired' || result.kind === 'present') {
            void import('../../../iris/irisImport').then((module) => module.irisImportAfterSeed()).catch(console.error)
        }
        return
    }
    const view = readAssistants(DBState.db.utilityAssistants).find((candidate) => candidate.readable && candidate.id === BUILTIN_IRIS_ID)
    if (view !== undefined) {
        setAssistantReadsAppData(BUILTIN_IRIS_ID, false)
    }
}

/**
 * The boot step: seeds with reads off and queues the one-time notice, or repairs a missing bundled preset. A write marks
 * the boot write so the first save is not skipped. A refusal toasts again on every boot until the seed fits.
 */
export function builtinIrisAtBoot(): void {
    const result = reconcileBuiltinIris('boot')
    if (result.kind === 'seeded') {
        markBootWrite()
        queueNotice(language.iris.builtinSeededNotice)
    }
    else if (result.kind === 'repaired') {
        markBootWrite()
    }
    else {
        toastRefusal(result)
    }
}

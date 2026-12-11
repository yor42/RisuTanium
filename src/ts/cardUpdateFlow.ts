import { mount, unmount } from "svelte"
import { v4 } from "uuid"
import { language } from "src/lang"
import CardUpdateSheet from "../lib/UI/Home/CardUpdateSheet.svelte"
import { alertNormal } from "./alert"
import { importCharacterFile } from "./characterCards"
import { applyCardUpdate, resolveLiveTarget, restorePrevious, shapeIncoming, summarizeUpdate, type CardApplyRefusal, type CardCarriage, type CardTargetRefusal, type CardUpdateClone, type CardUpdateResult, type CardUpdateSectionId } from "./cardUpdate"
import { logChange } from "./characterMetaLog"
import { runImportBatch } from "./importBatch"
import { safeStructuredClone } from "./polyfill"
import type { character } from "./storage/database.svelte"
import { postUndoToast, type UndoOutcome } from "./toast/toastHost.svelte"

const clone = safeStructuredClone as CardUpdateClone

/** The one text for a refusal; every one says nothing was updated. */
export function cardUpdateRefusalText(reason:CardApplyRefusal|CardTargetRefusal):string {
    return language.cardUpdate.refusal[reason]
}

function restoreOutcome(result:CardUpdateResult):UndoOutcome {
    const restored = restorePrevious(result, {clone})
    if('reason' in restored){
        return {ok: false, text: language.cardUpdate.undoRefusal[restored.reason]}
    }
    return {ok: true, text: language.cardUpdate.restored}
}

/** Long enough to read the section count and reach the button; the shared default is shorter. */
export const UNDO_VISIBLE_MS = 10000

function postRestoreToast(result:CardUpdateResult):void {
    postUndoToast({
        text: language.cardUpdate.updated(result.name, result.sectionCount),
        actionLabel: language.uiCommon.undo,
        durationMs: UNDO_VISIBLE_MS,
        action: {
            id: 'card-update:' + result.chaId + ':' + result.trashedAt,
            failedText: language.cardUpdate.undoFailed,
            run: () => restoreOutcome(result),
        },
    })
}

/** Mounts the sheet over the page; resolves with the ticked sections, or null on Cancel. */
function askSections(props:{
    targetName:string
    incomingName:string
    summary:ReturnType<typeof summarizeUpdate>
    carriage:CardCarriage
    oldImage:string
    newImage:string
    postHistoryIgnored:boolean
}):Promise<CardUpdateSectionId[]|null> {
    return new Promise((resolve) => {
        let instance:ReturnType<typeof mount>|null = null
        const finish = (answer:CardUpdateSectionId[]|null) => {
            if(instance){
                void unmount(instance)
                instance = null
            }
            resolve(answer)
        }
        instance = mount(CardUpdateSheet, {
            target: document.body,
            props: {...props, onupdate: (sections:CardUpdateSectionId[]) => finish(sections), oncancel: () => finish(null)},
        })
    })
}

/**
 * Reads a card file for `ref` without importing it, shows what would change and, on Update, applies the ticked sections.
 * Every refusal and every Cancel leaves the character as it was. The summary is computed once, here, and the sheet gets
 * plain data.
 */
export async function runCardUpdate(ref:character, file:File):Promise<void> {
    const chaId = ref.chaId
    const read:{character?:character, carriage?:CardCarriage} = {}
    const batch = await runImportBatch([{
        name: file.name,
        size: file.size,
        run: async (progress) => {
            const outcome = await importCharacterFile({name: file.name, data: file, returnCharacter: true}, progress)
            if(outcome.kind !== 'imported'){
                return outcome
            }
            if(!outcome.character || !outcome.carriage){
                return {kind: 'refused', reason: language.importNotCardFile}
            }
            read.character = outcome.character
            read.carriage = outcome.carriage
            //Declined, not imported: the card closes silently and records no "Imported" result or Undo.
            return {kind: 'declined'}
        },
    }], {task: {title: language.cardUpdate.taskTitle, steps: ['read', 'check', 'assets']}, failedHeadline: language.cardUpdate.readFailed})
    const incoming = read.character
    const carriage = read.carriage
    if(!incoming || !carriage || batch.cancelled || batch.notStarted){
        return
    }
    const shape = shapeIncoming(incoming)
    if(shape === 'unreadable'){
        alertNormal(cardUpdateRefusalText('unreadable'))
        return
    }
    const target = resolveLiveTarget(ref, chaId)
    if('reason' in target){
        alertNormal(cardUpdateRefusalText(target.reason))
        return
    }
    let summary:ReturnType<typeof summarizeUpdate>
    try {
        summary = summarizeUpdate(target.live, shape, carriage, clone)
    } catch (error) {
        console.error(error)
        alertNormal(cardUpdateRefusalText('unreadable'))
        return
    }
    const sections = await askSections({
        targetName: target.live.name,
        incomingName: incoming.name,
        summary,
        carriage,
        oldImage: target.live.image ?? '',
        newImage: summary.imageNew ? incoming.image ?? '' : '',
        postHistoryIgnored: carriage.format === 'old' && !!incoming.postHistoryInstructions,
    })
    if(!sections){
        return
    }
    const applied = applyCardUpdate(ref, chaId, shape, carriage, sections, {clone, now: Date.now, newId: v4})
    if('reason' in applied){
        alertNormal(cardUpdateRefusalText(applied.reason))
        return
    }
    logChange(applied.result.chaId, 'update')
    postRestoreToast(applied.result)
}

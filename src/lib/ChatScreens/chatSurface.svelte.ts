import { get } from 'svelte/store'
import { afterFlush } from '../../ts/afterFlush'
import { ReloadChatPointer, ReloadGUIPointer, settingsOpen } from '../../ts/stores.svelte'
import { SoftRedrawCount } from '../../ts/process/softRedraw'
import { startDbWriteVisit } from '../../ts/storage/dbWriteVisit'
import type { DbWriteVisit } from '../../ts/storage/dbWriteVisit'
import { topLevelChangeCount } from '../../ts/storage/topLevelChanges'
import { language } from '../../lang'
import { studioOpen } from '../../ts/studio/studioOpen'
import { managerOpen } from '../../ts/manager/managerOpen'
import { displayHandlersPresent, resetDisplayHandlerProbe } from '../../ts/plugins/displayHandlerProbe'
import { isChatRowInertKey, isChatRowLiveKey } from './chatRowInertKeys'

/**
 * Shared state of the chat surface that App keeps mounted while Settings is open.
 *
 * Until `installChatSurface()` runs nothing here touches a store, so a harness that
 * mounts a chat component without App sees the surface as never hidden and never
 * closed, exactly as before the surface existed.
 *
 * - `hidden`: Settings or Studio is open over a kept-mounted chat. It turns false only after the
 *   page's teardown has flushed, so work that teardown triggers lands first. Switching from one
 *   page to the other keeps the surface hidden throughout.
 * - `closeEpoch`: bumps whenever Settings opens; transient chat UI (menus, editors)
 *   closes on each bump.
 * - `rebuildEpoch`: bumps once on a return that must rebuild the rows, before `hidden`
 *   turns false. A row or body created under an older epoch is dead and never parses.
 * - `remountEpoch`: bumps on a return after the UI language changed during the visit. The chat
 *   chrome reads its labels once at mount, so only a remount shows the new language.
 * - `heldGui` / `heldSoft` / `heldChat`: the reload pointers as the surface sees them (`heldSoft` is the count of
 *   redraw-only GUI bumps, which do not remount a body). They follow the
 *   raw stores while visible and stay put while hidden; a rebuild return catches them up
 *   to the raw values, so the rebuilt rows start from the current pointers.
 */
export const chatSurface = $state({
    hidden: false,
    closeEpoch: 0,
    rebuildEpoch: 0,
    remountEpoch: 0,
    heldGui: 0,
    heldSoft: 0,
    heldChat: {} as Record<number, number>,
})

let stopWatching: (() => void) | null = null
let visit = 0
// A reload signal arrived while hidden: the rows are out of date whatever the settings did.
let missedSignal = false
// The settings-level change count when the surface was hidden; a different count at the
// release means a setting changed during the visit.
let changesAtHide = 0
// The write hook's marks since the surface was hidden; null when the hook is not live, which leaves the total count as
// the only evidence. A reopen before the release keeps the first collector.
let visitMarks: DbWriteVisit | null = null
// The live `language` object when the surface was hidden. `changeLanguage` replaces the object, so a
// different one at the release means the UI language changed during the visit.
let languageAtHide = language

const hidingCallbacks = new Set<() => void>()

/**
 * Registers a callback that runs synchronously when Settings opens over a visible chat, while the surface is still laid out:
 * before the hide's DOM change and before any release. A reopen before the release does not call it again, so the first
 * capture stays, like the other baselines. Returns the unregister function.
 */
export function onSurfaceHiding(callback: () => void): () => void {
    hidingCallbacks.add(callback)
    return () => {
        hidingCallbacks.delete(callback)
    }
}

function onSettingsOpened(){
    visit += 1
    chatSurface.closeEpoch += 1
    const focused = document.activeElement
    if(focused instanceof HTMLElement && focused.closest('[data-chat-surface]')){
        focused.blur()
    }
    if(!chatSurface.hidden){
        // A reopen before the release keeps the first baseline.
        missedSignal = false
        changesAtHide = topLevelChangeCount()
        languageAtHide = language
        visitMarks = startDbWriteVisit()
        // A failing capture only loses its own baseline; the hide and the other callbacks still happen.
        for(const callback of hidingCallbacks){
            try{
                callback()
            }
            catch(error){
                console.error('A surface hiding callback failed; the surface is hidden anyway', error)
            }
        }
        chatSurface.hidden = true
    }
}

async function onSettingsClosed(){
    const thisVisit = visit
    await afterFlush()
    // A reopen during the flush owns the next release.
    if(visit !== thisVisit || get(settingsOpen) || get(studioOpen) || get(managerOpen) || !chatSurface.hidden){
        return
    }
    // One decision per return, after every event the Settings teardown raised.
    const marks = visitMarks
    let rebuild: boolean
    try{
        const moved = topLevelChangeCount() !== changesAtHide
        // Without a collector any count move rebuilds. With one, only an unclassified write, a key the chat rows may
        // show (unknown keys included) or a count move no key explains does. Live display keys reached the rows already.
        // Read once per return, so a handler loaded mid-visit counts.
        const handlers = marks === null ? true : displayHandlersPresent()
        const visitChanged = marks === null
            ? moved
            : marks.unclassified
                || [...marks.keys].some((key) => !isChatRowInertKey(key) && !isChatRowLiveKey(key, handlers))
                || (moved && marks.keys.size === 0)
        rebuild = missedSignal || visitChanged
    }
    finally{
        marks?.end()
        visitMarks = null
    }
    if(language !== languageAtHide){
        chatSurface.remountEpoch += 1
    }
    if(rebuild){
        chatSurface.rebuildEpoch += 1
        chatSurface.heldGui = get(ReloadGUIPointer)
        chatSurface.heldSoft = get(SoftRedrawCount)
        chatSurface.heldChat = { ...get(ReloadChatPointer) }
    }
    chatSurface.hidden = false
}

/** Whether `installChatSurface()` has run; read once when a chat component is created. */
export function isChatSurfaceInstalled(): boolean {
    return stopWatching !== null
}

/** Starts following `settingsOpen` and the reload pointers. Idempotent. */
export function installChatSurface(){
    if(stopWatching){
        return
    }
    let previous = false
    let settingsIsOpen = false
    let studioIsOpen = false
    let managerIsOpen = false
    // The surface is covered while any of the pages is open; only a change of the combined state is a hide or a release.
    const followCovered = () => {
        const open = settingsIsOpen || studioIsOpen || managerIsOpen
        if(open === previous){
            return
        }
        previous = open
        if(open){
            onSettingsOpened()
        }
        else{
            void onSettingsClosed()
        }
    }
    const stopSettingsFlag = settingsOpen.subscribe((open) => {
        settingsIsOpen = open
        followCovered()
    })
    const stopStudioFlag = studioOpen.subscribe((open) => {
        studioIsOpen = open
        followCovered()
    })
    const stopManagerFlag = managerOpen.subscribe((open) => {
        managerIsOpen = open
        followCovered()
    })
    const stopSettings = () => {
        stopSettingsFlag()
        stopStudioFlag()
        stopManagerFlag()
    }
    const stopGui = ReloadGUIPointer.subscribe((value) => {
        if(chatSurface.hidden){
            missedSignal = true
            return
        }
        chatSurface.heldGui = value
    })
    // A hidden surface already marked the signal missed through the GUI pointer, which a redraw always bumps too.
    const stopSoft = SoftRedrawCount.subscribe((value) => {
        if(!chatSurface.hidden){
            chatSurface.heldSoft = value
        }
    })
    const stopChat = ReloadChatPointer.subscribe((value) => {
        if(chatSurface.hidden){
            missedSignal = true
            return
        }
        // The store mutates its map in place, so the held copy is a fresh object per signal.
        chatSurface.heldChat = { ...value }
    })
    stopWatching = () => {
        stopSettings()
        stopGui()
        stopSoft()
        stopChat()
    }
}

/** Test-only: stops following the stores and returns the state to its initial values. */
export function resetChatSurfaceForTests(){
    stopWatching?.()
    stopWatching = null
    hidingCallbacks.clear()
    visit = 0
    missedSignal = false
    changesAtHide = 0
    visitMarks?.end()
    visitMarks = null
    languageAtHide = language
    resetDisplayHandlerProbe()
    chatSurface.hidden = false
    chatSurface.closeEpoch = 0
    chatSurface.rebuildEpoch = 0
    chatSurface.remountEpoch = 0
    chatSurface.heldGui = 0
    chatSurface.heldSoft = 0
    chatSurface.heldChat = {}
}

import { tick } from "svelte"
import { get } from "svelte/store"
import { alertSelect, alertToast, doingAlert, alertRequestLogs, type alertData } from "./alert"
import { escapeActionFor } from "./alertEscape"
import { offeredCancel } from "./alertBack"
import { ANSWER_GUARD_MS, answerShownPrompt, pageCovered } from "./alertPrompts"
import { recordKeyEventBlocked, setLiveKeysBlockedReader } from "./keyEventBlocked"
import { changeToPreset as changeToPreset2, getDatabase, type Database } from "./storage/database.svelte"
import { alertStore, DBState, loadoutModalStore, openPersonaList, openPresetList, OpenRealmStore, PlaygroundStore, QuickSettings, SafeModeStore, selectedCharID, settingsOpen } from "./stores.svelte"
import { studioOpen } from "./studio/studioOpen"
import { language } from "src/lang"
import { fillLang } from "src/lang/fill"
import { updateTextThemeAndCSS } from "./gui/colorscheme"
import { defaultHotkeys } from "./defaulthotkeys"
import { previewMayStart, renderPromptResult, runPreview } from "./process/previewRunner"
import { isEnterActivatedControl, shouldYieldToFocusedControl } from "./hotkeyYield"
import { changeCharOrAlert } from "./characterPick"
import { isHiddenSystemCharacter } from "./hiddenCharacters"
import { settingsShellEscape } from "./settingsShell/settingsNavigation"
import { hotkeyIsApple } from "./hotkeyChord"
import { presetIndexForSlot, presetSlotOf } from "./storage/presetMeta"
import { compactLayerShown } from "./quickChat/compactLayer"
import { managerOpen } from "./manager/managerOpen"
import { dispatchBack } from "./backHandlers"
import { closePlainChat } from "./plainChat"

// Shortcuts that act on the chat screen. Settings keeps the chat mounted but hidden, so
// these must not reach its buttons while Settings is open.
export const CHAT_HOTKEY_ACTIONS: ReadonlySet<string> = new Set([
    'send', 'reroll', 'unreroll', 'remove', 'edit', 'copy', 'focusInput', 'translate',
])

export function chatHotkeyMayAct(action: string, settingsIsOpen: boolean): boolean {
    return !(settingsIsOpen && CHAT_HOTKEY_ACTIONS.has(action))
}

// The one predicate for every key path: a prompt is waiting, or an alert covers the page.
function keysBlocked(): boolean {
    return pageCovered()
}

const BUTTON_LIKE_INPUT_TYPES = ['button', 'submit', 'reset', 'image', 'checkbox', 'radio']

// A control that Enter or Space presses.
function isActivatableControl(el: Element): boolean {
    if(el.tagName === 'INPUT'){
        return BUTTON_LIKE_INPUT_TYPES.includes((el as HTMLInputElement).type)
    }
    return el.tagName === 'BUTTON' ||
        el.tagName === 'SUMMARY' ||
        el.getAttribute('role') === 'button' ||
        (el.tagName === 'A' && el.hasAttribute('href'))
}

// Runs before any other listener of the event: records whether the keys were blocked when the
// event began, and stops a held Enter or Space from repeating a press on a control.
function captureKeydown(ev: KeyboardEvent){
    recordKeyEventBlocked(ev, keysBlocked())
    if(
        ev.repeat &&
        (ev.key === 'Enter' || ev.key === ' ') &&
        ev.target instanceof Element &&
        isActivatableControl(ev.target)
    ){
        ev.preventDefault()
        ev.stopPropagation()
    }
}

// When each alert object first reached the store. An alert seen before initHotkey() has no entry.
const alertAppeared = new WeakMap<alertData, number>()
let stopAlertClock: (() => void) | undefined

function startAlertClock(){
    stopAlertClock?.()
    let primed = false
    stopAlertClock = alertStore.subscribe((value) => {
        if(primed && !alertAppeared.has(value)){
            alertAppeared.set(value, performance.now())
        }
    })
    primed = true
}

function withinAnswerPause(value: alertData): boolean {
    const appeared = alertAppeared.get(value)
    return appeared !== undefined && performance.now() - appeared < ANSWER_GUARD_MS
}

// A plain, first, non-composing Enter aimed at the alert or at the page body. With an
// Enter-activated control of the alert focused, that control takes the key instead.
function enterMayAnswer(ev: KeyboardEvent): boolean {
    if(ev.shiftKey || ev.ctrlKey || ev.altKey || ev.metaKey || ev.repeat){
        return false
    }
    if(ev.isComposing || ev.keyCode === 229){
        return false
    }
    const alertRoot = document.querySelector('[data-alert-root]')
    const target = ev.target
    const aimedAtAlert = target === document.body ||
        target === document ||
        (alertRoot !== null && target instanceof Node && alertRoot.contains(target))
    if(!aimedAtAlert){
        return false
    }
    const focused = document.activeElement
    return !(focused && alertRoot?.contains(focused) && isEnterActivatedControl(focused))
}

export function initHotkey(){
    setLiveKeysBlockedReader(keysBlocked)
    startAlertClock()
    window.addEventListener('keydown', captureKeydown, true)
    document.addEventListener('keydown', async (ev) => {
        // Escape cancels a wait notice that offers a Cancel button, whatever
        // has focus, and is consumed so that nothing else acts on it. A select or
        // input whose caller offered a cancel is answered with that cancel the same
        // way, but only past its answer guard and never by a repeated key or one the
        // IME is composing with; a composing key falls through to the IME.
        if(ev.key === 'Escape'){
            const shown = get(alertStore)
            if(shown.type === 'wait' && shown.onCancel){
                shown.onCancel()
                ev.preventDefault()
                ev.stopPropagation()
                return
            }
            const cancel = offeredCancel(shown)
            if(cancel !== undefined && !ev.isComposing && ev.keyCode !== 229){
                if(!ev.repeat){
                    answerShownPrompt(cancel, true)
                }
                ev.preventDefault()
                ev.stopPropagation()
                return
            }
        }

        if(
            !ev.ctrlKey &&
            !ev.altKey &&
            !ev.shiftKey &&
            !(hotkeyIsApple() && ev.metaKey) &&
            isTypingTarget(document.activeElement)
        ){
            return
        }


        const database = getDatabase()

        const hotKeys = database?.hotkeys ?? defaultHotkeys

        let hotkeyRan = false
        // While the keys are blocked a shortcut is still recognised and
        // consumed as usual, but does nothing.
        const blocked = keysBlocked()
        const act = (action: () => void) => {
            if(!blocked){
                action()
            }
        }
        // A chat shortcut is consumed but does nothing while Settings is open.
        const chatAct = (name: string, action: () => void) => {
            act(() => {
                if(chatHotkeyMayAct(name, get(settingsOpen) || get(studioOpen) || get(managerOpen))){
                    action()
                }
            })
        }
        // A control that natively activates on this key (a button, select,
        // etc.) and currently holds keyboard focus should get to handle it
        // instead of a hotkey match stealing it via preventDefault below.
        const yieldToFocusedControl = shouldYieldToFocusedControl(ev, document.activeElement)
        for(const hotkey of (yieldToFocusedControl ? [] : hotKeys)){
            let hotKeyRanThisTime = true

            if(!hotkeyMatches(hotkey, ev)){
                continue
            }
            switch(hotkey.action){
                case 'reroll':{
                    // In the new chat shell a held key repeats: only the first press may step or start a reply. The classic screen keeps hold-to-repeat.
                    if(ev.repeat && document.querySelector('[data-part="chat-shell"]')){
                        break
                    }
                    chatAct('reroll', () => clickQuery('.button-icon-reroll'))
                    break
                }
                case 'unreroll':{
                    if(ev.repeat && document.querySelector('[data-part="chat-shell"]')){
                        break
                    }
                    chatAct('unreroll', () => clickQuery('.button-icon-unreroll'))
                    break
                }
                case 'translate':{
                    chatAct('translate', () => clickQuery('.button-icon-translate'))
                    break
                }
                case 'remove':{
                    chatAct('remove', () => clickQuery('.button-icon-remove'))
                    break
                }
                case 'edit':{
                    chatAct('edit', () => {
                        clickQuery('.button-icon-edit')
                        // The editor mounts in Svelte's flush after the click, which tick() waits for.
                        tick().then(() => focusQuery('.message-edit-area'))
                    })
                    break
                }
                case 'copy':{
                    chatAct('copy', () => clickQuery('.button-icon-copy'))
                    break
                }
                case 'focusInput':{
                    chatAct('focusInput', () => focusQuery('.text-input-area'))
                    break
                }
                case 'send':{
                    chatAct('send', () => clickQuery('.button-icon-send'))
                    break
                }
                case 'settings':{
                    act(() => settingsOpen.set(!get(settingsOpen)))
                    break
                }
                case 'home':{
                    act(() => {
                        selectedCharID.set(-1)
                        // With nothing selected already, that write notifies nobody, so the plain view ends here.
                        closePlainChat()
                    })
                    break
                }
                case 'presets':{
                    act(() => openPresetList.set(!get(openPresetList)))
                    break
                }
                case 'persona':{
                    act(() => openPersonaList.set(!get(openPersonaList)))
                    break
                }
                case 'toggleCSS':{
                    act(() => {
                        SafeModeStore.set(!get(SafeModeStore))
                        updateTextThemeAndCSS()
                    })
                    break
                }
                case 'prevChar':{
                    const sorted = characterCycle(database.characters)
                    if(sorted.length === 0){
                        return
                    }
                    const currentIndex = sorted.findIndex(v => v.i === get(selectedCharID))
                    if(currentIndex === 0){
                        return
                    }
                    const targetIndex = currentIndex === -1 ? sorted.length - 1 : currentIndex - 1
                    const target = sorted[targetIndex].i
                    ev.preventDefault()
                    ev.stopPropagation()
                    if(blocked){
                        break
                    }
                    await changeCharOrAlert('hotkey.prev', target)
                    if(get(selectedCharID) === target){
                        PlaygroundStore.set(0)
                        OpenRealmStore.set(false)
                    }
                    break
                }
                case 'nextChar':{
                    const sorted = characterCycle(database.characters)
                    if(sorted.length === 0){
                        return
                    }
                    const currentIndex = sorted.findIndex(v => v.i === get(selectedCharID))
                    if(currentIndex === sorted.length - 1){
                        return
                    }
                    const targetIndex = currentIndex === -1 ? 0 : currentIndex + 1
                    const target = sorted[targetIndex].i
                    ev.preventDefault()
                    ev.stopPropagation()
                    if(blocked){
                        break
                    }
                    await changeCharOrAlert('hotkey.next', target)
                    if(get(selectedCharID) === target){
                        PlaygroundStore.set(0)
                        OpenRealmStore.set(false)
                    }
                    break
                }
                case 'quickMenu':{
                    act(() => quickMenu())
                    break
                }
                case 'previewRequest':{
                    // Consumed whether or not a preview starts, so the
                    // browser's own Ctrl+U (view source) never runs.
                    ev.preventDefault()
                    ev.stopPropagation()
                    if(blocked || get(selectedCharID) === -1 || !previewMayStart()){
                        return false
                    }
                    await runPreview({
                        previewPrompt: true
                    }, renderPromptResult)
                    return
                }
                case 'toggleLog':{
                    act(() => alertRequestLogs())
                    break
                }
                case 'quickSettings':{
                    act(() => {
                        QuickSettings.open = !QuickSettings.open
                        QuickSettings.index = 0
                    })
                    break
                }
                case 'scrollToActiveChar':{
                    act(() => {
                        if(database.enableScrollToActiveChar !== false){
                            window.dispatchEvent(new CustomEvent('scrollToActiveCharacter'))
                        }
                    })
                    break
                }
                case 'loadout':{
                    act(() => {
                        loadoutModalStore.open = !loadoutModalStore.open
                    })
                    break
                }
                default:{
                    const slot = presetSlotOf(hotkey.action)
                    // A key that commits an IME composition is not a shortcut.
                    if(slot === null || ev.isComposing || ev.keyCode === 229){
                        hotKeyRanThisTime = false
                        break
                    }
                    act(() => selectPresetSlot(slot))
                }
            }

            if(hotKeyRanThisTime){
                hotkeyRan = true
                break
            }
        }

        if(hotkeyRan){
            ev.preventDefault()
            ev.stopPropagation()
            return
        }


        if(ev.key === 'Escape'){
            // A prompt waiting for an answer is answered by Escape only when its caller
            // offered a cancel, which the first Escape block above handles; otherwise
            // nothing behind it reacts to the key either.
            const escapeAction = escapeActionFor(get(alertStore).type)
            if(escapeAction === 'ignore'){
                ev.preventDefault()
                ev.stopPropagation()
                return
            }
            if(escapeAction === 'close'){
                // A raw write: Escape is the person's own close, so it must also reach a boot
                // notice, which the code-close rule of `alertClear` leaves on screen.
                alertStore.set({ type: 'none', msg: '' })
            }
            if(get(settingsOpen) && !compactLayerShown()){
                // While the Quick Chat compact layer is shown the screens underneath keep their state: an Escape that
                // answered an alert, or one an IME composed with, must not close Settings behind it.
                // A mounted Settings shell closes through its own step; without one Escape closes outright.
                if(!settingsShellEscape()){
                    settingsOpen.set(false)
                }
            }
            else if(
                get(managerOpen) &&
                !get(settingsOpen) &&
                !get(studioOpen) &&
                !compactLayerShown() &&
                escapeAction !== 'close' &&
                !ev.defaultPrevented &&
                !ev.repeat &&
                !ev.isComposing &&
                ev.keyCode !== 229
            ){
                // The manager answers Escape like its Back: an inner layer that took the key (a dialog's own capture
                // listener) has marked it handled, and an alert this key closed is not answered twice.
                dispatchBack()
            }
            ev.preventDefault()
        }
        if(ev.key === 'Enter' && enterMayAnswer(ev)){
            // Enter answers a confirm yes and closes a notice, but not one
            // that has only just appeared.
            const shown = get(alertStore)
            if(shown.type === 'ask' || ((shown.type === 'normal' || shown.type === 'error') && !withinAnswerPause(shown))){
                alertStore.set({
                    type: 'none',
                    msg: 'yes'
                })
            }
        }
    })


    let touchs = 0
    let touchStartTime = 0
    //check for triple touch
    document.addEventListener('touchstart', (ev) => {
        touchs++
        if(touchs > 2){
            if(Date.now() - touchStartTime > 300){
                return
            }
            touchs = 0
            if(doingAlert()){
                return
            }
            quickMenu()
        }
        if(touchs === 1){
            touchStartTime = Date.now()
        }
    })
    document.addEventListener('touchend', (ev) => {
        touchs = 0
    })
    document.addEventListener('touchcancel', (ev) => {
        touchs = 0
    })
}

// The characters the previous/next hotkeys cycle through, sorted by name, each
// with its index in the character list. Trashed characters and the hidden
// system characters are not part of the cycle, so it holds the characters the
// sidebar shows, in name order rather than the sidebar's order.
function characterCycle(characters: Database['characters']){
    const cycle: {name: string, i: number}[] = []
    for(let i = 0; i < characters.length; i++){
        const v = characters[i]
        if(v.trashTime || isHiddenSystemCharacter(v)){
            continue
        }
        cycle.push({name: v.name, i})
    }
    return cycle.sort((a, b) => a.name.localeCompare(b.name))
}

async function quickMenu(){
    const selStr = await alertSelect([
        language.presets,
        language.persona,
        language.hotkeyDesc.loadout,
        language.cancel
    ], undefined, { cancel: '3' })
    const sel = parseInt(selStr)
    if(sel === 0){
        openPresetList.set(!get(openPresetList))
    }
    if(sel === 1){
        openPersonaList.set(!get(openPersonaList))
    }
    if(sel === 2){
        loadoutModalStore.open = !(loadoutModalStore.open)
    }
}

export function hotkeyMatches(hotkey: typeof DBState.db.hotkeys[number] | undefined, ev: KeyboardEvent, apple: boolean = hotkeyIsApple()): boolean {
    if(!hotkey || !hotkey.key){
        return false
    }

    // On Apple the ctrl slot is the command key and the physical Control key matches nothing.
    if(apple && ev.ctrlKey) return false
    const ctrl = hotkey.ctrl ?? false
    const alt = hotkey.alt ?? false
    const shift = hotkey.shift ?? false

    if(ctrl !== (apple ? ev.metaKey : ev.ctrlKey)) return false
    if(alt !== ev.altKey) return false
    if(shift !== ev.shiftKey) return false
    if(hotkey.key.toLowerCase() !== ev.key.toLowerCase()) return false
    if(!ctrl && !alt && !shift){
        return !isTypingTarget(document.activeElement)
    }
    return true
}

/**
 * Whether `el` accepts text input.
 */
function isTypingTarget(el: Element | null): boolean {
    if(!el){
        return false
    }
    if(['INPUT', 'TEXTAREA'].includes(el.tagName)){
        return true
    }
    if(el instanceof HTMLElement && el.isContentEditable){
        return true
    }
    return 'editContext' in el && el.editContext != null
}

function clickQuery(query:string){
    let ele = document.querySelector(query) as HTMLElement
    console.log(ele)
    if(ele){
        ele.click()
    }
}

function focusQuery(query:string){
    let ele = document.querySelector(query) as HTMLElement
    if(ele){
        ele.focus()
    }
}

// Ctrl+n resolves through the slot a preset holds, never through list position. An empty slot says so and the key
// is still consumed by the caller.
function selectPresetSlot(slot:number){
    const pres = getDatabase().botPresets
    const index = presetIndexForSlot(pres, slot)
    if(index === -1){
        alertToast(fillLang(language.alerts.emptyPresetSlot, { slot: String(slot) }))
        return
    }
    alertToast(fillLang(language.alerts.changedToPreset, { name: pres[index].name }))
    changeToPreset2(index)
}

import { get, writable } from "svelte/store";
import { saveImage, type character, type Chat, type folder, type groupChat, defaultSdDataFunc, type loreBook, getDatabase, getCurrentChat, getCharacterByIndex, setCharacterByIndex } from "./storage/database.svelte";
import { alertAddCharacter, alertClear, alertConfirm, alertError, alertNormal, alertSelect, alertStore } from "./alert";
import { ALERT_SELECT_CANCEL } from "./alertCancel";
import { language } from "../lang";
import { downloadNotice } from "./exportNotice";
import { createExportTask, pickerAside, type ExportTask } from "./exportTask";
import { checkNullish, findCharacterbyId, findCharacterIndexbyId, getUserName, readPickedFileBytes, selectMultipleFileObjects, selectSingleFile, selectSingleFileObject } from "./util";
import { reportRefusedAssets, splitByAssetLimit, warnRefusedAssets } from "./storage/pickedAssetLimit";
import { v4 as uuidv4, v4 } from 'uuid';
import { getImageType } from "./media";
import { CharEmotion, DBState, OpenRealmStore, selectedCharID } from "./stores.svelte";
import { AppendableBuffer, changeChatTo, checkCharOrder, downloadFile, getFileSrc, pickedAssetLimitBytes, requiresFullEncoderReload } from "./globalApi.svelte";
import { updateInlayScreen } from "./process/inlayScreen";
import { memberName } from "./process/groupMembers";
import { firstMessageOf } from "./process/firstMessage";
import { ensureCurrentModulesOrAlert, ensureModulesOrAlert } from "./process/moduleEnsure";
import { hasModuleStubs, unloadedModulesOf } from "./process/moduleRefList";
import { parseMarkdownSafe, sanitizeMarkdownSafe } from "./parser/parser.svelte";
import { ensureRenderer } from "./parser/rendererChunk.svelte";
import { translateHTML } from "./translator/translator";
import { importCharacter, type ImportReport } from "./characterCards";
import { PngChunk } from "./pngChunk";
import { findChaIdHolders, restoreColdCharacter, type ColdRestoreFailure } from "./process/coldCharacterRestore";
import { getAvatarThumbSrc, isThumbEligible, THUMB_ABORTED, type ThumbAborted, type ThumbRequestOptions } from "./media/avatarThumb";
import { awaitQueuedWholeRead } from "./media/queuedWholeRead";
import { markCharacterForSave } from "./storage/characterSaveMarks";
import { applyCharacterDefaults } from "./storage/characterDefaults";
import { createSendSubject, hasWorkIn, originOf, readAt, stopWorkIn } from "./process/chatOrigin";
import { beginBusy } from "./process/memory/busyActions";
import { queueInlayCleanupForChat, queueInlayCleanupForCharacters } from "./process/files/inlayCleanup";
import { forgetChatDrafts, reconcileChatDraftsNow } from "./chatDraftStore";
import { copyEntry, reconcileCharMeta, type CharMetaWrite } from "./characterMeta";
import { markBootWrite } from "./bootWindow";
import { logChange, logChanges } from "./characterMetaLog";
import { safeStructuredClone } from "./polyfill";
import { migrateLoreEntryToV2 } from "./process/loreEntryMigration";
import { escapeHtmlText } from "./htmlEscape";
import { keepChatPageOf, openChatOf } from "./chatShell/chatOpen";
import { openingUnfinished } from "./chatOpening";
import { withdrawChatQuestion } from "./chatOpeningState.svelte";
import { askUnfinished } from "./chatOpeningQuestion";
import { openPlainChat, selectNothing } from "./plainChat";
import { chatRecency } from "./chatShell/chatListModel";
import { isHiddenSystemCharacter } from "./hiddenCharacters";
import { findOrigin, placeRestored, recordTrashOrigins, releaseTrashOrigin } from "./trashOrigin";
import { recordCaughtError } from "./caughtErrors";
import { buildTavernTree, chatNameFromFile, detectJsonChatFormat, readAgnaiChat, readCaiTurnsChat, readDumperChats, readKoboldChat, readMorseChats, readOobaChat, readTavernJsonl, type CaiChatsResult, type ChatImportResult } from "./chatImport";

export function createNewCharacter() {
    DBState.db.characters.push(createBlankChar())
    checkCharOrder()
    const slot = DBState.db.characters.length - 1
    logChange(DBState.db.characters[slot].chaId, 'new')
    return slot
}

/**
 * Adds the character an Iris suggestion describes at the end of the top level, in one synchronous stretch: a blank character
 * with the three fields and the lorebook rows, and nothing else (no assets, scripts or import). It is not selected. The
 * `chaId` is drawn first and `commit` is called with it before any library write; when `commit` returns false nothing is
 * pushed and the result is null. Asks no confirmation: the card tap is the confirmation.
 */
export function createCharacterFrom(fields: { name: string, desc: string, firstMessage: string, lore: loreBook[] }, commit: (chaId: string) => boolean): string | null {
    const draft = createBlankChar()
    draft.name = fields.name
    draft.desc = fields.desc
    draft.firstMessage = fields.firstMessage
    draft.globalLore = fields.lore
    if (!commit(draft.chaId)) {
        return null
    }
    markBootWrite()
    DBState.db.characters.push(draft)
    checkCharOrder()
    markCharacterForSave(draft.chaId)
    logChange(draft.chaId, 'new')
    return draft.chaId
}

/**
 * Puts an independent copy of `source` into the character list: its own chat list (one empty chat), a new `chaId`,
 * the "(copy)" name, and no trash, realm, interaction, retained-asset or cold-storage state. `source` may be a live
 * slot or a copy read from cold storage; it is never written. The copy is pushed, marked for save and given the
 * source's memo and thumbnail in one synchronous stretch, so nothing can observe a clone without its place or meta.
 * `placeOrder` returns the new `characterOrder` for the pushed `chaId`; without it the clone goes to the end.
 * `meta` is `unreadable` when the stored meta cannot be edited: the clone is kept and the caller says so once.
 */
export function duplicateCharacter(source: character, placeOrder?: (order: (string | folder)[], cloneChaId: string) => (string | folder)[]): { clone: character, meta: CharMetaWrite } {
    const draft = safeStructuredClone({ ...source, chats: [] as Chat[] })
    draft.chats = [{ id: uuidv4(), message: [], note: '', name: 'Chat 1', localLore: [] }]
    draft.chatPage = 0
    draft.chatFolders = []
    draft.chaId = uuidv4()
    draft.name = language.charDuplicateName(source.name)
    delete draft.trashTime
    delete draft.realmId
    delete draft.lastInteraction
    delete draft.risutanium_asset_retained
    delete draft.coldstorage
    delete draft.coldStoragedChats
    delete draft.coldVersion
    delete draft.coldChatCount
    markBootWrite()
    const slot = DBState.db.characters.push(draft) - 1
    const clone = DBState.db.characters[slot] as character
    markCharacterForSave(clone.chaId)
    const meta = copyEntry(DBState.db, source.chaId, clone.chaId)
    logChange(clone.chaId, 'dup')
    if (placeOrder) {
        DBState.db.characterOrder = placeOrder(DBState.db.characterOrder ?? [], clone.chaId)
    }
    checkCharOrder()
    return { clone, meta }
}

export function createNewGroup(){
    DBState.db.characters.push({
        type: 'group',
        name: "",
        firstMessage: "",
        chats: [{
            id: v4(),
            message: [],
            note: '',
            name: 'Chat 1',
            localLore: []
        }],
        chatFolders: [],
        chatPage: 0,
        viewScreen: 'none',
        globalLore: [],
        characters: [],
        autoMode: false,
        useCharacterLore: true,
        emotionImages: [],
        customscript: [],
        chaId: uuidv4(),
        firstMsgIndex: -1,
        characterTalks: [],
        characterActive: [],
        realmId: ''
    })
    checkCharOrder()
    const slot = DBState.db.characters.length - 1
    logChange(DBState.db.characters[slot].chaId, 'new')
    return slot
}

/**
 * Creates the New Chat button's chat: unshifts a chat literal onto
 * `cha.chats` at index 0, then, for a group, pushes each member's greeting
 * into that new chat. The new chat always has an id from the moment it
 * enters `cha.chats`, and no other chat is touched. A member that is still
 * archived (a placeholder in `DBState.db.characters`) gets no greeting.
 * Returns 0, the index of the new chat.
 */
export function createNewChat(cha: character | groupChat): number {
    const newChat: Chat = {
        id: v4(),
        message: [], note: '', name: `New Chat ${cha.chats.length + 1}`, localLore: [], fmIndex: -1
    }
    const chats = cha.chats
    chats.unshift(newChat)
    if(cha.type === 'group'){
        cha.characters.map((c) => {
            const member = findCharacterbyId(c)
            if(member.coldstorage){
                // An archived member's `firstMessage` is not data, and a new
                // chat is created synchronously: it gets no greeting.
                return
            }
            chats[0].message.push({
                saying: c,
                role: 'char',
                data: member.firstMessage
            })
        })
    }
    cha.chats = chats
    return 0
}

/**
 * With `options` (only the list avatars pass them) the lookup may be abandoned
 * through its signal; it then resolves to `THUMB_ABORTED`, a value that is
 * neither `null` nor a style, after touching nothing further. Without options
 * the result is exactly what it always was, and no whole read is queued.
 * With a signal, a thumbnail lookup that falls back to a whole-read file of 8 MiB
 * or more (Android) first waits in the app-wide whole-read queue and loads the
 * file once there; the style is returned only after that read settles, and
 * `onWholeReadQueued` is called when it waited, so the caller does not remember
 * a style whose re-use would start that read outside the queue.
 * `queueEverySize` drops the 8 MiB floor of that wait, for a row of a list whose
 * small files together could pass the queue's budget.
 */
export interface CharImageOptions extends ThumbRequestOptions {
    onWholeReadQueued?: () => void
    queueEverySize?: boolean
}

export async function getCharImage(loc:string, type:'plain'|'css'|'contain'|'lgcss'|'thumb'|'thumbcss'): Promise<string|null>
export async function getCharImage(loc:string, type:'plain'|'css'|'contain'|'lgcss'|'thumb'|'thumbcss', options:CharImageOptions): Promise<string|null|ThumbAborted>
export async function getCharImage(loc:string, type:'plain'|'css'|'contain'|'lgcss'|'thumb'|'thumbcss', options?:CharImageOptions): Promise<string|null|ThumbAborted> {
    const db = DBState.db

    // 'thumb'/'thumbcss' only change how the src is resolved below; every
    // existing branch (hideAllImages, empty loc, wrapping) compares against
    // the type it already knows, so behaviour stays identical to 'plain'/'css'.
    const thumb = type === 'thumb' || type === 'thumbcss'
    const wrapType = type === 'thumb' ? 'plain' : type === 'thumbcss' ? 'css' : type

    // Return placeholder when hideAllImages is enabled
    if(db.hideAllImages){
        if(wrapType === 'plain'){
            return '/none.webp'
        }
        return ''  // For CSS types, return empty to show default ? icon
    }

    if(!loc || loc === ''){
        if(wrapType ==='css'){
            return ''
        }
        return null
    }
    let thumbSrc: string | null = null
    if(thumb && isThumbEligible(loc)){
        const found = options ? await getAvatarThumbSrc(loc, options) : await getAvatarThumbSrc(loc)
        if(found === THUMB_ABORTED){
            return THUMB_ABORTED
        }
        thumbSrc = found
    }
    // The signal can fire while the thumbnail lookup settles with a value (a
    // skipped or failed thumbnail), so the full-size read is gated here too.
    if(options?.signal?.aborted){
        return THUMB_ABORTED
    }
    const filesrc = thumbSrc ?? await getFileSrc(loc)
    if(thumbSrc === null && filesrc && options?.signal){
        const outcome = await awaitQueuedWholeRead(filesrc, options.signal, { everySize: options.queueEverySize === true })
        if(outcome === 'aborted'){
            return THUMB_ABORTED
        }
        if(outcome === 'queued'){
            options.onWholeReadQueued?.()
        }
    }
    if(wrapType === 'plain'){
        return filesrc
    }
    else if(wrapType ==='css'){
        return `background: url("${filesrc}");background-size: cover;`
    }
    else if(wrapType === 'lgcss'){
        return `background: url("${filesrc}");background-size: cover;height: 10.66rem;`

    }

    else{
        return `background: url("${filesrc}");background-size: contain;background-repeat: no-repeat;background-position: center;`
    }
}

/**
 * Index of `target` in the character list now, or -1 (with a console warning)
 * when it is gone or has become an archived stub. The list can shift or swap
 * the slot for a stub while a file picker or an image save is awaited, so a
 * writer that awaits must hold the character object and look the index up again
 * after every await; a stored index may name another character by then.
 */
function liveIndexOf(target:character|groupChat|undefined):number {
    const index = target ? DBState.db.characters.indexOf(target) : -1
    if(index === -1 || target.coldstorage){
        console.warn('Image change dropped: the character was removed or archived while it was being made')
        return -1
    }
    return index
}

export async function selectCharImg(charIndex:number) {
    const target = DBState.db.characters[charIndex]
    const selectedFile = await selectSingleFileObject(['png', 'webp', 'gif', 'jpg', 'jpeg'])
    if(!selectedFile){
        return
    }
    const limit = await pickedAssetLimitBytes()
    if(selectedFile.size > limit){
        reportRefusedAssets([selectedFile], limit)
        return
    }
    const busy = beginBusy('charImage')
    try {
        const img = await readPickedFileBytes(selectedFile)
        if(liveIndexOf(target) === -1){
            return
        }

        const type = getImageType(img)

        try {
            if(type === 'PNG' && target.type === 'character'){
                const gen = PngChunk.readGenerator(img)
                const allowedChunk = [
                    'parameters', 'Comment', 'Title', 'Description', 'Author', 'Software', 'Source', 'Disclaimer', 'Warning', 'Copyright',
                ]
                for await (const chunk of gen){
                    if(chunk instanceof AppendableBuffer){
                        continue
                    }
                    if(!chunk){
                        continue
                    }
                    if(chunk.value.length > 20_000){
                        continue
                    }
                    if(allowedChunk.includes(chunk.key)){
                        if(liveIndexOf(target) === -1){
                            return
                        }
                        console.log(chunk.key, chunk.value)
                        target.extentions ??= {}
                        target.extentions.pngExif ??= {}
                        target.extentions.pngExif[chunk.key] = chunk.value
                    }
                }
                console.log(target.extentions)
            }
        } catch (error) {
            console.error(error)
        }



        const imgp = await saveImage(img)
        const index = liveIndexOf(target)
        if(index === -1){
            return
        }
        dumpCharImage(index)
        target.image = imgp
        markCharacterForSave(target.chaId)
        logChange(target.chaId, 'avatar')
    } finally {
        busy.end()
    }
}

export function dumpCharImage(charIndex:number) {
    const char = DBState.db.characters[charIndex] as character
    if(!char.image || char.image === ''){
        return
    }
    char.ccAssets ??= []
    char.ccAssets.push({
        type: 'icon',
        name: 'iconx',
        uri: char.image,
        ext: 'png'
    })
    char.image = ''
    DBState.db.characters[charIndex] = char
}

export function changeCharImage(charIndex:number,changeIndex:number) {
    const char = DBState.db.characters[charIndex] as character
    const image = char.ccAssets[changeIndex].uri
    char.ccAssets.splice(changeIndex, 1)
    dumpCharImage(charIndex)
    char.image = image
    DBState.db.characters[charIndex] = char
    logChange(char.chaId, 'avatar')
}


export const addingEmotion = writable(false)

export async function addCharEmotion(charId:number) {
    addingEmotion.set(true)
    const target = DBState.db.characters[charId]
    const selected = await selectMultipleFileObjects(['png', 'webp', 'gif'])
    if(!selected){
        addingEmotion.set(false)
        return
    }
    const limit = await pickedAssetLimitBytes()
    const { within, refused } = splitByAssetLimit(selected, limit)
    if(within.length === 0){
        addingEmotion.set(false)
        reportRefusedAssets(refused, limit)
        return
    }
    const busy = beginBusy('charEmotion')
    try {
        if(liveIndexOf(target) === -1){
            return
        }
        for(const f of within){
            const img = await readPickedFileBytes(f)
            const imgp = await saveImage(img)
            const name = f.name.replace('.png','').replace('.webp','')
            const index = liveIndexOf(target)
            if(index === -1){
                return
            }
            if(target.type !== 'group'){
                target.emotionImages.push([name,imgp])
                DBState.db.characters[index] = target
                markCharacterForSave(target.chaId)
            }
        }
    } catch (error) {
        warnRefusedAssets(refused, limit)
        throw error
    } finally {
        busy.end()
        addingEmotion.set(false)
    }
    reportRefusedAssets(refused, limit)
}

export function rmCharEmotion(charId:number, emotionId:number) {
    let dbChar = DBState.db.characters[charId]
    if(dbChar.type !== 'group'){
        dbChar.emotionImages.splice(emotionId, 1)
        DBState.db.characters[charId] = dbChar
        // CharEmotion caches the *resolved path* of the last-triggered emotion, not
        // its name — removing an emotion image doesn't otherwise invalidate that
        // cache, so the emotion box could keep rendering the now-removed image until
        // the next @@emo trigger. Drop this character's cached entry so it falls back
        // to the default emotion instead.
        CharEmotion.update((charemotions) => {
            delete charemotions[dbChar.chaId]
            return charemotions
        })
    }
}


const PAINT_YIELD_INTERVAL_MS = 50
const PAINT_YIELD_COST_FACTOR = 4

/** One real task boundary: the microtask flush that mounts a just-opened card runs first, then the browser may paint. */
function yieldTask(): Promise<void> {
    return new Promise<void>((resolve) => setTimeout(resolve, 0))
}

/**
 * The export card must be able to paint its message count during a long export. Message parsing resolves through
 * microtasks only, so the loop hands the browser a real task boundary once enough wall time has passed since the
 * last one resumed; a fast export never yields. The wait is at least `PAINT_YIELD_INTERVAL_MS` and at least
 * `PAINT_YIELD_COST_FACTOR` times the last yield's duration, so a yield that pays for a heavy render is not repeated
 * every message and yields cost at most about 1/(1+factor) of the loop time.
 */
function createPaintYield(): () => Promise<void> {
    let last = performance.now()
    let lastYieldMs = 0
    return async () => {
        const now = performance.now()
        if(now - last < Math.max(PAINT_YIELD_INTERVAL_MS, PAINT_YIELD_COST_FACTOR * lastYieldMs)){
            return
        }
        await yieldTask()
        const resumed = performance.now()
        lastYieldMs = resumed - now
        last = resumed
    }
}

function canCopyHtmlEmbed(): boolean {
    return typeof ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function'
}

export async function exportChat(chat:Chat){
    // The card of the HTML modes only: instant modes and every stop before the render never create it.
    let task: ExportTask<'messages' | 'write'> | null = null
    try {
        // The owner is fixed at the click: a later chat switch, character switch or chat insert must not
        // change which chat is exported, whose name the file carries or which folders it lists.
        const selectedID = get(selectedCharID)
        const owner = DBState.db.characters[selectedID]
        if(!owner?.chats.includes(chat)){
            return
        }

        const exportModes = [
            language.alerts.exportAsJson,
            language.alerts.exportAsTxt,
            language.alerts.exportAsHtmlFile,
        ]
        if(canCopyHtmlEmbed()){
            exportModes.push(language.alerts.exportAsHtmlEmbed)
        }
        const mode = await alertSelect(exportModes, undefined, { cancel: ALERT_SELECT_CANCEL })
        if(mode === ALERT_SELECT_CANCEL){
            return
        }
        let doTranslate = false
        let anonymous = false
        if(mode === '2' || mode === '3'){
            const translateAnswer = await alertSelect([language.translateContent, language.doNotTranslate], undefined, { cancel: ALERT_SELECT_CANCEL })
            if(translateAnswer === ALERT_SELECT_CANCEL){
                return
            }
            doTranslate = translateAnswer === '0'
            const personaAnswer = await alertSelect([language.includePersonaName, language.hidePersonaName], undefined, { cancel: ALERT_SELECT_CANCEL })
            if(personaAnswer === ALERT_SELECT_CANCEL){
                return
            }
            anonymous = personaAnswer === '1'
            // The markdown render of these modes needs the renderer stack. The owner and chat checks below run after this
            // wait; a failed load was already reported and writes no file.
            try {
                await ensureRenderer()
            } catch (error) {
                return
            }
        }
        const db = DBState.db
        if(db.characters[selectedID] !== owner || !owner.chats.includes(chat)){
            return
        }
        const char = owner
        // The display pass reads the modules of the subject's chat. A chat with no id has no subject,
        // so it can only be exported while it is the current chat: stop rather than read another chat's modules.
        const hint = { owner: char, chat }
        const origin = doTranslate ? originOf(char, chat) : null
        const subject = origin ? createSendSubject(origin, hint) : undefined
        if(doTranslate && db.translatorType !== 'llm' && !subject && chat !== getCurrentChat()){
            return
        }
        if(doTranslate && db.translatorType !== 'llm' && hasModuleStubs() && origin && subject){
            const passChat = getCurrentChat()
            if(!(await ensureModulesOrAlert(origin, undefined, hint))){
                return
            }
            // The file is built only while the pass still reads the exported chat and no module it reads is an unloaded stub.
            const resolved = subject.resolve()
            if(getCurrentChat() !== passChat
                || DBState.db.characters[selectedID] !== char
                || !owner.chats.includes(chat)
                || !resolved || resolved.owner !== char || resolved.chat !== chat
                || unloadedModulesOf(subject).length > 0){
                return
            }
        }
        else if(doTranslate && db.translatorType !== 'llm' && hasModuleStubs()){
            const passChat = getCurrentChat()
            const unloadedBefore = new Set(unloadedModulesOf())
            if(!(await ensureCurrentModulesOrAlert())){
                return
            }
            // The file reflects a no-stub export started now for the same target and display pass.
            // A newly unloaded reference would let that pass omit a module, so stop without writing.
            if(getCurrentChat() !== passChat
                || DBState.db.characters[selectedID] !== char
                || !owner.chats.includes(chat)
                || unloadedModulesOf().some(slot => !unloadedBefore.has(slot))){
                return
            }
        }
        const date = new Date().toJSON();
        const htmlChatParse = async (v:string) => {
            v = parseMarkdownSafe(v, { forTranslation: doTranslate })

            if(doTranslate){
                // Translator, LLM and display-script output is not trusted markup:
                // the exported file must be exactly as strict as the untranslated one.
                v = sanitizeMarkdownSafe(await translateHTML(v, false, '', -1, false, subject))
            }

            if(anonymous){
                //case insensitive match, replace all
                const excapedName = char.name.replace(/[-\/\\^$*+\?\.()|[\]{}]/g, '\\$&')

                v = v.replace(new RegExp(`${excapedName}`, 'gi'), '×××')
            }

            return v
        }

        if(mode === '0'){
            let folders = []
            if(chat.folderId) {
                folders = owner.chatFolders?.filter(f => f.id === chat.folderId)
            }
            const stringl = Buffer.from(JSON.stringify({
                type: 'risuChat',
                ver: 2,
                data: chat,
                folders: folders
            }), 'utf-8')
    
            const saved = await downloadFile(`${char.name}_${date}_chat`.replace(/[<>:"/\\|?*\.\,]/g, "") + '.json', stringl)
            if(!saved){
                alertClear()
                return
            }

        }
        else if(mode === '2'){

            let chatContentHTML = ''

            const card = createExportTask<'messages' | 'write'>({
                title: language.chatExportTaskTitle,
                subtitle: char.name,
                steps: [
                    { id: 'messages', label: language.chatExportStepMessages, noun: language.chatShellMessages },
                    { id: 'write', label: language.exportStepWrite },
                ],
            })
            task = card
            card.useToken(null)
            card.open()
            const total = chat.message.length
            if(total > 0){
                card.count(0, total)
            }
            // The card paints before the first parse, so the last menu click is answered without waiting on any message.
            await yieldTask()
            const paintYield = createPaintYield()
            let i = 0
            for(const v of chat.message){
                const name = v.saying ? memberName(db.characters, char, v.saying) : v.role === 'char' ? char.name : anonymous ? '×××' : getUserName()
                const parsed = await htmlChatParse(v.data)
                chatContentHTML += `<div class="chat">
                    <h2>${escapeHtmlText(name)}</h2>
                    <div>${parsed}</div>
                </div>`
                card.count(++i, total)
                await paintYield()
            }

            const doc = `
                <!DOCTYPE html>
                <html>
                    <head>
                        <title>${escapeHtmlText(char.name)} Chat</title>
                        <style>
                            body{
                                font-family: Arial, sans-serif;
                                display: flex;
                                justify-content: center;
                            }
                            .container{
                                max-width: 800px;
                                padding: 1rem;
                                border-radius: 10px;
                                display: flex;
                                flex-direction: column;
                                gap: 1rem;
                            }
                            .chat{
                                background: #f0f0f0;
                                padding: 1rem;
                                border-radius: 10px;
                                display: flex;
                                flex-direction: column;
                            }
                            .idat{
                                display: none;
                            }
                            h2{
                                margin: 0;
                            }
                            .chat div{
                                margin-top: 0.5rem;
                                break-word: break-all;
                            }
                        </style>
                    </head>
                    <body>
                        <div class="container">
                            <div class="chat">
                                <h2>${escapeHtmlText(char.name)}</h2>
                                <div>${await htmlChatParse(
                                    firstMessageOf(char, chat)
                                )}</div>
                            </div>
                            ${chatContentHTML}
                        </div>
                        <div class="idat">${
                            JSON.stringify(chat).replace(/</g, '&lt;').replace(/>/g, '&gt;')
                        }</div>
                    </body>
            `


            card.step('write')
            // On Android the card steps aside right before the system picker opens, so no card covers it.
            const saved = await downloadFile(`${char.name}_${date}_chat`.replace(/[<>:"/\\|?*\.\,]/g, "") + '.html', Buffer.from(doc, 'utf-8'), { aroundPicker: pickerAside(card) })
            if(!saved){
                card.close()
                return
            }
            card.done(downloadNotice(language.successExport))
            return
        }
        else if(mode === '3'){
            //create a html table
            let chatContentHTML = ''

            const card = createExportTask<'messages' | 'write'>({
                title: language.chatCopyTaskTitle,
                subtitle: char.name,
                steps: [
                    { id: 'messages', label: language.chatExportStepMessages, noun: language.chatShellMessages },
                    { id: 'write', label: language.chatCopyStepCopy },
                ],
            })
            task = card
            card.useToken(null)
            card.open()
            const total = chat.message.length
            if(total > 0){
                card.count(0, total)
            }
            // As in the file mode: the card paints before the first parse.
            await yieldTask()
            const paintYield = createPaintYield()
            let i = 0
            for(const v of chat.message){
                const name = v.saying ? memberName(db.characters, char, v.saying) : v.role === 'char' ? char.name : anonymous ? '×××' : getUserName()
                const parsed = await htmlChatParse(v.data)
                chatContentHTML += `<tr>
                    <td>${escapeHtmlText(name)}</td>
                    <td>${parsed}</td>
                </tr>`
                card.count(++i, total)
                await paintYield()
            }

            const template = `
                <table>
                    <tr>
                        <th>Character</th>
                        <th>Message</th>
                    </tr>
                    <tr>
                        <td>${escapeHtmlText(char.name)}</td>
                        <td>${await htmlChatParse(char.firstMessage)}</td>
                    </tr>
                    ${chatContentHTML}
                </table>
                <p>Chat from RisuTanium</p>
            `

            //copy to clipboard

            card.step('write')
            const item = new ClipboardItem({
                'text/html': new Blob([template], { type: 'text/html' }),
                'text/plain': new Blob([template], { type: 'text/plain' })
            })
            await navigator.clipboard.write([item])

            card.done(language.clipboardSuccess)
            return

        }
        else{
            
            let stringl = chat.message.map((v) => {
                if(v.saying){
                    return `--${memberName(db.characters, char, v.saying)}\n${v.data}`
                }
                else{
                    return `--${v.role === 'char' ? char.name : getUserName()}\n${v.data}`
                }
            }).join('\n\n')

            if(char.type !== 'group'){
                stringl = `--${char.name}\n${char.firstMessage}\n\n` + stringl
            }

            const saved = await downloadFile(`${char.name}_${date}_chat`.replace(/[<>:"/\\|?*\.\,]/g, "") + '.txt', Buffer.from(stringl, 'utf-8'))
            if(!saved){
                alertClear()
                return
            }

        }
        alertNormal(downloadNotice(language.successExport))
    } catch (error) {
        if(task){
            task.endOnError(error, undefined)
        }
        else{
            alertError(error)
        }
    } finally {
        task?.close()
    }
}

// Builds one chat from a reader's result, or `undefined` when it has no messages.
function buildImportedChat(result: ChatImportResult, name: string, selectedID: number): Chat | undefined {
    let newChat:Chat = {
        message: [],
        note: "",
        name,
        localLore: [],
        fmIndex: -1,
        id: v4()
    }

    const ownNames = { userName: getUserName(), characterName: DBState.db.characters[selectedID].name }
    const { message, alt } = buildTavernTree(result, ownNames, (text) => formatTavernChat(text, ownNames.characterName), v4)
    if(message.length === 0){
        return undefined
    }
    newChat.message = message
    if(alt.length > 0){
        newChat.alt = alt
    }

    // Characters saved before chat folders existed have no `chatFolders`.
    if(!DBState.db.characters[selectedID].chatFolders
        ?.some(folder => folder.id === newChat.folderId)) {
        newChat.folderId = null
    }
    return newChat
}

// Adds the chats of one file in file order, opens the first and reports what was
// skipped or not kept. Without a message in any result it is no data and nothing
// changes; every refusal returns before the single `unshift`.
function addImportedChats(results: ChatImportResult[], fileName: string, selectedID: number, leftOut = 0, memoryNotKept = 0){
    const baseName = chatNameFromFile(fileName)
    const added: Array<{ chat: Chat, result: ChatImportResult }> = []
    for(const result of results){
        const chat = buildImportedChat(result, baseName, selectedID)
        if(chat !== undefined){
            added.push({ chat, result })
        }
    }
    if(added.length === 0){
        alertError(language.errors.noData)
        return
    }
    // Numbered after chats without a message were dropped, so the numbers have no gaps.
    if(added.length > 1){
        added.forEach(({ chat }, index) => {
            chat.name = `${baseName} (${index + 1})`
        })
    }

    DBState.db.characters[selectedID].chats.unshift(...added.map(({ chat }) => chat))
    changeChatTo(0)

    let skipped = 0
    let swipesNotKept = 0
    let mediaNotKept = 0
    for(const { result } of added){
        skipped += result.skipped
        swipesNotKept += result.swipesNotKept
        mediaNotKept += result.mediaNotKept ?? 0
    }
    const notices: string[] = []
    if(swipesNotKept > 0){
        notices.push(language.chatImportSwipesNotKept(swipesNotKept))
    }
    if(mediaNotKept > 0){
        notices.push(language.chatImportMediaNotKept(mediaNotKept))
    }
    if(leftOut > 0){
        notices.push(language.chatImportLeftOut(leftOut))
    }
    if(memoryNotKept > 0){
        notices.push(language.chatImportMemoryNotKept(memoryNotKept))
    }
    if(added.length > 1){
        if(skipped > 0){
            notices.push(language.chatImportLinesSkipped(skipped))
        }
        alertNormal([language.chatImportChats(added.length), ...notices].join(' '))
    }
    else if(notices.length > 0){
        alertNormal((skipped > 0 ? language.chatImportSkippedLines(skipped) : language.chatImportDone) + ' ' + notices.join(' '))
    }
    else{
        alertNormal(skipped > 0 ? language.chatImportSkippedLines(skipped) : language.successImport)
    }
}

function addImportedChat(result: ChatImportResult, fileName: string, selectedID: number){
    addImportedChats([result], fileName, selectedID)
}

// A file that may hold several chats: nothing is added when no chat belongs to
// the open character, and the refusal names the characters the file does hold.
function addCaiChats(read: CaiChatsResult, fileName: string, selectedID: number){
    if(read.chats.length === 0){
        if(read.total === 0){
            alertError(language.errors.noData)
            return
        }
        const shown = read.names.slice(0, 5).join(', ')
        const found = read.names.length > 5 ? `${shown} (+${read.names.length - 5})` : shown
        alertError(language.chatImportCaiNoMatch(DBState.db.characters[selectedID].name, found))
        return
    }
    addImportedChats(read.chats, fileName, selectedID, read.leftOut, read.memoryNotKept)
}

export async function importChat(){
    const dat =await selectSingleFile(['json','jsonl','html'])
    if(!dat){
        return
    }
    try {
        const selectedID = get(selectedCharID)
        const lowerName = dat.name.toLowerCase()

        if(lowerName.endsWith('jsonl')){
            addImportedChat(readTavernJsonl(Buffer.from(dat.data).toString('utf-8')), dat.name, selectedID)
        }
        else if(lowerName.endsWith('json')){
            const json = JSON.parse(Buffer.from(dat.data).toString('utf-8'))
            if((json.type === 'risuAllChats' || json.type === 'risuChat') && json.ver === 2){
                const folders = json.folders || []
                const chats = Array.isArray(json.data) ? json.data : [json.data]
                const selectedID = get(selectedCharID)
                let db = getDatabase()
                let folderIdMap = {}
                folders.forEach(folder => {
                    if(db.characters[selectedID].chatFolders?.some(f => f.id === folder.id)){
                        const newId = uuidv4()
                        folderIdMap[folder.id] = newId
                        folder.id = newId
                    } else {
                        folderIdMap[folder.id] = folder.id
                    }
                })
                if(db.characters[selectedID].chatFolders === undefined){
                    db.characters[selectedID].chatFolders = []
                }
                db.characters[selectedID].chatFolders.push(...folders)
                chats.forEach(chat => {
                    if(chat.folderId && folderIdMap[chat.folderId]){
                        chat.folderId = folderIdMap[chat.folderId]
                    }
                    chat.id = v4()
                })
                DBState.db.characters[selectedID].chats.unshift(...chats)
                if(chats.length > 0){
                    changeChatTo(0)
                }
                alertNormal(language.successImport)
                return
            }
            if(json.type === 'risuAllChats' && json.ver === 1){
                const chats = json.data
                if(Array.isArray(chats) && chats.length > 0){
                    DBState.db.characters[selectedID].chats.unshift(...(chats.map((v) => {
                        v.id = uuidv4()
                        if(!v.localLore){
                            v.localLore = []
                        }
                        v.fmIndex ??= -1
                        return v
                    })))
                    changeChatTo(0)
                    alertNormal(language.successImport)
                    return
                } else {
                    alertError(language.errors.noData)
                    return
                }
            }
            if(json.type === 'risuChat' && json.ver === 1){
                const das:Chat = json.data
                if(!(checkNullish(das.message) || checkNullish(das.note) || checkNullish(das.name) || checkNullish(das.localLore))){
                    das.fmIndex ??= -1
                    das.id = v4()
                    DBState.db.characters[selectedID].chats.unshift(das)
                    changeChatTo(0)
                    alertNormal(language.successImport)
                    return
                }
                else{
                    alertError(language.errors.noData)
                    return   
                }
            }
            else{
                if(detectJsonChatFormat(json) === 'ooba'){
                    addImportedChat(readOobaChat(json), dat.name, selectedID)
                    return
                }
                if(detectJsonChatFormat(json) === 'agnai'){
                    addImportedChat(readAgnaiChat(json), dat.name, selectedID)
                    return
                }
                if(detectJsonChatFormat(json) === 'kobold'){
                    const result = readKoboldChat(json)
                    if(result.refusal !== undefined){
                        alertError(result.refusal === 'story' ? language.chatImportKoboldStory : language.chatImportKoboldSettings)
                        return
                    }
                    addImportedChat(result, dat.name, selectedID)
                    return
                }
                if(detectJsonChatFormat(json) === 'cai-turns'){
                    addImportedChat(readCaiTurnsChat(json), dat.name, selectedID)
                    return
                }
                if(detectJsonChatFormat(json) === 'cai-morse'){
                    addCaiChats(readMorseChats(json, DBState.db.characters[selectedID].name), dat.name, selectedID)
                    return
                }
                if(detectJsonChatFormat(json) === 'cai-dumper'){
                    addCaiChats(readDumperChats(json, DBState.db.characters[selectedID].name), dat.name, selectedID)
                    return
                }
                alertError(language.errors.noData)
                return
            }
        }
        else if(lowerName.endsWith('html')){
            const doc = new DOMParser().parseFromString(Buffer.from(dat.data).toString('utf-8'), 'text/html')
            const chat = doc.querySelector('.idat').textContent
            const json = JSON.parse(chat)
            if(json.message && json.note && json.name && json.localLore){
                json.id = v4()
                DBState.db.characters[selectedID].chats.unshift(json)
                changeChatTo(0)
                alertNormal(language.successImport)
            }
            else{
                alertError(language.errors.noData)
            }
        }
        else{
            alertError(language.errors.noData)
        }
    } catch (error) {
        alertError(error)
    }
}

/** The bytes of an all-chats file: every chat of the character or group and its chat folders, as risuAllChats version 2. */
export function allChatsPayload(char:Pick<character, 'chats'|'chatFolders'>):Buffer {
    return Buffer.from(JSON.stringify({
        type: 'risuAllChats',
        ver: 2,
        data: char.chats,
        folders: char.chatFolders
    }), 'utf-8')
}

export async function exportAllChats() {
    try {
        const selectedID = get(selectedCharID)
        const db = getDatabase()
        const char = db.characters[selectedID]
        const date = new Date().toISOString().replace(/[:.]/g, "-")
        const stringl = allChatsPayload(char)
        const saved = await downloadFile(`${char.name}_all_chats_${date}`.replace(/[<>:"/\\|?*.,]/g, "") + '.json', stringl)
        if(!saved){
            return
        }
        alertNormal(downloadNotice(language.successExport))
    } catch (error) {
        alertError(error)
    }
}

function formatTavernChat(chat:string, charName:string){
    const db = getDatabase()
    return chat.replace(/<([Uu]ser)>|\{\{([Uu]ser)\}\}/g, getUserName()).replace(/((\{\{)|<)([Cc]har)(=.+)?((\}\})|>)/g, charName)
}

export function characterFormatUpdate(indexOrCharacter:number|character, arg:{
    updateInteraction?:boolean,
} = {}){
    let cha = typeof(indexOrCharacter) === 'number' ? getCharacterByIndex(indexOrCharacter) : indexOrCharacter
    // A stored character can lack fields the rest of this function reads
    // unguarded (a backup import keeps characters as they were stored), so the
    // defaults come before any field use. A selected character is saved by the
    // selection's own save; an opened one that is not selected (a group
    // member, a restore by chaId) is saved when something later marks it.
    applyCharacterDefaults(cha)
    if(cha.chats.length === 0){
        cha.chats = [{
            id: uuidv4(),
            message: [],
            note: '',
            name: 'Chat 1',
            localLore: []
        }]
    }
    if(!cha.chats[cha.chatPage]){
        cha.chatPage = 0
    }
    if(!cha.chats[cha.chatPage].message){
        cha.chats[cha.chatPage].message = []
    }
    if(!cha.type){
        cha.type = 'character'
    }
    if(!cha.chaId){
        cha.chaId = uuidv4()
    }
    if(cha.type !== 'group'){
        if(checkNullish(cha.sdData)){
            cha.sdData = defaultSdDataFunc()
        }
        if(checkNullish(cha.utilityBot)){
            cha.utilityBot = false
        }
        cha.triggerscript = cha.triggerscript ?? []
        cha.alternateGreetings = cha.alternateGreetings ?? []
        cha.exampleMessage = cha.exampleMessage ?? ''
        cha.creatorNotes = cha.creatorNotes ?? ''
        cha.systemPrompt = cha.systemPrompt ?? ''
        cha.tags = cha.tags ?? []
        cha.creator = cha.creator ?? ''
        cha.characterVersion = cha.characterVersion ?? ''
        cha.personality = cha.personality ?? ''
        cha.scenario = cha.scenario ?? ''
        cha.firstMsgIndex = cha.firstMsgIndex ?? -1
        cha.additionalData = cha.additionalData ?? {
            tag: [],
            creator: '',
            character_version: ''
        }
        cha.voicevoxConfig = cha.voicevoxConfig ?? {
            SPEED_SCALE: 1,
            PITCH_SCALE: 0,
            INTONATION_SCALE: 1,
            VOLUME_SCALE: 1
        }
        if(cha.postHistoryInstructions){
            cha.chats[cha.chatPage].note += "\n" + cha.postHistoryInstructions
            cha.chats[cha.chatPage].note = cha.chats[cha.chatPage].note.trim()
            cha.postHistoryInstructions = null
        }
        cha.additionalText ??= ''
        cha.depth_prompt ??= {
            depth: 0,
            prompt: ''
        }
        cha.hfTTS ??= {
            model: '',
            language: 'en'
        }
        cha.backgroundHTML ??= ''
        cha.backgroundCSS ??= ''
        cha.creation_date ??= Date.now()
        // In place: reassigning the migrated copy would mark the character as content on every selection.
        // forEach, not for...of, so a hole is skipped as the map it replaces skipped it.
        cha.globalLore.forEach((entry) => { migrateLoreEntryToV2(entry) })
        if(!cha.newGenData){
            cha = updateInlayScreen(cha)
        }
        // Migrate legacy 'none' value to '' for UI dropdown compatibility
        // Using '' because it's falsy, so `if (ttsMode)` correctly detects enabled TTS
        if (cha.ttsMode === 'none') {
            cha.ttsMode = ''
        }
        cha.ttsMode ??= ''
    }
    else{
        if((!cha.characterTalks) || cha.characterTalks.length !== cha.characters.length){
            cha.characterTalks = []
            for(let i=0;i<cha.characters.length;i++){
                cha.characterTalks.push(1 / 6 * 4)
            }
        }
        if((!cha.characterActive) || cha.characterActive.length !== cha.characters.length){
            cha.characterActive = []
            for(let i=0;i<cha.characters.length;i++){
                cha.characterActive.push(true)
            }
        }
    }
    if(checkNullish(cha.customscript)){
        cha.customscript = []
    }
    if(arg.updateInteraction){
        cha.lastInteraction = Date.now()
    }
    if(typeof(indexOrCharacter) === 'number'){
        setCharacterByIndex(indexOrCharacter, cha)
    }
    for(let i = 0; i < cha.chats.length; i++){
        const chat = cha.chats[i]
        chat.fmIndex ??= cha.firstMsgIndex ?? -1
        if(!chat.id){
            chat.id = uuidv4()
        }
        if(!chat.localLore){
            chat.localLore = []
        }
    }
    return cha
}

export function updateLorebooks(book:loreBook[]){
    return book.map(migrateLoreEntryToV2)
}

export function createBlankChar():character{
    return {
        name: '',
        firstMessage: '',
        desc: '',
        notes: '',
        chats: [{
            id: uuidv4(),
            message: [],
            note: '',
            name: 'Chat 1',
            localLore: []
        }],
        chatFolders: [],
        chatPage: 0,
        emotionImages: [],
        bias: [],
        viewScreen: 'none',
        globalLore: [],
        chaId: uuidv4(),
        type: 'character',
        sdData: defaultSdDataFunc(),
        utilityBot: false,
        customscript: [],
        exampleMessage: '',
        creatorNotes:'',
        systemPrompt:'',
        postHistoryInstructions:'',
        alternateGreetings:[],
        tags:[],
        creator:"",
        characterVersion: '',
        personality:"",
        scenario:"",
        firstMsgIndex: -1,
        replaceGlobalNote: "",
        triggerscript: [{
            comment: "",
            type: "manual",
            conditions: [],
            effect: [{
                type: "v2Header",
                code: "",
                indent: 0
            }]
        }, {
            comment: "New Event",
            type: 'manual',
            conditions: [],
            effect: []
        }],
        additionalText: ''
    }
}


export async function makeGroupImage() {
    const busy = beginBusy('groupImage')
    try {
        alertStore.set({
            type: 'wait',
            msg: language.loadingEllipsis
        })
        const db = getDatabase()
        const charID = get(selectedCharID)
        const group = db.characters[charID]
        if(group.type !== 'group'){
            return
        }
    
        const imageUrls = await Promise.all(group.characters.map((v) => {
            return getCharImage(findCharacterbyId(v).image, 'plain')
        }))
    
        
    
        const canvas = document.createElement("canvas");
        canvas.width = 256
        canvas.height = 256
        const ctx = canvas.getContext("2d");
      
        // Load the images
        const images = [];
        let loadedImages = 0;
      
        await Promise.all(
            imageUrls.map(
            (url) =>
                new Promise<void>((resolve) => {
                    const img = new Image();
                    img.crossOrigin="anonymous"
                    img.onload = () => {
                        images.push(img);
                        resolve();
                    };
                    img.onerror = () => resolve();
                    img.src = url;
                })
            )
        );

        // Members whose image failed to load are omitted from the composite; when
        // none loaded, the group keeps its current image.
        if(images.length === 0 && imageUrls.length > 0){
            console.warn('Group image not made: no member image could be loaded')
            canvas.remove()
            alertStore.set({
                type: 'none',
                msg: ''
            })
            return
        }

        // Calculate dimensions and draw the grid
        const numImages = images.length;
        const numCols = Math.ceil(Math.sqrt(images.length));
        const numRows = Math.ceil(images.length / numCols);
        const cellWidth = canvas.width / numCols;
        const cellHeight = canvas.height / numRows;
      
        for (let row = 0; row < numRows; row++) {
          for (let col = 0; col < numCols; col++) {
            const index = row * numCols + col;
            if (index >= numImages) break;
            ctx.drawImage(
              images[index],
              col * cellWidth,
              row * cellHeight,
              cellWidth,
              cellHeight
            );
          }
        }
      
        // Return the image URI
    
        const uri = canvas.toDataURL()
        canvas.remove()
        group.image = await saveImage(dataURLtoBuffer(uri));
        markCharacterForSave(group.chaId)
        logChange(group.chaId, 'avatar')
        alertStore.set({
            type: 'none',
            msg: ''
        })
    } catch (error) {
        alertError(error)
    } finally {
        busy.end()
    }
}

function dataURLtoBuffer(string:string){
    const regex = /^data:.+\/(.+);base64,(.*)$/;

    const matches = string.match(regex);
    const ext = matches[1];
    const data = matches[2];
    return Buffer.from(data, 'base64');
}

/** One trashing by one action: the shared `trashTime` and each trashed slot's chaId, in order position. */
export interface TrashedBatch {
    readonly at: number
    readonly chaIds: readonly string[]
}

/** Lets a caller learn what a trash function trashed, so it can offer an Undo. It adds no write. */
export interface TrashReport {
    onTrashed?(batch: TrashedBatch): void
}

/**
 * Reports a batch as the last statement of a trash function's synchronous stretch, after the order repair, every
 * save mark and the selection change. A throwing callback is recorded and swallowed: the trash is complete by then
 * and must neither skip a write nor reject the caller.
 */
function reportTrashed(report: TrashReport | undefined, batch: TrashedBatch): void {
    try {
        report?.onTrashed?.(batch)
    } catch (error) {
        recordCaughtError('characters.onTrashed', error)
    }
}

/**
 * The chaIds of `trashed` sorted by where the order lists them (top-level ids, and folder members in place), read
 * from the order as it is before the caller edits it. One entry per slot, so twins appear twice. A slot the order
 * does not name keeps its relative position after the ranked ones. This is the sequence in which restores must run
 * to rebuild the original member order: `trashFolderMembers` and a picked folder's members arrive in character-list
 * order, and a picked character in pick order.
 */
function chaIdsInOrderPosition(trashed: readonly (character | groupChat)[], order: readonly (string | folder)[] | undefined): string[] {
    const rank = new Map<string, number>()
    for(const entry of Array.isArray(order) ? order : []){
        if(typeof entry === 'string'){
            if(!rank.has(entry)){
                rank.set(entry, rank.size)
            }
        }
        else if(typeof entry === 'object' && entry !== null && Array.isArray(entry.data)){
            for(const member of entry.data){
                if(typeof member === 'string' && !rank.has(member)){
                    rank.set(member, rank.size)
                }
            }
        }
    }
    return trashed
        .map((c, position) => ({ chaId: c.chaId, position, rank: rank.get(c.chaId) ?? Infinity }))
        .sort((a, b) => (a.rank === b.rank ? a.position - b.position : a.rank - b.rank))
        .map((c) => c.chaId)
}

export async function removeChar(identifier:string|number|character|groupChat,name:string, type:'normal'|'permanent'|'permanentForce' = 'normal', report?: TrashReport){
    const db = getDatabase()
    let askedWhileTrashed = false
    if(type !== 'permanentForce'){
        // Advisory only: what is stopped is decided at the removal below. Work
        // registered for a group's turn belongs to the group, so deleting a
        // member of a busy group shows no warning.
        const listed = db.characters
        const asked = typeof identifier === 'string'
            ? listed[findCharacterIndexbyId(identifier)]
            : typeof identifier === 'number'
            ? listed[identifier]
            : identifier
        askedWhileTrashed = !!asked?.trashTime
        const busy = !!asked?.chaId && hasWorkIn({ chaId: asked.chaId })
        const conf = await alertConfirm(language.removeConfirm + name + (busy ? '\n' + language.removeCharacterWhileWorking : ''))
        if(!conf){
            return
        }
        // A move to the Trash can be undone for its retention period, so one
        // confirmation is enough; only a permanent delete asks a second time.
        if(type === 'permanent'){
            const conf2 = await alertConfirm(language.removeConfirm2 + name)
            if(!conf2){
                return
            }
        }
    }
    let chars = db.characters
    // Resolve identifier to actual index at the time of deletion to avoid
    // race conditions when concurrent deletions shift the array. A character
    // object identifier is resolved by reference, so it still finds the
    // right entry even if another entry shares its chaId, or its index moved
    // while the confirms above were awaited.
    const index = typeof identifier === 'string'
        ? findCharacterIndexbyId(identifier)
        : typeof identifier === 'number'
        ? identifier
        : chars.indexOf(identifier)
    if (index === -1 || index >= chars.length) {
        return
    }
    // A permanent delete asked for a trashed character is dropped if the user
    // restored it while the confirms were open.
    if (type === 'permanent' && askedWhileTrashed && !chars[index].trashTime) {
        return
    }
    // Every unit of work owned by the character actually removed is stopped in
    // this same synchronous stretch, whether or not the confirmation warned.
    // A trashed character stays where it is, so a write that still lands goes
    // into it; a removed one drops the write silently.
    const removedChaId = chars[index].chaId
    if (removedChaId) {
        stopWorkIn({ chaId: removedChaId })
    }
    let removed: (character | groupChat)[] = []
    // Reported only for a character that was not in the trash before: undoing a re-trash would bring back one
    // that was already there. A chaId that is not a non-empty text cannot be matched again, so it gets no report.
    let reported: TrashedBatch | undefined
    if(type === 'normal'){
        const trashedAt = Date.now()
        if(!chars[index].trashTime && typeof removedChaId === 'string' && removedChaId !== ''){
            reported = { at: trashedAt, chaIds: [removedChaId] }
        }
        chars[index].trashTime = trashedAt
        // Before `checkCharOrder` strips the id: the place it leaves is what a restore needs.
        recordTrashOrigins(db, [chars[index]], trashedAt)
    }
    else{
        removed = chars.splice(index, 1)
    }
    checkCharOrder()
    DBState.db.characters = chars
    requiresFullEncoderReload.state = true
    // The reload flag alone schedules nothing. A save is otherwise requested only
    // through `characterOrder` (edited by `checkCharOrder` when the character was
    // listed) or the selected-character effects, so removing a character that is
    // not listed (an already-trashed one) with nothing selected needs this mark.
    markCharacterForSave(removedChaId)
    queueInlayCleanupForCharacters(removed)
    if(type !== 'normal'){
        // Invariant: every permanent-removal path calls the inlay cleanup, `reconcileChatDraftsNow` and `reconcileCharMeta`.
        // A trashed character keeps its unsent edits and its meta entry until it is deleted for good.
        reconcileChatDraftsNow()
        reconcileCharMeta(DBState.db)
    }
    selectedCharID.set(-1)
    if(reported){
        logChanges(reported.chaIds, 'trash')
        reportTrashed(report, reported)
    }
}

/**
 * Permanently removes the given trashed characters after one confirmation.
 * `refs` are the character objects of the rows the trash list showed when the
 * button was clicked; `matching` says that list was narrowed by a search, which
 * the confirmation then states. A character is removed only if, once the
 * confirmation is answered, it is still in the list and still carries the
 * `trashTime` it had at the click, so one the user restored (even if it was
 * trashed again) while the dialog was open stays. The count in the dialog is
 * therefore an upper bound.
 *
 * Removal is by reference in one synchronous stretch: work owned by each
 * removed character is stopped before the list changes, the reload flag is set
 * (without it the removed blocks stay in the store), and each removed id is
 * marked for saving. A removed character takes only its own list entry; assets,
 * cold-storage units and numbered backups are not touched. The open chat stays
 * open unless its character was removed.
 */
export async function removeTrashedCharacters(refs: (character | groupChat)[], options: { matching: boolean }){
    const asked = new Map<character | groupChat, number | undefined>()
    for(const ref of refs){
        asked.set(ref, ref.trashTime)
    }
    if(asked.size === 0){
        return
    }
    let busy = false
    for(const ref of asked.keys()){
        if(ref.chaId && hasWorkIn({ chaId: ref.chaId })){
            busy = true
            break
        }
    }
    const headline = options.matching
        ? language.emptyTrashConfirmMatching(asked.size)
        : language.emptyTrashConfirmAll(asked.size)
    const conf = await alertConfirm(
        headline + '\n' + language.emptyTrashCannotUndo + (busy ? '\n' + language.removeCharacterWhileWorking : '')
    )
    if(!conf){
        return
    }

    const present = new Set(DBState.db.characters)
    const doomed = new Set<character | groupChat>()
    for(const [ref, askedTrashTime] of asked){
        if(present.has(ref) && !!askedTrashTime && ref.trashTime === askedTrashTime){
            doomed.add(ref)
        }
    }
    if(doomed.size === 0){
        return
    }

    const selectedBefore = get(selectedCharID)
    const selectedRef = selectedBefore >= 0 ? DBState.db.characters[selectedBefore] : undefined
    for(const ref of doomed){
        if(ref.chaId){
            stopWorkIn({ chaId: ref.chaId })
        }
    }
    const chars = DBState.db.characters.filter((c) => !doomed.has(c))
    DBState.db.characters = chars
    checkCharOrder()
    requiresFullEncoderReload.state = true
    for(const ref of doomed){
        markCharacterForSave(ref.chaId)
    }
    queueInlayCleanupForCharacters([...doomed])
    // Same invariant as `removeChar`: the inlay cleanup, `reconcileChatDraftsNow` and `reconcileCharMeta` go together.
    reconcileChatDraftsNow()
    reconcileCharMeta(DBState.db)
    if(selectedRef){
        selectedCharID.set(doomed.has(selectedRef) ? -1 : DBState.db.characters.indexOf(selectedRef))
    }
}

/** Every untrashed character carrying one of the member ids, a same-id twin included. */
export function untrashedMembersOf(memberIds: readonly string[]): (character | groupChat)[] {
    const wanted = new Set(memberIds)
    return DBState.db.characters.filter((c) => !!c.chaId && wanted.has(c.chaId) && !c.trashTime)
}

/**
 * The ids of the characters the rail can show: every character in the list except the
 * hidden system characters. An id outside this set is hidden or has no character.
 */
export function visibleCharacterIds(): Set<string> {
    const ids = new Set<string>()
    for(const c of DBState.db.characters){
        if(typeof c.chaId === 'string' && !isHiddenSystemCharacter(c)){
            ids.add(c.chaId)
        }
    }
    return ids
}

/**
 * Moves the visible characters of a folder to the trash after one confirmation. `entry` is
 * the folder object the rail read from `DBState.db.characterOrder` when the choice was made
 * (the order's own object, not a copy: the folder is found again by identity). Its visible
 * member ids resolve to every untrashed character carrying one of those ids (a twin listed
 * elsewhere with the same id included, since an untrashed twin would keep the folder alive);
 * hidden system characters are never counted or trashed, and already-trashed ones are left
 * out of the count and the action. After the confirmation visibility is read again from the
 * live list, and a character is trashed only if it is still in the list, still visible and
 * currently untrashed, so one trashed elsewhere or removed meanwhile keeps its own state.
 * One trashed and then restored meanwhile is untrashed again and is trashed with the rest.
 * No character is deleted: the trash is the recoverable path, and a restored character
 * returns outside any folder.
 *
 * The change is one synchronous stretch: work owned by each character is stopped, each gets
 * `trashTime`, the folder, if it is still the same entry of the order, is replaced in place by
 * its member ids that were not just trashed (hidden characters, an id a held save still
 * needs, an id added during the dialog), and `checkCharOrder` then drops the
 * trashed ids that remain elsewhere, and any folder that empties; each id is marked for saving
 * (a non-selected character's in-place field write reaches the save only through that mark). A
 * folder that was replaced or removed during the dialog is not edited. The replacement does
 * not depend on `checkCharOrder`, which skips its cleanup while saving is held. Returns the
 * number trashed. No trash origin is recorded (the folder is gone), so every member restores at the
 * top-level end in the order of `report`'s batch, which lists the members in the folder's own member order.
 */
export async function trashFolderMembers(entry: folder, folderName: string, report?: TrashReport): Promise<number> {
    const visibleBefore = visibleCharacterIds()
    const asked = untrashedMembersOf(entry.data.filter((id) => visibleBefore.has(id)))
    if(asked.length === 0){
        return 0
    }
    const busy = asked.some((c) => hasWorkIn({ chaId: c.chaId }))
    const conf = await alertConfirm(
        language.deleteFolderTrashConfirm(folderName, asked.length) + (busy ? '\n' + language.removeCharacterWhileWorking : '')
    )
    if(!conf){
        return 0
    }

    const present = new Set(DBState.db.characters)
    const visibleNow = visibleCharacterIds()
    const doomed = asked.filter((c) => present.has(c) && !c.trashTime && visibleNow.has(c.chaId))
    if(doomed.length === 0){
        return 0
    }
    const selectedBefore = get(selectedCharID)
    const selectedRef = selectedBefore >= 0 ? DBState.db.characters[selectedBefore] : undefined
    const now = Date.now()
    for(const c of doomed){
        stopWorkIn({ chaId: c.chaId })
        c.trashTime = now
    }
    const order = DBState.db.characterOrder
    // Before the splice below: the folder still lists its members in their own order.
    const batch: TrashedBatch = { at: now, chaIds: chaIdsInOrderPosition(doomed, order) }
    const at = order.findIndex((item) => item === entry)
    if(at !== -1){
        const trashedIds = new Set(doomed.map((c) => c.chaId))
        order.splice(at, 1, ...entry.data.filter((id) => !trashedIds.has(id)))
    }
    checkCharOrder()
    for(const c of doomed){
        markCharacterForSave(c.chaId)
    }
    if(selectedRef && doomed.includes(selectedRef)){
        selectedCharID.set(-1)
    }
    logChanges(batch.chaIds, 'trash')
    reportTrashed(report, batch)
    return doomed.length
}

/**
 * Moves the picked characters, and the visible untrashed members of the picked folders, to
 * the trash after one confirmation that names the character count. `characters` are the
 * character objects and `folders` the folder objects of `DBState.db.characterOrder` the
 * caller resolved when the action was chosen; nothing is looked up again by position or id.
 * A character reached twice (picked, and a member of a picked folder) counts and is trashed
 * once. Hidden system characters and already-trashed ones are never counted or trashed.
 *
 * After the confirmation every character is checked again by identity: it is trashed only if
 * it is still in the list, still visible and currently untrashed, so one trashed elsewhere or
 * removed meanwhile keeps its own state. A picked folder that is still the same entry of the
 * order is replaced in place by its member ids that were not just trashed, without relying on
 * `checkCharOrder`, which skips its cleanup while saving is held; a folder replaced or
 * removed during the dialog is not edited. Like `trashFolderMembers` this is a move to the
 * trash, not a removal: the encoder reload flag is untouched and each trashed character is
 * marked for saving. Returns the number trashed; 0 when nothing was asked or the user declined.
 * `report` is told the batch (nothing is reported for a count of 0).
 */
export async function trashCharacters(picked: { characters: readonly (character | groupChat)[], folders: readonly folder[] }, report?: TrashReport): Promise<number> {
    const visibleBefore = visibleCharacterIds()
    const listed = new Set(DBState.db.characters)
    const asked = new Set<character | groupChat>()
    for(const c of picked.characters){
        if(listed.has(c) && !c.trashTime && visibleBefore.has(c.chaId)){
            asked.add(c)
        }
    }
    for(const entry of picked.folders){
        for(const c of untrashedMembersOf(entry.data.filter((id) => visibleBefore.has(id)))){
            asked.add(c)
        }
    }
    if(asked.size === 0){
        return 0
    }
    const busy = [...asked].some((c) => hasWorkIn({ chaId: c.chaId }))
    const conf = await alertConfirm(
        language.othersUi.editTrashConfirm(asked.size) + (busy ? '\n' + language.removeCharacterWhileWorking : '')
    )
    if(!conf){
        return 0
    }

    const present = new Set(DBState.db.characters)
    const visibleNow = visibleCharacterIds()
    const doomed = [...asked].filter((c) => present.has(c) && !c.trashTime && visibleNow.has(c.chaId))
    if(doomed.length === 0){
        return 0
    }
    return trashSlotsNow(doomed, picked.folders, report)
}

/**
 * The writes of a trash, in one synchronous stretch: stop the work in each slot, stamp `trashTime`, record the origins,
 * dissolve the picked folders in the order, repair the order, mark every slot for saving and deselect a trashed
 * selection. `doomed` is already checked (listed, visible, untrashed). Returns the number trashed.
 */
function trashSlotsNow(doomed: (character | groupChat)[], folders: readonly folder[], report?: TrashReport): number {
    const selectedBefore = get(selectedCharID)
    const selectedRef = selectedBefore >= 0 ? DBState.db.characters[selectedBefore] : undefined
    const now = Date.now()
    for(const c of doomed){
        stopWorkIn({ chaId: c.chaId })
        c.trashTime = now
    }
    // Before the folder splices: a picked folder is dissolved below, so nothing is recorded against it.
    recordTrashOrigins(DBState.db, doomed, now, folders)
    const batch: TrashedBatch = { at: now, chaIds: chaIdsInOrderPosition(doomed, DBState.db.characterOrder) }
    const trashedIds = new Set(doomed.map((c) => c.chaId))
    const order = DBState.db.characterOrder
    if(order){
        for(const entry of folders){
            const at = order.findIndex((item) => item === entry)
            if(at !== -1){
                order.splice(at, 1, ...entry.data.filter((id) => !trashedIds.has(id)))
            }
        }
    }
    checkCharOrder()
    for(const c of doomed){
        markCharacterForSave(c.chaId)
    }
    if(selectedRef && doomed.includes(selectedRef)){
        selectedCharID.set(-1)
    }
    logChanges(batch.chaIds, 'trash')
    reportTrashed(report, batch)
    return doomed.length
}

/**
 * Moves characters an import created to the trash with no confirmation: the import's Undo already asked. The caller
 * resolved each slot by reference from the live list; one that is no longer listed or is already trashed is left alone.
 * Nothing but the character records is written (no asset, inlay or store call). Returns the number trashed.
 */
export function trashImportedCharacters(slots: readonly (character | groupChat)[]): number {
    const present = new Set(DBState.db.characters)
    const doomed = [...new Set(slots)].filter((c) => present.has(c) && !c.trashTime)
    if(doomed.length === 0){
        return 0
    }
    return trashSlotsNow(doomed, [])
}

/** How `trashCharacterBySlot` ended: trashed, refused before any write, or stopped because `commit` returned false. */
export type TrashBySlotResult = 'trashed' | 'not-trashable' | 'not-committed'

/**
 * Moves one character to the trash with no confirmation: the card tap is the confirmation. `slot` is found again in the live
 * list by reference and must be a character that is untrashed, visible and the only holder of its `chaId`. After those pure
 * checks `commit` is called, and the first write happens only when it returns true; a false `commit` writes nothing.
 */
export function trashCharacterBySlot(slot: character | groupChat, commit: () => boolean, report?: TrashReport): TrashBySlotResult {
    const characters = DBState.db.characters
    if(!characters.includes(slot) || slot.type === 'group' || slot.trashTime || !visibleCharacterIds().has(slot.chaId)){
        return 'not-trashable'
    }
    if(characters.filter((candidate) => candidate.chaId === slot.chaId).length !== 1){
        return 'not-trashable'
    }
    if(!commit()){
        return 'not-committed'
    }
    trashSlotsNow([slot], [], report)
    return 'trashed'
}

/** A caller's own confirmation for `removeChatConfirmed`: it gets the chat and the advisory working flag. */
export type ChatRemovalConfirm = (request: { chat: Chat, busy: boolean }) => Promise<boolean>

/** What a list's delete may change besides the removal; see `removeChatConfirmed`. */
export type ChatRemovalOptions = { keepCurrent?: boolean }

/**
 * A chat list's delete button. Asks for confirmation -- with a warning line
 * when something is writing into the chat -- and then deletes the chat the
 * user confirmed: it is found again in `owner.chats` by reference after the
 * confirmation, so a list that shifted meanwhile never costs a neighbour its
 * place. A chat that is gone, or has become the owner's only chat, is left
 * alone and nothing is stopped. Otherwise the work owned by that chat is
 * stopped in the same synchronous stretch as the removal, whether or not the
 * warning was shown. Returns whether the chat was removed.
 *
 * `confirm` replaces the default `alertConfirm` for a caller that shows its own
 * confirmation. It gets the chat and the same advisory working flag, and everything
 * after its answer is unchanged: the chat is still found again by reference, so
 * the confirmation may stay open while the list changes.
 *
 * `options.keepCurrent` is for a list that must not disturb the chat on screen. Without it the removal opens the first
 * chat that is not marked as unfinished, which is the old lists' behaviour where none is. With it the removal never
 * calls `changeChatTo` for a chat that stays open: deleting another chat only moves `chatPage` to the open chat's new
 * index (no reload), and deleting the open chat (or a `chatPage` that points past the end) opens the most recent
 * remaining chat that is not marked. Where every remaining chat is marked, none is opened and no character is
 * selected. Where `owner` is no longer the selected character the page is moved on `owner` alone and nothing is opened.
 * A delete never asks. All of it happens in the same synchronous stretch as the splice.
 */
export async function removeChatConfirmed(owner: character | groupChat, chat: Chat, confirm?: ChatRemovalConfirm, options?: ChatRemovalOptions): Promise<boolean> {
    if(owner.chats.length === 1){
        alertError(language.errors.onlyOneChat)
        return false
    }
    // Advisory only: what is stopped is decided at the removal below.
    const busy = !!owner.chaId && !!chat.id && hasWorkIn({ chaId: owner.chaId, chatId: chat.id })
    const conf = confirm
        ? await confirm({ chat, busy })
        : await alertConfirm(language.removeConfirm + chat.name + (busy ? '\n' + language.removeChatWhileWorking : ''))
    if(!conf || owner.chats.length <= 1 || owner.chats.indexOf(chat) === -1){
        return false
    }
    if(options?.keepCurrent){
        return removeKeepingCurrent(owner, chat)
    }
    return removeOpeningFirst(owner, chat)
}

/** Whether a delete must not land on `candidate`: it did not finish opening and is not on screen. */
function markedChat(owner: character | groupChat, candidate: Chat): boolean {
    return !!owner.chaId && !!candidate.id && openingUnfinished(owner.chaId, candidate.id)
}

function isSelectedOwner(owner: character | groupChat): boolean {
    return owner === DBState.db.characters?.[get(selectedCharID)]
}

/** The removal itself, with everything that follows from it. The caller moves the page and the selection. */
function spliceChat(owner: character | groupChat, chat: Chat, index: number): void {
    if(owner.chaId && chat.id){
        stopWorkIn({ chaId: owner.chaId, chatId: chat.id })
    }
    const chats = owner.chats
    chats.splice(index, 1)
    owner.chats = chats
    // The removal reaches the save only through this mark when the owner is not the selected character.
    markCharacterForSave(owner.chaId)
    queueInlayCleanupForChat(chat)
    if(owner.chaId && chat.id){
        forgetChatDrafts(owner.chaId, chat.id)
    }
}

/**
 * The removal of `removeChatConfirmed` without `keepCurrent`: the first remaining chat that is not marked is shown.
 * The landing is chosen from the list before anything moves, and nothing flushes between the removal and the switch.
 */
function removeOpeningFirst(owner: character | groupChat, chat: Chat): boolean {
    const index = owner.chats.indexOf(chat)
    if(index === -1){
        return false
    }
    const remaining = owner.chats.filter((candidate) => candidate !== chat)
    const landing = remaining.find((candidate) => !markedChat(owner, candidate))
    // Moved by identity when the owner is not on screen: a switch would act on the selected character.
    if(!isSelectedOwner(owner)){
        const open: Chat | undefined = owner.chats[owner.chatPage]
        const next = open && open !== chat ? open : landing ?? remaining[0]
        spliceChat(owner, chat, index)
        keepChatPageOf(owner, next)
        return true
    }
    if(!markedChat(owner, owner.chats[0]) && !markedChat(owner, remaining[0])){
        changeChatTo(0)
        const at = owner.chats.indexOf(chat)
        if(at === -1){
            return false
        }
        spliceChat(owner, chat, at)
        return true
    }
    spliceChat(owner, chat, index)
    if(landing){
        // Chosen as unmarked before the removal, which has moved the page since: it must not ask now.
        changeChatTo(owner.chats.indexOf(landing), { unfinished: 'open' })
    } else {
        keepChatPageOf(owner, remaining[0])
        selectNothing()
    }
    return true
}

/**
 * The removal of `removeChatConfirmed` with `keepCurrent`. The chat to show afterwards is chosen from the list as it is
 * now, the work in the chat is stopped, the splice and the page move follow with nothing awaited between them, and the
 * owner is marked. The chat on screen is never reloaded: `chatPage` is pointed at it by identity, and only a removed
 * open chat (or a page past the end) opens another chat, through the one open seam and only on the selected owner.
 */
function removeKeepingCurrent(owner: character | groupChat, chat: Chat): boolean {
    const index = owner.chats.indexOf(chat)
    if(index === -1){
        return false
    }
    const open: Chat | undefined = owner.chats[owner.chatPage]
    const openGone = open === undefined || open === chat
    let landing: Chat | undefined = open
    let allMarked = false
    if(openGone){
        const mostRecent = (candidates: Chat[]): Chat | undefined => {
            let found: Chat | undefined
            let best = -Infinity
            for(const candidate of candidates){
                const recency = chatRecency(candidate)
                if(found === undefined || recency > best){
                    found = candidate
                    best = recency
                }
            }
            return found
        }
        const remaining = owner.chats.filter((candidate) => candidate !== chat)
        landing = mostRecent(remaining.filter((candidate) => !markedChat(owner, candidate)))
        if(landing === undefined){
            allMarked = true
            landing = mostRecent(remaining)
        }
    }
    if(landing === undefined){
        return false
    }
    spliceChat(owner, chat, index)
    if(!openGone){
        keepChatPageOf(owner, landing)
    }else if(allMarked){
        const selected = isSelectedOwner(owner)
        keepChatPageOf(owner, landing)
        if(selected){
            selectNothing()
        }
    }else if(openChatOf(owner, landing) === 'not-selected'){
        keepChatPageOf(owner, landing)
    }
    return true
}

/**
 * Extracted from GridCatalog.svelte's trash-restore button for testability
 * (Report 17 Stage 1 §3.3): restoring a non-selected character is an in-place
 * field write (`trashTime = undefined`), invisible to both the
 * selected-character tracker and the identity tracker (element/whole-array
 * replacement only), so it does not persist without the explicit mark below.
 *
 * The character goes back to the folder and position `trashOrigins` recorded for this trashing, as far as
 * they still exist (`placeRestored`); otherwise `checkCharOrder` pushes it at the top-level end. The order
 * is edited before `checkCharOrder` and the record is released after it.
 */
export function restoreCharacterFromTrash(identifier: string | character | groupChat): void {
    const chars = DBState.db.characters
    // A character object identifier is resolved by reference, so it still
    // finds the right entry even if another entry shares its chaId.
    const restoreIdx = typeof identifier === 'string'
        ? findCharacterIndexbyId(identifier)
        : chars.indexOf(identifier)
    if (restoreIdx === -1) {
        return
    }
    const restored = chars[restoreIdx]
    // The record is read for exactly this trashing: a slot that is not trashed matches none.
    const trashedAt = restored.trashTime
    const origin = typeof trashedAt === 'number' ? findOrigin(DBState.db.trashOrigins, restored.chaId, trashedAt) : undefined
    restored.trashTime = undefined
    // Placed before `checkCharOrder`, which would push the unordered id at the top-level end.
    if(origin && Array.isArray(DBState.db.characterOrder)){
        placeRestored(DBState.db.characterOrder, restored.chaId, origin)
    }
    checkCharOrder()
    if(typeof trashedAt === 'number'){
        releaseTrashOrigin(DBState.db, restored.chaId, trashedAt)
    }
    markCharacterForSave(restored.chaId)
    if(typeof trashedAt === 'number'){
        logChange(restored.chaId, 'restore')
    }
}

export async function addCharacter(arg:{
    reseter?:()=>any,
} = {}){
    const reseter = arg.reseter ?? (() => {})
    const { choice: r, files } = await alertAddCharacter()
    if(r === 'importFromRealm'){
        selectedCharID.set(-1)
        OpenRealmStore.set(true)
        return
    }
    reseter();
    let added: character | groupChat | undefined
    const report: ImportReport = {}
    switch(r){
        case 'createfromScratch':
            added = DBState.db.characters[createNewCharacter()]
            break
        case 'createGroup':
            added = DBState.db.characters[createNewGroup()]
            break
        case 'importCharacter':
            added = (await importCharacter(report, files)).at(-1)
            break
        default:
            return
    }
    //Only a slot this call added is selected, found again by identity because the list can change during an import; nothing added leaves the selection as it was.
    //An import that was sent to the background never moves the user when it ends.
    if(!added || report.backgrounded){
        return
    }
    const index = DBState.db.characters.indexOf(added)
    if(index === -1){
        return
    }
    await changeChar(index)
}

/**
 * The `chaId`s in `group.characters`, each once, that have a placeholder among
 * their holders. A `chaId` no character holds is not one of them.
 */
export function archivedMemberIds(group: groupChat): string[] {
    const found: string[] = []
    for(const chaId of new Set(group.characters)){
        if(findChaIdHolders(chaId).some((i) => DBState.db.characters[i].coldstorage)){
            found.push(chaId)
        }
    }
    return found
}

/**
 * Restores the archived members of `group` into their slots, one at a time,
 * and returns the names of those that could not be loaded, which stay exactly
 * as they were. A restored member is format-updated but its `lastInteraction`
 * is not changed: the user opened the group, not the member. A member whose
 * `chaId` is held by several characters, one of them archived, counts as not
 * loaded.
 */
export async function restoreGroupMembers(group: groupChat): Promise<string[]> {
    const failed: string[] = []
    for(const chaId of archivedMemberIds(group)){
        // Looked up again for each member: the list may change while an
        // earlier member was being restored.
        const holders = findChaIdHolders(chaId)
        const archivedIndex = holders.find((i) => DBState.db.characters[i].coldstorage)
        if(archivedIndex === undefined){
            continue
        }
        const stub = DBState.db.characters[archivedIndex]
        const name = stub.name || language.errors.coldStorageUnknownCharacterName
        if(holders.length > 1){
            failed.push(name)
            continue
        }
        const outcome = await restoreColdCharacter(stub, { byChaId: true, quiet: true })
        if(outcome.status === 'refused'){
            failed.push(name)
        }
        else if(outcome.status === 'restored'){
            const restoredIndex = DBState.db.characters.indexOf(outcome.character)
            if(restoredIndex !== -1){
                characterFormatUpdate(restoredIndex)
            }
        }
    }
    return failed
}

/** One notice naming every member `restoreGroupMembers` could not load; nothing for none. */
export function alertGroupMembersNotLoaded(names: string[]){
    if(names.length > 0){
        alertError(language.errors.coldStorageGroupMembersNotLoaded(names.join(', ')))
    }
}

/**
 * Counts the `changeChar` calls plus each `supersedeChangeChar()`. Only a call still holding the latest number may
 * select a character, so a slow restore of an archived character cannot
 * override a later choice or a selection move that ended its switch.
 */
let latestChangeChar = 0

/**
 * Supersedes any `changeChar` still waiting on a restore: when it lands it
 * ends as `superseded` and selects nothing. The restored character stays in
 * memory and its last interaction is unchanged. A question a `changeChar`
 * asked goes too; one asked for a chat switch stays, because a row tap calls
 * this right after asking it.
 */
export function supersedeChangeChar(): void {
    latestChangeChar++
    withdrawChatQuestion('character')
}

/** The count a caller can record to tell whether a `changeChar` call or `supersedeChangeChar()` ran since. */
export function changeCharGeneration(): number {
    return latestChangeChar
}

/**
 * What a `changeChar` call ended as. Only `selected` moved the selection.
 * A reply being written never refuses a switch. `superseded`: a later call
 * started. `gone`: the character was no longer in the list when it was due to
 * be selected. `failed`: an archived character could not be restored; with
 * `quiet` the caller reports it from `reason`. A question about an unfinished
 * chat that ends without "open normally" is `superseded` too.
 */
export type ChangeCharOutcome = 'selected' | 'superseded' | 'gone' | { failed: ColdRestoreFailure }

/**
 * The chat `changeChar` was told to open `owner` on; null means its current chat. Null too for the selected
 * character, whose chat only `changeChatTo` switches, and for a chat or a character id that is gone or held twice.
 */
function namedChatOf(owner: character | groupChat | undefined, chatId: string | undefined): Chat | null {
    if(!chatId || !owner?.chaId || isSelectedOwner(owner)){
        return null
    }
    let named: Chat | null = null
    readAt({ chaId: owner.chaId, chatId }, (context) => { named = context.chat })
    return named
}

/**
 * Selects the character at `at` on the chat `chatId` names. The page moves before the selection, whose subscribers
 * read the current chat at once, so the chat it was on is never shown.
 */
function selectOnChat(at: number, chatId: string | undefined): void {
    const owner = DBState.db.characters[at]
    const named = namedChatOf(owner, chatId)
    if(named){
        keepChatPageOf(owner, named)
    }
    selectedCharID.set(at)
}

/**
 * Ends a `changeChar` whose chat to open, the one `named` names or else the current one, did not finish opening, or
 * returns null where it did and the call goes on. `'stop'` ends it without asking. Otherwise the user is asked:
 * "open normally" runs `select` on the slot the character holds then, "open as plain text" shows it without
 * selecting. The action runs while the question is stored, so the character stays in memory until it is done.
 */
function askBeforeOpening(
    character: character | groupChat | undefined,
    named: string | undefined,
    unfinished: 'open' | 'stop' | undefined,
    callId: number,
    select: (index: number) => ChangeCharOutcome,
): Promise<ChangeCharOutcome> | null {
    const chaId = character?.chaId
    const chatId = (namedChatOf(character, named) ?? character?.chats?.[character.chatPage])?.id
    if(unfinished === 'open' || !chaId || !chatId || !openingUnfinished(chaId, chatId)){
        return null
    }
    if(unfinished === 'stop'){
        return Promise.resolve('superseded')
    }
    return askUnfinished({ chaId, chatId, askedBy: 'character' }, (answer): ChangeCharOutcome => {
        if(callId !== latestChangeChar || answer === 'cancel'){
            return 'superseded'
        }
        let index = DBState.db.characters.indexOf(character)
        if(index === -1){
            index = DBState.db.characters.findIndex((c) => c?.chaId === chaId && !c.coldstorage)
        }
        if(index === -1){
            return 'gone'
        }
        if(answer === 'plain'){
            openPlainChat(chaId, chatId)
            return 'superseded'
        }
        return select(index)
    })
}

export async function changeChar(index: number, arg:{
    reseter?:()=>any,
    /** Selects without changing the character's last interaction time. */
    keepInteraction?: boolean,
    /** Shows no alert for a refused restore of an archived character; the outcome carries the reason. */
    quiet?: boolean,
    /** The caller has already restored this group's archived members (and told the user of any it could not load), so the group is selected without waiting. */
    membersHandled?: boolean,
    /**
     * The chat to open the character on, and the one the user is asked about, instead of its current chat. Ignored
     * for the character already selected and for a chat or a character id that is gone or held twice.
     */
    chatId?: string,
    /**
     * What to do when the chat to open did not finish opening: `'open'` selects without asking,
     * `'stop'` ends as `superseded` without asking. Without it the user is asked.
     */
    unfinished?: 'open' | 'stop',
} = {}): Promise<ChangeCharOutcome> {
    const reseter = arg.reseter ?? (() => {})
    const updateInteraction = !arg.keepInteraction
    const callId = ++latestChangeChar
    withdrawChatQuestion()
    reseter();
    const clicked = DBState.db.characters?.[index]
    if(clicked?.coldstorage){
        // The restore finds the clicked placeholder again after its read, so
        // the character list may have changed meanwhile; it tells the user
        // when it fails. Selecting is skipped when a later call has started.
        // The last interaction is set only when the character is selected.
        const outcome = arg.quiet
            ? await restoreColdCharacter(clicked, { quiet: true })
            : await restoreColdCharacter(clicked)
        if(outcome.status === 'refused'){
            return { failed: outcome.reason }
        }
        if(outcome.status !== 'restored'){
            return 'gone'
        }
        const restoredIndex = DBState.db.characters.indexOf(outcome.character)
        if(restoredIndex === -1){
            return 'gone'
        }
        // Every caller formats, not only the one that installed: a caller that
        // joined the install must not select a character whose format threw.
        // The format only fills missing fields, so a second run is harmless.
        characterFormatUpdate(restoredIndex);
        let failedMembers: string[] = []
        if(outcome.character.type === 'group'){
            failedMembers = await restoreGroupMembers(outcome.character)
        }
        if(callId !== latestChangeChar){
            return 'superseded'
        }
        const selectedIndex = DBState.db.characters.indexOf(outcome.character)
        if(selectedIndex === -1){
            return 'gone'
        }
        alertGroupMembersNotLoaded(failedMembers)
        const select = (at: number): ChangeCharOutcome => {
            if(updateInteraction){
                DBState.db.characters[at].lastInteraction = Date.now()
            }
            selectOnChat(at, arg.chatId)
            return 'selected'
        }
        return askBeforeOpening(outcome.character, arg.chatId, arg.unfinished, callId, select) ?? select(selectedIndex)
    }
    if(clicked?.type === 'group' && !arg.membersHandled && archivedMemberIds(clicked).length > 0){
        // Members are restored before the group is selected; the group is
        // formatted and its interaction bumped once they are in memory.
        const failedMembers = await restoreGroupMembers(clicked)
        if(callId !== latestChangeChar){
            return 'superseded'
        }
        const groupIndex = DBState.db.characters.indexOf(clicked)
        if(groupIndex === -1){
            return 'gone'
        }
        alertGroupMembersNotLoaded(failedMembers)
        const select = (at: number): ChangeCharOutcome => {
            characterFormatUpdate(at, {
              updateInteraction,
            });
            selectOnChat(at, arg.chatId)
            return 'selected'
        }
        return askBeforeOpening(clicked, arg.chatId, arg.unfinished, callId, select) ?? select(groupIndex)
    }
    const select = (at: number): ChangeCharOutcome => {
        characterFormatUpdate(at, {
          updateInteraction,
        });
        selectOnChat(at, arg.chatId)
        return 'selected'
    }
    // Asked before the format update and the selection, so a question left unanswered changes nothing.
    return askBeforeOpening(clicked, arg.chatId, arg.unfinished, callId, select) ?? select(index)
}

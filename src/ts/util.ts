import { get, writable, type Writable } from "svelte/store"
import type { Chat, Database, Message, RisuPersona } from "./storage/database.svelte"
import { getDatabase } from "./storage/database.svelte"
import { DBState, selectedCharID } from "./stores.svelte"
import {open} from '@tauri-apps/plugin-dialog'
import { readUserFile } from "./storage/tauriUserFile"
import { isAndroidTransport } from "./storage/tauriByteTransport"
import { basename } from "@tauri-apps/api/path"
import { createBlankChar, getCharImage } from "./characters"
import type { CharImageLookups } from "./media/charImageLookups"
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { isIOS, isTauri } from "src/ts/platform"
import { isTauriDesktop } from "src/ts/tauriDesktop"
import type { Attachment } from "svelte/attachments"
import { mount, unmount, type Snippet } from "svelte"
import PopupList from "src/lib/UI/PopupList.svelte"
import { markPickReturned, rememberPickOpener, returnFocusToPickOpener } from "./pickOpener"
import { pageOpener } from "./alertOpener"
import { openKeypairStoreDB } from "./storage/nodeKey"
import { armPickedSource, registerPickedFiles } from "./storage/pickedNativeSource"
import { replaceThoughtsBlocks } from "./parser/thoughts"
const appWindow = isTauriDesktop ? getCurrentWebviewWindow() : null

export interface Messagec extends Message{
    index: number
}

export function messageForm(arg:Message[], loadPages:number){
    function reformatContent(data:string){
        return data?.trim()
    }

    let a:Messagec[] = []
    for(let i=0;i<arg.length;i++){
        const m = arg[i]
        a.unshift({
            role: m.role,
            data: reformatContent(m.data),
            index: i,
            saying: m.saying,
            chatId: m.chatId ?? 'none',
            generationInfo: m.generationInfo,
        })
    }
    return a.slice(0, loadPages)
}

export function sleep(ms: number) {
    return new Promise( resolve => setTimeout(resolve, ms) );
}

// A genuinely never-resolving promise, for parking a loop/task until a
// reload (which discards all JS state, including this pending await)
// resolves it externally. `sleep(hugeNumber)` looks like it means the same
// thing but doesn't: `setTimeout`'s delay is milliseconds, so even a number
// like 100000000 is only ~27.8 hours, not "forever" — a long-lived session
// crossing that threshold would silently resume whatever it was blocked on.
export function sleepForever(): Promise<never> {
    return new Promise(() => {});
}

export function checkNullish(data:any){
    return data === undefined || data === null
}

const domSelect = true
export async function selectSingleFile(ext:string[]){
    if(domSelect){
        const v = await selectFileByDom(ext, 'single')
        const file = v?.[0]
        if(!file){
            return null
        }
        return {name: file.name,data:await readFileAsUint8Array(file)}
    }

    const selected = await open({
        filters: [{
            name: ext.join(', '),
            extensions: ext
        }]
    });
    if (Array.isArray(selected)) {
        return null
    } else if (selected === null) {
        return null
    } else {
        return {name: await basename(selected),data:await readUserFile(selected)}
    }
}

/**
 * What a picker may ask for. `nativeSource` arms the host's capture of the chooser's links on Android, so a save of a
 * picked file may copy it natively; only a picker whose files go to `saveAssetFromBlob` opts in.
 */
export interface PickOptions {
    nativeSource?: boolean
    /** Hears the picked files the extension filter removed, so the caller can name them; not called when none were. */
    onFiltered?: (removed: File[]) => void
}

/**
 * Lets the user pick one file and hands back the `File` itself, not its bytes, for an import that reads a big file in
 * pieces. Null when nothing was picked. `selectSingleFile` stays for callers that want the whole file as an array.
 */
export async function selectSingleFileObject(ext:string[], opts:PickOptions = {}):Promise<File|null>{
    const picked = await selectFileByDom(ext, 'single', opts)
    return picked?.[0] ?? null
}

/**
 * Lets the user pick several files and hands back the `File` objects, unread, for a save that reads each file in
 * pieces. Null when nothing was picked. Every platform, the desktop app included, uses the web view's chooser (as
 * `importCharacter` does), so a picked file is never read whole here. `selectMultipleFile` stays for callers that
 * want the bytes.
 */
export async function selectMultipleFileObjects(ext:string[], opts:PickOptions = {}):Promise<File[]|null>{
    const picked = await selectFileByDom(ext, 'multiple', opts)
    return picked && picked.length > 0 ? picked : null
}

/**
 * Lets the user pick several files. Null when nothing was picked. The web build and Android use the
 * web view's chooser: Android's dialog plugin answers content URIs whose names come from `basename`,
 * a synchronous plugin command that waits for the UI thread there.
 */
export async function selectMultipleFile(ext:string[]){
    if(!isTauri || isAndroidTransport()){
        const v = await selectFileByDom(ext, 'multiple')
        if(!v || v.length === 0){
            return null
        }
        let arr:{name:string, data:Uint8Array}[] = []
        for(const file of v){
            arr.push({name: file.name,data:await readFileAsUint8Array(file)})
        }
        return arr
    }

    const selected = await open({
        filters: [{
            name: ext.join(', '),
            extensions: ext,
        }],
        multiple: true
    });
    if (Array.isArray(selected)) {
        let arr:{name:string, data:Uint8Array}[] = []
        for(const file of selected){
            arr.push({name: await basename(file),data:await readUserFile(file)})
        }
        return arr
    } else if (selected === null) {
        return null
    } else {
        return [{name: await basename(selected),data:await readUserFile(selected)}]
    }
}

export const replacePlaceholders = (msg:string, name:string) => {
    let db = getDatabase()
    let selectedChar = get(selectedCharID)
    let currentChar = db.characters[selectedChar]
    return msg  .replace(/({{char}})|({{Char}})|(<Char>)|(<char>)/gi, currentChar.name)
                .replace(/({{user}})|({{User}})|(<User>)|(<user>)/gi, getUserName())
                .replace(/(\{\{((set)|(get))var::.+?\}\})/gu,'')
}

// `chat` is optional. Omitted entirely, this reads the selected chat.
// Passed as `null`, it means "a target chat was wanted but none resolved"
// -- never falls back to the selection, so a gone or ambiguous target reads
// as no persona bound (the global persona) rather than leaking the
// selection's own binding.
//
// Returns the persona's saved entry in `db.personas`. For the currently
// selected persona that entry lags the editing buffer (`db.username`, ...);
// a caller that wants the persona as it reads now goes through
// `livePersona`. Callers that need only the entry's `id` or `embeddedModule`
// may use the entry as it is.
export function checkPersonaBinded(chat?: Chat | null){
    try {
        let db = DBState.db
        let c: Chat
        if(chat !== undefined){
            if(!chat){
                return null
            }
            c = chat
        } else {
            const selectedChar = get(selectedCharID)
            const character = db.characters[selectedChar]
            c = character.chats[character.chatPage]
        }
        if(!c.bindedPersona){
            return null
        }
        const persona = db.personas.find(v => v.id === c.bindedPersona)
        return persona
    } catch (error) {
        return null
    }
}

/**
 * The persona `entry` as it reads now. The selected persona is edited in a
 * buffer (`db.username`, `db.userIcon`, `db.personaPrompt`, `db.userNote`) that
 * is copied into its entry in `db.personas` only when Persona settings saves it
 * (`saveUserPersona`) or sets a new avatar, so the entry can lag the buffer.
 * For the entry at `db.selectedPersona` (by identity or id) the name, icon,
 * prompt and note are the buffer's, each falling back to the entry's when the
 * buffer field is undefined. Every other field (`id`, `embeddedModule`,
 * `largePortrait`) is the entry's. Any other persona, and any persona while
 * `db.selectedPersona` is out of range, is returned as it is.
 */
export function livePersona(entry: RisuPersona | null | undefined): RisuPersona | null {
    if(!entry){
        return null
    }
    const db = getDatabase()
    const selected = db.personas?.[db.selectedPersona]
    if(!selected){
        return entry
    }
    if(selected !== entry && (selected.id === undefined || selected.id !== entry.id)){
        return entry
    }
    return {
        ...entry,
        name: db.username ?? entry.name,
        icon: db.userIcon ?? entry.icon,
        personaPrompt: db.personaPrompt ?? entry.personaPrompt,
        note: db.userNote ?? entry.note,
    }
}

export function getUserName(chat?: Chat | null){
    const bindedPersona = livePersona(checkPersonaBinded(chat))
    if(bindedPersona){
        return bindedPersona.name
    }
    const db = getDatabase()
    return db.username ?? 'User'
}

export function getUserIcon(chat?: Chat | null){
    const bindedPersona = livePersona(checkPersonaBinded(chat))
    if(bindedPersona){
        return bindedPersona.icon
    }
    const db = getDatabase()
    return db.userIcon ?? ''
}

export function getPersonaPrompt(chat?: Chat | null){
    const bindedPersona = livePersona(checkPersonaBinded(chat))
    if(bindedPersona){
        return bindedPersona.personaPrompt
    }
    const db = getDatabase()
    return db.personaPrompt ?? ''
}

export function getUserIconProtrait(){
    try {
        const bindedPersona = checkPersonaBinded()
        if(bindedPersona){
            return bindedPersona.largePortrait
        }
        const db = getDatabase()
        return db.personas[db.selectedPersona].largePortrait       
    } catch (error) {
        return false
    }
}

export function selectFileByDom(allowedExtensions:string[], multiple:'multiple'|'single' = 'single', opts:PickOptions = {}) {
    return new Promise<null|File[]>((resolve) => {
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.multiple = multiple === 'multiple';
        const acceptAll = (getDatabase().allowAllExtentionFiles || isIOS() || allowedExtensions[0] === '*')
        // The extension list is compared in lower case without a leading dot, whatever the caller wrote.
        const extensions = (allowedExtensions ?? []).map(ext => (ext.startsWith('.') ? ext.slice(1) : ext).toLowerCase())
        // The Android web view chooser maps each `.ext` to a MIME type and greys out files it cannot map,
        // and it hands a single MIME type straight to the intent, so it gets the one valid any-file token.
        // The extension filter below still decides which picked files are kept.
        const androidChooser = isTauri && isAndroidTransport()
        if(androidChooser){
            fileInput.accept = '*/*'
        }
        else if(!acceptAll){
            if (extensions.length) {
                fileInput.accept = extensions.map(ext => `.${ext}`).join(',');
            }
        }
        else{
            fileInput.accept = '*'
        }


        // The chooser takes focus off the button that opened it. This picker keeps its own opener, so a late finish of an
        // older picker never acts on a newer picker's remembered button.
        // The control that opened an alert chooser counts, because the chooser's own button is gone with the alert.
        const opener = pageOpener(document.activeElement)

        // Nothing picked (a closed chooser, or a confirmed empty selection) resolves [] once, removes the input and gives
        // focus back to the opener; a pick hands the opener to the card that follows.
        let settled = false
        const finish = (files: File[]) => {
            if (settled) {
                return
            }
            settled = true
            fileInput.remove()
            if (files.length > 0) {
                markPickReturned()
            } else {
                returnFocusToPickOpener(opener)
            }
            resolve(files)
        }

        fileInput.addEventListener('change', (event) => {
            if (fileInput.files.length === 0) {
                finish([])
                return;
            }

            // The host's links come in the chooser's order and count, so the set is the unfiltered pick.
            if (pickToken !== null) {
                registerPickedFiles(pickToken, Array.from(fileInput.files))
            }
            const picked = Array.from(fileInput.files)
            const files = acceptAll ? picked : picked.filter(file => {
                // The extension is the text after the last dot; a dotless name or a leading-dot name has none.
                const dot = file.name.lastIndexOf('.')
                const fileExtension = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : ''
                return extensions.includes(fileExtension);
            })

            finish(files)
            // After the settle, so a throwing callback cannot leave the pick unresolved.
            if(files.length < picked.length){
                opts.onFiltered?.(picked.filter(file => !files.includes(file)))
            }
        });
        fileInput.addEventListener('cancel', () => finish([]));

        document.body.appendChild(fileInput);
        rememberPickOpener(opener)
        // Armed in the turn that opens the chooser, so the host captures this launch and no other.
        const pickToken = opts.nativeSource === true && androidChooser ? armPickedSource() : null
        fileInput.click();
        fileInput.style.display = 'none'; // Hide the file input element
    });
}

/**
 * Reads a file from `selectSingleFileObject` or `selectMultipleFileObjects` whole. The caller checks `file.size`
 * against its limit first, so an oversized file is never read.
 */
export function readPickedFileBytes(file: File): Promise<Uint8Array> {
    return readFileAsUint8Array(file)
}

function readFileAsUint8Array(file: File) {
    return new Promise<Uint8Array>((resolve, reject) => {
      const reader = new FileReader();
  
      reader.onload = (event) => {
        const buffer = event.target.result;
        const uint8Array = new Uint8Array(buffer as ArrayBuffer);
        resolve(uint8Array);
      };
  
      reader.onerror = () => {
        reject(new Error('Failed to read file', { cause: reader.error }));
      };
  
      reader.readAsArrayBuffer(file);
    });
}

export async function changeFullscreen(){
    if(!appWindow){
        return
    }
    const db = getDatabase()
    const isFull = await appWindow.isFullscreen()
    if(db.fullScreen && (!isFull)){
        await appWindow.setFullscreen(true)
    }
    if((!db.fullScreen) && (isFull)){
        await appWindow.setFullscreen(false)
    }
}

/**
 * With `lookups` the image is read through the 'background' slot, which a later call replaces. The short branch
 * releases the slot as well, so a background that is cleared while its read waits is given back and stays empty:
 * the awaiting call then sees `null`, which a real read of a non-empty location never returns.
 * An empty image result (withheld, or no URL could be made) renders as no background, the same as `null`.
 */
export async function getCustomBackground(db:string, lookups?:CharImageLookups){
    if(db.length < 2){
        lookups?.getIf('background', false, db, 'plain', null)
        return ''
    }
    else{
        const filesrc = lookups ? await lookups.get('background', db, 'plain') : await getCharImage(db, 'plain')
        if(!filesrc){
            return ''
        }
        return `background: url("${filesrc}"); background-size: cover;`
    }
}

export function findCharacterbyId(id:string) {
    const db = getDatabase()
    for(const char of db.characters){
        if(char.type !== 'group'){
            if(char.chaId === id){
                return char
            }
        }
    }
    let unknown =createBlankChar()
    unknown.name = 'Unknown Character'
    return unknown
}

export function findCharacterIndexbyId(id:string) {
    const db = getDatabase()
    let i=0;
    for(const char of db.characters){
        if(char.chaId === id){
            return i
        }
        i += 1
    }
    return -1
}

export function getCharacterIndexObject() {
    const db = getDatabase()
    let i=0;
    // Prototype-free: an id such as `__proto__` or `constructor` is an ordinary
    // key, and an id no character holds reads `undefined`.
    let result:{[key:string]:number} = Object.create(null)
    for(const char of db.characters){
        result[char.chaId] = i
        i += 1
    }
    return result
}

export function defaultEmotion(em:[string,string][]){
    if(!em){
        return ''
    }
    for(const v of em){
        if(v[0] === 'neutral'){
            return v[1]
        }
    }
    return ''
}

/**
 * With `lookups` each character's image is read through a slot named by its chaId, so a repeated call asks for the
 * same key and shares one read. Within a call a repeated chaId resolves to the same character, hence the same key.
 */
export async function getEmotion(db:Database,chaEmotion:{[key:string]: [string, string, number][]}, type:'contain'|'plain'|'css', lookups?:CharImageLookups){
    const selectedChar = get(selectedCharID)
    const currentDat = db.characters[selectedChar]
    if(!currentDat){
        return []
    }
    let charIdList:string[] = []

    if(currentDat.type === 'group'){
        if(currentDat.characters.length === 0){
            return []
        }
        switch(currentDat.viewScreen){
            case "multiple":
                charIdList = currentDat.characters
                break
            case "single":{
                let newist:[string,string,number] = ['', '', 0]
                let newistChar = currentDat.characters[0]
                for(const currentChar of currentDat.characters){
                    const cha = chaEmotion[currentChar]
                    if(cha){
                        const latestEmotion = cha[cha.length - 1]
                        if(latestEmotion && latestEmotion[2] > newist[2]){
                            newist = latestEmotion
                            newistChar = currentChar
                        }
                    }
                }
                charIdList = [newistChar]
                break
            }
            case "emp":{
                charIdList = currentDat.characters
                break
            }
        }
    }
    else{
        charIdList = [currentDat.chaId]
    }

    let datas: string[] = [currentDat.viewScreen === 'emp' ? 'emp' : 'normal' as const]
    for(const chaid of charIdList){
        const currentChar = findCharacterbyId(chaid)
        if(currentChar.viewScreen === 'emotion'){
            const currEmotion = chaEmotion[currentChar.chaId]
            let im = ''
            const slot = `emotion:${currentChar.chaId}`
            if(!currEmotion || currEmotion.length === 0){
                const loc = defaultEmotion(currentChar?.emotionImages)
                im = lookups ? (await lookups.get(slot, loc, type)) : (await getCharImage(loc,type))
            }
            else{
                const loc = currEmotion[currEmotion.length - 1][1]
                im = lookups ? (await lookups.get(slot, loc, type)) : (await getCharImage(loc, type))
            }
            if(im && im.length > 2){
                datas.push(im)
            }
        }
        else if(currentChar.viewScreen === 'imggen'){
            const currEmotion = chaEmotion[currentChar.chaId]
            if(!currEmotion || currEmotion.length === 0){
                const portrait = currentChar.image ?? ''
                datas.push(lookups ? await lookups.get(`imggen:${currentChar.chaId}`, portrait, 'plain') : await getCharImage(portrait, 'plain'))
            }
            else{
                datas.push(currEmotion[currEmotion.length - 1][1])
            }
        }
    }
    return datas
}

export function getAuthorNoteDefaultText(){
    const db = getDatabase()
    const template = db.promptTemplate
    if(!template){
        return ''
    }

    for(const v of template){
        if(v.type === 'authornote'){
            return v.defaultText ?? ''
        }
    }
    return ''

}

// encryptBuffer and decryptBuffer are obfuscation, not secrecy: the key is one unsalted
// SHA-256 of a string that is usually a public constant, and the IV is always zero, so the
// same key reuses the same nonce. They stay byte-compatible so existing .risup, rcc and
// translator preset files, including upstream's, still open. Never use them for .rtb or
// any secret; a secret needs a separate helper with a random IV and a real key derivation.
// The bytes do not depend on the backend: the key, the zero nonce and the empty AAD are fixed.
export async function encryptBuffer(data:Uint8Array, keys:string):Promise<ArrayBuffer>{
    const { selectAead } = await import('./drive/rtb/sealed/aead')
    const { sha256 } = await import('@noble/hashes/sha2.js')
    const aead = selectAead()
    // hash the key to get a fixed length key value
    const key = await aead.importKey(sha256(new TextEncoder().encode(keys)))
    return exactArrayBuffer(await aead.seal(key, new Uint8Array(12), data, new Uint8Array(0)))
}

export async function decryptBuffer(data:Uint8Array, keys:string):Promise<ArrayBuffer>{
    const { selectAead } = await import('./drive/rtb/sealed/aead')
    const { sha256 } = await import('@noble/hashes/sha2.js')
    const aead = selectAead()
    // hash the key to get a fixed length key value
    const key = await aead.importKey(sha256(new TextEncoder().encode(keys)))
    const result = await aead.open(key, new Uint8Array(12), data, new Uint8Array(0))
    if(result === null){
        // WebCrypto's name for an authentication failure, so both backends reject alike
        throw new DOMException('The operation failed for an operation-specific reason', 'OperationError')
    }
    return exactArrayBuffer(result)
}

/** An ArrayBuffer holding exactly the bytes of the view, never a larger or offset backing buffer. */
function exactArrayBuffer(bytes:Uint8Array):ArrayBuffer{
    if(bytes.buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength){
        return bytes.buffer
    }
    return bytes.slice().buffer
}

export function toState<T>(t:T):Writable<T>{
    return writable(t)
}

export function BufferToText(data:Uint8Array){
    if(typeof TextDecoder === 'undefined'){
        return Buffer.from(data).toString('utf-8')
    }
    return new TextDecoder().decode(data)
}

export function encodeMultilangString(data:{[code:string]:string}){
    let result = ''
    if(data.xx){
        result = data.xx
    }
    for(const key in data){
        result = `${result}\n# \`${key}\`\n${data[key]}`
    }
    return result
}

export function parseMultilangString(data:string){
    let result:{[code:string]:string} = {}
    const regex = /# `(.+?)`\n([\s\S]+?)(?=\n# `|$)/g
    let m:RegExpExecArray
    while ((m = regex.exec(data)) !== null) {
        if (m.index === regex.lastIndex) {
            regex.lastIndex++;
        }
        result[m[1]] = m[2]
    }
    result.xx = data.replace(regex, '')
    return result
}

export const toLangName = (code:string) => {
    try {
        switch(code){
            case 'xx':{ //Special case for unknown language
                return 'Unknown Language'
            }
            default:{
                return new Intl.DisplayNames([code, 'en'], {type: 'language'}).of(code)
            }
        }   
    } catch (error) {
        return code
    }
}

export const capitalize = (s:string) => {
    return s.charAt(0).toUpperCase() + s.slice(1)
}

export { blobToUint8Array } from './byteBuffer'

export const languageCodes = ["af","ak","am","an","ar","as","ay","az","be","bg","bh","bm","bn","br","bs","ca","co","cs","cy","da","de","dv","ee","el","en","eo","es","et","eu","fa","fi","fo","fr","fy","ga","gd","gl","gn","gu","ha","he","hi","hr","ht","hu","hy","ia","id","ig","is","it","iu","ja","jv","ka","kk","km","kn","ko","ku","ky","la","lb","lg","ln","lo","lt","lv","mg","mi","mk","ml","mn","mr","ms","mt","my","nb","ne","nl","nn","no","ny","oc","om","or","pa","pl","ps","pt","qu","rm","ro","ru","rw","sa","sd","si","sk","sl","sm","sn","so","sq","sr","st","su","sv","sw","ta","te","tg","th","ti","tk","tl","tn","to","tr","ts","tt","tw","ug","uk","ur","uz","vi","wa","wo","xh","yi","yo","zh","zu"]

export { sfc32, pickHashRand } from './hashRand'

export function uuidtoNumber(uuid:string){
    let result = 0
    for(let i=0;i<uuid.length;i++){
        result += uuid.charCodeAt(i)
    }
    return result
}

export function isLastCharPunctuation(s:string){
    const lastChar = s.trim().at(-1)
    const punctuation = [
        '.', '!', '?', '。', '！', '？', '…', '@', '#', '$', '%', '^', '&', '*', '(', ')', '-', '_', '+', '=', '{', '}', '[', ']', '|', '\\', ':', ';', '<', '>', ',', '.', '/', '~', '`', ' ',
        '¡', '¿', '‽', '⁉', "'", '"'
    ]
    if(lastChar && !(punctuation.indexOf(lastChar) !== -1
        //spacing modifier letters
        || (lastChar.charCodeAt(0) >= 0x02B0 && lastChar.charCodeAt(0) <= 0x02FF)
        //combining diacritical marks
        || (lastChar.charCodeAt(0) >= 0x0300 && lastChar.charCodeAt(0) <= 0x036F)
        //hebrew punctuation
        || (lastChar.charCodeAt(0) >= 0x0590 && lastChar.charCodeAt(0) <= 0x05CF)
        //CJK symbols and punctuation
        || (lastChar.charCodeAt(0) >= 0x3000 && lastChar.charCodeAt(0) <= 0x303F)
    )){
        return false
    }
    return true
}

export function trimUntilPunctuation(s:string){
    let result = s
    while(result.length > 0 && !isLastCharPunctuation(result)){
        result = result.slice(0, -1)
    }
    return result
}

/**
 * Appends the given last path to the provided URL.
 *
 * @param {string} url - The base URL to which the last path will be appended.
 * @param {string} lastPath - The path to be appended to the URL.
 * @returns {string} The modified URL with the last path appended.
 * 
 * @example
 * appendLastPath("https://github.com/kwaroran/Risuai","/commits/main")
 * return 'https://github.com/kwaroran/Risuai/commits/main'
 * 
 * @example
 * appendLastPath("https://github.com/kwaroran/Risuai/","/commits/main")
 * return 'https://github.com/kwaroran/Risuai/commits/main
 * 
 * @example
 * appendLastPath("http://127.0.0.1:7997","embeddings")
 * return 'http://127.0.0.1:7997/embeddings'
 */
export function appendLastPath(url, lastPath) {
    // Remove trailing slash from url if exists
    url = url.replace(/\/$/, '');
    
    // Remove leading slash from lastPath if exists
    lastPath = lastPath.replace(/^\//, '');

    // Concat the url and lastPath
    return url + '/' + lastPath;
}

/**
 * Converts the text content of a given Node object, including HTML elements, into a plain text sentence.
 *
 * @param {Node} node - The Node object from which the text content will be extracted.
 * @returns {string} The plain text sentence representing the content of the Node object.
 *
 * @example
 * const div = document.createElement('div');
 * div.innerHTML = 'Hello<br>World<del>Deleted</del>';
 * const sentence = getNodetextToSentence(div);
 * console.log(sentence); // Output: "Hello\nWorld~Deleted~"
 */
export function getNodetextToSentence(node: Node): string {
    let result = '';
    for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
            result += child.textContent ?? '';
        } else if (child.nodeType === Node.ELEMENT_NODE) {
            if (child.nodeName === 'BR') {
                result += '\n';
                continue;
            }
            
            // If a child has a style it's not for a markdown formatting
            const childStyle = (child as HTMLElement)?.style;
            if (childStyle?.cssText!== '') {
                result += getNodetextToSentence(child);
                continue;
            }
            
            // convert HTML elements to markdown format
            if (child.nodeName === 'DEL') {
                result += '~' + getNodetextToSentence(child) + '~';
            } else if (child.nodeName === 'STRONG' || child.nodeName === 'B') {
                result += '**' + getNodetextToSentence(child) + '**';
            } else if (child.nodeName === 'EM' || child.nodeName === 'I') {
                result += '*' + getNodetextToSentence(child) + '*';
            } 
            else {
                result += getNodetextToSentence(child);
            }
        }
    }
    return result;
}

export const isKnownUri = (uri:string) => {
    return uri.startsWith('http://')
            || uri.startsWith('https://')
            || uri.startsWith('ccdefault:')
            || uri.startsWith('embeded://')
}

export function parseKeyValue(template:string){
    try {
        if(!template){
            return []
        }
    
        const keyValue:[string, string][] = []
    
        for(const line of template.split('\n')){
            const [key, value] = line.split('=')
            if(key && value){
                keyValue.push([key, value])
            }
        }
    
        return keyValue   
    } catch (error) {
        return []
    }
}

export type sidebarToggleGroup = {
    key?:string,
    value?:string,
    type:'group',
    children:sidebarToggle[]
}

export type sidebarToggleGroupEnd = {
    key?:string,
    value?:string,
    type:'groupEnd',
}

export type sidebarToggle =
    | sidebarToggleGroup
    | sidebarToggleGroupEnd
    | {
        key?:string,
        value?:string,
        type:'caption',
    } 
    | {
        key?:string,
        value?:string,
        type:'divider',
    } 
    | {
        key:string,
        value:string,
        type:'select',
        options:string[],
        default?:string
    }
    | {
        key:string,
        value:string,
        type:'text'|'textarea'|undefined,
        options?:string[],
        default?:string
    }

/** The toggle rows that hold a value: checkbox, select, text and textarea. */
export type sidebarToggleValue = Exclude<sidebarToggle, { type:'group'|'groupEnd'|'caption'|'divider' }>

export function parseToggleSyntax(template:string){
    try {
        if(!template){
            return []
        }
    
        const keyValue:sidebarToggle[] = []
    
        const splited = template.split('\n')

        for(const line of splited){
            const [key, value, type, option, fifth] = line.split('=')
            if(type === 'group' || type === 'groupEnd' || type === 'divider'){
                keyValue.push({
                    key,
                    value,
                    type,
                    children: []
                })
            } else if(type === 'caption' && value){
                keyValue.push({
                    key,
                    value,
                    type
                })
            } else if((key && value)){
                const row = {
                    key,
                    value,
                    type: type === 'select' || type === 'text' || type === 'textarea' ? type : undefined,
                    options: option?.split(',') ?? []
                } as sidebarToggleValue
                // Only checkbox and select rows hold an author default; the property is absent otherwise.
                if(row.type === 'select' || row.type === undefined){
                    const authorDefault = fifth?.endsWith('\r') ? fifth.slice(0, -1) : fifth
                    if(authorDefault){
                        row.default = authorDefault
                    }
                }
                keyValue.push(row)
            }
        }

        return keyValue   
    } catch (error) {
        console.error(error)
        return []
    }
}

export const sortableOptions = {
	delay: 300, // time in milliseconds to define when the sorting should start
	delayOnTouchOnly: true,
    filter: '.no-sort',
    onMove: (event) => {
        return event.related.className.indexOf('no-sort') === -1
    }
} as const


export async function replaceAsync(string:string, regexp:RegExp, replacerFunction: (...args: string[]) => Promise<string>) {
    const replacements = await Promise.all(
        Array.from(string.matchAll(regexp),
            match => replacerFunction(...(match as string[]))))
    let i = 0;
    return string.replace(regexp, () => replacements[i++])
}

export function simplifySchema(schema:any, args:{
    upperType?:boolean,
} = {}){
    if(!schema || typeof schema !== 'object'){
        console.error('Schema is not an object', schema)
        return schema
    }


    if(Array.isArray(schema.type)){
        if(schema.type.includes('null')){
            schema.nullable = true
        }
        schema.type = (schema.type as string[]).filter(v => v !== 'null')[0]
    }
    
    console.log('schema',schema)
    const result:any = {
    }

    if(schema.type){
        result.type = (schema.type as string)?.toLowerCase()
    }
    if(schema.type === 'object'){
        result.properties = {}
        for(const key in schema.properties){
            result.properties[key] = simplifySchema(schema.properties[key], args)
        }
        if(schema.required && schema.required.length > 0){
            result.required = schema.required
        }
    }
    if(schema.type === 'array'){
        result.items = simplifySchema(schema.items, args)
    }

    if(schema.type === 'string' && schema.enum && schema.enum.length > 0){
        result.enum = schema.enum
    }

    if(schema.type === 'string' && schema.format){
        result.format = schema.format
    }

    if(schema.nullable){
        result.nullable = true
    }

    if(schema.maxLength !== undefined && schema.maxLength !== null){
        result.maxLength = schema.maxLength
    }

    if(schema.minLength !== undefined && schema.minLength !== null){
        result.minLength = schema.minLength
    }

    if(schema.minProperties !== undefined && schema.minProperties !== null){
        result.minProperties = schema.minProperties
    }

    if(schema.maxProperties !== undefined && schema.maxProperties !== null){
        result.maxProperties = schema.maxProperties
    }

    if(schema.description){
        result.description = schema.description
    }

    if(schema.anyOf && schema.anyOf.length > 0){
        console.log('anyOf', schema.anyOf)
        result.anyOf = schema.anyOf.map((v:any) => simplifySchema(v, args))
    }

    return result

}

export const prebuiltAssetCommand = `
<Image Tag Instruction>Insert HTML image tags between paragraphs based on context.
Set src as keywords from the list below that matches current character, outfit, situation sentiment and etc.
print as many different images as possible. Use only available keywords.
if there are no matching keywords, try to put clostest matching image src.
try to put at least 1 image per output.
<keywords>{{join::{{chardisplayasset}}::,}}</keywords>
Example: <img src="{{ele::{{chardisplayasset}}::0}}">
<Image Tag Instruction>
`

export const jsonOutputTrimmer = (data:string) => {
    
    data = replaceThoughtsBlocks(data, () => '').trim()
    if(data.startsWith('```json') && data.endsWith('```')){
        data = data.slice(7, -3).trim()
    }
    return data.trim()
}

export function asBuffer(arr: Uint8Array<ArrayBufferLike>): Uint8Array<ArrayBuffer>;
export function asBuffer(arr: ArrayBufferLike): ArrayBuffer;

export function asBuffer(arr: Uint8Array<ArrayBufferLike> | ArrayBufferLike): Uint8Array<ArrayBuffer> | ArrayBuffer {
    if (arr instanceof Uint8Array) {
        return arr as unknown as Uint8Array<ArrayBuffer>;
    }
    else {
        return arr as unknown as ArrayBuffer
    }
}

/**
 * Semaphore: Concurrency control mechanism
 *
 * Limits the number of operations that can run simultaneously.
 * When max concurrent operations are running, new operations wait in queue.
 *
 * Example: If max=3, only 3 asset saves can run at once.
 * The 4th save waits until one of the first 3 completes.
 */
export class Semaphore {
    private available: number
    private readonly max: number
    private waiting: Array<() => void> = []

    constructor(max: number) {
        this.available = max
        this.max = max
    }

    async acquire(): Promise<void> {
        if (this.available > 0) {
            this.available -= 1
            return
        }
        await new Promise<void>(resolve => this.waiting.push(resolve))
    }

    release(): void {
        const next = this.waiting.shift()
        if (next) {
            next()
            return
        }
        if (this.available < this.max) {
            this.available += 1
        }
    }
}

export async function saveKeypairStore(name:string, keyPair: CryptoKeyPair) {
    const db = await openKeypairStoreDB(name);
    return new Promise((resolve, reject) => {
        const tx = db.transaction(name || "DPoPStore", 'readwrite');
        const store = tx.objectStore(name || "DPoPStore");

        const data = {
            privateKey: keyPair.privateKey,
            publicKey: keyPair.publicKey,
        };

        const request = store.put(data, 'dpop');

        request.onsuccess = () => resolve(true);
        request.onerror = (event) => reject((event.target as IDBRequest).error);
    });
}

export async function getKeypairStore(name:string):Promise<CryptoKeyPair | null> {
    const db = await openKeypairStoreDB(name);
    return new Promise((resolve, reject) => {
        const tx = db.transaction(name || "DPoPStore", 'readonly');
        const store = tx.objectStore(name || "DPoPStore");
        const request = store.get('dpop');

        request.onsuccess = (event) => {
            const result = (event.target as IDBRequest).result;
            if (result) {
                resolve({
                    privateKey: result.privateKey,
                    publicKey: result.publicKey,
                } as CryptoKeyPair);
            } else {
                resolve(null);
            }
        };

        request.onerror = (event) => reject((event.target as IDBRequest).error);
    })
}

export function base64url(source: Uint8Array | ArrayBuffer): string {
    const bytes = source instanceof ArrayBuffer ? new Uint8Array(source) : source;
    let encodedSource = btoa(String.fromCharCode.apply(null, [...bytes]))
        .replace(/=+$/, "")
        .replace(/\+/g, "-")
        .replace(/\//g, "_");
    return encodedSource;
}
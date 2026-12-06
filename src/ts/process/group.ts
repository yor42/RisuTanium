import shuffle from "lodash/shuffle";
import { findCharacterbyId } from "../util";
import { alertConfirm, alertError, alertSelectChar } from "../alert";
import { language } from "src/lang";
import { get } from "svelte/store";
import { getDatabase, setDatabase } from "../storage/database.svelte";
import { DBState, selectedCharID } from "../stores.svelte";
import { restoreArchivedForWrite } from "./coldCharacterAccess";
import { joinRecord } from "./groupMembers";

export async function addGroupChar(){
    let selectedId = get(selectedCharID)
    let group = DBState.db.characters[selectedId]
    if(group.type === 'group'){
        // The greeting goes to the chat shown when the add began; a chat switch during the dialogs must not redirect it.
        const chat = group.chats[group.chatPage]
        const res = await alertSelectChar()
        if(res){
            if(group.characters.includes(res)){
                alertError(language.errors.alreadyCharInGroup)
            }
            else{
                // An archived character's own `firstMessage` is not data until
                // its unit is restored. One that cannot be restored is still
                // added, without a greeting; the user is told its name.
                let greetingAvailable = true
                if(findCharacterbyId(res).coldstorage){
                    // Loaded on demand: `characters.ts` imports `doingChat` from
                    // `index.svelte.ts`, which imports this module. Loaded
                    // before the restore so no further await sits between the
                    // restore and the format update that uses its index.
                    const { characterFormatUpdate } = await import('../characters')
                    const target = await restoreArchivedForWrite(res)
                    if(target.status === 'gone'){
                        return
                    }
                    if(target.status === 'ready'){
                        characterFormatUpdate(target.index)
                    }
                    else{
                        greetingAvailable = false
                    }
                }
                if(greetingAvailable && await alertConfirm(language.askLoadFirstMsg) && group.chats.includes(chat)){
                    chat.message.push({
                        role:'char',
                        data: findCharacterbyId(res).firstMessage,
                        saying: res,
                    })
                }

                group.characters.push(res)
                group.characterTalks.push(1 / 6 * 4)
                group.characterActive.push(true)
                joinRecord(group, res, findCharacterbyId(res).name)
            }
        }
    }
}


export function rmCharFromGroup(index:number){
    let selectedId = get(selectedCharID)
    let group = DBState.db.characters[selectedId]
    if(group.type === 'group'){
        group.characters.splice(index, 1)
        group.characterTalks.splice(index, 1)
        group.characterActive.splice(index, 1)
    }
}

export type GroupOrder = {
    id: string,
    talkness: number,
    index: number
}

export function groupOrder(chars:GroupOrder[], input:string):GroupOrder[] {
    if (chars.length === 0) {
        return []
    }

    let order:GroupOrder[] = [];
    let ids:string[] = []
    if (input) {
        const words = getWords(input)
        const nameChunks = chars.map((char) => getWords(findCharacterbyId(char.id).name))

        for (const word of words) {
            let hit = nameChunks.findIndex((chunks) => chunks.includes(word))
            if (hit === -1) {
                // A Korean particle may follow the name ("민아는"). The exact word is checked against every
                // member first, so a member named "민아" is never read as "민" plus the particle "아".
                const stem = stripKoreanParticle(word)
                if (stem !== null) {
                    hit = nameChunks.findIndex((chunks) => chunks.includes(stem))
                }
            }
            // A name split by punctuation ("R2-D2") or mentioned twice must not make one member speak twice.
            if (hit !== -1 && !ids.includes(chars[hit].id)) {
                order.push(chars[hit]);
                ids.push(chars[hit].id)
            }
        }
    }

    const shuffled = shuffle(chars)
    for (const char of shuffled) {
        if(ids.includes(char.id)){
            continue
        }

        const chance = char.talkness ?? 0.5

        if (chance >= Math.random()) {
            order.push(char);
            ids.push(char.id)
        }
    }

    while (order.length === 0) {
        order.push(chars[Math.floor(Math.random() * chars.length)]);
    }

    return order;
}

// Two-syllable particles come before the one-syllable ones they end with.
const koreanParticles = ['에게', '한테', '께서', '께', '은', '는', '이', '가', '을', '를', '아', '야', '와', '과', '의', '도', '만']
const hangulOnly = /^[ㄱ-ㆎ가-힣]+$/

/** The word without one trailing particle, or null when it has none or the stem is under two syllables. */
function stripKoreanParticle(word:string):string|null{
    if(!hangulOnly.test(word)){
        return null
    }
    for(const particle of koreanParticles){
        if(word.endsWith(particle) && word.length - particle.length >= 2){
            return word.slice(0, word.length - particle.length)
        }
    }
    return null
}

/** Lowercased words split on whitespace and punctuation, so "Mira," and "(Mira)" yield "mira". */
function getWords(data:string){
    return data.toLocaleLowerCase().split(/[\s\p{P}\p{S}]+/u).filter((word) => word.length > 0)
}
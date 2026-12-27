import type { character, Chat, groupChat } from './database.svelte'
import { updateInlayScreen } from '../process/inlayScreenFill'
import { defaultSdDataFunc } from './defaultSdData'

/**
 * The defaults opening a character writes into fields that are not there yet. `characterFormatUpdate` applies them, and
 * the sync judge of `openedOnly.ts` applies the same functions to tell an opening from an edit, so a default added here
 * is one for both. This module imports no database, store or image graph.
 */

/**
 * The fixed defaults of a character or a group, in place. `applyCharacterDefaults` has run on it. `fillViewScreen` is
 * `updateInlayScreen`; a caller that already imports it through the image pipeline's module passes it from there.
 */
export function fillOpenedCharacter(cha: character | groupChat, fillViewScreen: typeof updateInlayScreen = updateInlayScreen): void {
    if(cha.type !== 'group'){
        if(cha.sdData === null || cha.sdData === undefined){
            cha.sdData = defaultSdDataFunc()
        }
        if(cha.utilityBot === null || cha.utilityBot === undefined){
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
        if(!cha.newGenData){
            fillViewScreen(cha)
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
    if(cha.customscript === null || cha.customscript === undefined){
        cha.customscript = []
    }
}

/** The defaults of one chat of `cha`, in place. `fillOpenedCharacter` has run on `cha`. */
export function fillOpenedChat(chat: Chat, cha: character | groupChat): void {
    chat.fmIndex ??= cha.firstMsgIndex ?? -1
    if(!chat.localLore){
        chat.localLore = []
    }
}

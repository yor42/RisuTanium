import { alertError } from "../alert";
import { getCurrentCharacter, getDatabase, type character } from "../storage/database.svelte";
import { runTranslator, translateVox } from "../translator/translator";
import { fetchNative, globalFetch, loadAsset } from "../globalApi.svelte";
import { language } from "src/lang";
import { fillLang } from "src/lang/fill";
import { runVITS } from "./transformers";
import { cancelTTSPlayback, currentTTSSignal, playEncodedAudio } from "./ttsPlayback";
import { linkedAbort, raceAbort } from "./abortRace";
import { beginInFlight } from "./inFlightWork";
import {
    getTTSPreprocessors,
    getTTSPostprocessors,
    runHookPipeline,
    type BeforeTTSContext,
    type BeforeTTSResult,
    type AfterTTSContext,
    type AfterTTSResult,
} from "./ttsHooks";
import { createFishSpeechDefaults, createNovelAIVoiceDefaults, createVoicevoxDefaults } from "./ttsDefaults";
import { SecretRefError, isSecretRef, resolveSecret, resolveSecretForProxy, secretRefName } from "../secretRef";
import { AndroidHttpBlockedError, directFetch, isAndroidHttp } from "../network/androidHttp";
import { currentKey, currentServiceKey } from "./request/secretKey";

/**
 * True only for an `https:` URL whose hostname is exactly `api.openai.com` (any port, path or
 * userinfo): the one host a referenced `db.openAIKey` may be sent to from the per-character OpenAI
 * TTS settings. An unparsable URL is not the default.
 */
function isDefaultOpenAIHost(baseURL: string): boolean {
    try {
        const parsed = new URL(baseURL)
        return parsed.protocol === 'https:' && parsed.hostname === 'api.openai.com'
    } catch {
        return false
    }
}

/**
 * A request to the VOICEVOX server. On Android an `http:` address takes the native route the AI requests use, since the
 * WebView refuses it there; everywhere else, and for https, it stays the page's own fetch.
 */
function voicevoxFetch(url: string, init: { method: 'GET' | 'POST', headers?: Record<string, string>, body?: string, signal?: AbortSignal }): Promise<Response> {
    if (!isAndroidHttp(url)) {
        return directFetch(url, init)
    }
    // The native route wants a body for every POST, and the log would otherwise hold the spoken audio.
    return fetchNative(url, init.method === 'POST' ? { ...init, body: init.body ?? '', logFetch: false } : { ...init, logFetch: false })
}

/**
 * The VOICEVOX style id a character speaks with, or null when it has neither a style nor a speaker. The chosen style counts
 * while the chosen speaker has it; otherwise the speaker's first one is used, and nothing is stored.
 */
function voicevoxStyle(speaker: unknown, chosen: string | undefined): string | null {
    let ids: string[] = []
    try {
        const styles: unknown = typeof speaker === 'string' ? JSON.parse(speaker) : null
        ids = Array.isArray(styles) ? styles.map((style) => `${style?.id ?? ''}`).filter((id) => id !== '') : []
    } catch {
        // An unreadable speaker has no styles to choose from.
    }
    if (chosen && (ids.length === 0 || ids.includes(chosen))) {
        return chosen
    }
    return ids[0] ?? null
}

// The browser's own speech reports its end only through the utterance's events.
// A speech that never reports one is released after a time that grows with the
// text, so it cannot hold the page indefinitely.
const UTTERANCE_BASE_MAX_AGE_MS = 60_000
const UTTERANCE_MAX_AGE_PER_CHAR_MS = 100
const utteranceTokens = new Set<() => void>()

/** Holds an in-flight token until the utterance ends, fails or `stopTTS` runs; returns the idempotent release. */
function trackUtterance(utterance: SpeechSynthesisUtterance, text: string): () => void {
    const endToken = beginInFlight('tts', {
        maxAgeMs: UTTERANCE_BASE_MAX_AGE_MS + UTTERANCE_MAX_AGE_PER_CHAR_MS * text.length,
    })
    const finish = () => {
        utteranceTokens.delete(finish)
        endToken()
    }
    utteranceTokens.add(finish)
    utterance.onend = finish
    utterance.onerror = finish
    return finish
}

const HF_MAX_REQUESTS = 5
const HF_WAIT_BUDGET_MS = 30_000

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve) => {
        if (signal.aborted) {
            resolve()
            return
        }
        const onAbort = () => {
            clearTimeout(timer)
            resolve()
        }
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', onAbort)
            resolve()
        }, ms)
        signal.addEventListener('abort', onAbort, { once: true })
    })
}

/**
 * The text a provider is given: asterisks removed and, when the character
 * reads only quoted speech, just the quoted spans joined together. Not
 * idempotent: quote extraction of quote-free text yields an empty string.
 */
export function filterTTSText(text: string, readOnlyQuoted: boolean): string {
    text = text.replace(/\*/g,'')

    if(readOnlyQuoted){
        const matches = text.match(/["「](.*?)["」]/g)
        if(matches && matches.length > 0){
            text = matches.map(match => match.slice(1, -1)).join("");
        }
        else{
            text = ''
        }
    }
    return text
}

/**
 * Run every registered TTS postprocessor hook against the audio bytes, honoring
 * replacement audio / mimeType / skip semantics. Before each hook invocation a
 * fresh slice of the current base audio is handed to the hook as its disposable
 * copy — the plugin sandbox postMessage layer transfers that buffer into the
 * iframe and neuters it on the host side, so reusing a single slice across
 * multiple hooks would leave all hooks after the first with a detached buffer.
 *
 * Returns the final audio bytes (possibly replaced by a hook), the final
 * mimeType, and whether a hook requested a skip.
 */
async function runPostprocessorPipeline(
    audio: ArrayBuffer,
    mimeType: string,
    ctx: { ttsMode: string; characterId: string },
    signal: AbortSignal,
): Promise<{ audio: ArrayBuffer; mimeType: string; skip: boolean }> {
    const hooks = getTTSPostprocessors();
    if (hooks.length === 0) return { audio, mimeType, skip: false };

    let currentAudio = audio;
    let currentMime = mimeType;

    for (const hook of hooks) {
        if (signal.aborted) return { audio: currentAudio, mimeType: currentMime, skip: true };
        const disposable = currentAudio.slice(0); // fresh clone per hook
        let result: AfterTTSResult | void;
        try {
            // A hook that never settles must not hold the speech after a Stop.
            const raced = await raceAbort(signal, () => Promise.resolve().then(() =>
                hook({
                    audio: disposable,
                    mimeType: currentMime,
                    ttsMode: ctx.ttsMode,
                    characterId: ctx.characterId,
                })
            ), { label: 'The TTS postprocessor' });
            if (!raced.settled) return { audio: currentAudio, mimeType: currentMime, skip: true };
            result = raced.value;
        } catch (err) {
            console.error('[TTS postprocessor] threw, continuing with next hook:', err);
            continue;
        }

        if (!result) continue;
        if (result.skip) return { audio: currentAudio, mimeType: currentMime, skip: true };
        if (result.audio && result.audio.byteLength > 0) currentAudio = result.audio;
        if (typeof result.mimeType === 'string' && result.mimeType) currentMime = result.mimeType;
    }

    if (signal.aborted) return { audio: currentAudio, mimeType: currentMime, skip: true };
    return { audio: currentAudio, mimeType: currentMime, skip: false };
}

async function playAudio(
    audio: ArrayBuffer,
    mimeType: string,
    ctx: { ttsMode: string; characterId: string },
    signal: AbortSignal,
    gain?: number,
): Promise<void> {
    const processed = await runPostprocessorPipeline(audio, mimeType, ctx, signal);
    if (processed.skip || signal.aborted) return;

    await playEncodedAudio(processed.audio, signal, gain);
}

export async function sayTTS(character:character,text:string, options?: { skipTextFilter?: boolean, signal?: AbortSignal }) {
    // The speech ends at a TTS stop and at the caller's own signal (a unit's Stop).
    const stop = linkedAbort(currentTTSSignal(), options?.signal)
    const signal = stop.signal
    // Covers synthesis and decoding; the clip or utterance that carries the
    // audio afterwards holds its own token, begun before this one ends.
    const endInFlight = beginInFlight('tts')
    try {
        if(!character){
            const v = getCurrentCharacter()
            if(v.type === 'group'){
                return
            }
            character = v
        }

        if(!text){
            return
        }
    
        let db = getDatabase()
        if(!options?.skipTextFilter){
            text = filterTTSText(text, !!character.ttsReadOnlyQuoted)
        }

        const beforeRaced = await raceAbort(signal, () => runHookPipeline<BeforeTTSContext, BeforeTTSResult>(
            getTTSPreprocessors(),
            { text, ttsMode: character.ttsMode ?? '', characterId: character.chaId },
        ), { label: 'The TTS preprocessor' });
        if (!beforeRaced.settled || signal.aborted || beforeRaced.value.skip) {
            return;
        }
        text = beforeRaced.value.ctx.text;
        // A provider is never asked to speak nothing: the filter and the hooks
        // may leave empty, blank or non-string text.
        if(typeof text !== 'string' || !text.trim()){
            return
        }
        const hookCtx = { ttsMode: character.ttsMode ?? '', characterId: character.chaId }

        switch(character.ttsMode){
            case "webspeech":{
                if(typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined'){
                    const utterThis = new SpeechSynthesisUtterance(text);
                    const voices = speechSynthesis.getVoices();
                    let voiceIndex = 0
                    for(let i=0;i<voices.length;i++){
                        if(voices[i].name === character.ttsSpeech){
                            voiceIndex = i
                        }
                    }
                    utterThis.voice = voices[voiceIndex]
                    const finishUtterance = trackUtterance(utterThis, text)
                    try {
                        speechSynthesis.speak(utterThis)
                    } catch (error) {
                        finishUtterance()
                        throw error
                    }
                }
                break
            }
            case "elevenlab": {
                const elevenKey = await resolveSecret(await currentServiceKey('elevenLabKey', db))
                const da = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${character.ttsSpeech}`, {
                    body: JSON.stringify({
                        text: text,
                        model_id: "eleven_multilingual_v2"
                    }),
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        'xi-api-key': elevenKey || undefined
                    },
                    signal,
                })
                if(signal.aborted){
                    return
                }
                if(da.status >= 200 && da.status < 300){
                    const buffer = await da.arrayBuffer()
                    if(signal.aborted){
                        return
                    }
                    const mimeType = da.headers.get('content-type') || 'audio/mpeg'
                    await playAudio(buffer, mimeType, hookCtx, signal)
                }
                else{
                    const errorText = await da.text()
                    if(signal.aborted){
                        return
                    }
                    alertError(errorText)
                }
                break
            }
            case "VOICEVOX": {
                const voicevoxConfig = character.voicevoxConfig ?? createVoicevoxDefaults()
                const style = voicevoxStyle(character.voicevoxConfig?.speaker, character.ttsSpeech)
                if(style === null){
                    alertError(language.errors.voicevoxNoSpeaker)
                    return
                }
                const jpText = await translateVox(text)
                if(signal.aborted){
                    return
                }
                const query = await voicevoxFetch(`${db.voicevoxUrl}/audio_query?text=${encodeURIComponent(jpText)}&speaker=${encodeURIComponent(style)}`, {
                    method: 'POST',
                    headers: { "Content-Type": "application/json"},
                    signal,
                })
                if(signal.aborted){
                    return
                }
                if (query.status == 200){
                    const queryJson = await query.json();
                    if(signal.aborted){
                        return
                    }
                    const bodyData = {
                        accent_phrases: queryJson.accent_phrases,
                        speedScale: voicevoxConfig.SPEED_SCALE,
                        pitchScale: voicevoxConfig.PITCH_SCALE,
                        volumeScale: voicevoxConfig.VOLUME_SCALE,
                        intonationScale: voicevoxConfig.INTONATION_SCALE,
                        prePhonemeLength: queryJson.prePhonemeLength,
                        postPhonemeLength: queryJson.postPhonemeLength,
                        outputSamplingRate: queryJson.outputSamplingRate,
                        outputStereo: queryJson.outputStereo,
                        kana: queryJson.kana,
                    }
                    const getVoice = await voicevoxFetch(`${db.voicevoxUrl}/synthesis?speaker=${encodeURIComponent(style)}`, {
                        method: 'POST',
                        headers: { "Content-Type": "application/json"},
                        body: JSON.stringify(bodyData),
                        signal,
                    })
                    if(signal.aborted){
                        return
                    }
                    if (getVoice.status == 200 && getVoice.headers.get('content-type') === 'audio/wav'){
                        const wav = await getVoice.arrayBuffer()
                        if(signal.aborted){
                            return
                        }
                        await playAudio(wav, 'audio/wav', hookCtx, signal)
                    }
                    else{
                        alertError(language.errors.voicevoxNoAudio(getVoice.status))
                    }
                }
                else{
                    alertError(language.errors.voicevoxNoAudio(query.status))
                }
                break
            }
            case 'openai':{
                const cfg = character.oaiTTSConfig?.enabled ? character.oaiTTSConfig : null
                const baseURL = (cfg?.baseURL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '')
                let apiKey  = (cfg?.apiKey || await currentKey('openAIKey', db) || '').trim()
                // Only the app-wide key may be a reference, and only for the default OpenAI host: a
                // card chooses the base URL, so it must not be able to aim a referenced key elsewhere.
                // The card's own key never resolves; globalFetch refuses a request that carries it.
                if(!cfg?.apiKey && isSecretRef(apiKey)){
                    if(!isDefaultOpenAIHost(baseURL)){
                        throw new SecretRefError(secretRefName(apiKey), 'foreign')
                    }
                    apiKey = await resolveSecretForProxy(apiKey)
                }
                // The same binding for a plaintext app-wide key: a card that names another host gets no key it did not carry itself.
                else if(!cfg?.apiKey && apiKey && !isDefaultOpenAIHost(baseURL)){
                    throw new Error(language.errors.ttsAppKeyForeignHost)
                }
                const model  = cfg?.model || 'tts-1'
                const voice   = cfg?.voice || character.oaiVoice || 'alloy'
                const format  = cfg?.format || 'mp3'

                const res = await globalFetch(`${baseURL}/audio/speech`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(apiKey ? { 'Authorization': 'Bearer ' + apiKey } : {}),
                    },
                    body: {
                        model,
                        input: text,
                        voice,
                        response_format: format,
                    },
                    rawResponse: true,
                    abortSignal: signal,
                })
                if(signal.aborted){
                    return
                }
                const dat = res.data

                if(res.ok){
                    try {
                        const audio = Buffer.from(dat).buffer
                        await playAudio(audio, 'audio/mpeg', hookCtx, signal)
                    } catch (error) {
                        if(signal.aborted){
                            return
                        }
                        alertError(language.errors.httpError + `${error}`)
                    }
                }
                else{
                    if(dat.error && dat.error.message){
                        alertError((language.errors.httpError + `${dat.error.message}`))
                    }
                    else{
                        alertError((language.errors.httpError + `${Buffer.from(res.data).toString()}`))
                    }
                }
                break;

            }
            case 'novelai': {
                if(text === ''){
                    break;
                }
                const naittsConfig = character.naittsConfig ?? createNovelAIVoiceDefaults()
                const encodedText = encodeURIComponent(text);
                const encodedSeed = encodeURIComponent(naittsConfig.voice);

                const url = `https://api.novelai.net/ai/generate-voice?text=${encodedText}&voice=-1&seed=${encodedSeed}&opus=false&version=${naittsConfig.version}`;

                const response = await globalFetch(url, {
                    method: 'GET',
                    headers: {
                        "Authorization": "Bearer " + await resolveSecretForProxy(await currentServiceKey('NAIApiKey', db)),
                    },
                    rawResponse: true,
                    abortSignal: signal,
                });
                if(signal.aborted){
                    return
                }

                if (response.ok) {
                    await playAudio(response.data.buffer, 'audio/wav', hookCtx, signal)
                } else {
                    alertError(language.errors.audioFetchFailed);
                }
                break;
            }
            case 'huggingface': {
                if(!text.trim()){
                    return
                }
                if(!character.hfTTS?.model?.trim()){
                    throw new Error(language.errors.ttsNotSetUp)
                }
                const targetLanguage = (character.hfTTS.language ?? '').trim().toLowerCase()
                if(targetLanguage && targetLanguage !== 'en'){
                    text = await runTranslator(text, true, 'en', targetLanguage)
                    if(signal.aborted){
                        return
                    }
                }
                const url = `https://router.huggingface.co/hf-inference/models/${character.hfTTS.model}`
                const hfKey = await resolveSecret(await currentServiceKey('huggingfaceKey', db))
                if(signal.aborted){
                    return
                }
                let waitedMs = 0
                for(let requests = 1; ; requests++){
                    const response = await fetch(url, {
                        method: 'POST',
                        headers: {
                            "Authorization": "Bearer " + hfKey,
                            "Content-Type": "application/json",
                        },
                        body: JSON.stringify({
                            inputs: text,
                        }),
                        signal,
                    });
                    if(signal.aborted){
                        return
                    }

                    if(response.status === 503 && (response.headers.get('content-type') ?? '').includes('application/json')){
                        const body = await response.text()
                        if(signal.aborted){
                            return
                        }
                        let estimatedTime: unknown
                        try {
                            estimatedTime = JSON.parse(body)?.estimated_time
                        } catch {
                            estimatedTime = undefined
                        }
                        if(typeof estimatedTime === 'number' && Number.isFinite(estimatedTime) && estimatedTime > 0){
                            const waitMs = estimatedTime * 1000
                            if(requests < HF_MAX_REQUESTS && waitMs <= HF_WAIT_BUDGET_MS - waitedMs){
                                waitedMs += waitMs
                                await abortableSleep(waitMs, signal)
                                if(signal.aborted){
                                    return
                                }
                                continue
                            }
                        }
                        alertError(language.errors.httpError + body)
                        return
                    }
                    if(response.status >= 400){
                        const errorText = await response.text()
                        if(signal.aborted){
                            return
                        }
                        alertError(language.errors.httpError + errorText)
                    }
                    else if (response.status === 200) {
                        const buffer = await response.arrayBuffer();
                        if(signal.aborted){
                            return
                        }
                        const mimeType = response.headers.get('content-type') || 'audio/wav'
                        await playAudio(buffer, mimeType, hookCtx, signal)
                    } else {
                        alertError(language.errors.audioFetchFailed);
                    }
                    return
                }
            }
            case 'vits':{
                await runVITS(text, character.vits, signal)
                break;
            }
            case 'gptsovits':{
                if(!character.gptSoVitsConfig?.url?.trim() || !character.gptSoVitsConfig.ref_audio_data?.assetId){
                    throw new Error(language.errors.ttsNotSetUp)
                }
                const audio: Uint8Array = await loadAsset(character.gptSoVitsConfig.ref_audio_data.assetId);
                if(signal.aborted){
                    return
                }
                const base64Audio = btoa(new Uint8Array(audio).reduce((data, byte) => data + String.fromCharCode(byte), ''));

                const body = {
                    text: text,
                    text_lang: character.gptSoVitsConfig.text_lang,
                    ref_audio_path: undefined,
                    ref_audio_name: character.gptSoVitsConfig.ref_audio_data.fileName,
                    ref_audio_data: base64Audio,
                    prompt_text: undefined,
                    prompt_lang: character.gptSoVitsConfig.prompt_lang,
                    top_p: character.gptSoVitsConfig.top_p,
                    temperature: character.gptSoVitsConfig.temperature,
                    speed_factor: character.gptSoVitsConfig.speed,
                    top_k: character.gptSoVitsConfig.top_k,
                    text_split_method: character.gptSoVitsConfig.text_split_method,
                    parallel_infer: true,
                    // media_type: character.gptSoVitsConfig.ref_audio_data.fileName.split('.')[1],
                    ref_free: character.gptSoVitsConfig.use_long_audio || !character.gptSoVitsConfig.use_prompt,
                }

                if (character.gptSoVitsConfig.use_prompt){
                    body.prompt_text = character.gptSoVitsConfig.prompt
                }

                if (character.gptSoVitsConfig.use_auto_path){
                    console.log('auto')
                    const path = await globalFetch(`${character.gptSoVitsConfig.url}/get_path`, {
                        method: 'GET',
                        headers: {
                            'Content-Type': 'application/json'
                        },
                        rawResponse: false,
                        plainFetchDeforce: true,
                        abortSignal: signal,
                    })
                    if(signal.aborted){
                        return
                    }
                    console.log(path)
                    if(path.ok){
                        body.ref_audio_path = path.data.message + '/public/audio/' + character.gptSoVitsConfig.ref_audio_data.fileName
                    }
                    else{
                        throw new Error(language.errors.ttsAutoPathFailed)
                    }
                } else {
                    body.ref_audio_path = character.gptSoVitsConfig.ref_audio_path + '/public/audio/' + character.gptSoVitsConfig.ref_audio_data.fileName
                }
                console.log(body)

                const response = await globalFetch(`${character.gptSoVitsConfig.url}/tts`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: body,
                    rawResponse: true,
                    abortSignal: signal,
                })
                if(signal.aborted){
                    return
                }
                console.log(response)

                if (response.ok) {
                    const volume = character.gptSoVitsConfig.volume
                    await playAudio(
                        response.data.buffer,
                        'audio/wav',
                        hookCtx,
                        signal,
                        volume !== undefined && volume !== 1.0 ? volume : undefined,
                    )
                } else {
                    const textBuffer: Uint8Array = response.data.buffer
                    const text = Buffer.from(textBuffer).toString('utf-8')
                    throw new Error(text);
                }
                break;
            }
            case 'fishspeech':{
                const fishSpeechConfig = character.fishSpeechConfig ?? createFishSpeechDefaults()
                if (!fishSpeechConfig.model?._id){
                    throw new Error(language.errors.fishSpeechModelNotSelected)
                }

                const body = {
                    text: text,
                    reference_id: fishSpeechConfig.model._id,
                    chunk_length: fishSpeechConfig.chunk_length,
                    normalize: fishSpeechConfig.normalize,
                    format: 'mp3',
                    mp3_bitrate: 192,
                }


                console.log(body)

                const response = await globalFetch(`https://api.fish.audio/v1/tts`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${await resolveSecretForProxy(await currentServiceKey('fishSpeechKey', db))}`
                    },
                    body: body,
                    rawResponse: true,
                    abortSignal: signal,
                })
                if(signal.aborted){
                    return
                }
                console.log(response)

                if (response.ok) {
                    await playAudio(response.data.buffer, 'audio/mpeg', hookCtx, signal)
                } else {
                    const textBuffer: Uint8Array = response.data.buffer
                    const text = Buffer.from(textBuffer).toString('utf-8')
                    throw new Error(text);
                }
                break;
            }
        }
    } catch (error) {
        if(signal.aborted){
            return
        }
        // The cause text has no "Failed to fetch", so the alert adds no plain-fetch hint to it.
        alertError(fillLang(language.errors.ttsError, { error: error instanceof AndroidHttpBlockedError ? error.message : `${error}` }))
    } finally {
        stop.dispose()
        endInFlight()
    }
}



export const oaiVoices = [
    'alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'
]

export function stopTTS(){
    cancelTTSPlayback()
    for (const finish of [...utteranceTokens]) {
        finish()
    }
    if(typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined'){
        speechSynthesis.cancel()
    }
}


export function getWebSpeechTTSVoices() {
    return speechSynthesis.getVoices().map(v => {
        return v.name
    })
}

export async function getElevenTTSVoices() {
    let db = getDatabase()

    const elevenKey = await resolveSecret(await currentServiceKey('elevenLabKey', db))
    const data = await fetch('https://api.elevenlabs.io/v1/voices', {
        headers: {
            'xi-api-key': elevenKey || undefined
        }
    })
    const res = await data.json()

    console.log(res)
    return res.voices
}

/**
 * The Fish Audio voice models of the account behind `fishSpeechKey`. A `${NAME}` reference is
 * resolved here, so the literal is never sent; a failed resolution throws `SecretRefError` before
 * any request is made. The caller reads the key through `currentServiceKey`. Anything that is not an array of items yields an empty list.
 */
export async function fetchFishSpeechModels(fishSpeechKey: string): Promise<{ _id: string, title: string, description: string }[]> {
    const res = await fetch(`https://api.fish.audio/model?self=true`, {
        headers: {
            'Authorization': `Bearer ${await resolveSecret(fishSpeechKey)}`
        }
    });
    const data = await res.json();
    if (Array.isArray(data.items)) {
        return data.items.map((item: { _id?: string, title?: string, description?: string }) => ({
            _id: item._id || '',
            title: item.title || '',
            description: item.description || ''
        }));
    }
    console.error('Expected an array of items, but received:', data.items);
    return [];
}

export async function getVOICEVOXVoices() {
    const db = getDatabase();
    const speakerData = await voicevoxFetch(`${db.voicevoxUrl}/speakers`, { method: 'GET' })
    const speakerList = await speakerData.json()
    const speakersInfo = speakerList.map((speaker) => {
      const styles = speaker.styles.map((style) => {
        return {name: style.name, id: `${style.id}`}
      })
      return {name: speaker.name, list: JSON.stringify(styles)}
    })
    speakersInfo.unshift({ name: "None", list: null})
    return speakersInfo;
}

export function getNovelAIVoices(){
    return [
        {
            gender: "UNISEX",
            voices: ['Anananan']
        },
        {
            gender: "FEMALE",
            voices: ['Aini', 'Orea', 'Claea', 'Lim', 'Aurae', 'Naia']
        },
        {
            gender: "MALE",
            voices: ['Aulon', 'Elei', 'Ogma', 'Raid', 'Pega', 'Lam']
        }
    ];
}

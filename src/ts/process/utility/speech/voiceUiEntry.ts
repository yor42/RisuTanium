/**
 * The one lazy entry of the voice UI: the voice file's readers and writers, the events, the view model, the adapter registry,
 * the capability preview, the manual reader and the automatic reading, early or after the reply. A component imports it on first use, so the eager graph carries none of it. It
 * imports no platform module, no assistant list and no legacy speech module; the caller injects the stop-everything function and
 * the assistant lookup.
 */
import { createNativeSpeechAdapter } from './adapters/nativeSpeech'
import type { VoiceChoice } from './types'
import { onlineVoicesActive } from './onlineVoices'
import { installedVoicesOnly, type BuildEnv } from './voiceAdapters'
export {
    copyProfile, getVoiceSnapshot, refreshVoiceSnapshot, removeConnection, removeProfile, setBinding, setDefaultProfile,
    upsertConnection, upsertProfile,
} from './voiceStore'
export type {
    BindingPatch, ConnectionPatch, ProfilePatch, VoiceStoreSnapshot, VoiceWriteReason, VoiceWriteResult,
} from './voiceStore'
export { subscribeVoiceEvents } from './voiceEvents'
export { affectedAssistants, affectedProfiles, resolveProfile, resolveVoice } from './voiceResolve'
export type { VoiceSnapshot } from './voiceResolve'
export { previewAdapterChange } from './capabilityPreview'
export * from './voiceAdapters'
export * from './voiceView'
export * from './voiceStyles'
export { browserVoiceFor, browserVoiceUnsaved, chooseBrowserVoice } from './browserVoice'
export {
    previewVoice, readAloudTurn, readingShouldStop,
} from './readAloud'
export type { PreviewInput, PreviewResult, ReadAloudEnv, ReadAloudInput, ReadAloudResult, ReadingSource } from './readAloud'
export {
    currentManualReading, sameReadingContext, stopAllSpeech, stopManualReading, stopReadingIfContextChanged, subscribeManualReading,
} from './manualReader'
export type { ManualReading, ReadingContext, ReadingEnd } from './manualReader'
export { prepareAutoReading, prepareEarlyReading } from './autoRead'
export type { AutoReadEnv, AutoReadInput, AutoReadResult, EarlyReadInput, EarlyReadResult } from './autoRead'
export { startEarlyReader } from './earlyRead'
export type { EarlyReader, EarlyReaderInput } from './earlyRead'
export { canOpenSpeechSettings, onlineVoicesOffered, openSpeechSettings } from '../../../android/ttsBridge'
export { onlineVoicesAllowed, setOnlineVoicesAllowed } from './onlineVoices'

/**
 * The voices the device offers for the device-speech connection: installed, with their language, and the online ones only while
 * the user allows them; on a Node page without the browser's online voices. Empty when there is no engine.
 */
export async function listDeviceVoices(signal: AbortSignal, env: BuildEnv): Promise<VoiceChoice[]> {
    return (await createNativeSpeechAdapter({ voiceId: null, installedOnly: installedVoicesOnly(env), allowOnline: onlineVoicesActive() }).listVoices?.(signal)) ?? []
}

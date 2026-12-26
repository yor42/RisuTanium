<script lang="ts" module>
    /** The select's values: '' is nothing picked, `default` the device's default voice, and `voice:` plus an id a listed one. */
    const DEFAULT_VALUE = 'default'
    const VOICE_PREFIX = 'voice:'

    export function choiceValue(choice: { voice: string | null } | null): string {
        if (choice === null) return ''
        return choice.voice === null ? DEFAULT_VALUE : VOICE_PREFIX + choice.voice
    }
</script>

<script lang="ts">
    import { language } from 'src/lang'
    import { isNodeServer, isTauri } from 'src/ts/platform'
    import type { VoiceApi } from 'src/ts/manager/voiceEdits'
    import type { VoiceChoice } from 'src/ts/process/utility/speech/types'

    interface Props {
        /** The shared voice id this device lacks. */
        voiceId: string
        value: string
        /** The value of the stored choice, where the button is idle while the select still shows it. */
        saved?: string | null
        /** Shows the label; without it the select is only named for assistive technology. */
        labelled?: boolean
        /** The id of a text outside the picker that also describes the select. */
        describedBy?: string
        fieldPart?: string
        labelPart?: string
        onpick: (value: string) => void
        /** The choice was recorded; `stored` is false when it lasts only for this page. */
        onused: (value: string, stored: boolean) => void
    }

    let { voiceId, value, saved = null, labelled = false, describedBy, fieldPart, labelPart, onpick, onused }: Props = $props()

    const uid = $props.id()
    const text = $derived(language.utility.voice)
    let api = $state.raw<VoiceApi | null>(null)
    // Null until the device's list has answered.
    let voices = $state.raw<VoiceChoice[] | null>(null)
    const groups = $derived(api === null || voices === null ? [] : api.deviceVoiceGroups(voices))

    const picked = $derived(value.startsWith(VOICE_PREFIX) ? value.slice(VOICE_PREFIX.length) : null)
    const unlisted = $derived(picked !== null && (voices === null || !voices.some((choice) => choice.id === picked)))
    const usable = $derived(voices !== null && (value === DEFAULT_VALUE || (picked !== null && !unlisted)))

    const languageNames = (() => {
        try {
            return new Intl.DisplayNames([], { type: 'language' })
        } catch {
            return null
        }
    })()

    /** A language code as the reader's language names it; the code itself when the platform cannot name it. */
    function languageName(code: string): string {
        try {
            return languageNames?.of(code) ?? code
        } catch {
            return code
        }
    }

    $effect(() => {
        let alive = true
        const controller = new AbortController()
        void (async () => {
            try {
                // The speech runtime loads with the first picker, so the screen's static graph holds none of it.
                const loaded = await import('src/ts/process/utility/speech/voiceUiEntry')
                if (!alive) return
                api = loaded
                const list = await loaded.listDeviceVoices(controller.signal, { inApp: isTauri, nodePage: isNodeServer })
                if (alive) voices = list
            } catch {
                if (alive) voices = []
            }
        })()
        return () => {
            alive = false
            controller.abort()
        }
    })

    // The button stays focusable while idle: a disabled one loses keyboard focus when it goes idle after a press.
    const idle = $derived(!usable || value === saved)

    function use(): void {
        if (api === null || idle) return
        onused(value, api.chooseBrowserVoice(voiceId, picked))
    }

    const fieldClass = 'w-full rounded-md border border-darkborderc bg-transparent px-4 py-2 min-h-11 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
    const buttonClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-sm text-textcolor2 hover:bg-darkbg aria-disabled:opacity-50'
</script>

<div class="flex w-full flex-col items-start gap-2" data-testid="browser-voice-picker">
    {#if labelled}
        <label class="text-textcolor2" for="{uid}-voice" data-part={labelPart}>{text.browserVoice}</label>
    {/if}
    <select id="{uid}-voice" class={fieldClass} {value} aria-label={labelled ? undefined : text.browserVoice} aria-describedby={describedBy === undefined ? `${uid}-help` : `${describedBy} ${uid}-help`} onchange={(event) => onpick(event.currentTarget.value)} data-testid="browser-voice-select" data-part={fieldPart}>
        <option value="" disabled>{text.voiceNotSet}</option>
        <option value={DEFAULT_VALUE}>{text.profileVoiceDefault}</option>
        {#each groups as group (group.language ?? '')}
            {#if group.language === null}
                {#each group.voices as choice (choice.id)}
                    <option value={VOICE_PREFIX + choice.id}>{choice.label}</option>
                {/each}
            {:else}
                <optgroup label={languageName(group.language)}>
                    {#each group.voices as choice (choice.id)}
                        <option value={VOICE_PREFIX + choice.id}>{text.deviceVoiceOption(choice.label, group.language)}</option>
                    {/each}
                </optgroup>
            {/if}
        {/each}
        {#if picked !== null && unlisted}
            <option {value}>{voices === null ? picked : text.deviceVoiceMissing(picked)}</option>
        {/if}
    </select>
    <p id="{uid}-help" class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="browser-voice-help">{text.browserVoiceHelp}</p>
    {#if voices !== null && voices.length === 0}
        <p class="text-sm text-textcolor2">{text.deviceVoicesNone}</p>
    {/if}
    <button type="button" class={buttonClass} aria-disabled={idle} onclick={use} data-testid="browser-voice-use">{text.useBrowserVoice}</button>
</div>

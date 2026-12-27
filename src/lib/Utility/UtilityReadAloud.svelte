<script lang="ts">
    import { language } from 'src/lang'
    import { openManager } from 'src/ts/manager/managerOpen'
    import type { ReadingContext } from 'src/ts/process/utility/speech/voiceUiEntry'
    import BrowserVoicePicker from './BrowserVoicePicker.svelte'
    import { readAloudUi, startReadAloud, stopOwnReading, type NoticeAction } from './readAloudState.svelte'

    interface Props {
        /** Names this reply across conversations. */
        turn: string
        assistantId: string
        content: string
        /** The conversation, assistant and mode the page shows now. */
        contextNow: () => ReadingContext
        /** Runs before a notice's button opens the voice settings, for a view that would lie over them. */
        beforeSettings?: () => Promise<void>
    }

    let { turn, assistantId, content, contextNow, beforeSettings }: Props = $props()

    const text = $derived(language.utility.voice)
    const mine = $derived(readAloudUi.turn === turn && readAloudUi.phase !== 'idle')
    const notice = $derived(readAloudUi.notice !== null && readAloudUi.notice.turn === turn ? readAloudUi.notice : null)
    const info = $derived(readAloudUi.info !== null && readAloudUi.info.turn === turn ? readAloudUi.info : null)
    const missingVoice = $derived(notice?.action === 'choose-voice' ? notice.voice ?? null : null)
    const pickValue = $derived(readAloudUi.pick !== null && readAloudUi.pick.voice === missingVoice ? readAloudUi.pick.value : '')

    // The press that stores the choice also reads this reply, like Try again.
    function useVoice(): void {
        readAloudUi.pick = null
        read()
    }

    // A click is the only way a reading starts; nothing here reads on mount, focus, visibility or history load.
    function read(): void {
        void startReadAloud({ turn, assistantId, content, context: contextNow(), currentContext: contextNow })
    }

    // The branch is taken when the press happens, so the one persistent button always does what its label says.
    function press(): void {
        if (mine) stopOwnReading()
        else read()
    }

    type ButtonAction = Exclude<NoticeAction, 'choose-voice' | null>

    const ACTION_LABEL = {
        'set-up': 'setUpVoice',
        'repair': 'fixVoice',
        'settings': 'voiceSettings',
        'retry': 'tryAgain',
        'tts-settings': 'openSpeechSettings',
    } as const satisfies Record<ButtonAction, 'setUpVoice' | 'fixVoice' | 'voiceSettings' | 'tryAgain' | 'openSpeechSettings'>

    function act(action: ButtonAction): void {
        if (action === 'retry') {
            read()
            return
        }
        if (action === 'tts-settings') {
            // The speech runtime is already loaded: the notice this button belongs to came from it.
            void import('src/ts/process/utility/speech/voiceUiEntry').then((api) => api.openSpeechSettings()).catch(() => {})
            return
        }
        openVoiceSettings()
    }

    function openVoiceSettings(): void {
        // Read now: the step before may remove this component.
        const focusAssistantId = assistantId
        const open = () => { openManager({ tab: 'assistants', focusAssistantId, mode: 'hybrid', focusVoice: true }) }
        if (beforeSettings === undefined) {
            open()
            return
        }
        // The settings open also when the step fails, so the button never does nothing.
        void beforeSettings()
            .catch((error: unknown) => console.error('Read aloud: the full chat did not open before the voice settings:', error))
            .then(open)
    }

    const buttonClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-sm text-textcolor2 hover:bg-darkbg disabled:opacity-50'
</script>

<div class="mt-2 flex flex-col items-start gap-1" data-testid="utility-read-aloud-turn">
    <!-- One element for the life of the reply: a reading changes its label, handler and disabled state, never the node, so focus on it survives start, supersede, end and failure. -->
    <button type="button" class={buttonClass} disabled={!mine && readAloudUi.phase === 'preparing'} data-testid={mine ? 'utility-read-aloud-stop' : 'utility-read-aloud'} data-read-aloud-turn={turn} onclick={press}>{mine ? text.stopReading : text.readAloud}</button>
    {#if notice !== null && missingVoice !== null}
        <!-- The picker stays outside the status region, so the voice list is not announced; the wrapper carries the notice's focus rules. -->
        <div class="flex flex-col items-start gap-2 text-sm text-textcolor2" data-read-aloud-notice={turn}>
            <div role="status" data-testid="utility-read-aloud-notice">
                <span class="[overflow-wrap:anywhere]">{text[notice.key]}</span>
            </div>
            <BrowserVoicePicker voiceId={missingVoice} value={pickValue} onpick={(value) => { readAloudUi.pick = { voice: missingVoice, value } }} onused={useVoice} />
        </div>
    {:else if notice !== null}
        <div class="flex flex-wrap items-center gap-2 text-sm text-textcolor2" role="status" data-testid="utility-read-aloud-notice" data-read-aloud-notice={turn}>
            <span class="min-w-0 [overflow-wrap:anywhere]">{text[notice.key]}</span>
            {#if notice.action !== null && notice.action !== 'choose-voice'}
                <button type="button" class={buttonClass} data-testid="utility-read-aloud-action" onclick={() => { if (notice.action !== null && notice.action !== 'choose-voice') act(notice.action) }}>{text[ACTION_LABEL[notice.action]]}</button>
            {/if}
        </div>
    {/if}
    {#if info !== null && info.cut}
        <p class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="utility-read-aloud-cut">{text.readCut}</p>
    {/if}
    {#if info !== null && info.skipped}
        <p class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="utility-read-aloud-skipped">{text.readSkipped}</p>
    {/if}
</div>

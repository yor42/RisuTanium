<script lang="ts">
    import { language } from '../../../lang'
    import { backCloseHandler, registerBackHandler } from '../../../ts/backHandlers'
    import PatternWarning from '../../Nexus/pattern/PatternWarning.svelte'
    import type { PatternWarningDef } from '../../Nexus/pattern/patternWarning'
    import { answerRequest, pendingRequest, registerHost, unregisterHost, type MemoryRequest } from './memoryDialogs.svelte'

    /**
     * The one dialog host of a page. It shows the pending memory request and reports the button through `answerRequest`; every
     * way out that is not a button (Escape, Back, this component's unmount) is a non-consent answer made by the registry or by
     * the Back handler below. The host registers in an effect, never at initialisation: a keyed remount creates the new host
     * before the old one is destroyed, and an initialisation-time registration would then be refused. `background` lists the
     * page roots made inert while a sheet is open.
     */
    interface Props {
        background: readonly HTMLElement[]
    }

    let { background }: Props = $props()

    const token = {}
    let registered = $state(false)

    $effect(() => {
        registered = registerHost(token)
        return () => {
            unregisterHost(token)
            registered = false
        }
    })

    const request = $derived(registered ? pendingRequest() : null)
    const open = $derived(request !== null)

    // The dialog shell registers no Back handler of its own; Back answers Cancel. Only the open/closed change re-registers.
    $effect(() => {
        if (!open) return
        return registerBackHandler(backCloseHandler({
            isOpen: () => registered && pendingRequest() !== null,
            snapshot: () => pendingRequest() === null,
            close: () => answerRequest(token, 'cancel'),
        }))
    })

    function defOf(pending: MemoryRequest): PatternWarningDef {
        const text = language.utility.memory
        if (pending.kind === 'legacy') {
            return {
                severity: 'confirm',
                headline: text.legacyTitle,
                consequences: [text.legacyFiles, text.legacyNotesOnly, text.legacyScope],
                actions: { cancel: language.cancel, secondary: text.legacyExclude, primary: text.legacyInclude },
            }
        }
        if (pending.kind === 'include') {
            return {
                severity: 'confirm',
                headline: text.includeTitle,
                consequences: [text.legacyFiles, text.legacyScope],
                actions: { cancel: language.cancel, primary: text.legacyInclude },
            }
        }
        return pending.def
    }
</script>

{#if request !== null}
    {#key request}
        <PatternWarning
            def={defOf(request)}
            trigger={request.trigger}
            {background}
            onanswer={(answer) => answerRequest(token, answer)}
        />
    {/key}
{/if}

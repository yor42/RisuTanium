<script lang="ts">
    import { alertConfirm } from 'src/ts/alert'
    import { language } from 'src/lang'
    import CheckInput from 'src/lib/UI/GUI/CheckInput.svelte'
    import { localModelsOnPhoneAllowed, setLocalModelsOnPhoneAllowed } from 'src/ts/process/memory/chroMemory/localModelsOnPhone.svelte'

    // Shows the pressed state while the question is open; null follows what is stored.
    let pending = $state<boolean | null>(null)
    const checked = $derived(pending ?? localModelsOnPhoneAllowed())

    /** Turning it on asks once; a "no" leaves it off. */
    async function change(on: boolean): Promise<void> {
        pending = on
        try {
            if (!on || await alertConfirm(language.localModelsOnPhoneWarning)) {
                setLocalModelsOnPhoneAllowed(on)
            }
        } finally {
            pending = null
        }
    }
</script>

<div class="mb-4 flex flex-col gap-1">
    <CheckInput check={checked} disabled={pending !== null} onChange={change} name={language.localModelsOnPhone} />
    <span class="text-textcolor2 text-sm">{language.localModelsOnPhoneDesc}</span>
</div>

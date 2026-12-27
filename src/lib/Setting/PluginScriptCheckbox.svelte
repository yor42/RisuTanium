<script lang="ts">
    import { alertConfirm } from '../../ts/alert'
    import { sha256Hex } from '../../ts/assetHash'
    import CheckInput from '../UI/GUI/CheckInput.svelte'

    /**
     * A checkbox of one API 3.0 plugin whose choice belongs to the script the row shows: a changed script has another hash,
     * so the box is off again. Turning it on asks once; a "no" leaves it off.
     */
    interface Props {
        script: string
        label: string
        hint: string
        /** The question asked before it turns on. */
        question: string
        /** Reads the stored choice; it must be reactive. */
        isOn: (scriptHash: string) => boolean
        setOn: (scriptHash: string, on: boolean) => void
    }

    let { script, label, hint, question, isOn, setOn }: Props = $props()

    let hash = $state('')
    // Shows the pressed state while the question is open; null follows what is stored.
    let pending = $state<boolean | null>(null)
    const checked = $derived(pending ?? (hash !== '' && isOn(hash)))

    $effect(() => {
        const source = script
        let current = true
        hash = ''
        void sha256Hex(new TextEncoder().encode(source)).then((value) => {
            if (current) hash = value
        })
        return () => { current = false }
    })

    async function change(on: boolean): Promise<void> {
        // The hash is taken before the question, so the answer never applies to a script that arrived meanwhile.
        const target = hash
        if (target === '') return
        pending = on
        try {
            if (!on || await alertConfirm(question)) {
                setOn(target, on)
            }
        } finally {
            pending = null
        }
    }
</script>

<div class="flex flex-col gap-1">
    <CheckInput check={checked} disabled={hash === '' || pending !== null} onChange={change} name={label} />
    <span class="text-xs text-[var(--settings-text-2,var(--risu-theme-textcolor2))]">{hint}</span>
</div>

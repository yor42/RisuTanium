<script lang="ts">
    import { language } from '../../lang'
    import { fillLang } from '../../lang/fill'
    import { alertConfirm } from '../../ts/alert'
    import { hasher } from '../../ts/parser/parser.svelte'
    import { keepsPluginAnswer, setKeepsPluginAnswer } from '../../ts/plugins/apiV3/pluginKeepAnswer.svelte'
    import CheckInput from '../UI/GUI/CheckInput.svelte'

    /**
     * The "Keep my answer" checkbox of one API 3.0 plugin. The choice belongs to the script the row shows: a changed script
     * has another hash, so the box is off again. Turning it on asks once; a "no" leaves it off.
     */
    interface Props {
        name: string
        script: string
        hintClass?: string
    }

    let { name, script, hintClass = 'text-textcolor2' }: Props = $props()

    let hash = $state('')
    // Shows the pressed state while the question is open; null follows what is stored.
    let pending = $state<boolean | null>(null)
    const checked = $derived(pending ?? (hash !== '' && keepsPluginAnswer(hash)))

    $effect(() => {
        const source = script
        let current = true
        hash = ''
        void hasher(new TextEncoder().encode(source)).then((value) => {
            if (current) hash = value
        })
        return () => { current = false }
    })

    async function change(keep: boolean): Promise<void> {
        // The hash is taken before the question, so the answer never applies to a script that arrived meanwhile.
        const target = hash
        if (target === '') return
        pending = keep
        try {
            if (!keep || await alertConfirm(fillLang(language.pluginsPage.keepAnswerConfirm, { name }))) {
                setKeepsPluginAnswer(target, keep)
            }
        } finally {
            pending = null
        }
    }
</script>

<div class="flex flex-col gap-1" data-part="plugin-keep-answer">
    <CheckInput check={checked} disabled={hash === '' || pending !== null} onChange={change} name={language.pluginsPage.keepAnswer} />
    <span class="text-xs {hintClass}">{language.pluginsPage.keepAnswerHint}</span>
</div>

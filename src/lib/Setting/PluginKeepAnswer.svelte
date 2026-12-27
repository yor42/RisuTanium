<script lang="ts">
    import { language } from '../../lang'
    import { fillLang } from '../../lang/fill'
    import { keepsPluginAnswer, setKeepsPluginAnswer } from '../../ts/plugins/apiV3/pluginKeepAnswer.svelte'
    import PluginScriptCheckbox from './PluginScriptCheckbox.svelte'

    /** The "Keep my answer" checkbox of one API 3.0 plugin. */
    interface Props {
        name: string
        script: string
    }

    let { name, script }: Props = $props()
</script>

<PluginScriptCheckbox
    {script}
    label={language.pluginsPage.keepAnswer}
    hint={language.pluginsPage.keepAnswerHint}
    question={fillLang(language.pluginsPage.keepAnswerConfirm, { name })}
    isOn={keepsPluginAnswer}
    setOn={setKeepsPluginAnswer}
/>

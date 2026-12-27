<script lang="ts">
    import { language } from '../../lang'
    import { fillLang } from '../../lang/fill'
    import { mayEditGuardedRequests, setMayEditGuardedRequests } from '../../ts/plugins/apiV3/pluginRequestEdits.svelte'
    import PluginScriptCheckbox from './PluginScriptCheckbox.svelte'

    /** The checkbox that lets one API 3.0 plugin read and change Hybrid, workspace and assistant requests. */
    interface Props {
        name: string
        script: string
    }

    let { name, script }: Props = $props()
</script>

<PluginScriptCheckbox
    {script}
    label={language.pluginsPage.requestEdits}
    hint={language.pluginsPage.requestEditsHint}
    question={fillLang(language.pluginsPage.requestEditsConfirm, { name })}
    isOn={mayEditGuardedRequests}
    setOn={setMayEditGuardedRequests}
/>

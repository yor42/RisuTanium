<script lang="ts">
    import { languageSettingsItems } from "src/ts/setting/languageSettingsData.svelte";
    import SettingRenderer from "../SettingRenderer.svelte";
</script>

<!-- The selects hold a language name, so a measure of this width is plenty; full width left a tablet page of two bars. -->
<div class="flex w-full max-w-md flex-col" data-testid="language-page">
    <SettingRenderer items={languageSettingsItems} />
</div>

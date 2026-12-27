<script lang="ts">
    import { language } from 'src/lang'
    import { builtinToolsEnabled, setBuiltinToolsEnabled } from 'src/ts/process/utility/builtinToolsPref.svelte'
    import { ownServerToolsEnabled, setOwnServerToolsEnabled } from 'src/ts/process/utility/ownServerToolsPref.svelte'
    import { setSubTasksEnabled, subTasksEnabled } from 'src/ts/process/utility/subTasksPref.svelte'
    import CheckInput from '../UI/GUI/CheckInput.svelte'
</script>

<!-- A device choice: each switch reads and writes this device's localStorage, never the profile. -->
<section class="flex flex-col gap-2 rounded-md border border-darkborderc p-3" data-testid="builtin-tools-toggle">
    <div class="flex flex-wrap items-center gap-2">
        <CheckInput check={builtinToolsEnabled()} onChange={setBuiltinToolsEnabled} name={language.utility.builtinTools} />
        <span class="rounded-md border border-darkborderc px-2 text-xs text-textcolor2" data-testid="builtin-tools-chip">{language.chatShellOnThisDevice}</span>
    </div>
    <p class="text-sm text-textcolor2" data-testid="builtin-tools-help">{language.utility.builtinToolsHelp}</p>
    <div class="flex flex-wrap items-center gap-2" data-testid="own-server-tools-toggle">
        <CheckInput check={ownServerToolsEnabled()} onChange={setOwnServerToolsEnabled} name={language.utility.ownServerTools} />
    </div>
    <p class="text-sm text-textcolor2" data-testid="own-server-tools-help">{language.utility.ownServerToolsHelp}</p>
    <div class="flex flex-wrap items-center gap-2" data-testid="sub-tasks-toggle">
        <CheckInput check={subTasksEnabled()} onChange={setSubTasksEnabled} name={language.utility.subTasks} />
    </div>
    <p class="text-sm text-textcolor2" data-testid="sub-tasks-help">{language.utility.subTasksHelp}</p>
</section>

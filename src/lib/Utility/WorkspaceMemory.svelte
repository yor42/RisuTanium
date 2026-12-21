<script lang="ts">
    import { language } from 'src/lang'
    import { alertConfirm } from 'src/ts/alert'
    import { setWorkspaceMemorySwitch } from 'src/ts/process/utility/workspace/workspaceConfig'
    import { readWorkspaceMemory, type WorkspaceMemorySwitch } from 'src/ts/process/utility/workspace/workspaceMemory'
    import { DBState } from 'src/ts/stores.svelte'
    import CheckInput from '../UI/GUI/CheckInput.svelte'

    let { workspaceId }: { workspaceId: string } = $props()

    const text = $derived(language.utility.workspaces)
    const stored = $derived(DBState.db.utilityWorkspaces?.find((workspace) => workspace.id === workspaceId))
    const read = $derived(readWorkspaceMemory(stored?.config))
    const locked = $derived(read.kind === 'other')
    const personalIn = $derived(read.kind === 'switches' && read.personalIn)
    const chatsOut = $derived(read.kind === 'switches' && read.chatsOut)

    let notice = $state('')
    // A refused or cancelled switch is put back by mounting its checkbox again from the stored value.
    let epoch = $state(0)

    // A different workspace never inherits the last refusal.
    $effect(() => {
        void workspaceId
        notice = ''
    })

    async function turn(which: WorkspaceMemorySwitch, on: boolean) {
        const id = workspaceId
        notice = ''
        // Letting chats leave the workspace is the only direction that asks: file text may travel with them.
        if (on && which === 'chatsOut' && !await alertConfirm(text.memoryChatsOutConfirm)) {
            epoch++
            return
        }
        const result = setWorkspaceMemorySwitch(id, which, on)
        if (result.ok === false) {
            notice = result.reason === 'memory-kept' ? text.memoryNewer : language.utility.library.skills.refusal[result.reason]
            epoch++
        }
    }
</script>

<h3 class="font-bold">{text.memoryHeading}</h3>
{#if locked}
    <p class="text-sm text-textcolor2" role="status" data-testid="workspace-memory-newer">{text.memoryNewer}</p>
{/if}
{#key epoch}
    <div class="flex flex-col gap-1">
        <CheckInput className="min-h-11" name={text.memoryPersonalIn} check={personalIn} disabled={locked} onChange={(on) => { void turn('personalIn', on) }} />
        <p class="text-sm text-textcolor2" data-testid="workspace-memory-personal-in-help">{text.memoryPersonalInHelp}</p>
    </div>
    <div class="flex flex-col gap-1">
        <CheckInput className="min-h-11" name={text.memoryChatsOut} check={chatsOut} disabled={locked} onChange={(on) => { void turn('chatsOut', on) }} />
        <p class="text-sm text-textcolor2" data-testid="workspace-memory-chats-out-help">{text.memoryChatsOutHelp}</p>
    </div>
{/key}
{#if notice}
    <p class="text-sm text-draculared" role="status" data-testid="workspace-memory-notice">{notice}</p>
{/if}

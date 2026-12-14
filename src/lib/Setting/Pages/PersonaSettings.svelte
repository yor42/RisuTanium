<script lang="ts">
    import { warnOnReject } from "src/ts/warnOnReject";
    import { language } from "src/lang";
    import BaseRoundedButton from "src/lib/UI/BaseRoundedButton.svelte";
    import Button from "src/lib/UI/GUI/Button.svelte";
    import Check from "src/lib/UI/GUI/CheckInput.svelte";
    import TextAreaInput from "src/lib/UI/GUI/TextAreaInput.svelte";
    import TextInput from "src/lib/UI/GUI/TextInput.svelte";
    import { alertConfirm, alertSelect } from "src/ts/alert";
    import { ALERT_SELECT_CANCEL } from "src/ts/alertCancel";
    import { useCharImageLookups } from "src/ts/media/charImageLookups";
    import { changeUserPersona, exportUserPersona, importUserPersona, saveUserPersona, selectUserImg } from "src/ts/persona";
    import Sortable from 'sortablejs/modular/sortable.core.esm.js';
    import { onDestroy, onMount } from "svelte";
    import { sleep, sortableOptions } from "src/ts/util";
    import { DBState } from 'src/ts/stores.svelte';
    import { v4 } from "uuid"

    // One hold per persona icon and one for the user icon; they end with the page.
    const lookups = useCharImageLookups()
    const uid = $props.id()

    let stb: Sortable = null
    let ele: HTMLDivElement = $state()
    let sorted = $state(0)
    let selectedId:string = null
    const createStb = () => {
        stb = Sortable.create(ele, {
            onStart: async () => {
                DBState.db.personas[DBState.db.selectedPersona].id ??= v4()
                selectedId = DBState.db.personas[DBState.db.selectedPersona].id
                saveUserPersona()
            },
            onEnd: async () => {
                let idx:number[] = []
                ele.querySelectorAll('[data-risu-idx]').forEach((e, i) => {
                    idx.push(parseInt(e.getAttribute('data-risu-idx')))
                })
                let newValue:{
                    personaPrompt:string
                    name:string
                    icon:string
                    note?:string
                    largePortrait?:boolean
                    id?:string
                }[] = []
                idx.forEach((i) => {
                    newValue.push(DBState.db.personas[i])
                })
                DBState.db.personas = newValue
                const selectedPersona = DBState.db.personas.findIndex((e) => e.id === selectedId)
                changeUserPersona(selectedPersona !== -1 ? selectedPersona : 0, 'noSave')
                try {
                    stb.destroy()
                } catch (error) {}
                sorted += 1
                await sleep(1)
                createStb()
            },
            ...sortableOptions
        })
    }

    onMount(createStb)

    onDestroy(() => {
        if(stb){
            try {
                stb.destroy()
            } catch (error) {}
        }
    })
</script>
<h2 class="mb-2 text-2xl font-bold mt-2">{language.persona}</h2>

{#key sorted}
<div class="p-4 rounded-md border-darkborderc border mb-2 flex-wrap flex gap-2 w-full max-w-full min-w-0" bind:this={ele}>
    {#each DBState.db.personas as persona, i}
        <button data-risu-idx={i} aria-label={(i === DBState.db.selectedPersona ? DBState.db.username : persona.name) || language.persona} aria-pressed={i === DBState.db.selectedPersona} onclick={() => {
            changeUserPersona(i)
        }}>
            {#if persona.icon === ''}
                <div class="rounded-md h-20 w-20 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor" class:ring-3={i === DBState.db.selectedPersona}></div>
            {:else}
                {#await warnOnReject('PersonaSettings: persona icon rejected', lookups.get('persona:' + i, persona.icon, 'css', { everySize: true }))}
                    <div class="rounded-md h-20 w-20 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor" class:ring-3={i === DBState.db.selectedPersona}></div>
                {:then im} 
                    <div class="rounded-md h-20 w-20 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor" style={im} class:ring-3={i === DBState.db.selectedPersona}></div>
                {:catch}
                    <div class="rounded-md h-20 w-20 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor" class:ring-3={i === DBState.db.selectedPersona}></div>
                {/await}
            {/if}
        </button>
    {/each}
    <div class="flex justify-center items-center ml-2 mr-2">
        <BaseRoundedButton
            label={language.add}
            onClick={async () => {
                const sel = parseInt(await alertSelect([language.createfromScratch, language.importCharacter], undefined, { cancel: ALERT_SELECT_CANCEL }))
                if(sel === 0){
                    DBState.db.personas.push({
                        name: 'New Persona',
                        icon: '',
                        personaPrompt: '',
                        note: '',
                        id: v4()
                    })
                    changeUserPersona(DBState.db.personas.length - 1)
                } else if(sel === 1){
                    await importUserPersona()
                }
            }}
            ><svg viewBox="0 0 24 24" width="1.2em" height="1.2em" aria-hidden="true"
                ><path
                fill="none"
                stroke="currentColor"
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M12 6v6m0 0v6m0-6h6m-6 0H6"
                /></svg
            >
        </BaseRoundedButton>
    </div>
</div>
{/key}

<div class="flex w-full items-starts rounded-md border-darkborderc border p-4 max-w-full flex-wrap">
    <div class="flex flex-col mt-4 mr-4">
        <button aria-label={language.chooseIconImage} onclick={() => {selectUserImg()}}>
            {#if DBState.db.userIcon === ''}
                <div class="rounded-md h-28 w-28 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor"></div>
            {:else}
                {#await warnOnReject('PersonaSettings: user icon rejected', lookups.get('user', DBState.db.userIcon, DBState.db.personas[DBState.db.selectedPersona].largePortrait ? 'lgcss' : 'css'))}
                    <div class="rounded-md h-28 w-28 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor"></div>
                {:then im} 
                    <div class="rounded-md h-28 w-28 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor" style={im}></div>
                {:catch}
                    <div class="rounded-md h-28 w-28 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor"></div>
                {/await}
            {/if}
        </button>
    </div>
    <div class="flex grow flex-col p-2 max-w-full">
        <span class="text-sm text-textcolor2" id="{uid}-name">{language.name}</span>
        <TextInput labelId="{uid}-name" marginBottom size="lg" placeholder={language.user} bind:value={DBState.db.username}/>
        <span class="text-sm text-textcolor2" id="{uid}-note">{language.note}</span>
        <TextInput labelId="{uid}-note" marginBottom size="lg" bind:value={DBState.db.userNote} placeholder={language.settingsPage.personaNotePlaceholder} />
        <span class="text-sm text-textcolor2" id="{uid}-description">{language.description}</span>
        <TextAreaInput labelId="{uid}-description" autocomplete="off" bind:value={DBState.db.personaPrompt} placeholder={language.settingsPage.personaPromptPlaceholder} />
        <div class="flex gap-2 mt-4 max-w-full flex-wrap">
            <Button onclick={exportUserPersona}>{language.export}</Button>
            <Button onclick={importUserPersona}>{language.import}</Button>

            <Button styled="danger" onclick={async () => {
                if(DBState.db.personas.length === 1){
                    return
                }
                const target = DBState.db.personas[DBState.db.selectedPersona]
                const selectedAtClick = DBState.db.selectedPersona
                const d = await alertConfirm(`${language.removeConfirm}${DBState.db.username || target.name}`)
                if(d){
                    const targetIndex = DBState.db.personas.indexOf(target)
                    if(targetIndex === -1 || DBState.db.personas.length <= 1){
                        return
                    }
                    // The live fields belong to the selected persona. If the selection did not
                    // move they are the target's own and go with it; a removal above the
                    // selection can leave the index over a different persona.
                    const selectedNow = DBState.db.personas[DBState.db.selectedPersona]
                    if(selectedNow && selectedNow !== target && DBState.db.selectedPersona !== selectedAtClick){
                        saveUserPersona()
                    }
                    let personas = DBState.db.personas
                    personas.splice(targetIndex, 1)
                    DBState.db.personas = personas
                    changeUserPersona(0, 'noSave')
                }
            }}>{language.remove}</Button>
            <!-- Function binding: binding an absent flag directly makes Svelte write `false` into the persona on mount. -->
            <Check label={language.largePortrait} bind:check={() => DBState.db.personas[DBState.db.selectedPersona].largePortrait ?? false, (v) => DBState.db.personas[DBState.db.selectedPersona].largePortrait = v}>{language.largePortrait}</Check>
        </div>
    </div>
</div>
<script lang="ts">
    import { alertError, alertMd } from "src/ts/alert";
    import { language } from "src/lang";
    import { fillLang } from "src/lang/fill";
    import { shareRealmCardData } from "src/ts/realm";
    import { realmModuleJson } from "src/ts/process/moduleUse";
    import { downloadPreset } from "src/ts/storage/database.svelte";
    import { DBState } from 'src/ts/stores.svelte';
    import { selectedCharID, ShowRealmFrameStore } from "src/ts/stores.svelte";
    import { getRealmUploadUrl } from "src/ts/realmUploadUrl";
    import { acceptRealmFrameMessage, realmFrameOrigin } from "src/ts/realmFrameMessage";
    import { sleep } from "src/ts/util";
    import { onDestroy, onMount } from "svelte";
    import { isUpstreamAccepted } from "src/ts/upstreamAgreement";
    import { get } from "svelte/store";
    import { backCloseHandler, registerBackHandler } from "src/ts/backHandlers";
    import { postToast } from "src/ts/toast/toastHost.svelte";
    import { XIcon } from "@lucide/svelte";

    // Read once, before the first render: a flag that started `true` and
    // was corrected in `onMount` would still mount the `<iframe>` (and start
    // loading realm.risuai.net) for one frame.
    const accepted = isUpstreamAccepted()

    const close =  () => {
        $ShowRealmFrameStore = ''
    }
    // Back does what the close button does. The effect reads no reactive state.
    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => Boolean(get(ShowRealmFrameStore)),
        snapshot: () => get(ShowRealmFrameStore),
        close,
    })))

    let iframe: HTMLIFrameElement = $state(null)
    let loadingStage = $state(0)
    let pongGot = false

    const realmOrigin = realmFrameOrigin()

    const pmfunc = (e:MessageEvent) => {
        // Only the upload iframe itself, at the Realm origin, is heard; a
        // refused message has no effect and leaves no trace.
        const message = acceptRealmFrameMessage(e, iframe?.contentWindow, realmOrigin)
        if(!message){
            return
        }
        if(message.type === 'filedata'){
            loadingStage = 2
        }
        if(message.type === 'pong'){
            pongGot = true
        }
        if(message.type === 'close'){
            close()
        }
        if(message.type === 'success'){
            alertMd(fillLang(language.alerts.realmUploadSuccess, { link: "```\nhttps://realm.risuai.net/character/" +  message.id + "\n```" }))
            if($ShowRealmFrameStore.startsWith('preset') || $ShowRealmFrameStore.startsWith('module')){
                //TODO, add preset edit
            }
            else if(DBState.db.characters[$selectedCharID].type === 'character'){
                loadingStage = 0
                DBState.db.characters[$selectedCharID].realmId = message.id
            }
            close()
        }
    }

    // An unanswered handshake gives up after about 15 s and sends nothing
    // after that; a destroyed frame sends nothing either, so closing it
    // mid-handshake neither pings a detached frame nor raises an alert.
    const PING_INTERVAL_MS = 300
    const PING_ATTEMPTS = 50
    let destroyed = false

    const waitPing = async (): Promise<'answered' | 'gaveUp' | 'stopped'> => {
        for(let attempt = 0; attempt < PING_ATTEMPTS && !pongGot; attempt++){
            if(destroyed){
                return 'stopped'
            }
            iframe.contentWindow.postMessage({
                type: 'ping'
            }, realmOrigin)
            await sleep(PING_INTERVAL_MS)
        }
        if(destroyed){
            return 'stopped'
        }
        return pongGot ? 'answered' : 'gaveUp'
    }

    onMount(async () => {
        if(!accepted){
            // No export, no listener, no iframe: closing here resets the
            // store the parent mounts this component on, so it unmounts
            // without ever having sent anything upstream.
            close()
            return
        }

        window.addEventListener('message', pmfunc)

        let data:{
            data: ArrayBuffer,
            name: ArrayBuffer
        } | null

        const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
            return new Uint8Array(bytes).buffer
        }
        
        if($ShowRealmFrameStore.startsWith('preset')){
            const predata = await downloadPreset(Number($ShowRealmFrameStore.split(':')[1]), 'return')
            if(predata.cancelled || !predata.buf){
                // Declined: nothing is built or posted.
                close()
                return
            }
            const encodedPredata = predata.buf
            const encodedPredataName = new TextEncoder().encode(predata.data.name + '.risup')
            data = {
                data: toArrayBuffer(encodedPredata),
                name: toArrayBuffer(encodedPredataName)
            }
        }
        else if($ShowRealmFrameStore.startsWith('module')){
            const payload = await realmModuleJson(Number($ShowRealmFrameStore.split(':')[1]))
            if(!payload){
                // The failure was already shown; closing posts nothing.
                close()
                return
            }
            const encodedPredata = new TextEncoder().encode(payload.json)
            const encodedPredataName = new TextEncoder().encode(payload.name + '.json')
            data = {
                data: toArrayBuffer(encodedPredata),
                name: toArrayBuffer(encodedPredataName)
            }
        }
        else{
            try{
                data = await shareRealmCardData()
            }
            catch(e){
                alertError(e)
                close()
                return
            }
            if(!data){
                // The export already showed its error; closing resets the
                // store without clearing that alert or posting a partial file.
                close()
                return
            }
        }

        if(iframe){
            const outcome = await waitPing()
            if(outcome === 'stopped'){
                return
            }
            if(outcome === 'gaveUp'){
                // Nothing was posted; the alert stays after the frame closes.
                alertError(language.errors.realmUploadNoAnswer)
                close()
                return
            }
            loadingStage = 1
            iframe.contentWindow.postMessage({
                type: 'filedata',
                buf: [data.data, data.name]
            }, realmOrigin, [data.data, data.name])
            if($ShowRealmFrameStore.startsWith('preset')){
                postToast({ kind: 'info', text: language.shareExportKeysLeftOut })
            }
        }
    })

    onDestroy(() => {
        destroyed = true
        window.removeEventListener('message', pmfunc)
    })
</script>

<div data-part="modal-realm-frame" class="top-0 left-0 z-50 fixed w-full h-full flex flex-col justify-center items-center text-textcolor bg-bgcolor">
    <div data-part="modal-header" class="bg-darkbg border-b border-b-darkborderc w-full flex p-2">
        <h1 data-part="modal-title" class="text-2xl font-bold max-w-full overflow-hidden whitespace-nowrap text-ellipsis">{language.uiCommon.uploadToRealm}</h1>
        <button type="button" aria-label={language.uiCommon.close} data-part="modal-close" class="risu-focus-ring flex size-11 shrink-0 items-center justify-center rounded-md text-textcolor hover:bg-selected/50 ml-auto" onclick={close}>
            <XIcon aria-hidden="true" />
        </button>
    </div>
    {#if loadingStage < 1}
    <div class="w-full flex justify-center items-center p-4 flex-1">
        <div class="loadmove"></div>
    </div>
    {/if}
    {#if accepted}
    <iframe bind:this={iframe}
        src={getRealmUploadUrl()}
        title={language.uiCommon.uploadFrameTitle} class="w-full flex-1" class:hidden={loadingStage < 1}
></iframe>
    {/if}
</div>

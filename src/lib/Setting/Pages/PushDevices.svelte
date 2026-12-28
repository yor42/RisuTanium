<script lang="ts">
    import { onMount } from 'svelte'
    import { language } from 'src/lang'
    import { alertConfirm, alertInput } from 'src/ts/alert'
    import { requestRescan } from 'src/ts/process/utility/schedules/remindRuntime'
    import { runRemindPass } from 'src/ts/process/utility/schedules/remindServerSync'
    import {
        checkPush, listPushDevices, pushBlocker, removePushDevice, renamePushDevice, testPushDevice, turnPushOff, turnPushOn,
        type PushChange, type PushDevice, type PushDeviceList, type PushTestResult,
    } from 'src/ts/push/pushClient'
    import { readPushMark } from 'src/ts/push/pushMark'
    import Button from 'src/lib/UI/GUI/Button.svelte'

    /** The server takes a name of at most this many code points. */
    const NAME_LIMIT = 60

    type Message = { text: string, tone: 'status' | 'alert' }

    let list = $state<PushDeviceList | null>(null)
    // The id of this browser's own device, from its mark; null while push is off here.
    let here = $state<string | null>(null)
    let blocker = $state(pushBlocker())
    let message = $state<Message | null>(null)
    let busy = $state(false)

    // An answer that arrives after a newer read started is dropped.
    let reads = 0
    async function reload(): Promise<void> {
        const mine = ++reads
        const next = await listPushDevices()
        if (mine !== reads) {
            return
        }
        list = next
        here = readPushMark()?.id ?? null
        blocker = pushBlocker()
    }

    // The list does not wait for the check, which can take as long as the browser's push service does.
    onMount(() => {
        void reload()
        void checkPush().then(reload)
    })

    const devices = $derived(list !== null && list.state === 'ok' ? list.devices : [])
    // With push on here and no row of its own to carry "Turn off", the button stands alone.
    const ownListed = $derived(devices.some((device) => device.id === here))

    /** `action` starts in the same turn as the press, which `turnPushOn` needs for the permission question. */
    async function act(action: () => Promise<Message | null>): Promise<void> {
        if (busy) {
            return
        }
        busy = true
        message = null
        try {
            message = await action()
        } catch (error) {
            console.error('Push: An action failed:', error)
            message = { text: language.pushNotices.saveFailed, tone: 'alert' }
        } finally {
            await reload()
            busy = false
        }
    }

    /** The server's reminders follow a change of the devices: the pass runs, then the reminder list is derived again. */
    function devicesChanged(): void {
        void runRemindPass().then(requestRescan)
    }

    function onTurnOn(): void {
        void act(async () => {
            const result = await turnPushOn()
            if (result.ok === true) {
                devicesChanged()
                return null
            }
            // A blocked permission and an unreadable server file have their own paragraph once the state is read again.
            if (result.reason === pushBlocker() || result.reason === 'unreadable') {
                return null
            }
            return { text: language.pushNotices[result.reason], tone: 'alert' }
        })
    }

    function onTurnOff(): void {
        void act(async () => {
            await turnPushOff()
            devicesChanged()
            return null
        })
    }

    /** A device that is gone, or a file that can't be read, shows in the list that is read next. */
    function changed(result: PushChange): Message | null {
        return result === 'failed' ? { text: language.pushNotices.saveFailed, tone: 'alert' } : null
    }

    function onRename(device: PushDevice): void {
        void act(async () => {
            const typed = await alertInput(language.pushNotices.renamePrompt, [], device.name, { cancel: '' })
            const name = [...typed.trim()].slice(0, NAME_LIMIT).join('')
            if (name === '' || name === device.name) {
                return null
            }
            const renamed = await renamePushDevice(device.id, name)
            devicesChanged()
            return changed(renamed)
        })
    }

    function onRemove(device: PushDevice): void {
        void act(async () => {
            if (!(await alertConfirm(language.pushNotices.removeConfirm(device.name)))) {
                return null
            }
            const removed = await removePushDevice(device.id)
            devicesChanged()
            return changed(removed)
        })
    }

    function testMessage(result: PushTestResult): Message {
        const texts = language.pushNotices
        switch (result) {
            case 'sent': return { text: texts.testSent, tone: 'status' }
            case 'gone': return { text: texts.testGone, tone: 'alert' }
            case 'signed-out': return { text: texts.testSignedOut, tone: 'alert' }
            case 'blocked': return { text: texts.testBlocked, tone: 'alert' }
            case 'busy': return { text: texts.testBusy, tone: 'alert' }
            case 'refused': return { text: texts.testRefused, tone: 'alert' }
            case 'unreachable': return { text: texts.testUnreachable, tone: 'alert' }
            case 'failed': return { text: texts.testFailed, tone: 'alert' }
        }
    }

    function onTest(device: PushDevice): void {
        void act(async () => testMessage(await testPushDevice(device.id, language.pushNotices.testText)))
    }
</script>

{#if list !== null && list.state !== 'no-push'}
    <div class="mt-8" role="group" aria-labelledby="push-devices-title" data-testid="push-devices">
        <h3 id="push-devices-title" class="mb-2 text-lg font-semibold">{language.pushNotices.title}</h3>
        <p class="mb-3 text-sm text-textcolor2">{language.pushNotices.about}</p>

        {#if list.state === 'unreadable'}
            <p class="mb-4 rounded-md border border-draculared p-3 text-textcolor" role="status" data-testid="push-unreadable">{language.pushNotices.unreadable}</p>
        {/if}

        {#if here !== null && !ownListed}
            <div class="mb-4">
                <Button className="min-h-11" styled="outlined" disabled={busy} onclick={onTurnOff}>{language.pluginsPage.bootLoadTurnOff}</Button>
            </div>
        {:else if here === null && list.state !== 'unreadable'}
            {#if blocker !== null}
                <p class="mb-4 text-textcolor" role="status" data-testid="push-blocker">{language.pushNotices[blocker]}</p>
            {:else}
                <div class="mb-4">
                    <Button className="min-h-11" disabled={busy} onclick={onTurnOn}>{language.pushNotices.turnOn}</Button>
                </div>
            {/if}
        {/if}

        {#if message !== null}
            <p class="mb-4 {message.tone === 'alert' ? 'text-draculared' : 'text-textcolor2'}" role={message.tone} data-testid="push-message">{message.text}</p>
        {/if}
        {#if list.state === 'failed'}
            <p class="mb-4 text-draculared" role="alert" data-testid="push-load-failed">{language.pushNotices.loadFailed}</p>
        {/if}

        {#if devices.length > 0}
            <ul class="flex flex-col gap-3">
                {#each devices as device (device.id)}
                    <li class="rounded-md border border-darkborderc p-3" data-testid="push-device">
                        <div role="group" aria-labelledby="push-device-{device.id}">
                            <p id="push-device-{device.id}" class="break-words text-textcolor">{device.name}</p>
                            {#if device.id === here}
                                <p class="text-sm text-textcolor" data-testid="push-device-here">{language.pushNotices.thisDevice}</p>
                            {/if}
                            <p class="text-sm text-textcolor2">{language.pushNotices.added(new Date(device.addedAt).toLocaleDateString())}</p>
                            <div class="mt-2 flex flex-wrap gap-2">
                                <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { onTest(device) }}>{language.pushNotices.test}</Button>
                                <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { onRename(device) }}>{language.chatShellRename}</Button>
                                {#if device.id === here}
                                    <Button className="min-h-11" styled="outlined" disabled={busy} onclick={onTurnOff}>{language.pluginsPage.bootLoadTurnOff}</Button>
                                {:else}
                                    <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { onRemove(device) }}>{language.remove}</Button>
                                {/if}
                            </div>
                        </div>
                    </li>
                {/each}
            </ul>
        {/if}
    </div>
{/if}

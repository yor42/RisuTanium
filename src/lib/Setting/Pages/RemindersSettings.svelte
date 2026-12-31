<script lang="ts">
    import { onMount, untrack } from 'svelte'
    import { language } from 'src/lang'
    import { openBatterySettings, readBatteryExempt } from 'src/ts/android/batteryHost'
    import { isAndroidPage } from 'src/ts/android/remindHost'
    import { openNotificationSettings } from 'src/ts/android/replyNotifications.svelte'
    import { alertConfirm } from 'src/ts/alert'
    import { readNotificationStatus, requestNotifications, type NotificationStatus } from 'src/ts/gui/notificationPermission'
    import { isMobile, isNodeServer } from 'src/ts/platform'
    import { getSavedConversation } from 'src/ts/process/utility/conversations/conversationStore'
    import { conversationTitle as shownTitle } from 'src/ts/process/utility/conversations/conversationTitle'
    import { askAboutBattery } from 'src/ts/process/utility/schedules/batteryNotice'
    import { canNotify } from 'src/ts/process/utility/schedules/pageCanNotify'
    import {
        countMissed, deleteRemind, dismissAllMissed, dismissRemind, listRemind, setSwitch, turnOnAgain,
        type RemindFailureReason, type RemindListEntry, type RemindListing,
    } from 'src/ts/process/utility/schedules/remindCommands'
    import { failureText, formatRemindDate, formatRemindTime, listedReasonText, missedReasonText } from 'src/ts/process/utility/schedules/remindCopy'
    import type { RemindCanNotify, RemindDerived } from 'src/ts/process/utility/schedules/remindDue'
    import { REMIND_MISSED_REASONS } from 'src/ts/process/utility/schedules/remindLedger'
    import { localZone, onRescanRequest, requestRescan } from 'src/ts/process/utility/schedules/remindRuntime'
    import { subscribeRemindChanges } from 'src/ts/process/utility/schedules/remindStore'
    import { readSchedules, type ScheduleView } from 'src/ts/process/utility/schedules/scheduleList'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from 'src/lib/UI/GUI/Button.svelte'
    import CheckInput from 'src/lib/UI/GUI/CheckInput.svelte'
    import ReminderEditor from 'src/lib/Utility/ReminderEditor.svelte'
    import ScheduledRunsSection from './ScheduledRunsSection.svelte'

    /** The list is derived again at least this often, so a due time that passes while the page is open changes its state. */
    const TICK_MS = 30 * 1000

    type Kind = RemindDerived['kind']
    const SECTION_ORDER: readonly Kind[] = ['upcoming', 'notified', 'missed', 'needs-confirmation', 'listed', 'newer', 'unreadable']

    function sectionLabel(kind: Kind): string {
        switch (kind) {
            case 'upcoming': return language.reminders.sectionUpcoming
            case 'notified': return language.reminders.sectionNotified
            case 'missed': return language.reminders.sectionMissed
            case 'needs-confirmation': return language.reminders.sectionNeedsConfirmation
            case 'listed': return language.reminders.sectionListedOnly
            case 'newer': return language.reminders.sectionNewer
            default: return language.reminders.sectionUnreadable
        }
    }

    let listing = $state<RemindListing | null>(null)
    let notify = $state<RemindCanNotify>({ ok: true })
    let permission = $state<NotificationStatus>('unsupported')
    let listUnreadable = $state(false)
    // The switch the person sees; each refresh puts the stored value back, so a refused change reads as unchanged.
    let switchOn = $state(true)
    let editingEntry = $state<RemindListEntry | null>(null)
    let actionError = $state('')
    let busy = $state(false)

    // A refresh that finishes after a newer one started is dropped, so a slow read never shows an older list.
    let refreshes = 0
    async function refresh(): Promise<void> {
        const mine = ++refreshes
        try {
            const next = await listRemind()
            if (mine !== refreshes) {
                return
            }
            notify = canNotify()
            permission = readNotificationStatus()
            listUnreadable = readSchedules(DBState.db.utilitySchedules).kind === 'container'
            listing = next
            switchOn = next.switchOn
        } catch (error) {
            console.error('Reminders: The list could not be read:', error)
        }
    }

    // A change to the list in this page, to the device's reminder records (also from another tab), a rescan after a command, and
    // the tick all derive the list again.
    $effect(() => {
        void DBState.db.utilitySchedules
        untrack(() => { void refresh() })
    })
    onMount(() => {
        const stops = [subscribeRemindChanges(() => { void refresh() }), onRescanRequest(() => { void refresh() })]
        const tick = setInterval(() => { void refresh() }, TICK_MS)
        return () => {
            clearInterval(tick)
            for (const stop of stops) {
                stop()
            }
        }
    })

    const entries = $derived(listing?.entries ?? [])
    /**
     * The item whose editor is open stays in the section it had when Edit was pressed. A move would build the editor again and
     * lose what was typed.
     */
    function sectionKind(entry: RemindListEntry): Kind {
        return editingEntry !== null && editingEntry.view.raw === entry.view.raw ? editingEntry.derived.kind : entry.derived.kind
    }

    const sections = $derived(SECTION_ORDER.map((kind) => ({
        kind,
        label: sectionLabel(kind),
        items: entries
            .filter((entry) => sectionKind(entry) === kind)
            .sort((a, b) => instantOf(a.derived) - instantOf(b.derived) || a.view.index - b.view.index),
    })).filter((section) => section.items.length > 0))
    const missedCount = $derived(entries.filter((entry) => entry.view.status === 'readable' && entry.derived.kind === 'missed').length)
    const missedWhileOff = $derived(entries.filter((entry) => entry.derived.kind === 'missed' && entry.derived.reason === REMIND_MISSED_REASONS.remindersOff).length)
    const recordsUnreadable = $derived(listing !== null && (listing.snapshot.mode === 'unreadable' || listing.ledgerUnreadable))
    const canAllowNotifications = $derived(
        notify.ok === false && notify.reason === 'host' && isNodeServer && !isMobile && typeof isSecureContext !== 'undefined' && isSecureContext && permission === 'default',
    )

    const server = $derived(listing?.server)
    // A server that cannot read its file sends nothing, so it names no device and takes nothing away from what this page says.
    const reminderDevices = $derived(server === undefined || server.unreadable ? [] : server.devices)
    const serverSends = $derived(server !== undefined && server.push && !server.unreadable)

    const android = isAndroidPage()

    // True only while the host says the app is not exempt from battery optimization; an unknown state shows nothing.
    let batteryHeld = $state(false)
    onMount(() => {
        if (!android) {
            return
        }
        let reads = 0
        async function read(): Promise<void> {
            const mine = ++reads
            const exempt = await readBatteryExempt()
            if (mine === reads) {
                batteryHeld = exempt === false
            }
        }
        // The person changes the setting outside the app, so it is read again each time the page is shown.
        const onShown = (): void => {
            if (document.visibilityState === 'visible') {
                void read()
            }
        }
        document.addEventListener('visibilitychange', onShown)
        void read()
        return () => { document.removeEventListener('visibilitychange', onShown) }
    })

    function needsNotificationSettings(derived: RemindDerived): boolean {
        return android && derived.kind === 'missed' && derived.reason === REMIND_MISSED_REASONS.notificationsOff
    }

    function instantOf(derived: RemindDerived): number {
        return 'instant' in derived ? derived.instant : Number.MAX_SAFE_INTEGER
    }

    function conversationTitle(entry: RemindListEntry): string {
        const found = entry.fields === null ? undefined : getSavedConversation(entry.fields.conversationId)
        if (entry.fields === null || found === undefined) {
            return language.reminders.conversationDeleted
        }
        return shownTitle(found) || language.reminders.untitledConversation
    }

    function zoneLine(entry: RemindListEntry): string | null {
        const fields = entry.fields
        if (fields === null || fields.zone === undefined) {
            return null
        }
        const here = localZone()
        return fields.zone === here ? language.reminders.madeIn(fields.zone) : language.reminders.madeInNow(fields.zone, formatRemindTime(fields.h, fields.m))
    }

    function stateNote(derived: RemindDerived): string | null {
        switch (derived.kind) {
            case 'upcoming':
                if (derived.remindersOff) {
                    return language.reminders.upcomingRemindersOff
                }
                if (derived.notificationsOff) {
                    return language.reminders.upcomingNotificationsOff
                }
                return derived.onlyHere ? language.reminders.upcomingOnlyHere : null
            case 'listed': return listedReasonText(derived.reason)
            case 'needs-confirmation': return language.reminders.needsConfirmationNote
            case 'missed': return missedReasonText(derived.cause, derived.reason)
            case 'newer': return language.reminders.newerNote
            case 'unreadable': return language.reminders.unreadableNote
            default: return null
        }
    }

    // A reminder the server holds as deleted takes no new version.
    function canEdit(entry: RemindListEntry): boolean {
        const { derived } = entry
        return entry.view.status === 'readable' && derived.kind !== 'notified' && !(derived.kind === 'listed' && derived.reason === 'deleted')
    }

    function onEdit(entry: RemindListEntry): void {
        if (editingEntry?.view.raw !== entry.view.raw) {
            editingEntry = entry
        }
    }

    // A save that ends after another item's editor was opened leaves that editor open.
    function closeEditor(raw: ScheduleView['raw']): void {
        if (editingEntry?.view.raw === raw) {
            editingEntry = null
        }
    }

    async function run(action: () => Promise<{ ok: boolean, reason?: RemindFailureReason }>): Promise<void> {
        if (busy) {
            return
        }
        busy = true
        actionError = ''
        try {
            const result = await action()
            if (result.ok === false && result.reason !== undefined) {
                actionError = failureText({ reason: result.reason })
            }
        } catch (error) {
            console.error('Reminders: An action failed:', error)
            actionError = language.reminders.failGeneric
        } finally {
            busy = false
            // Not awaited: a list that is slow to answer must not hold the press or the question that follows it.
            void refresh()
        }
    }

    type Removal = { ok: boolean, reason?: RemindFailureReason }

    /**
     * Runs a delete of `count` reminders. Where the server cannot take it, the person decides whether to delete anyway. Answers
     * `count-changed` to the caller, which asks about the new count.
     */
    async function removeAsking(count: number, remove: () => Promise<Removal>, removeAnyway: () => Promise<Removal>): Promise<RemindFailureReason | null> {
        async function press(action: () => Promise<Removal>): Promise<RemindFailureReason | null> {
            let held: RemindFailureReason | null = null
            await run(async () => {
                const result = await action()
                if (result.ok === false && (result.reason === 'server-not-told' || result.reason === 'count-changed')) {
                    held = result.reason
                    return { ok: true }
                }
                return result
            })
            return held
        }

        const first = await press(remove)
        if (first !== 'server-not-told') {
            return first
        }
        return (await alertConfirm(language.reminders.deleteAnyway(count))) ? await press(removeAnyway) : null
    }

    async function onSwitch(on: boolean): Promise<void> {
        await run(() => setSwitch(on))
        if (on) {
            void askAboutBattery()
        }
    }

    async function onAllowNotifications(): Promise<void> {
        await requestNotifications()
        requestRescan()
        await refresh()
    }

    async function onTurnOnAgain(entry: RemindListEntry): Promise<void> {
        await run(() => turnOnAgain(entry.view))
    }

    async function onDelete(entry: RemindListEntry): Promise<void> {
        if (!(await alertConfirm(language.reminders.deleteConfirm))) {
            return
        }
        await removeAsking(1, () => deleteRemind(entry.view), () => deleteRemind(entry.view, { anyway: true }))
    }

    // The yes to "delete anyway" deletes: without the server, a miss may no longer read as Missed, which Dismiss requires.
    async function onDismiss(entry: RemindListEntry): Promise<void> {
        await removeAsking(1, () => dismissRemind(entry.view), () => deleteRemind(entry.view, { anyway: true }))
    }

    // The count the person confirmed must be the count removed: when it changed meanwhile, the new count is asked about.
    async function onDismissAll(): Promise<void> {
        let count = missedCount
        for (let round = 0; round < 3 && count > 0; round++) {
            if (!(await alertConfirm(language.reminders.dismissAllConfirm(count)))) {
                return
            }
            const held = await removeAsking(count, () => dismissAllMissed(count), () => dismissAllMissed(count, undefined, { anyway: true }))
            if (held !== 'count-changed') {
                return
            }
            count = await countMissed()
        }
    }
</script>

<h2 class="mb-2 text-2xl font-bold mt-2">{language.reminders.title}</h2>
{#if batteryHeld}
    <p class="mb-2 text-textcolor2" data-testid="reminders-battery">{language.reminders.batteryNote}</p>
    <div class="mb-4">
        <Button className="min-h-11" styled="outlined" onclick={openBatterySettings}>{language.reminders.openAppSettings}</Button>
    </div>
{/if}
<h3 class="mb-2 text-lg font-semibold">{language.scheduledRuns.remindersHeading}</h3>

<div class="mb-4">
    <CheckInput bind:check={switchOn} name={language.reminders.switchLabel} onChange={(on) => { void onSwitch(on) }} />
</div>

{#if recordsUnreadable}
    <p class="mb-4 rounded-md border border-draculared p-3 text-textcolor" role="status" data-testid="reminders-unreadable-banner">{language.reminders.unreadableBanner}</p>
{/if}
{#if listUnreadable}
    <p class="mb-4 rounded-md border border-draculared p-3 text-textcolor" role="status" data-testid="reminders-list-banner">{language.reminders.listUnreadableBanner}</p>
{/if}

{#if reminderDevices.length > 0}
    <p class="mb-2 break-words text-textcolor2" data-testid="reminders-sent-to">{language.reminders.sentTo(reminderDevices.join(' · '))}</p>
{/if}
{#if server?.unreadable}
    <p class="mb-4 rounded-md border border-draculared p-3 text-textcolor" role="status" data-testid="reminders-server-banner">{language.reminders.serverUnreadable}</p>
{/if}
{#if notify.ok === false}
    {#if !serverSends}
        <p class="mb-2 text-textcolor2" data-testid="reminders-cannot-notify">{listedReasonText(notify.reason)}</p>
    {/if}
{:else if notify.denied}
    <p class="mb-2 text-textcolor2" data-testid="reminders-notifications-off">{language.reminders.notificationsOffNote}</p>
    {#if android}
        <div class="mb-4">
            <Button className="min-h-11" styled="outlined" onclick={openNotificationSettings}>{language.reminders.openNotificationSettings}</Button>
        </div>
    {/if}
{/if}
{#if canAllowNotifications}
    <div class="mb-4">
        <Button className="min-h-11" styled="outlined" onclick={() => { void onAllowNotifications() }}>{language.reminders.allowNotifications}</Button>
    </div>
{/if}
{#if missedWhileOff > 0}
    <p class="mb-4 text-textcolor2" data-testid="reminders-missed-while-off">{language.reminders.missedWhileOff(missedWhileOff)}</p>
{/if}

{#if actionError !== ''}
    <p class="mb-4 text-draculared" role="alert" data-testid="reminders-action-error">{actionError}</p>
{/if}

{#if listing !== null && entries.length === 0}
    <p class="text-textcolor2 mb-4" data-testid="reminders-empty">{language.reminders.empty}</p>
{/if}

{#each sections as section (section.kind)}
    <section class="mb-6" aria-labelledby="reminders-section-{section.kind}" data-testid="reminders-section-{section.kind}">
        <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 id="reminders-section-{section.kind}" class="text-lg font-semibold">{section.label}</h3>
            {#if section.kind === 'missed' && missedCount > 0}
                <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { void onDismissAll() }}>{language.reminders.dismissAll}</Button>
            {/if}
        </div>
        <ul class="flex flex-col gap-3">
            {#each section.items as entry (entry.fields?.id ?? `entry-${entry.view.index}`)}
                {@const fields = entry.fields}
                {@const note = stateNote(entry.derived)}
                {@const zone = zoneLine(entry)}
                <li class="rounded-md border border-darkborderc p-3" data-testid="reminder-item">
                    {#if fields !== null}
                        <p class="whitespace-pre-wrap break-words" data-testid="reminder-item-text">{fields.text}</p>
                        <p class="text-sm text-textcolor2 break-words" data-testid="reminder-item-conversation">{conversationTitle(entry)}</p>
                        <p class="text-sm text-textcolor2" data-testid="reminder-item-due">{formatRemindDate(fields.date)}, {formatRemindTime(fields.h, fields.m)}</p>
                        {#if zone !== null}
                            <p class="text-sm text-textcolor2" data-testid="reminder-item-zone">{zone}</p>
                        {/if}
                    {/if}
                    {#if note !== null}
                        <p class="text-sm text-textcolor2" data-testid="reminder-item-note">{note}</p>
                    {/if}
                    <div class="mt-2 flex flex-wrap gap-2">
                        {#if needsNotificationSettings(entry.derived)}
                            <Button className="min-h-11" styled="outlined" onclick={openNotificationSettings}>{language.reminders.openNotificationSettings}</Button>
                        {/if}
                        {#if canEdit(entry)}
                            <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { onEdit(entry) }}>{language.reminders.edit}</Button>
                        {/if}
                        {#if entry.derived.kind === 'needs-confirmation'}
                            <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { void onTurnOnAgain(entry) }}>{language.reminders.turnOnAgain}</Button>
                        {/if}
                        {#if entry.derived.kind === 'upcoming' && entry.derived.onlyHere}
                            <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { void onTurnOnAgain(entry) }}>{language.reminders.sendToAll}</Button>
                        {/if}
                        {#if entry.derived.kind === 'missed' && entry.view.status === 'readable'}
                            <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { void onDismiss(entry) }}>{language.reminders.dismiss}</Button>
                        {:else}
                            <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { void onDelete(entry) }}>{language.reminders.delete}</Button>
                        {/if}
                    </div>
                    {#if editingEntry !== null && editingEntry.view.raw === entry.view.raw && fields !== null}
                        <div class="mt-3">
                            <ReminderEditor
                                conversationId={fields.conversationId}
                                editing={{ view: entry.view, fields }}
                                onclose={() => { closeEditor(entry.view.raw) }}
                                onsaved={() => { void refresh() }}
                            />
                        </div>
                    {/if}
                </li>
            {/each}
        </ul>
    </section>
{/each}

<ScheduledRunsSection />

<script lang="ts">
    import { language } from 'src/lang'
    import { getSavedConversation } from 'src/ts/process/utility/conversations/conversationStore'
    import { readReminderCards, type ReminderCard, type ReminderCardsRead } from 'src/ts/process/utility/conversations/reminderCards'
    import type { CardStanding } from 'src/ts/process/utility/conversations/reminderCardView'
    import { escapeBidiControls } from 'src/ts/process/mcp/bidiEscape'
    import {
        confirmReminderCard, dismissReminderCard, readCardView, type CardRef,
    } from 'src/ts/process/utility/schedules/remindCardCommands'
    import { cardFailureText, formatRemindDate, formatRemindTime } from 'src/ts/process/utility/schedules/remindCopy'
    import type { RemindDerived } from 'src/ts/process/utility/schedules/remindDue'
    import { isAndroidTransport } from 'src/ts/storage/tauriByteTransport'
    import { SettingsMenuIndex, settingsOpen } from 'src/ts/stores.svelte'
    import ReminderEditor from './ReminderEditor.svelte'

    interface Props {
        /** The saved conversation the assistant turn belongs to. */
        conversationId: string
        /** The stored id of the assistant turn whose cards this shows. */
        turnId: string
        /** Changes whenever the stored turn may have changed (a run ended), so the cards are read again. */
        refreshKey?: string
    }
    let { conversationId, turnId, refreshKey = '' }: Props = $props()

    interface Row {
        card: ReminderCard
        standing: CardStanding
        derived: RemindDerived | null
    }

    // The Settings page of reminders, by its menu index.
    const REMINDERS_SETTINGS_INDEX = 21

    const android = isAndroidTransport()
    let read = $state<ReminderCardsRead>({ kind: 'none' })
    let rows = $state<Row[]>([])
    let version = $state(0)
    let busyN = $state<number | null>(null)
    let editingN = $state<number | null>(null)
    let failures = $state<Record<number, string>>({})

    function loadStored(): ReminderCardsRead {
        const conversation = getSavedConversation(conversationId)
        const turn = conversation?.turns.find((candidate) => candidate.id === turnId && candidate.role === 'assistant')
        return turn === undefined ? { kind: 'none' } : readReminderCards(turn)
    }

    // Read again after an outcome, a run and a change of the stored turn; the list state comes from the reminder list each time.
    $effect(() => {
        void version
        void refreshKey
        const found = loadStored()
        let live = true
        read = found
        if (found.kind !== 'cards') {
            rows = []
            return
        }
        Promise.all(found.cards.map(async (card): Promise<Row> => {
            const view = await readCardView(card)
            return { card, standing: { outcome: view.outcome, item: view.item, listedOnly: view.listedOnly }, derived: view.derived }
        })).then((next) => {
            if (live) {
                rows = next
            }
        }).catch((error: unknown) => {
            console.error('Reminders: A reminder card could not be read:', error)
        })
        return () => { live = false }
    })

    const refOf = (card: ReminderCard): CardRef => ({ conversationId, turnId, n: card.n })
    const pendingLike = (row: Row): boolean => row.standing.outcome === 'pending' || row.standing.outcome === 'expired'

    function setFailure(n: number, text: string): void {
        failures = { ...failures, [n]: text }
    }

    async function confirm(card: ReminderCard): Promise<void> {
        if (busyN !== null) {
            return
        }
        busyN = card.n
        setFailure(card.n, '')
        try {
            const result = await confirmReminderCard(refOf(card))
            if (result.ok === false) {
                setFailure(card.n, cardFailureText(result))
            }
        } catch (error) {
            console.error('Reminders: A reminder card could not be confirmed:', error)
            setFailure(card.n, language.reminders.failGeneric)
        } finally {
            busyN = null
            version++
        }
    }

    function dismiss(card: ReminderCard): void {
        setFailure(card.n, '')
        try {
            const result = dismissReminderCard(refOf(card))
            if (result.ok === false) {
                setFailure(card.n, cardFailureText(result))
            }
        } catch (error) {
            console.error('Reminders: A reminder card could not be dismissed:', error)
            setFailure(card.n, language.reminders.failGeneric)
        }
        version++
    }

    function openRemindersSettings(): void {
        SettingsMenuIndex.set(REMINDERS_SETTINGS_INDEX)
        settingsOpen.set(true)
    }

    /** The state words of a card and whether it needs the Settings link. */
    function stateOf(row: Row): { text: string, needsOn: boolean } {
        switch (row.standing.outcome) {
            case 'pending': return { text: language.reminders.cardPending, needsOn: false }
            case 'expired': return { text: language.reminders.cardExpired, needsOn: false }
            case 'dismissed': return { text: language.reminders.cardDismissed, needsOn: false }
            case 'confirmed-removed': return { text: language.reminders.cardRemoved, needsOn: false }
            case 'confirmed': {
                const derived = row.derived
                if (derived === null) {
                    return { text: row.standing.listedOnly ? language.reminders.cardConfirmedState(language.reminders.sectionListedOnly) : language.reminders.cardConfirmed, needsOn: false }
                }
                switch (derived.kind) {
                    case 'upcoming': return { text: language.reminders.cardConfirmed, needsOn: false }
                    case 'notified': return { text: language.reminders.cardConfirmedState(language.reminders.sectionNotified), needsOn: false }
                    case 'listed': return { text: language.reminders.cardConfirmedState(language.reminders.sectionListedOnly), needsOn: false }
                    case 'missed': return { text: language.reminders.cardConfirmedState(language.reminders.sectionMissed), needsOn: false }
                    case 'needs-confirmation': return { text: language.reminders.cardNeedsTurningOn, needsOn: true }
                    case 'newer': return { text: language.reminders.cardConfirmedState(language.reminders.sectionNewer), needsOn: false }
                    case 'unreadable': return { text: language.reminders.cardConfirmedState(language.reminders.sectionUnreadable), needsOn: false }
                }
            }
        }
    }

    /** The due time as the list holds it (an Edit wins over the card), in the person's locale, with the zone it was made in. */
    function whenOf(row: Row): string {
        const due = row.standing.item ?? row.card
        const zone = row.standing.item?.zone ?? row.card.zone
        return `${formatRemindDate(due.date)} ${formatRemindTime(due.h, due.m)} (${escapeBidiControls(zone)})`
    }
</script>

{#if read.kind === 'newer'}
    <p class="mt-2 rounded-md border border-darkborderc bg-bgcolor px-3 py-2 text-sm text-textcolor2" data-testid="reminder-card-newer">{language.reminders.sectionNewer}</p>
{:else if rows.length > 0}
    <div class="mt-2 flex flex-col gap-2" role="group" aria-label={language.reminders.cardGroup} data-testid="reminder-cards">
        {#each rows as row (row.card.n)}
            {@const shown = stateOf(row)}
            <div class="rounded-md border border-darkborderc bg-bgcolor px-3 py-2 text-sm" data-testid="reminder-card" aria-busy={busyN === row.card.n}>
                <!-- Card text is plain text only; bidi controls are escaped and it is never parsed as markup. -->
                <div class="whitespace-pre-wrap break-words text-textcolor" data-testid="reminder-card-text">{escapeBidiControls(row.card.text)}</div>
                <div class="text-textcolor2" data-testid="reminder-card-when">{whenOf(row)}</div>
                <div class="flex flex-wrap items-center gap-2 text-textcolor2" data-testid="reminder-card-state">
                    <span>{shown.text}</span>
                    {#if shown.needsOn}
                        <button class="min-h-11 text-textcolor underline risu-focus-ring" data-testid="reminder-card-open-settings" onclick={openRemindersSettings}>{language.reminders.cardOpenSettings}</button>
                    {/if}
                </div>
                {#if android && (pendingLike(row) || row.standing.outcome === 'confirmed')}
                    <div class="text-textcolor2" data-testid="reminder-card-android-note">{language.reminders.cardAndroidNote}</div>
                {/if}
                {#if failures[row.card.n]}
                    <p class="text-draculared" role="alert" data-testid="reminder-card-error">{failures[row.card.n]}</p>
                {/if}
                {#if pendingLike(row)}
                    <div class="mt-1 flex flex-wrap gap-2">
                        {#if row.standing.outcome === 'pending'}
                            <button
                                class="min-h-11 rounded-md border border-darkborderc bg-darkbutton px-4 py-2 text-md text-textcolor shadow-xs transition-colors duration-200 hover:bg-selected risu-focus-ring"
                                class:opacity-50={busyN !== null}
                                class:cursor-not-allowed={busyN !== null}
                                disabled={busyN !== null}
                                aria-label={language.reminders.cardConfirmLabel(row.card.n)}
                                data-testid="reminder-card-confirm"
                                onclick={() => { void confirm(row.card) }}
                            >{busyN === row.card.n ? language.reminders.cardConfirming : language.reminders.cardConfirm}</button>
                        {/if}
                        <button
                            class="min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-md text-textcolor2 shadow-xs transition-colors duration-200 hover:bg-darkbg risu-focus-ring"
                            class:opacity-50={busyN !== null}
                            class:cursor-not-allowed={busyN !== null}
                            disabled={busyN !== null}
                            aria-label={language.reminders.cardEditLabel(row.card.n)}
                            data-testid="reminder-card-edit"
                            onclick={() => { editingN = editingN === row.card.n ? null : row.card.n }}
                        >{language.reminders.edit}</button>
                        <button
                            class="min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-md text-textcolor2 shadow-xs transition-colors duration-200 hover:bg-darkbg risu-focus-ring"
                            class:opacity-50={busyN !== null}
                            class:cursor-not-allowed={busyN !== null}
                            disabled={busyN !== null}
                            aria-label={language.reminders.cardDismissLabel(row.card.n)}
                            data-testid="reminder-card-dismiss"
                            onclick={() => { dismiss(row.card) }}
                        >{language.reminders.dismiss}</button>
                    </div>
                {/if}
                {#if editingN === row.card.n && pendingLike(row)}
                    <div class="mt-2">
                        <ReminderEditor
                            conversationId={conversationId}
                            card={{ ref: refOf(row.card), values: { text: row.card.text, date: row.card.date, h: row.card.h, m: row.card.m } }}
                            onclose={() => { editingN = null }}
                            onsaved={() => { version++ }}
                        />
                    </div>
                {/if}
            </div>
        {/each}
    </div>
{/if}

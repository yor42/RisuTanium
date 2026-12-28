<script lang="ts">
    import { tick } from 'svelte'
    import { language } from 'src/lang'
    import { fillLang } from 'src/lang/fill'
    import { getSavedConversation } from 'src/ts/process/utility/conversations/conversationStore'
    import { readOnlyReason } from 'src/ts/process/utility/conversations/conversationModel'
    import { coldStubChatCount } from 'src/ts/process/coldCharacter'
    import { IRIS_DELETE_TOOL, readIrisCardShapes, type DecidedIrisItem, type IrisCardsRead, type IrisLeftReason } from 'src/ts/process/utility/conversations/irisCards'
    import { lifecycleSubjectState } from 'src/ts/iris/irisLifecycleState'
    import { irisUndoSignal } from 'src/ts/iris/irisUndoSignal.svelte'
    import type { IrisUndoState } from 'src/ts/iris/irisUndoState'
    import { escapeForApproval } from 'src/ts/process/mcp/risuaccess/writeApproval'
    import type { IrisCardRead } from 'src/ts/iris/irisCardLive'
    import type { IrisCard } from 'src/ts/iris/irisCardView'
    import { changeCharOrAlert } from 'src/ts/characterPick'
    import { DBState, selIdState } from 'src/ts/stores.svelte'
    import IrisProposalCard from 'src/lib/Others/IrisProposalCard.svelte'
    import IrisLifecycleCard from 'src/lib/Utility/IrisLifecycleCard.svelte'
    import IrisOwnedCard from 'src/lib/Utility/IrisOwnedCard.svelte'

    interface Props {
        /** The saved conversation the assistant turn belongs to. */
        conversationId: string
        /** The stored id of the assistant turn whose suggestion cards this shows. */
        turnId: string
        /** Changes whenever the stored turn may have changed (a run ended), so the cards are read again. */
        refreshKey?: string
        /** Whether a run of this conversation is in flight; Apply waits for it. */
        running?: boolean
    }
    let { conversationId, turnId, refreshKey = '', running = false }: Props = $props()

    type Row =
        | { n: number, kind: 'newer' }
        | { n: number, kind: 'decided', text: string }
        | { n: number, kind: 'pending', read: IrisCardRead, chaId: string, selected: boolean, tool: string, canOpen: boolean, moduleId: string, left?: IrisLeftReason }

    let rows = $state.raw<Row[]>([])
    let version = $state(0)
    let busyN = $state<number | null>(null)
    let notOpenN = $state<Record<number, boolean>>({})
    /** Whether the saved conversation is read-only: the store refuses a card outcome there, so Apply and Discard are not offered. */
    let readOnly = $state(false)
    /** Whether a limit refused a suggestion of this reply. */
    let full = $state(false)
    const uid = $props.id()
    /** The decided items that hold old values, whose Undo follows the live values. */
    let undoItems = $state.raw<{ n: number, item: DecidedIrisItem }[]>([])
    /** The live-state reader, loaded once a card holds old values: it reads the Studio preset adapter, which this list does not load by itself. */
    let readUndoState = $state.raw<((item: DecidedIrisItem) => IrisUndoState | null) | null>(null)
    /** The card whose Undo press is in progress. */
    let undoingN = $state<number | null>(null)
    /** The card whose last Undo press failed, until the cards are read again. */
    let undoFailedN = $state<number | null>(null)

    const undoStates = $derived.by(() => {
        void irisUndoSignal()
        const states: Record<number, IrisUndoState | null> = {}
        for (const { n, item } of undoItems) {
            states[n] = readUndoState?.(item) ?? null
        }
        return states
    })
    // A string, so the cards are read again only when a state changes and not on every edit of a watched value.
    const undoKey = $derived(Object.entries(undoStates).join(';'))

    function loadStored(): IrisCardsRead {
        const turn = getSavedConversation(conversationId)?.turns.find((candidate) => candidate.id === turnId && candidate.role === 'assistant')
        return turn === undefined ? { kind: 'none' } : readIrisCardShapes(turn)
    }

    async function decidedText(item: DecidedIrisItem): Promise<string> {
        const { irisCardOutcomeText } = await import('src/ts/process/utility/conversations/irisCardNote')
        return irisCardOutcomeText(item) ?? ''
    }

    // Read again after a tap, a run, an Undo of any card and a change of the stored turn, of the selected character or of where a
    // card with old values stands; every pending card is rebuilt from the stored item against the live character, so an edit made
    // elsewhere shows without a reload.
    $effect(() => {
        void version
        void refreshKey
        void selIdState.selId
        void irisUndoSignal()
        void undoKey
        undoFailedN = null
        const saved = getSavedConversation(conversationId)
        readOnly = saved !== undefined && readOnlyReason(saved) !== null
        const found = loadStored()
        full = found.kind === 'items' && found.full === true
        let current = true
        const held = found.kind !== 'items' ? [] : found.items.flatMap((shape) => shape.kind === 'decided' && shape.item.undo !== undefined ? [{ n: shape.n, item: shape.item }] : [])
        undoItems = held
        if (held.length > 0 && readUndoState === null) {
            void import('src/ts/iris/irisUndoState').then((module) => {
                readUndoState = module.undoStateOf
            }).catch((error: unknown) => {
                console.error('Iris: Undo could not be offered:', error)
            })
        }
        if (found.kind === 'none') {
            rows = []
            return
        }
        if (found.kind === 'newer') {
            rows = [{ n: 0, kind: 'newer' }]
            return
        }
        // Read synchronously so the effect tracks the library slots a decided create or delete card is about (its live text).
        for (const shape of found.items) {
            if (shape.kind === 'decided') {
                void lifecycleSubjectState(shape.item, DBState.db.characters ?? [])
            }
        }
        Promise.all(found.items.map(async (shape): Promise<Row> => {
            if (shape.kind === 'unknown') {
                return { n: shape.n, kind: 'newer' }
            }
            if (shape.kind === 'decided') {
                return { n: shape.n, kind: 'decided', text: await decidedText(shape.item) }
            }
            const live = await import('src/ts/iris/irisCardLive')
            const read = await live.readIrisCard(conversationId, turnId, shape.n)
            // A lifecycle card carries its own selection (a delete) or has no character (a new one), and a settings or persona card names
            // none, so only a field card is classified here.
            // A module card opens the character it was proposed through, unless that character is gone or private.
            const target = shape.item.target
            const chaId = target.k === 'character' ? target.id : target.k === 'module' ? target.cha : ''
            const holder = target.k === 'character' && read.kind === 'live' ? live.holderOf(chaId) : null
            const moduleHolder = target.k === 'module' ? live.holderOf(chaId) : null
            const canOpen = moduleHolder !== null && moduleHolder.kind !== 'gone' && !(moduleHolder.kind === 'resident' && moduleHolder.owner.license === 'private')
            return { n: shape.n, kind: 'pending', read, chaId, selected: read.kind === 'live-delete' ? read.selected : holder !== null && holder.kind !== 'gone' && holder.selected, tool: shape.item.tool, canOpen, moduleId: target.k === 'module' ? target.id : '', left: shape.item.left }
        })).then((next) => {
            if (current) {
                rows = next
            }
        }).catch((error: unknown) => {
            console.error('Iris: A suggestion card could not be read:', error)
        })
        return () => {
            current = false
        }
    })

    // Leaving the turn drops its cached cards, so a card seen again starts with no tick.
    $effect(() => {
        return () => {
            void import('src/ts/iris/irisCardLive').then((live) => { live.evictIrisCards(conversationId, turnId) }).catch(() => {})
        }
    })

    function cardOf(read: Extract<IrisCardRead, { kind: 'live' }>, n: number): IrisCard {
        return Object.freeze({ proposal: read.proposal, state: busyN === n ? 'applying' as const : 'pending' as const, message: '' })
    }

    async function apply(n: number): Promise<void> {
        if (busyN !== null) {
            return
        }
        busyN = n
        try {
            const { applyHybridCard } = await import('src/ts/iris/irisCardApply')
            const result = await applyHybridCard(conversationId, turnId, n)
            notOpenN = { ...notOpenN, [n]: result.kind === 'not-open' }
        } catch (error) {
            console.error('Iris: A suggestion could not be applied:', error)
        } finally {
            busyN = null
            version++
        }
    }

    async function discard(n: number): Promise<void> {
        if (busyN !== null && busyN !== n) {
            return
        }
        try {
            const { discardHybridCard } = await import('src/ts/iris/irisCardApply')
            await discardHybridCard(conversationId, turnId, n)
        } catch (error) {
            console.error('Iris: A suggestion could not be discarded:', error)
        }
        version++
    }

    async function undo(n: number, button: HTMLButtonElement): Promise<void> {
        if (undoingN !== null) {
            return
        }
        const line = button.closest<HTMLElement>('[data-part="utility-iris-card-state"]')
        const hadFocus = document.activeElement === button
        // The list is reused for another turn when the chat changes, so the press keeps the turn it was made on.
        const pressedConversation = conversationId
        const pressedTurn = turnId
        const sameTurn = (): boolean => conversationId === pressedConversation && turnId === pressedTurn
        undoingN = n
        let failed = false
        try {
            const { undoHybridCard } = await import('src/ts/iris/irisCardApply')
            failed = await undoHybridCard(pressedConversation, pressedTurn, n) === 'failed'
        } catch (error) {
            console.error('Iris: A suggestion could not be undone:', error)
            failed = true
        }
        undoingN = null
        if (!failed) {
            version++
        }
        // The failure is set after the reads this press caused, which would clear it.
        await tick()
        if (!sameTurn()) {
            return
        }
        if (failed) {
            undoFailedN = n
            await tick()
        }
        // A disabled or removed button drops focus to the page body; put it back on the button, or on the card's line when it is gone.
        if (hadFocus && (document.activeElement === null || document.activeElement === document.body || document.activeElement === button)) {
            (button.isConnected ? button : line)?.focus()
        }
    }

    function openCharacter(chaId: string): void {
        const index = (DBState.db.characters ?? []).findIndex((slot) => slot?.chaId === chaId)
        if (index >= 0) {
            void changeCharOrAlert('utility.irisCard', index)
        }
    }

    /** The name a store2 stub slot keeps, read live by chaId. */
    function stubName(chaId: string): string {
        const slot = (DBState.db.characters ?? []).find((candidate) => candidate?.chaId === chaId)
        return typeof slot?.name === 'string' ? slot.name : ''
    }

    /** The chat count a store2 stub keeps, read live by chaId; the stub has no cheap asset count, so the card shows chats only. */
    function stubChats(chaId: string): number {
        const slot = (DBState.db.characters ?? []).find((candidate) => candidate?.chaId === chaId)
        return slot === undefined ? 0 : coldStubChatCount(slot)
    }

    async function loadModule(id: string): Promise<void> {
        try {
            const { requestStudioModuleLoad } = await import('src/ts/studio/assets/moduleStubLoad.svelte')
            await requestStudioModuleLoad(id)
        } catch (error) {
            console.error('Iris: The module could not be loaded:', error)
        }
        version++
    }

    /** Why a schedule left this card pending. */
    function leftText(reason: IrisLeftReason): string {
        switch (reason) {
            case 'changed': return language.iris.cardLeftChanged
            case 'editor': return language.iris.cardLeftEditor
            case 'busy': return language.iris.cardLeftBusy
            case 'private': return language.iris.cardLeftPrivate
            case 'permission': return language.iris.cardLeftPermission
            case 'undo': return language.iris.cardLeftUndo
            case 'failed': return language.iris.cardLeftFailed
            case 'overtaken': return language.iris.cardLeftOvertaken
        }
    }

    function stateText(read: IrisCardRead): string {
        switch (read.kind) {
            case 'changed': return language.iris.hybridCardChanged
            case 'unusable': return language.iris.hybridCardUnusable
            case 'not-resident': return language.iris.hybridCardNotResident
            default: return language.iris.hybridCardNewer
        }
    }
</script>

{#if rows.length > 0}
    <div class="mt-2 flex flex-col gap-2" role="group" data-part="utility-iris-cards">
        {#if readOnly && rows.some((candidate) => candidate.kind === 'pending')}
            <p class="text-xs text-textcolor2" data-testid="iris-cards-read-only">{language.iris.hybridCardsReadOnly}</p>
        {/if}
        {#each rows as row (row.kind === 'pending' && (row.read.kind === 'live' || row.read.kind === 'live-owned') ? row.read.proposal : `${row.kind}:${row.n}`)}
            {#if row.kind === 'newer'}
                <p class="rounded-md border border-darkborderc bg-bgcolor px-3 py-2 text-sm text-textcolor2" data-part="utility-iris-card-state">{language.iris.hybridCardNewer}</p>
            {:else if row.kind === 'decided'}
                {#if row.text !== ''}
                    {@const undoState = undoStates[row.n] ?? null}
                    {#if undoState === null}
                        <p class="rounded-md border border-darkborderc bg-bgcolor px-3 py-2 text-sm text-textcolor2" data-part="utility-iris-card-state">{row.text}</p>
                    {:else}
                        <div
                            class="risu-focus-ring flex flex-col items-start gap-2 rounded-md border border-darkborderc bg-bgcolor px-3 py-2 text-sm text-textcolor2"
                            data-part="utility-iris-card-state"
                            tabindex="-1"
                        >
                            <p class="break-words" id="{uid}-line-{row.n}">{row.text}</p>
                            {#if undoState === 'moved'}
                                <p class="text-xs" data-testid="iris-card-undo-moved">{language.iris.cardUndoMoved}</p>
                            {:else if undoState === 'not-kept'}
                                <p class="text-xs" data-testid="iris-card-undo-not-kept">{language.iris.cardUndoNotKept}</p>
                            {/if}
                            {#if undoFailedN === row.n}
                                <p class="text-xs" data-testid="iris-card-undo-failed">{language.iris.cardUndoFailed}</p>
                            {/if}
                            {#if undoState === 'offered' && !readOnly}
                                <button
                                    class="risu-focus-ring min-h-11 rounded-lg border border-darkborderc bg-darkbutton px-4 text-sm text-textcolor disabled:opacity-40"
                                    id="{uid}-undo-{row.n}"
                                    aria-labelledby="{uid}-undo-{row.n} {uid}-line-{row.n}"
                                    data-part="utility-iris-card-undo"
                                    disabled={undoingN !== null}
                                    onclick={(event) => { void undo(row.n, event.currentTarget) }}
                                >{language.uiCommon.undo}</button>
                            {/if}
                        </div>
                    {/if}
                {/if}
            {:else if row.read.kind === 'live'}
                <IrisProposalCard
                    card={cardOf(row.read, row.n)}
                    persona="plain"
                    running={running || readOnly}
                    applyingAny={busyN !== null}
                    onapply={() => { void apply(row.n) }}
                    ondiscard={() => { void discard(row.n) }}
                />
                {#if !row.selected || notOpenN[row.n]}
                    <div class="flex flex-wrap items-center gap-2 text-sm text-textcolor2" data-part="utility-iris-card-state">
                        <span>{language.iris.hybridCardOpenToApply}</span>
                        <button
                            class="risu-focus-ring min-h-11 rounded-lg border border-darkborderc bg-darkbutton px-4 text-sm text-textcolor"
                            data-part="utility-iris-card-open"
                            onclick={() => { openCharacter(row.chaId) }}
                        >{language.iris.hybridCardOpen}</button>
                    </div>
                {/if}
            {:else if row.read.kind === 'live-delete' || row.read.kind === 'live-create'}
                <IrisLifecycleCard
                    read={row.read}
                    busy={busyN === row.n}
                    applyingAny={busyN !== null}
                    running={running || readOnly}
                    onapply={() => { void apply(row.n) }}
                    ondiscard={() => { void discard(row.n) }}
                />
                {#if row.read.kind === 'live-delete' && (!row.read.selected || notOpenN[row.n])}
                    <div class="flex flex-wrap items-center gap-2 text-sm text-textcolor2" data-part="utility-iris-card-state">
                        <span>{language.iris.hybridCardOpenToApply}</span>
                        <button
                            class="risu-focus-ring min-h-11 rounded-lg border border-darkborderc bg-darkbutton px-4 text-sm text-textcolor"
                            data-part="utility-iris-card-open"
                            onclick={() => { openCharacter(row.chaId) }}
                        >{language.iris.hybridCardOpen}</button>
                    </div>
                {/if}
            {:else if row.read.kind === 'live-owned'}
                <IrisOwnedCard
                    read={row.read}
                    busy={busyN === row.n}
                    applyingAny={busyN !== null}
                    running={running || readOnly}
                    onapply={() => { void apply(row.n) }}
                    ondiscard={() => { void discard(row.n) }}
                />
                {#if !row.read.openable || notOpenN[row.n]}
                    <div class="flex flex-wrap items-center gap-2 text-sm text-textcolor2" data-part="utility-iris-card-state">
                        <span>{row.read.privateOpen ? language.iris.modulePrivateToApply : language.iris.moduleOpenToApply}</span>
                        {#if row.canOpen}
                            <button
                                class="risu-focus-ring min-h-11 rounded-lg border border-darkborderc bg-darkbutton px-4 text-sm text-textcolor"
                                data-part="utility-iris-card-open"
                                onclick={() => { openCharacter(row.chaId) }}
                            >{language.iris.hybridCardOpen}</button>
                        {/if}
                    </div>
                {/if}
            {:else if row.read.kind !== 'absent'}
                <div class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc bg-bgcolor px-3 py-2 text-sm text-textcolor2" data-part="utility-iris-card-state">
                    {#if row.tool === IRIS_DELETE_TOOL && row.read.kind === 'not-resident'}
                        <span class="w-full font-semibold break-words text-textcolor">{fillLang(language.iris.hybridCardDeleteTitle, { name: escapeForApproval(stubName(row.chaId), { singleLine: true }) })}</span>
                        <span class="w-full text-xs" data-testid="iris-card-stub-chats">{fillLang(language.iris.hybridCardDeleteChats, { chats: stubChats(row.chaId) })}</span>
                    {/if}
                    {#if !(row.read.kind === 'not-resident' && row.moduleId !== '')}
                        <span>{stateText(row.read)}</span>
                    {/if}
                    {#if row.read.kind === 'not-resident' && row.moduleId !== ''}
                        <button
                            class="risu-focus-ring min-h-11 rounded-lg border border-darkborderc bg-darkbutton px-4 text-sm text-textcolor"
                            data-part="utility-iris-card-load"
                            onclick={() => { void loadModule(row.moduleId) }}
                        >{language.iris.moduleLoadToApply}</button>
                    {:else if row.read.kind === 'not-resident'}
                        <button
                            class="risu-focus-ring min-h-11 rounded-lg border border-darkborderc bg-darkbutton px-4 text-sm text-textcolor"
                            data-part="utility-iris-card-open"
                            onclick={() => { openCharacter(row.chaId) }}
                        >{language.iris.hybridCardOpen}</button>
                    {/if}
                    {#if row.read.kind !== 'unknown'}
                        <button
                            class="risu-focus-ring min-h-11 rounded-lg border border-darkborderc px-4 text-sm text-textcolor hover:bg-darkbutton disabled:opacity-40"
                            data-part="utility-iris-card-discard"
                            disabled={readOnly}
                            onclick={() => { void discard(row.n) }}
                        >{language.iris.proposalDiscard}</button>
                    {/if}
                </div>
            {/if}
            {#if row.kind === 'pending' && row.left !== undefined && row.read.kind !== 'absent'}
                <p class="text-xs text-textcolor2" data-part="utility-iris-card-left">{leftText(row.left)}</p>
            {/if}
        {/each}
        {#if full}
            <p class="text-xs text-textcolor2" data-part="utility-iris-cards-full">{language.iris.cardsFull}</p>
        {/if}
    </div>
{/if}

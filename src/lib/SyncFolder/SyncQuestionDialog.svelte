<script lang="ts">
    import './sync-folder.css'
    import { tick, untrack } from 'svelte'
    import { language } from '../../lang'
    import { backCloseHandler, registerBackHandler } from '../../ts/backHandlers'
    import { hostState, type HostScreen, type ScreenAnswer } from '../../ts/syncFolder/hostState.svelte'
    import type { ChoiceText, DiffText } from '../../ts/syncFolder/texts'
    import PatternDialog from '../Nexus/pattern/PatternDialog.svelte'
    import { createArmGuard, type ArmGuard } from '../Nexus/pattern/armGuard'
    import { armDelayMs } from '../Nexus/pattern/patternWarning'

    /**
     * Every question of a Sync: the sixteen cases, the confirmation of an empty upload, low space, a phone's lost keys and
     * left-out items, and unsaved changes. Cancel comes first, takes the focus and is what Escape and Back press; every other
     * button ignores input for the arm delay. The store picks live in `hostState`, so they survive the screen stepping aside.
     */
    interface Props {
        screen: Extract<HostScreen, { kind: 'question' | 'confirm-empty' | 'low-space' | 'unsaved' }>
        onanswer: (answer: ScreenAnswer) => void
    }

    let { screen, onanswer }: Props = $props()

    // The host keys on the screen id, so a dialog never changes screen.
    const held = untrack(() => screen)
    const question = held.kind === 'question' || held.kind === 'confirm-empty' ? held : null
    const prompt = held.kind === 'low-space' || held.kind === 'unsaved' ? held : null
    const dialog = question?.dialog ?? null
    const title = question?.dialog.title ?? prompt?.prompt.title ?? ''
    const lines = question?.dialog.lines ?? prompt?.prompt.lines ?? []

    const uid = $props.id()
    const headingId = `${uid}-heading`
    const linesId = `${uid}-lines`
    const reasonId = `${uid}-reason`

    /** Lines of a list of differences shown before it is folded. */
    const DIFF_SHOWN = 3

    let root = $state<HTMLElement>()
    let expanded = $state<Record<number, boolean>>({})
    let answered = false
    let guard: ArmGuard | null = null

    function answer(reply: ScreenAnswer): void {
        if (answered) return
        answered = true
        onanswer(reply)
    }

    const cancel = (): void => answer(prompt === null ? { kind: 'cancel' } : { kind: 'prompt', confirmed: false })

    // The buttons other than Cancel ignore input for the arm delay after the dialog appears, by the click's own event time.
    $effect(() => {
        const element = root
        if (!element) return
        const delay = armDelayMs(element)
        const made = createArmGuard(performance.now(), delay)
        guard = made
        const timer = setTimeout(() => made.arm(), delay)
        // A long dialog is read from its title: the focus on Cancel must not leave the top of it out of view.
        void tick().then(() => {
            const shell = element.closest<HTMLElement>('[data-part="pattern-dialog"]')
            if (shell) shell.scrollTop = 0
        })
        return () => clearTimeout(timer)
    })

    const armed = (event: MouseEvent): boolean => guard?.accepts(event.timeStamp) === true

    // Holding Enter or Space must not press a choice the person has not read.
    function onChoiceKeydown(event: KeyboardEvent): void {
        if (event.repeat) event.preventDefault()
    }

    const picked = $derived(Object.values(hostState.draft.picks).some(pick => pick === 'mine' || pick === 'synced'))
    const blocked = (choice: ChoiceText): boolean => choice.option.kind === 'apply-stores' && !picked

    function choose(event: MouseEvent, choice: ChoiceText): void {
        if (choice.option.kind === 'cancel') {
            cancel()
        } else if (armed(event) && !blocked(choice)) {
            answer({ kind: 'choice', option: choice.option })
        }
    }

    function confirmPrompt(event: MouseEvent): void {
        if (armed(event)) answer({ kind: 'prompt', confirmed: true })
    }

    interface DiffRow {
        readonly group: string | null
        readonly line: string
    }

    function diffRows(diff: DiffText): DiffRow[] {
        return [
            ...diff.groups.flatMap(group => group.lines.map(line => ({ group: group.title, line }))),
            ...diff.other.map(line => ({ group: null, line })),
            ...(diff.more === null ? [] : [{ group: null, line: diff.more }]),
        ]
    }

    function groupsOf(rows: readonly DiffRow[]): { title: string | null, lines: string[] }[] {
        const groups: { title: string | null, lines: string[] }[] = []
        for (const row of rows) {
            const last = groups[groups.length - 1]
            if (last !== undefined && last.title === row.group) {
                last.lines.push(row.line)
            } else {
                groups.push({ title: row.group, lines: [row.line] })
            }
        }
        return groups
    }

    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => !answered,
        snapshot: () => answered,
        close: cancel,
    })))
</script>

<PatternDialog labelId={headingId} descriptionId={lines.length > 0 ? linesId : undefined} cancelSafe={true} oncancel={cancel}>
    <div bind:this={root} data-part="sync-folder-dialog">
        <h2 id={headingId}>{title}</h2>
        {#if lines.length > 0}
            <div id={linesId} data-part="sync-folder-lines">
                {#each lines as line, index (index)}
                    <p>{line}</p>
                {/each}
            </div>
        {/if}

        {#if dialog !== null && dialog.stores.length > 0}
            {#each dialog.stores as store (store.id)}
                <fieldset data-part="sync-folder-store">
                    <legend>{store.legend}</legend>
                    {#each store.picks as option (option.pick)}
                        <label>
                            <input
                                type="radio"
                                name="{uid}-{store.id}"
                                value={option.pick}
                                aria-label={option.text}
                                checked={hostState.draft.picks[store.id] === option.pick}
                                onchange={() => { hostState.draft.picks[store.id] = option.pick }}
                            />
                            <span>{option.text}</span>
                        </label>
                    {/each}
                    {#if store.note !== null}
                        <p data-part="sync-folder-secondary">{store.note}</p>
                    {/if}
                </fieldset>
            {/each}
            {#if dialog.storesNote !== null}
                <p data-part="sync-folder-secondary">{dialog.storesNote}</p>
            {/if}
        {/if}

        {#if dialog !== null}
            <div data-part="sync-folder-choices">
                {#each dialog.choices as choice, index (index)}
                    {@const describeId = `${uid}-choice-${index}`}
                    {@const described = choice.sub !== null || choice.consequence !== '' || choice.note !== null}
                    <div data-part="sync-folder-choice">
                        <button
                            type="button"
                            class="pattern-button"
                            data-part="sync-folder-choice-button"
                            data-choice={choice.option.kind}
                            data-variant={choice.danger ? 'danger' : undefined}
                            data-pattern-initial={choice.option.kind === 'cancel' ? '' : undefined}
                            aria-disabled={blocked(choice) ? 'true' : undefined}
                            aria-describedby={[described ? describeId : null, blocked(choice) ? reasonId : null].filter(id => id !== null).join(' ') || undefined}
                            onclick={(event) => choose(event, choice)}
                            onkeydown={onChoiceKeydown}
                        >{choice.label}</button>
                        {#if described}
                            <div id={describeId} data-part="sync-folder-secondary">
                                {#if choice.sub !== null}<p>{choice.sub}</p>{/if}
                                {#if choice.consequence !== ''}<p>{choice.consequence}</p>{/if}
                                {#if choice.note !== null}<p data-part="sync-folder-problem">{choice.note}</p>{/if}
                            </div>
                        {/if}
                        {#if blocked(choice)}
                            <p id={reasonId} data-part="sync-folder-secondary">{language.syncFolder.dialog.pickFirst}</p>
                        {/if}
                        {#if choice.diff !== null}
                            {@const rows = diffRows(choice.diff)}
                            <div data-part="sync-folder-diff">
                                {#if choice.diff.unlisted !== null}
                                    <p>{choice.diff.unlisted}</p>
                                {:else}
                                    {#each groupsOf(expanded[index] ? rows : rows.slice(0, DIFF_SHOWN)) as group, at (at)}
                                        {#if group.title !== null}<p>{group.title}</p>{/if}
                                        <ul>
                                            {#each group.lines as line, n (n)}
                                                <li>{line}</li>
                                            {/each}
                                        </ul>
                                    {/each}
                                    {#if rows.length > DIFF_SHOWN}
                                        <button
                                            type="button"
                                            class="pattern-button"
                                            data-part="sync-folder-diff-toggle"
                                            aria-expanded={expanded[index] === true}
                                            onclick={() => { expanded[index] = !expanded[index] }}
                                        >{expanded[index] ? language.patternTaskShowLess : language.patternWarningMore(rows.length - DIFF_SHOWN)}</button>
                                    {/if}
                                {/if}
                            </div>
                        {/if}
                    </div>
                {/each}
            </div>
            {#if dialog.note !== null}
                <p data-part="sync-folder-secondary">{dialog.note}</p>
            {/if}
        {:else if prompt !== null}
            <div data-part="sync-folder-actions">
                <button type="button" class="pattern-button" data-part="sync-folder-cancel" data-pattern-initial onclick={cancel}>{prompt.prompt.cancel}</button>
                <button
                    type="button"
                    class="pattern-button"
                    data-part="sync-folder-confirm"
                    data-variant={prompt.prompt.danger ? 'danger' : 'confirm'}
                    onclick={confirmPrompt}
                    onkeydown={onChoiceKeydown}
                >{prompt.prompt.confirm}</button>
            </div>
        {/if}
    </div>
</PatternDialog>

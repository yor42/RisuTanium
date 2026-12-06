<script lang="ts">
    import { language } from 'src/lang'
    import { alertConfirm } from 'src/ts/alert'
    import { escapeBidiControls } from 'src/ts/process/mcp/bidiEscape'
    import {
        EVENT_RULES,
        HOOK_DETECTORS,
        HOOK_EVENTS,
        HOOK_LABEL_MAX,
        HOOK_MODES,
        HOOK_RULES_WRITE_MAX,
        HOOK_TEXT_MAX,
        HOOK_WHEN_KEYS,
        isHookEventId,
        isHookVerb,
        type HookEventId,
        type HookVerb,
        type HookWhenKey,
        type RuleIssue,
    } from 'src/ts/process/utility/workspace/hookRules'
    import { HOOK_PRESETS, presetInput, type HookPresetDef } from 'src/ts/process/utility/workspace/hookPresets'
    import { hooksUiState } from 'src/ts/process/utility/workspace/hookUiState'
    import {
        addHookRule,
        applyHookPreset,
        readWorkspaceConfig,
        removeHookRule,
        removeUnreadableHookRules,
        setHookRuleOff,
        updateHookRule,
        type ConfigMutationResult,
        type HookRuleInput,
    } from 'src/ts/process/utility/workspace/workspaceConfig'
    import { getWorkspacePolicyView } from 'src/ts/process/utility/workspace/workspacePolicy'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import CheckInput from '../UI/GUI/CheckInput.svelte'
    import SelectInput from '../UI/GUI/SelectInput.svelte'

    let { workspaceId, workspaceName }: { workspaceId: string, workspaceName: string } = $props()

    const text = $derived(language.utility.hooks)
    const uid = $props.id()
    const fieldClass = 'min-h-11 w-full rounded-md border border-darkborderc bg-transparent px-3 py-2 text-textcolor risu-focus-ring focus:border-borderc'

    interface Draft {
        name: string
        on: HookEventId
        verb: HookVerb
        body: string
        textContains: string
        tools: string
        classes: string
        detectors: string[]
        modes: string[]
        outcomes: string[]
    }

    let notice = $state('')
    let form = $state<{ index: number | null, expected: unknown, draft: Draft } | null>(null)

    // A different workspace never inherits an open form or the last refusal.
    $effect(() => {
        void workspaceId
        form = null
        notice = ''
    })

    const stored = $derived(DBState.db.utilityWorkspaces?.find((workspace) => workspace.id === workspaceId))
    const configRead = $derived(readWorkspaceConfig(stored?.config))
    const view = $derived(getWorkspacePolicyView(workspaceId).hooks)
    const ui = $derived(hooksUiState(view, configRead.ok))
    const issues = $derived([...view.blocking, ...view.skipped].sort((a, b) => a.index - b.index))
    const skippedIndexes = $derived(new Set(view.skipped.map((issue) => issue.index)))
    const corruptIssues = $derived(issues.filter((issue) => issue.kind === 'corrupt'))

    function isRecord(value: unknown): value is Record<string, unknown> {
        return typeof value === 'object' && value !== null && !Array.isArray(value)
    }

    // The stored rule list as it is now; a mutator compares its `expected` with this live element.
    function storedRules(): unknown[] {
        const config: unknown = stored?.config
        if (isRecord(config) && isRecord(config.hooks) && Array.isArray(config.hooks.rules)) {
            return config.hooks.rules
        }
        return []
    }

    const ruleCount = $derived.by(() => {
        void stored?.config
        return storedRules().length
    })
    const appliedPresets = $derived.by(() => {
        void stored?.config
        const ids = new Set<string>()
        for (const rule of storedRules()) {
            if (isRecord(rule) && isRecord(rule.from) && typeof rule.from.preset === 'string') {
                ids.add(rule.from.preset)
            }
        }
        return ids
    })

    function show(result: ConfigMutationResult): boolean {
        notice = result.ok === false ? text.refusal[result.reason] : ''
        return result.ok
    }

    function outcomeName(id: string): string {
        return id in text.outcome ? text.outcome[id as keyof typeof text.outcome] : id
    }

    function takes(key: HookWhenKey): boolean {
        return form !== null && (EVENT_RULES[form.draft.on].when as readonly string[]).includes(key)
    }

    function emptyDraft(): Draft {
        return { name: '', on: 'before-send', verb: 'deny', body: '', textContains: '', tools: '', classes: '', detectors: [], modes: [], outcomes: [] }
    }

    function stringList(value: unknown): string[] {
        return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
    }

    // The draft starts from the stored element, never the compiled rule, so a literal keeps its case.
    function openEdit(index: number) {
        const entry = storedRules()[index]
        if (!isRecord(entry) || !isHookEventId(entry.on) || !isHookVerb(entry.do)) {
            return
        }
        const when = isRecord(entry.when) ? entry.when : {}
        form = {
            index,
            expected: entry,
            draft: {
                name: typeof entry.label === 'string' ? entry.label : '',
                on: entry.on,
                verb: entry.do,
                body: typeof entry.text === 'string' ? entry.text : '',
                textContains: stringList(when.textContains).join('\n'),
                tools: stringList(when.tools).join('\n'),
                classes: stringList(when.classes).join('\n'),
                detectors: stringList(when.detectors),
                modes: stringList(when.modes),
                outcomes: stringList(when.outcomes),
            },
        }
        notice = ''
    }

    function openAdd() {
        form = { index: null, expected: undefined, draft: emptyDraft() }
        notice = ''
    }

    // Switching the event drops what the new event does not take.
    function setEvent(value: string | number) {
        if (form === null || !isHookEventId(String(value))) {
            return
        }
        const draft = form.draft
        const on = String(value) as HookEventId
        const rule = EVENT_RULES[on]
        draft.on = on
        if (!rule.verbs.includes(draft.verb)) {
            draft.verb = rule.verbs[0]
        }
        const when = rule.when as readonly string[]
        if (!when.includes('textContains')) draft.textContains = ''
        if (!when.includes('tools')) draft.tools = ''
        if (!when.includes('classes')) draft.classes = ''
        if (!when.includes('detectors')) draft.detectors = []
        if (!when.includes('modes')) draft.modes = []
        draft.outcomes = draft.outcomes.filter((id) => (rule.outcomes ?? []).includes(id))
    }

    function setVerb(value: string | number) {
        if (form !== null && isHookVerb(String(value))) {
            form.draft.verb = String(value) as HookVerb
        }
    }

    function toggle(list: string[], id: string, on: boolean) {
        const at = list.indexOf(id)
        if (on && at < 0) {
            list.push(id)
        } else if (!on && at >= 0) {
            list.splice(at, 1)
        }
    }

    function lines(value: string): string[] {
        return value.split('\n').map((line) => line.trim()).filter((line) => line !== '')
    }

    function buildInput(draft: Draft): HookRuleInput {
        const when: Partial<Record<HookWhenKey, readonly string[]>> = {}
        const allowed = EVENT_RULES[draft.on].when as readonly string[]
        const lists: Record<HookWhenKey, string[]> = {
            textContains: lines(draft.textContains),
            detectors: draft.detectors,
            modes: draft.modes,
            tools: lines(draft.tools),
            classes: lines(draft.classes),
            outcomes: draft.outcomes,
        }
        for (const key of HOOK_WHEN_KEYS) {
            if (allowed.includes(key) && lists[key].length > 0) {
                when[key] = [...lists[key]]
            }
        }
        const input: HookRuleInput = { label: draft.name.trim(), on: draft.on, do: draft.verb }
        if (Object.keys(when).length > 0) {
            input.when = when
        }
        const body = draft.body.trim()
        if (body !== '') {
            input.text = body
        }
        return input
    }

    function save() {
        if (form === null) {
            return
        }
        const input = buildInput(form.draft)
        const result = form.index === null
            ? addHookRule(workspaceId, input)
            : updateHookRule(workspaceId, form.index, form.expected, input)
        if (show(result)) {
            form = null
        }
    }

    function toggleOff(index: number, off: boolean) {
        show(setHookRuleOff(workspaceId, index, storedRules()[index], off))
    }

    function removeRule(index: number) {
        show(removeHookRule(workspaceId, index, storedRules()[index]))
    }

    async function removeCorruptRule(index: number) {
        const seen = storedRules()[index]
        if (!await alertConfirm(text.removeCorruptConfirm)) {
            return
        }
        show(removeHookRule(workspaceId, index, seen))
    }

    async function removeUnreadable() {
        if (ui.mode === 'repair-block') {
            if (!await alertConfirm(text.removeBlockConfirm)) {
                return
            }
            show(removeUnreadableHookRules(workspaceId, { kind: 'block' }))
            return
        }
        const seen = corruptIssues.map((issue: RuleIssue) => ({ index: issue.index, entry: issue.entry }))
        if (!await alertConfirm(text.removeUnreadableConfirm(seen.length))) {
            return
        }
        show(removeUnreadableHookRules(workspaceId, { kind: 'rules', rules: seen }))
    }

    function addPreset(def: HookPresetDef) {
        const names = text.presets[def.id]
        const denyNote = 'denyNote' in names ? names.denyNote : undefined
        if (show(applyHookPreset(workspaceId, presetInput(def, { name: names.name, denyNote })))) {
            notice = text.presetAdded(names.name)
        }
    }

    const noteText = $derived(ui.note === 'newer' ? text.lockNewer : ui.note === 'corrupt' ? text.lockCorrupt : ui.note === 'config' ? text.lockConfig : '')
</script>

<div class="flex flex-col gap-3" data-testid="workspace-hooks">
    <h3 class="font-bold">{text.heading}</h3>
    <p class="text-sm text-textcolor2">{text.intro}</p>

    {#if !configRead.ok}
        <p class="rounded-md border border-draculared p-2 text-sm text-draculared" role="alert" data-testid="workspace-hooks-config-unreadable">{text.configUnreadable(escapeBidiControls(workspaceName))}</p>
    {/if}
    {#if noteText !== ''}
        <div class="flex flex-col gap-1 rounded-md border border-draculared p-2 text-sm text-draculared" role="alert" data-testid="workspace-hooks-lock">
            <span>{noteText}</span>
            {#if view.state === 'locked'}
                <span>{text.lockEffect}</span>
            {/if}
        </div>
    {/if}
    {#if notice}
        <p class="text-sm text-textcolor" role="status" data-testid="workspace-hooks-notice">{notice}</p>
    {/if}

    {#if ui.mode === 'repair-block'}
        <div>
            <Button className="min-h-11" styled="danger" onclick={removeUnreadable}><span data-testid="workspace-hooks-remove-unreadable">{text.removeUnreadable}</span></Button>
        </div>
    {:else}
        {#if view.rules.length === 0 && issues.length === 0}
            <p class="text-sm text-textcolor2">{text.none}</p>
        {:else}
            <ul class="flex flex-col gap-2" aria-label={text.rulesHeading}>
                {#each view.rules as rule (rule.index)}
                    <li class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc px-3 py-2" data-testid="workspace-hook-rule">
                        <div class="flex min-w-0 flex-1 flex-col">
                            <bdi class="break-words font-bold">{escapeBidiControls(rule.label)}</bdi>
                            <span class="text-sm text-textcolor2">{text.event[rule.on]}. {text.ruleAction[rule.do]}.</span>
                            {#if rule.text !== null}
                                <bdi class="break-words text-sm text-textcolor2">{escapeBidiControls(rule.text)}</bdi>
                            {/if}
                            {#if rule.off}
                                <span class="text-sm font-bold text-textcolor2">{text.ruleOff}</span>
                            {/if}
                        </div>
                        {#if ui.mode === 'edit'}
                            <Button className="min-h-11" styled="outlined" onclick={() => toggleOff(rule.index, !rule.off)}>{rule.off ? text.turnOn : text.turnOff}<span class="sr-only"> {escapeBidiControls(rule.label)}</span></Button>
                            <Button className="min-h-11" styled="outlined" onclick={() => openEdit(rule.index)}>{text.edit}<span class="sr-only"> {escapeBidiControls(rule.label)}</span></Button>
                            <Button className="min-h-11" styled="danger" onclick={() => removeRule(rule.index)}>{text.remove}<span class="sr-only"> {escapeBidiControls(rule.label)}</span></Button>
                        {/if}
                    </li>
                {/each}
                {#each issues as issue (issue.index)}
                    <li class="flex flex-wrap items-center gap-2 rounded-md border border-draculared px-3 py-2" data-testid="workspace-hook-issue">
                        <div class="flex min-w-0 flex-1 flex-col">
                            <span class="text-sm text-draculared">{issue.kind === 'newer' ? text.ruleNewer : text.ruleCorrupt}</span>
                            {#if skippedIndexes.has(issue.index)}
                                <span class="text-sm text-textcolor2">{text.ruleSkipped}</span>
                            {/if}
                        </div>
                        {#if ui.mode === 'edit' && issue.kind === 'corrupt'}
                            <Button className="min-h-11" styled="danger" onclick={() => removeCorruptRule(issue.index)}>{text.remove}</Button>
                        {/if}
                    </li>
                {/each}
            </ul>
        {/if}

        {#if ui.mode === 'edit' && ui.canRepairRules}
            <div>
                <Button className="min-h-11" styled="danger" onclick={removeUnreadable}><span data-testid="workspace-hooks-remove-unreadable">{text.removeUnreadable}</span></Button>
            </div>
        {/if}

        {#if ui.mode === 'edit'}
            {#if form !== null}
                <div class="flex flex-col gap-3 rounded-md border border-darkborderc p-3" data-testid="workspace-hook-form">
                    <h4 class="font-bold">{form.index === null ? text.addHeading : text.editHeading}</h4>

                    <label class="flex flex-col gap-1" for="{uid}-name">
                        <span class="text-textcolor2">{text.nameLabel}</span>
                        <input id="{uid}-name" class={fieldClass} type="text" maxlength={HOOK_LABEL_MAX} bind:value={() => form?.draft.name ?? '', (value) => { if (form) form.draft.name = value }} />
                    </label>

                    <div class="flex flex-col gap-1">
                        <span id="{uid}-event-label" class="text-textcolor2">{text.whenLabel}</span>
                        <SelectInput labelId="{uid}-event-label" bind:value={() => form?.draft.on ?? 'before-send', setEvent} className="min-h-11 w-full">
                            {#each HOOK_EVENTS as id (id)}
                                <option value={id}>{text.event[id]}</option>
                            {/each}
                        </SelectInput>
                    </div>

                    <div class="flex flex-col gap-1">
                        <span id="{uid}-action-label" class="text-textcolor2">{text.actionLabel}</span>
                        <SelectInput labelId="{uid}-action-label" bind:value={() => form?.draft.verb ?? 'deny', setVerb} className="min-h-11 w-full">
                            {#each EVENT_RULES[form.draft.on].verbs as verb (verb)}
                                <option value={verb}>{text.action[verb]}</option>
                            {/each}
                        </SelectInput>
                    </div>

                    <label class="flex flex-col gap-1" for="{uid}-body">
                        <span class="text-textcolor2">{form.draft.verb === 'deny' ? text.denyNoteLabel : text.contextTextLabel}</span>
                        <textarea id="{uid}-body" class="{fieldClass} min-h-24" maxlength={HOOK_TEXT_MAX} bind:value={() => form?.draft.body ?? '', (value) => { if (form) form.draft.body = value }}></textarea>
                    </label>

                    {#if takes('textContains')}
                        <label class="flex flex-col gap-1" for="{uid}-contains">
                            <span class="text-textcolor2">{text.textContainsLabel}</span>
                            <textarea id="{uid}-contains" class="{fieldClass} min-h-24" bind:value={() => form?.draft.textContains ?? '', (value) => { if (form) form.draft.textContains = value }}></textarea>
                            <span class="text-sm text-textcolor2">{text.literalNote}</span>
                        </label>
                    {/if}
                    {#if takes('detectors')}
                        <div class="flex flex-col gap-1">
                            <span class="text-textcolor2">{text.detectorsLabel}</span>
                            <div class="flex flex-wrap gap-x-4">
                                {#each HOOK_DETECTORS as id (id)}
                                    <CheckInput className="min-h-11" name={text.detector[id]} check={form?.draft.detectors.includes(id) ?? false} onChange={(on) => { if (form) toggle(form.draft.detectors, id, on) }} />
                                {/each}
                            </div>
                        </div>
                    {/if}
                    {#if takes('modes')}
                        <div class="flex flex-col gap-1">
                            <span class="text-textcolor2">{text.modesLabel}</span>
                            <div class="flex flex-wrap gap-x-4">
                                {#each HOOK_MODES as id (id)}
                                    <CheckInput className="min-h-11" name={text.mode[id]} check={form?.draft.modes.includes(id) ?? false} onChange={(on) => { if (form) toggle(form.draft.modes, id, on) }} />
                                {/each}
                            </div>
                        </div>
                    {/if}
                    {#if takes('tools')}
                        <label class="flex flex-col gap-1" for="{uid}-tools">
                            <span class="text-textcolor2">{text.toolsLabel}</span>
                            <textarea id="{uid}-tools" class="{fieldClass} min-h-24" bind:value={() => form?.draft.tools ?? '', (value) => { if (form) form.draft.tools = value }}></textarea>
                        </label>
                    {/if}
                    {#if takes('classes')}
                        <label class="flex flex-col gap-1" for="{uid}-classes">
                            <span class="text-textcolor2">{text.classesLabel}</span>
                            <textarea id="{uid}-classes" class="{fieldClass} min-h-24" bind:value={() => form?.draft.classes ?? '', (value) => { if (form) form.draft.classes = value }}></textarea>
                        </label>
                    {/if}
                    {#if takes('outcomes')}
                        <div class="flex flex-col gap-1">
                            <span class="text-textcolor2">{text.outcomesLabel}</span>
                            <div class="flex flex-wrap gap-x-4">
                                {#each EVENT_RULES[form.draft.on].outcomes ?? [] as id (id)}
                                    <CheckInput className="min-h-11" name={outcomeName(id)} check={form?.draft.outcomes.includes(id) ?? false} onChange={(on) => { if (form) toggle(form.draft.outcomes, id, on) }} />
                                {/each}
                            </div>
                        </div>
                    {/if}

                    <div class="flex flex-wrap gap-2">
                        <Button className="min-h-11" onclick={save}>{text.save}</Button>
                        <Button className="min-h-11" styled="outlined" onclick={() => { form = null }}>{text.cancel}</Button>
                    </div>
                </div>
            {:else if ruleCount >= HOOK_RULES_WRITE_MAX}
                <p class="text-sm text-textcolor2">{text.ruleLimit}</p>
            {:else}
                <div>
                    <Button className="min-h-11" onclick={openAdd}>{text.add}</Button>
                </div>
            {/if}

            <h4 class="font-bold">{text.presetsHeading}</h4>
            <p class="text-sm text-textcolor2">{text.presetsIntro}</p>
            <ul class="flex flex-col gap-2" data-testid="workspace-hook-presets">
                {#each HOOK_PRESETS as def (def.id)}
                    <li class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc px-3 py-2" data-testid="workspace-hook-preset">
                        <div class="flex min-w-0 flex-1 flex-col">
                            <span class="break-words font-bold">{text.presets[def.id].name}</span>
                            <span class="break-words text-sm text-textcolor2">{text.presets[def.id].description}</span>
                            {#if appliedPresets.has(def.id)}
                                <span class="text-sm font-bold text-textcolor2">{text.presetApplied}</span>
                            {/if}
                        </div>
                        <Button className="min-h-11" styled="outlined" onclick={() => addPreset(def)}>{text.presetAdd}<span class="sr-only"> {text.presets[def.id].name}</span></Button>
                    </li>
                {/each}
            </ul>
        {/if}
    {/if}
</div>

<script lang="ts">
    import { language } from 'src/lang';
    import { DBState } from 'src/ts/stores.svelte';
    import Accordion from 'src/lib/UI/Accordion.svelte';
    import SegmentedControl from 'src/lib/UI/GUI/SegmentedControl.svelte';
    import AllSeperateParameters from 'src/lib/Others/AllSeperateParameters.svelte';
    import { effectiveTaskModes, setTaskMode, TASK_KEYS, TASK_MODES_KEY, type TaskKey } from 'src/ts/storage/taskParameterModes';

    const paramLabels: Record<string, string> = {
        memory: 'longTermMemory',
        emotion: 'emotionImage',
        translate: 'translator',
        otherAx: 'others',
    };

    // The editor shows only for a task that reads Own and whose block is a plain object, so a missing block is never bound.
    function hasBlock(task: TaskKey): boolean {
        const block: unknown = DBState.db.seperateParameters?.[task];
        return typeof block === 'object' && block !== null && !Array.isArray(block);
    }

    // Container keys that are neither the modes key nor a task block, such as `overrides`.
    function otherKeys(): string[] {
        const container: unknown = DBState.db.seperateParameters;
        if (typeof container !== 'object' || container === null) {
            return [];
        }
        return Object.keys(container).filter((key) => key !== TASK_MODES_KEY && !(TASK_KEYS as readonly string[]).includes(key));
    }

    const modes = $derived(effectiveTaskModes(DBState.db));
</script>

<Accordion name={language.seperateParameters} styled>
    {#each TASK_KEYS as task (task)}
        <div role="group" aria-label={language[paramLabels[task]]} class="flex flex-col gap-1 mb-2">
            <span class="text-textcolor">{language[paramLabels[task]]}</span>
            <SegmentedControl
                size="sm"
                options={[{ value: 'same', label: language.taskParamModes.sameAsMain }, { value: 'own', label: language.taskParamModes.own }]}
                bind:value={() => modes[task], (value) => setTaskMode(DBState.db, task, value === 'own' ? 'own' : 'same', { copyIntoEmpty: 'working' })}
            />
            {#if modes[task] === 'own' && hasBlock(task)}
                <Accordion name={language[paramLabels[task]]} styled>
                    <AllSeperateParameters bind:value={DBState.db.seperateParameters[task]} paramKey={task} />
                </Accordion>
            {/if}
        </div>
    {/each}
    {#if DBState.db.seperateParametersByModel}
        <span class="text-textcolor2 text-sm">{language.taskParamModes.byModelNote}</span>
    {/if}
    {#if DBState.db.seperateParametersEnabled}
        {#each otherKeys() as param (param)}
            <Accordion name={language[paramLabels[param]] ?? param} styled>
                <AllSeperateParameters bind:value={DBState.db.seperateParameters[param]} paramKey={param} />
            </Accordion>
        {/each}
    {/if}
</Accordion>

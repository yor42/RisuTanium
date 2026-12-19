<script lang="ts">
    import { language } from 'src/lang'
    import { connectionById, storedConnections } from 'src/ts/connections/connections'
    import { LLMFormat } from 'src/ts/model/types'
    import { PINNABLE_FORMATS, presetConnectionState } from 'src/ts/process/utility/presetConnection'
    import type { TaskPreset } from 'src/ts/process/utility/taskPreset'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import SelectInput from '../UI/GUI/SelectInput.svelte'
    import OptionInput from '../UI/GUI/OptionInput.svelte'

    interface Props {
        /** The stored preset itself: every edit assigns or deletes its own keys in place, so a key this build does not know stays. */
        preset: TaskPreset
    }

    let { preset }: Props = $props()

    const uid = $props.id()

    const isProxy = $derived(preset.model === 'reverse_proxy')
    const isCustom = $derived(preset.model.startsWith('xcustom:::'))
    const customFormat = $derived(isCustom ? DBState.db.customModels?.find((model) => model.id === preset.model)?.format : undefined)
    // The state is read from the preset's values, never from a form control: a value the editor never wrote still shows.
    const state = $derived(presetConnectionState(preset, DBState.db))
    const connections = $derived(storedConnections(DBState.db).filter((conn) => conn.provider === (isProxy ? 'reverse_proxy' : 'custom')))
    const selectedId = $derived(typeof preset.connectionId === 'string' && connectionById(connections, preset.connectionId, isProxy ? 'reverse_proxy' : 'custom') !== undefined ? preset.connectionId : '')
    const label = $derived(typeof preset.connectionLabel === 'string' && preset.connectionLabel !== '' ? preset.connectionLabel : language.utility.pinUnknownConnection)
    const formatOptions = [
        { value: LLMFormat.OpenAICompatible, text: () => language.utility.manager.connection.formatOpenAI },
        { value: LLMFormat.Anthropic, text: () => language.utility.manager.connection.formatAnthropic },
        { value: LLMFormat.GoogleCloud, text: () => language.utility.manager.connection.formatGoogle },
    ]

    function choose(id: string): void {
        const conn = connections.find((candidate) => candidate.id === id)
        if (conn === undefined) {
            return
        }
        preset.connectionId = conn.id
        preset.connectionLabel = conn.name
    }

    // "Use global setting" removes the pin. It never assigns `''` (that means a removed connection) or `undefined`.
    function useGlobal(): void {
        delete preset.connectionId
        delete preset.connectionLabel
        delete preset.proxyRequestModel
        delete preset.proxyFormat
    }

    function setRequestModel(entered: string): void {
        if (entered === '') {
            delete preset.proxyRequestModel
        }
        else {
            preset.proxyRequestModel = entered
        }
    }

    function setFormat(entered: string): void {
        if (entered === '') {
            delete preset.proxyFormat
        }
        else {
            preset.proxyFormat = Number(entered)
        }
    }

    const fieldClass = 'w-full rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
</script>

<div class="flex flex-col gap-2" data-testid="manager-preset-connection">
    <span id="{uid}-label" class="text-textcolor2">{language.utility.manager.connection.heading}</span>
    {#if !isProxy && !isCustom}
        {#if state === 'global'}
            <p class="text-sm text-textcolor2" data-testid="manager-preset-connection-provider">{language.utility.manager.connection.usesProvider}</p>
        {:else}
            <p class="text-sm text-draculared" data-testid="manager-preset-connection-mismatch">{language.utility.manager.connection.mismatch(label)}</p>
            <Button className="min-h-11" styled="outlined" onclick={useGlobal}>{language.utility.manager.connection.useGlobal}</Button>
        {/if}
    {:else if isCustom && (customFormat === undefined || !PINNABLE_FORMATS.includes(customFormat))}
        {#if state === 'global'}
            <p class="text-sm text-textcolor2" data-testid="manager-preset-connection-global-only">{language.utility.manager.connection.globalOnly}</p>
        {:else}
            <p class="text-sm text-draculared" data-testid="manager-preset-connection-mismatch">{language.utility.manager.connection.mismatch(label)}</p>
            <Button className="min-h-11" styled="outlined" onclick={useGlobal}>{language.utility.manager.connection.useGlobal}</Button>
        {/if}
    {:else}
        {#if state === 'global'}
            <p class="text-sm text-textcolor2" data-testid="manager-preset-connection-global">{language.utility.manager.connection.global}</p>
        {:else if state === 'missing'}
            <p class="text-sm text-draculared" data-testid="manager-preset-connection-missing">{language.utility.manager.connection.missing(label)}</p>
        {:else if state === 'mismatch' || state === 'malformed'}
            <p class="text-sm text-draculared" data-testid="manager-preset-connection-mismatch">{language.utility.manager.connection.mismatch(label)}</p>
        {/if}
        <!-- Not bound to the preset: a pick writes the id and the label, and "Use global setting" deletes the keys. -->
        <SelectInput
            value={selectedId}
            labelId="{uid}-label"
            onchange={(event) => choose(event.currentTarget.value)}
        >
            <OptionInput value="" selected={selectedId === ''}>{language.utility.manager.connection.choose}</OptionInput>
            {#each connections as conn (conn.id)}
                <OptionInput value={conn.id} selected={conn.id === selectedId}>{conn.name}</OptionInput>
            {/each}
        </SelectInput>
        {#if state !== 'global'}
            <Button className="min-h-11" styled="outlined" onclick={useGlobal}>{language.utility.manager.connection.useGlobal}</Button>
        {/if}
        {#if state === 'pinned' && isProxy}
            <label id="{uid}-request-model-label" class="text-textcolor2" for="{uid}-request-model">{language.utility.manager.connection.requestModel}</label>
            <input
                id="{uid}-request-model"
                class={fieldClass}
                type="text"
                value={typeof preset.proxyRequestModel === 'string' ? preset.proxyRequestModel : ''}
                placeholder={DBState.db.customProxyRequestModel}
                oninput={(event) => setRequestModel(event.currentTarget.value)}
            />
            <span id="{uid}-format-label" class="text-textcolor2">{language.utility.manager.connection.format}</span>
            <SelectInput
                value={typeof preset.proxyFormat === 'number' ? preset.proxyFormat : ''}
                labelId="{uid}-format-label"
                onchange={(event) => setFormat(event.currentTarget.value)}
            >
                <OptionInput value="" selected={preset.proxyFormat === undefined}>{language.utility.manager.connection.formatGlobal}</OptionInput>
                {#each formatOptions as option (option.value)}
                    <OptionInput value={option.value} selected={preset.proxyFormat === option.value}>{option.text()}</OptionInput>
                {/each}
            </SelectInput>
        {/if}
    {/if}
</div>

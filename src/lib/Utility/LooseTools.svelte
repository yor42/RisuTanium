<script lang="ts">
    import { language } from 'src/lang'
    import { bundledFor } from 'src/ts/skills/registry'
    import { escapeBidiControls } from 'src/ts/process/mcp/bidiEscape'
    import { readServerList, type McpServerRecord } from 'src/ts/process/mcp/library/mcpServerRecord'
    import { resetWorkspaceStdioDecline } from 'src/ts/process/mcp/stdioApproval'
    import { readLibraryList } from 'src/ts/process/utility/library/libraryRecord'
    import { LOOSE_SCOPE } from 'src/ts/process/utility/library/looseRun'
    import { looseConfig, looseToolsState, setLooseServer, setLooseSkill, type LooseToolsResult } from 'src/ts/process/utility/library/looseTools.svelte'
    import { resolveMcpRefs, resolveSkillRefs } from 'src/ts/process/utility/workspace/workspaceConfig'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import CheckInput from '../UI/GUI/CheckInput.svelte'
    import LibraryPage from './LibraryPage.svelte'
    import McpServerLibrary from './McpServerLibrary.svelte'
    import { libraryOnNodePage } from './mcpServerRows'
    import { createNodeProgramStateView } from './nodeProgramState.svelte'

    // The list is one for all chats without a workspace and lives on this device, never in the database.
    const text = $derived(language.utility.looseTools)
    const kinds = $derived(language.utility.servers.page)
    // What a click asked for, until its save has ended. The box follows this and then the stored state, so a refused change shows unticked again.
    let pending = $state<Record<string, boolean>>({})
    let notice = $state('')
    let page = $state<'none' | 'skills' | 'servers'>('none')
    // A Node page shows program servers only while its server runs programs, as the other server lists do.
    const nodePage = libraryOnNodePage()
    const programState = createNodeProgramStateView()
    const hidePrograms = $derived(nodePage && programState.current !== 'on')

    interface Row {
        key: string
        name: string
        detail: string
        on: boolean
        /** Ticked, but not used: its content changed since the tick, or it is gone or unreadable. */
        problem: 'changed' | 'missing' | null
        set: (on: boolean) => Promise<LooseToolsResult>
    }

    const skills = $derived.by((): Row[] => {
        const ticked = resolveSkillRefs(looseConfig(), DBState.db.utilityLibrary).filter((item) => item.ref !== null && !item.shadowed)
        const row = (src: 'bundled' | 'user', id: string, name: string, description: string): Row => {
            const found = ticked.find((item) => item.ref?.src === src && item.ref.id === id)
            const changed = src === 'user' && found?.state === 'updated'
            return {
                key: `${src}:${id}`, name: escapeBidiControls(name), detail: escapeBidiControls(description),
                on: found !== undefined && !changed, problem: changed ? 'changed' : null, set: (on) => setLooseSkill(src, id, on),
            }
        }
        const rows = bundledFor('workspace').map((skill) => row('bundled', skill.name, skill.name, skill.description))
        const library = readLibraryList(DBState.db.utilityLibrary)
        for (const entry of library.ok ? library.entries : []) {
            if (entry.read.ok) {
                rows.push(row('user', entry.read.record.id, entry.read.record.name, entry.read.record.description))
            }
        }
        for (const item of ticked) {
            const ref = item.ref
            if (ref !== null && !rows.some((shown) => shown.key === `${ref.src}:${ref.id}`)) {
                rows.push({ key: `${ref.src}:${ref.id}`, name: text.missingSkill, detail: '', on: true, problem: 'missing', set: (on) => setLooseSkill(ref.src, ref.id, on) })
            }
        }
        return rows
    })

    function targetOf(record: McpServerRecord): string {
        const target = record.kind === 'http' ? record.http?.url ?? '' : record.stdio === undefined ? '' : [record.stdio.command, ...record.stdio.args].join(' ')
        return escapeBidiControls(`${record.kind === 'http' ? kinds.kindHttp : kinds.kindStdio}: ${target}`)
    }

    const servers = $derived.by((): Row[] => {
        const ticked = resolveMcpRefs(looseConfig(), DBState.db.utilityMcpServers).filter((item) => item.ref !== null && !item.shadowed)
        const rows: Row[] = []
        const hidden = new Set<string>()
        const list = readServerList(DBState.db.utilityMcpServers)
        for (const entry of list.ok ? list.entries : []) {
            if (!entry.read.ok || entry.shared) {
                continue
            }
            const record = entry.read.record
            if (hidePrograms && record.kind === 'stdio') {
                hidden.add(record.id)
                continue
            }
            const found = ticked.find((item) => item.ref?.id === record.id)
            const changed = found?.state === 'changed'
            rows.push({
                key: record.id, name: escapeBidiControls(record.name), detail: targetOf(record),
                on: found !== undefined && !changed, problem: changed ? 'changed' : null, set: (on) => tickServer(record.id, on),
            })
        }
        for (const item of ticked) {
            const id = item.ref?.id
            if (id !== undefined && !hidden.has(id) && !rows.some((shown) => shown.key === id)) {
                rows.push({ key: id, name: text.missingServer, detail: '', on: true, problem: 'missing', set: (on) => tickServer(id, on) })
            }
        }
        return rows
    })

    async function tickServer(id: string, on: boolean): Promise<LooseToolsResult> {
        const result = await setLooseServer(id, on)
        if (result.ok && on) {
            // A program declined earlier on this page is asked about again after a new tick.
            resetWorkspaceStdioDecline({ workspaceId: LOOSE_SCOPE, entryId: id })
        }
        return result
    }

    async function change(id: string, row: Row, on: boolean) {
        pending[id] = on
        const result = await row.set(on)
        notice = result.ok === false ? text.refusal[result.reason] : ''
        delete pending[id]
    }
</script>

{#snippet list(rows: Row[], empty: string, testid: string)}
    {#if rows.length === 0}
        <p class="text-sm text-textcolor2" data-testid="{testid}-empty">{empty}</p>
    {:else}
        <ul class="flex flex-col gap-2" data-testid={testid}>
            {#each rows as row (row.key)}
                <li class="flex min-w-0 flex-col rounded-md border px-3 py-2 {row.problem === null ? 'border-darkborderc' : 'border-draculared'}" data-testid="{testid}-row">
                    <CheckInput className="min-h-11 min-w-0" bind:check={() => pending[`${testid}:${row.key}`] ?? row.on, (on) => { void change(`${testid}:${row.key}`, row, on === true) }} disabled={looseToolsState() !== 'ready'} name={row.name} />
                    {#if row.detail !== ''}
                        <span class="min-w-0 break-words text-sm text-textcolor2 [overflow-wrap:anywhere]">{row.detail}</span>
                    {/if}
                    {#if row.problem !== null}
                        <span class="text-sm text-draculared" data-testid="{testid}-problem">{row.problem === 'changed' ? text.changed : text.missing}</span>
                    {/if}
                </li>
            {/each}
        </ul>
    {/if}
{/snippet}

<section class="flex w-full flex-col gap-3 rounded-md border border-darkborderc p-3" data-testid="loose-tools">
    <div class="flex flex-wrap items-center gap-2">
        <h3 class="font-bold">{text.heading}</h3>
        <span class="rounded-md border border-darkborderc px-2 text-xs text-textcolor2">{language.chatShellOnThisDevice}</span>
    </div>
    <p class="text-sm text-textcolor2">{text.intro}</p>
    {#if looseToolsState() === 'unreadable'}
        <p class="text-sm text-draculared" role="alert" data-testid="loose-tools-unreadable">{text.refusal.unreadable}</p>
    {/if}
    {#if notice !== ''}
        <p class="text-sm text-draculared" role="status" data-testid="loose-tools-notice">{notice}</p>
    {/if}
    <h4 class="font-bold">{language.utility.library.skills.heading}</h4>
    {@render list(skills, text.noSkills, 'loose-skills')}
    <h4 class="font-bold">{language.utility.servers.workspace.heading}</h4>
    {@render list(servers, text.noServers, 'loose-servers')}
    <div class="flex flex-wrap gap-2">
        <Button className="min-h-11" styled="outlined" ariaPressed={page === 'skills'} onclick={() => { page = page === 'skills' ? 'none' : 'skills' }}>{language.utility.library.openLibrary}</Button>
        <Button className="min-h-11" styled="outlined" ariaPressed={page === 'servers'} onclick={() => { page = page === 'servers' ? 'none' : 'servers' }}>{kinds.open}</Button>
    </div>
    {#if page === 'skills'}
        <LibraryPage onclose={() => { page = 'none' }} />
    {:else if page === 'servers'}
        <McpServerLibrary onclose={() => { page = 'none' }} />
    {/if}
</section>

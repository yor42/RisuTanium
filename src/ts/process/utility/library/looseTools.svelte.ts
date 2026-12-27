import { bundledFor } from '../../../skills/registry'
import { DBState } from '../../../stores.svelte'
import { defHash } from '../../mcp/library/mcpServerHash'
import { readServerList } from '../../mcp/library/mcpServerRecord'
import { invalidateServerClients } from '../../mcp/runServerClients'
import { CONFIG_LIMITS, readWorkspaceConfig, type McpRef, type SkillRef } from '../workspace/workspaceConfig'
import { readLibraryList } from './libraryRecord'
import { LOOSE_SCOPE } from './looseRun'

/**
 * The library skills and MCP servers the user ticked for chats without a workspace: one list for all of them, in Utility and
 * Hybrid (MC-17310, MC-17311). It is one device-local byte-store key, never in the database, a `.bin` or an `.rtb`, so a
 * backup, a card or a sync cannot tick anything. A tick names the content it was made for: a server or an own skill whose
 * definition changed since, by an edit, a restore or a sync, offers nothing until the user ticks it again. The stored shape
 * is that of a workspace config, so the same readers resolve it. A file this build cannot read offers nothing and is never
 * overwritten.
 */
export const LOOSE_TOOLS_KEY = 'consent/loose-tools.json'

type Stored = { kind: 'ready', config: Record<string, unknown> } | { kind: 'unreadable' }

let current = $state.raw<Stored | { kind: 'loading' }>({ kind: 'loading' })
let writeChain: Promise<void> = Promise.resolve()

export type LooseToolsResult = { ok: true } | { ok: false, reason: 'unreadable' | 'not-found' | 'too-many' | 'failed' }

/** The byte store is loaded on first use, so importing this module runs no platform detection. */
async function getAppStore() {
    const { getAppStore: select } = await import('../../../storage/store/appStore')
    return await select()
}

async function readStored(): Promise<Stored> {
    try {
        const { bytes } = await (await getAppStore()).read(LOOSE_TOOLS_KEY)
        if (bytes === null) {
            return { kind: 'ready', config: { v: 1 } }
        }
        const data: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
        if (typeof data === 'object' && data !== null && !Array.isArray(data) && readWorkspaceConfig(data).ok) {
            return { kind: 'ready', config: data as Record<string, unknown> }
        }
    } catch (error) {
        console.error('Utility: Failed to read the skills and servers for chats without a workspace:', error)
    }
    return { kind: 'unreadable' }
}

/** Reads the list from the store, after any change still being saved. Never throws. */
export async function refreshLooseTools(): Promise<void> {
    await writeChain
    current = await readStored()
}

/** Reactive. `loading` until the first read of this page. */
export function looseToolsState(): 'loading' | 'ready' | 'unreadable' {
    return current.kind
}

/** The list in the shape of a workspace config; undefined (nothing enabled) until it is read and when it cannot be. Reactive. */
export function looseConfig(): unknown {
    return current.kind === 'ready' ? current.config : undefined
}

/** Whether anything is ticked, usable or not; true until the first read, so a caller that protects something errs on that side. */
export function looseToolsTicked(): boolean {
    return current.kind === 'loading' || (current.kind === 'ready' && listOf(current.config, 'enabledSkills').length + listOf(current.config, 'enabledMcp').length > 0)
}

function listOf(config: Record<string, unknown>, field: 'enabledSkills' | 'enabledMcp'): unknown[] {
    const list = config[field]
    return Array.isArray(list) ? [...list as unknown[]] : []
}

/** Reads the list again, changes one field and stores it; the page follows only a change that was stored. */
async function change(field: 'enabledSkills' | 'enabledMcp', edit: (list: unknown[]) => unknown[]): Promise<LooseToolsResult> {
    let result: LooseToolsResult = { ok: false, reason: 'failed' }
    writeChain = writeChain.then(async () => {
        const stored = await readStored()
        if (stored.kind === 'unreadable') {
            current = stored
            result = { ok: false, reason: 'unreadable' }
            return
        }
        const list = edit(listOf(stored.config, field))
        if (list.length > CONFIG_LIMITS.refs) {
            result = { ok: false, reason: 'too-many' }
            return
        }
        const config = { ...stored.config, v: 1, [field]: list }
        try {
            await (await getAppStore()).write(LOOSE_TOOLS_KEY, new TextEncoder().encode(JSON.stringify(config)), 'unconditional')
            current = { kind: 'ready', config }
            result = { ok: true }
        } catch (error) {
            console.error('Utility: Failed to save the skills and servers for chats without a workspace:', error)
        }
    })
    await writeChain
    return result
}

function idOf(entry: unknown): unknown {
    return typeof entry === 'object' && entry !== null ? (entry as { id?: unknown }).id : undefined
}

function currentSkill(src: SkillRef['src'], id: string): { hash: string, version?: string } | null {
    if (src === 'bundled') {
        return bundledFor('workspace').find((skill) => skill.name === id) ?? null
    }
    const library = readLibraryList(DBState.db.utilityLibrary)
    const found = library.ok ? library.entries.find((entry) => entry.read.ok && entry.read.record.id === id) : undefined
    return found !== undefined && found.read.ok ? found.read.record : null
}

/** Ticks a skill for its content as it is now, or unticks it. A skill of Iris is not found. */
export async function setLooseSkill(src: SkillRef['src'], id: string, on: boolean): Promise<LooseToolsResult> {
    const now = on ? currentSkill(src, id) : null
    if (on && now === null) {
        return { ok: false, reason: 'not-found' }
    }
    return await change('enabledSkills', (list) => {
        const kept = list.filter((entry) => !(idOf(entry) === id && (entry as { src?: unknown }).src === src))
        if (now === null) {
            return kept
        }
        const ref: SkillRef = { src, id, hash: now.hash, at: Date.now(), ...(now.version === undefined ? {} : { version: now.version }) }
        return [...kept, ref]
    })
}

/** Ticks a server for its definition as it is now, or unticks it, which closes its clients in the runs of this scope. */
export async function setLooseServer(id: string, on: boolean): Promise<LooseToolsResult> {
    let hash: string | null = null
    if (on) {
        const servers = readServerList(DBState.db.utilityMcpServers)
        const holders = servers.ok ? servers.entries.filter((entry) => idOf(entry.raw) === id) : []
        if (holders.length !== 1 || holders[0].read.ok === false) {
            return { ok: false, reason: 'not-found' }
        }
        hash = defHash(holders[0].read.record)
    }
    const result = await change('enabledMcp', (list) => {
        const kept = list.filter((entry) => idOf(entry) !== id)
        if (hash === null) {
            return kept
        }
        const ref: McpRef = { id, hash, at: Date.now() }
        return [...kept, ref]
    })
    if (result.ok && !on) {
        invalidateServerClients(id, { workspaceId: LOOSE_SCOPE })
    }
    return result
}

export function resetLooseToolsForTests(): void {
    current = { kind: 'loading' }
    writeChain = Promise.resolve()
}

// @vitest-environment happy-dom
/**
 * The grant tools of a run that holds assistant folder grants (#2671): `grantRunEntries` builds the entries from the views the
 * list command answers, `buildTurnScope` and `advertisedFor` turn them into per-run grant tools. The views come from the real
 * `listFolderGrants` over a wire reply in the native shape; no run is opened here (the conversation rig covers that).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { grantAlias, grantRunEntries, listFolderGrants, type FolderGrantView, type FolderRunHandle, type GrantSubject } from '../../mcp/folder/folderGrants'
import { defaultFolderReply, installFolderWire, type FolderWire } from '../../mcp/folder/tests/folderWire'
import { FOLDER_GRANT_TOOLS } from '../../mcp/folderclient'
import type { ToolLoopGrants } from '../../request/toolLoop'
import { advertisedFor, FOLDER_URL } from '../advertisedFor'
import { buildTurnScope } from '../turnScope'

const SUB: GrantSubject = { kind: 'assistant', id: 'asst1' }
const gid = (n: number): string => n.toString(16).padStart(32, '0')

let fw: FolderWire

function wireRow(n: number, label: string, rights: string[], over: Record<string, unknown> = {}): Record<string, unknown> {
    return { id: gid(n), subject: SUB, label, canon: `C:\\work\\${label}`, rights, duration: 'session', state: 'active', at: n, name: null, auto: null, always: { changes: false, delete: null }, ...over }
}

async function viewsOf(rows: Array<Record<string, unknown>>): Promise<FolderGrantView[]> {
    fw.reply = (cmd) => cmd === 'folder_grants_list' ? { grants: rows, store: 'loaded' } : defaultFolderReply(cmd)
    const listed = await listFolderGrants()
    if (listed.ok === false) {
        throw new Error(`list failed: ${listed.code}`)
    }
    return listed.grants
}

const handlesOf = (views: readonly FolderGrantView[]): FolderRunHandle[] => views.map((view) => ({ grant: view.id, handle: `f${view.id.slice(1)}`, rights: view.rights, auto: null }))

async function grantsOf(views: readonly FolderGrantView[]): Promise<ToolLoopGrants> {
    return { run: 'run-1', entries: await grantRunEntries(SUB, handlesOf(views), views) }
}

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    fw = installFolderWire('windows')
})

afterEach(() => {
    fw.uninstall()
    vi.restoreAllMocks()
})

describe('A-T1 the entries and the advertised grant tools', () => {
    test('alias_from_grantAlias: every entry alias is grantAlias(view), a repeat gets a suffix, and the order is the views\'', async () => {
        const views = await viewsOf([wireRow(1, 'docs', ['discover', 'read']), wireRow(2, 'notes', ['discover', 'read']), wireRow(3, 'docs', ['discover', 'read'])])
        const grants = await grantsOf(views)

        expect(grants.entries.map((entry) => entry.alias)).toEqual([grantAlias(views[0]), grantAlias(views[1]), `${grantAlias(views[2])} (2)`])
        expect(grants.entries.map((entry) => entry.grant)).toEqual([gid(1), gid(2), gid(3)])
        expect(grants.entries.every((entry) => entry.sub === SUB && entry.duration === 'session' && /^[0-9a-f]{64}$/.test(entry.rootKey))).toBe(true)
    })

    test('entries skip a handle with no view and a view of another subject, and drop unknown rights', async () => {
        const views = await viewsOf([wireRow(1, 'docs', ['discover', 'read']), wireRow(2, 'theirs', ['discover'], { subject: { kind: 'assistant', id: 'other' } })])
        const handles: FolderRunHandle[] = [...handlesOf(views), { grant: gid(9), handle: 'x', rights: ['read'], auto: null }]
        handles[0] = { ...handles[0], rights: ['read', 'teleport', 'discover'] }

        const entries = await grantRunEntries(SUB, handles, views)

        expect(entries.map((entry) => entry.grant)).toEqual([gid(1)])
        expect(entries[0].rights).toEqual(['discover', 'read'])
    })

    test('grant_run_advertises_grant_tools_with_alias_enum: per-run copies whose folder property lists every alias and its rights', async () => {
        const views = await viewsOf([wireRow(1, 'docs', ['discover', 'read']), wireRow(2, 'notes', ['discover', 'read', 'modify'])])
        const grants = await grantsOf(views)

        const scope = buildTurnScope({ mode: 'hybrid', workspace: null, pure: true, grants })

        const folderTools = scope.tools.filter((tool) => tool.mcpURL === FOLDER_URL)
        expect(folderTools.map((tool) => tool.name)).toEqual(['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit'])
        for (const tool of folderTools) {
            const property = tool.inputSchema.properties.folder as { enum: string[], description: string }
            expect(property.enum, tool.name).toEqual(['docs', 'notes'])
            expect(property.description, tool.name).toContain('docs: discover, read')
            expect(property.description, tool.name).toContain('notes: discover, read, modify')
            expect(FOLDER_GRANT_TOOLS.find((shared) => shared.name === tool.name)).not.toBe(tool)
        }
        expect(FOLDER_GRANT_TOOLS.every((tool) => tool.inputSchema.properties.folder.enum === undefined)).toBe(true)
        expect(scope.grants).toBe(grants)
        expect([...scope.advertised].filter((key) => key.includes('folder_'))).toHaveLength(5)
    })
})

describe('A-T6 the rights decide which grant tools are offered', () => {
    test('rights_filter_advertised_grant_tools: read-only entries offer list, read and search and no write tool', async () => {
        const grants = await grantsOf(await viewsOf([wireRow(1, 'docs', ['discover', 'read'])]))

        const { tools } = advertisedFor({ mode: 'utility', workspace: null, grants })

        expect(tools.map((tool) => tool.name)).toEqual(['folder_list', 'folder_read', 'folder_search'])
    })

    test('a grant with no right a tool needs offers no tool at all', async () => {
        const grants = await grantsOf(await viewsOf([wireRow(1, 'docs', ['create'])]))

        expect(advertisedFor({ mode: 'utility', workspace: null, grants }).tools).toEqual([])
    })
})

describe('A-T5 a read-only request holds no grants', () => {
    test('read_only_scope_drops_grants: buildTurnScope keeps none of them for a read-only request', async () => {
        const grants = await grantsOf(await viewsOf([wireRow(1, 'docs', ['discover', 'read'])]))

        const scope = buildTurnScope({ mode: 'utility', workspace: null, pure: true, readOnly: true, grants })

        expect(scope.grants).toBeNull()
        expect(scope.tools.some((tool) => tool.mcpURL === FOLDER_URL)).toBe(false)
    })

    test('a workspace folder\'s own tools win: grants add none beside them', async () => {
        const grants = await grantsOf(await viewsOf([wireRow(1, 'docs', ['discover', 'read'])]))

        const { tools } = advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, folder: { workspaceId: 'w1', canon: 'C:\\work\\root' }, grants })

        const folderNames = tools.filter((tool) => tool.mcpURL === FOLDER_URL).map((tool) => tool.name)
        expect(folderNames).toEqual(['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete'])
        expect(tools.every((tool) => tool.inputSchema.properties?.folder === undefined)).toBe(true)
    })
})

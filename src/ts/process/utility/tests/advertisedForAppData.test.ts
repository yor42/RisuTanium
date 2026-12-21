/**
 * The `appData` flag of `advertisedFor` is off by default and nothing sets it: the app-data tools are offered only to a
 * caller that asks, never in a read-only request, and no production source asks (T-ADV1, T-ADV2).
 */
import { describe, expect, test, vi } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { advertisedToolKey } from '../../request/toolLoop'
import { WORKSPACE_TOOLS } from '../../mcp/workspaceclient'
import { APPDATA_TOOLS, AppDataClient } from '../../mcp/appdata/appDataClient'
import { advertisedFor } from '../advertisedFor'

const NAMES = ['app_list', 'app_search', 'app_read', 'app_read_chat', 'app_read_settings', 'app_open_character']
const KEYS = NAMES.map((name) => advertisedToolKey(name, 'internal:appdata')).sort()

describe('T-ADV1 the flag', () => {
    test.each(['utility', 'hybrid'] as const)('%s offers no app-data tool unless asked, with or without a workspace', (mode) => {
        for (const workspace of [null, { id: 'w1' }]) {
            const { tools, advertised } = advertisedFor({ mode, workspace, pure: true, checklist: true })
            expect(tools.filter((tool) => tool.mcpURL === 'internal:appdata')).toEqual([])
            expect([...advertised].filter((key) => key.includes('app_'))).toEqual([])
            const off = advertisedFor({ mode, workspace, pure: true, checklist: true, appData: false })
            expect(off.tools).toEqual(tools)
        }
    })

    test.each(['utility', 'hybrid'] as const)('%s with the flag offers exactly the six tools under the app-data client, after the other tools', (mode) => {
        const without = advertisedFor({ mode, workspace: null, pure: true, checklist: true })
        const withFlag = advertisedFor({ mode, workspace: null, pure: true, checklist: true, appData: true })
        expect(withFlag.tools.slice(0, without.tools.length)).toEqual(without.tools)
        const added = withFlag.tools.slice(without.tools.length)
        expect(added.map((tool) => tool.name)).toEqual(NAMES)
        expect(added.every((tool) => tool.mcpURL === 'internal:appdata')).toBe(true)
        expect([...withFlag.advertised].filter((key) => key.includes('app_')).sort()).toEqual(KEYS)
        const inWorkspace = advertisedFor({ mode, workspace: { id: 'w1' }, appData: true })
        expect(inWorkspace.tools.slice(0, WORKSPACE_TOOLS.length).map((tool) => tool.name)).toEqual(WORKSPACE_TOOLS.map((tool) => tool.name))
        expect(inWorkspace.tools.slice(WORKSPACE_TOOLS.length).map((tool) => tool.name)).toEqual(NAMES)
    })

    test('a read-only request never offers an app-data tool', () => {
        const { tools, advertised } = advertisedFor({ mode: 'utility', workspace: null, pure: true, readOnly: true, appData: true })
        expect(tools.some((tool) => tool.mcpURL === 'internal:appdata')).toBe(false)
        expect([...advertised].some((key) => key.includes('app_'))).toBe(false)
    })
})

describe('T-ADV2 the family stays dark', () => {
    test('the client lists no tool and its constant is exactly the six names', async () => {
        expect(await new AppDataClient().getToolList()).toEqual([])
        expect(APPDATA_TOOLS.map((tool) => tool.name)).toEqual(NAMES)
    })

    test('no production source passes the flag, so no run offers the tools', () => {
        const root = join(process.cwd(), 'src')
        const found: string[] = []
        const walk = (dir: string): void => {
            for (const name of readdirSync(dir)) {
                const path = join(dir, name)
                if (statSync(path).isDirectory()) {
                    if (name !== 'node_modules') {
                        walk(path)
                    }
                } else if (/\.(ts|svelte)$/.test(name) && !/\.test\./.test(name) && /\bappData\s*:\s*(?!false\b)/.test(readFileSync(path, 'utf8'))) {
                    found.push(relative(root, path).split(sep).join('/'))
                }
            }
        }
        walk(root)
        expect(found.filter((path) => !path.includes('/tests/'))).toEqual([])
    })
})

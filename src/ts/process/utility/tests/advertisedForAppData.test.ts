/**
 * The `appData` flag of `advertisedFor` is off by default: the five read tools are offered only to a caller that asks,
 * never in a read-only request, and the only production sources that ask are the send of a run and the loop of a schedule
 * whose switch is on (T-ADV1, T-ADV2, T-RUN8).
 */
import { describe, expect, test, vi } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { advertisedToolKey } from '../../request/toolLoop'
import { WORKSPACE_TOOLS } from '../../mcp/workspaceclient'
import { APPDATA_TOOLS, AppDataClient } from '../../mcp/appdata/appDataClient'
import { advertisedFor } from '../advertisedFor'

const ALL_NAMES = ['app_list', 'app_search', 'app_read', 'app_read_chat', 'app_read_settings', 'app_open_character']
// `app_open_character` stays unadvertised: a run cannot move its own target.
const NAMES = ALL_NAMES.filter((name) => name !== 'app_open_character')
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

    test.each(['utility', 'hybrid'] as const)('%s with the flag offers exactly the five read tools under the app-data client, after the other tools', (mode) => {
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

const HYBRID_NAMES = [
    'iris-read-skill', 'iris-propose-character-edit', 'iris-propose-lorebook-edit', 'iris-propose-regex-edit', 'iris-propose-greeting-edit',
    'iris-propose-script-edit', 'iris-read-lorebook-entries', 'iris-read-triggers',
    'iris-propose-character-delete', 'iris-propose-character-create',
    'iris-propose-settings-edit', 'iris-propose-persona-edit',
    'iris-propose-module-edit', 'iris-propose-module-lorebook-edit', 'iris-propose-module-regex-edit',
    'iris-propose-preset-edit', 'iris-propose-preset-regex-edit', 'iris-propose-preset-template-edit',
]

function stringsOf(value: unknown): string[] {
    if (typeof value === 'string') {
        return [value]
    }
    if (Array.isArray(value)) {
        return value.flatMap(stringsOf)
    }
    if (typeof value === 'object' && value !== null) {
        return Object.values(value).flatMap(stringsOf)
    }
    return []
}

describe('T1 and T27 the propose set', () => {
    test('E5-T13 the propose set names the delete and the create tool', () => {
        const proposed = advertisedFor({ mode: 'hybrid', workspace: null, pure: true, appData: true, propose: true })
        const names = proposed.tools.filter((tool) => tool.mcpURL === 'internal:iris').map((tool) => tool.name)
        expect(names).toContain('iris-propose-character-delete')
        expect(names).toContain('iris-propose-character-create')
        const readOnly = advertisedFor({ mode: 'hybrid', workspace: null, pure: true, appData: true, propose: false })
        expect(readOnly.tools.some((tool) => tool.name === 'iris-propose-character-delete' || tool.name === 'iris-propose-character-create')).toBe(false)
    })

    test('propose with appData adds the seventeen Iris tools and the open tool, after the five reads, and nothing from risuaccess', () => {
        const base = advertisedFor({ mode: 'hybrid', workspace: null, pure: true, appData: true })
        const proposed = advertisedFor({ mode: 'hybrid', workspace: null, pure: true, appData: true, propose: true })
        const added = proposed.tools.slice(base.tools.length)
        expect(added.filter((tool) => tool.mcpURL === 'internal:iris').map((tool) => tool.name).sort()).toEqual([...HYBRID_NAMES].sort())
        expect(added.filter((tool) => tool.mcpURL === 'internal:appdata').map((tool) => tool.name)).toEqual(['app_open_character'])
        expect(added).toHaveLength(HYBRID_NAMES.length + 1)
        expect(proposed.tools.some((tool) => tool.mcpURL === 'internal:risuai')).toBe(false)
        expect(proposed.advertised.has(advertisedToolKey('app_open_character', 'internal:appdata'))).toBe(true)
    })

    test('propose is honoured only with appData and never in a read-only request', () => {
        for (const input of [{ propose: true }, { appData: false, propose: true }, { appData: true, propose: true, readOnly: true }]) {
            const { tools } = advertisedFor({ mode: 'hybrid', workspace: null, pure: true, ...input })
            expect(tools.some((tool) => tool.mcpURL === 'internal:iris' || tool.name === 'app_open_character')).toBe(false)
        }
        for (const mode of ['utility', 'hybrid'] as const) {
            const inWorkspace = advertisedFor({ mode, workspace: { id: 'w1' }, appData: true, propose: true })
            expect(inWorkspace.tools.filter((tool) => tool.mcpURL === 'internal:iris')).toHaveLength(HYBRID_NAMES.length)
        }
    })

    test('E6-T-ENUM no advertised Hybrid tool schema holds an empty-string enum value, which Gemini function declarations refuse', () => {
        const { tools } = advertisedFor({ mode: 'hybrid', workspace: null, pure: true, appData: true, propose: true })
        const emptyEnums: string[] = []
        const walk = (node: unknown, path: string): void => {
            if (Array.isArray(node)) {
                node.forEach((item, index) => walk(item, `${path}[${index}]`))
            } else if (typeof node === 'object' && node !== null) {
                for (const [key, value] of Object.entries(node)) {
                    if (key === 'enum' && Array.isArray(value) && value.some((option) => option === '')) {
                        emptyEnums.push(path)
                    }
                    walk(value, `${path}.${key}`)
                }
            }
        }
        const hybrid = tools.filter((tool) => tool.mcpURL === 'internal:iris')
        expect(hybrid.length).toBeGreaterThan(0)
        for (const tool of hybrid) {
            walk(tool.inputSchema, tool.name)
        }
        expect(emptyEnums).toEqual([])
    })

    test('T25 every tool name in any string of a Hybrid tool (schema descriptions included) is advertised', () => {
        const { tools } = advertisedFor({ mode: 'hybrid', workspace: null, pure: true, appData: true, propose: true })
        const advertisedNames = new Set(tools.map((tool) => tool.name))
        const hybrid = tools.filter((tool) => tool.mcpURL === 'internal:iris')
        const mentioned = new Set<string>()
        for (const tool of hybrid) {
            for (const text of stringsOf(tool)) {
                for (const match of text.matchAll(/\b(?:iris-(?:read|propose)|risu-(?:get|set|list|add|delete))-[a-z]+(?:-[a-z]+)*\b|\bapp_[a-z_]+\b/g)) {
                    mentioned.add(match[0])
                }
            }
        }
        expect(mentioned.size).toBeGreaterThan(0)
        for (const name of mentioned) {
            expect(advertisedNames.has(name), name).toBe(true)
        }
        expect([...mentioned].some((name) => name.startsWith('risu-'))).toBe(false)
        expect(mentioned.has('iris-read-creator-notes')).toBe(false)
    })
})

describe('T-ADV2 the family is offered only by the send of a run and by a schedule with the switch on', () => {
    test('the client lists no tool and its constant is exactly the six names', async () => {
        expect(await new AppDataClient().getToolList()).toEqual([])
        expect(APPDATA_TOOLS.map((tool) => tool.name)).toEqual(ALL_NAMES)
    })

    test('T-RUN8 the open tool is never advertised without the propose set', () => {
        for (const input of [{ appData: true }, { appData: true, propose: false }, { propose: true }, { appData: false, propose: true }]) {
            const { tools, advertised } = advertisedFor({ mode: 'hybrid', workspace: null, pure: true, ...input })
            expect(tools.some((tool) => tool.name === 'app_open_character')).toBe(false)
            expect(advertised.has(advertisedToolKey('app_open_character', 'internal:appdata'))).toBe(false)
        }
    })

    test('only the conversation engine and the schedule loop pass the flag, and not as a literal true', () => {
        const root = join(process.cwd(), 'src')
        const found: string[] = []
        const registered: string[] = []
        const walk = (dir: string): void => {
            for (const name of readdirSync(dir)) {
                const path = join(dir, name)
                if (statSync(path).isDirectory()) {
                    if (name !== 'node_modules') {
                        walk(path)
                    }
                } else if (/\.(ts|svelte)$/.test(name) && !/\.test\./.test(name)) {
                    const text = readFileSync(path, 'utf8')
                    if (/\bappData\s*:(?!\s*false\b)/.test(text)) {
                        found.push(relative(root, path).split(sep).join('/'))
                    }
                    if (/\bregisterAppDataRun\(/.test(text) && !path.endsWith(`${sep}appDataRun.ts`)) {
                        registered.push(relative(root, path).split(sep).join('/'))
                    }
                }
            }
        }
        walk(root)
        const read = (path: string): string => readFileSync(join(root, path), 'utf8')
        const engineFile = 'ts/process/utility/utilityConversation.svelte.ts'
        const loopFile = 'ts/process/utility/schedules/unattendedRun.ts'
        // Files that only carry the schedule's own `appData` switch: they build no tool set.
        const switchFiles = [
            'lib/Utility/ScheduleRunCard.svelte',
            'ts/process/utility/schedules/runCommands.ts',
            'ts/process/utility/schedules/scheduleArmHash.ts',
            'ts/process/utility/schedules/scheduleState.ts',
        ]
        expect(found.filter((path) => !path.includes('/tests/')).sort()).toEqual([...switchFiles, loopFile, engineFile].sort())
        for (const path of switchFiles) {
            expect(read(path), path).not.toMatch(/\b(?:advertisedFor|assembleRunScope|buildTurnScope)\s*\(/)
        }
        expect(read(engineFile)).toMatch(/\bappData\s*:\s*appDataInput\s*!==\s*null/)
        // The loop asks only for an arm with the switch, never on the server, and offers the tools only with loaded app data.
        const loop = read(loopFile)
        expect(loop).toMatch(/\bconst wantsAppData = auth\.appData === true && !serverFolder\b/)
        expect(loop).toMatch(/\bconst suggests = run\.earlier === undefined \|\| !serverFolder\b/)
        expect(loop).toMatch(/\bconst appData = wantsAppData \? await loadAppData\(run, suggests, serverFolder\) : null\b/)
        expect(loop).toMatch(/\bassembleRunScope\(\{[^{}]*\bappData: appData !== null\b/)
        // The one other `appData` is the gate's reading of the arm, not an offer of tools.
        expect(loop).toMatch(/\bwantsAppData && read\.appData === true \? \{ appData: true as const \}/)
        expect([...loop.matchAll(/\bappData\s*:\s*([^,}]*)/g)].map((match) => match[1].trim())).toEqual(['appData !== null', 'true as const'])
        // T-RUN3: a scheduled run without the switch, a sub-task, a compaction or an Iris sheet never registers an app-data run.
        expect(registered.filter((path) => !path.includes('/tests/')).sort()).toEqual([loopFile, engineFile].sort())
    })
})

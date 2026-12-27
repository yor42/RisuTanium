/**
 * E0 (D2-0): `buildTurnScope` is `advertisedFor` plus the folder and the streaming value, for every input shape a
 * Utility or Hybrid run has today; `applyTurnScope` puts exactly the scope's set and folder on the loop.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { WORKSPACE_TOOLS } from '../../mcp/workspaceclient'
import { advertisedToolKey, newToolLoop, type ToolLoopFolder, type ToolLoopGrants } from '../../request/toolLoop'
import { advertisedFor, type AdvertisedTool } from '../advertisedFor'
import { applyTurnScope, buildTurnScope, streamingPolicy, streamsWithTools, type ToolStreamRoute, type TurnScopeInput } from '../turnScope'
import { LLMFormat, LLMProvider } from '../../../model/types'

const SKILL = { label: 's', src: 'user', id: 'u1', name: 's', description: 'd' } as const
const SCRIPTS: AdvertisedTool[] = [
    { ...WORKSPACE_TOOLS[0], name: 'script_a', mcpURL: 'wsscript:w1/a' },
    { ...WORKSPACE_TOOLS[0], name: 'script_b', mcpURL: 'wsscript:w1/b' },
]
const SERVERS: AdvertisedTool[] = [{ name: 'lookup', description: 'd', inputSchema: { type: 'object' }, mcpURL: `wsmcp:http/srv-1/${'a'.repeat(64)}` }]
const SAME_FOLDER: ToolLoopFolder = { workspaceId: 'w1', canon: 'C:/synthetic/w1' }
const OTHER_FOLDER: ToolLoopFolder = { workspaceId: 'w2', canon: 'C:/synthetic/w2' }

function matrix(): Array<{ name: string, input: TurnScopeInput }> {
    const cases: Array<{ name: string, input: TurnScopeInput }> = []
    for (const mode of ['utility', 'hybrid'] as const) {
        for (const workspace of [null, { id: 'w1' }]) {
            for (const pure of [false, true]) {
                for (const [folderName, folder] of [['omitted', undefined], ['null', null], ['same', SAME_FOLDER], ['other', OTHER_FOLDER]] as const) {
                    for (const skills of [[], [SKILL]]) {
                        for (const scripts of [[], SCRIPTS]) {
                            for (const servers of [[], SERVERS]) {
                                const input: TurnScopeInput = { mode, workspace, skills, scripts, servers, pure }
                                if (folder !== undefined) {
                                    input.folder = folder
                                }
                                const name = `${mode} ws=${workspace === null ? 'none' : 'w1'} pure=${pure} folder=${folderName} skills=${skills.length} scripts=${scripts.length} servers=${servers.length}`
                                cases.push({ name, input })
                            }
                        }
                    }
                }
            }
        }
    }
    return cases
}

describe('E0: buildTurnScope is advertisedFor plus the folder and the streaming rule', () => {
    test.each(matrix())('$name', ({ input }) => {
        const expected = advertisedFor(input)
        const scope = buildTurnScope(input)

        expect(scope.tools).toEqual(expected.tools)
        expect([...scope.advertised]).toEqual([...expected.advertised])
        expect([...scope.advertised]).toEqual(scope.tools.map((tool) => advertisedToolKey(tool.name, tool.mcpURL)))
        expect(scope.useStreaming).toBe(scope.tools.length === 0)
        expect(scope.folder).toBe(input.folder ?? null)
    })

    test('anchors: a workspace-free run with pure tools does not stream; one without them streams; a workspace run does not', () => {
        expect(buildTurnScope({ mode: 'hybrid', workspace: null, pure: true }).useStreaming).toBe(false)
        expect(buildTurnScope({ mode: 'hybrid', workspace: null, pure: false }).useStreaming).toBe(true)
        expect(buildTurnScope({ mode: 'utility', workspace: { id: 'w1' } }).useStreaming).toBe(false)
    })

    test('an injected streaming rule decides the streaming value and receives the scope\'s tools', () => {
        const policy = vi.fn((_tools: readonly AdvertisedTool[]) => true)
        const scope = buildTurnScope({ mode: 'utility', workspace: { id: 'w1' }, streamingPolicy: policy })

        expect(scope.useStreaming).toBe(true)
        expect(policy).toHaveBeenCalledTimes(1)
        expect(policy.mock.calls[0][0]).toBe(scope.tools)
        expect(buildTurnScope({ mode: 'hybrid', workspace: null, streamingPolicy: () => false }).useStreaming).toBe(false)
    })

    test('the default streaming rule streams only without tools', () => {
        expect(streamingPolicy([])).toBe(true)
        expect(streamingPolicy(SERVERS)).toBe(false)
    })
})

describe('E0: applyTurnScope', () => {
    test('a scope without a folder sets the advertised set and leaves the folder absent', () => {
        const loop = newToolLoop(null)
        const scope = buildTurnScope({ mode: 'hybrid', workspace: null, pure: true })

        expect(applyTurnScope(loop, scope)).toBeUndefined()
        expect(loop.advertised).toBe(scope.advertised)
        expect('folder' in loop).toBe(false)
    })

    test('a scope with a folder sets the folder and the advertised set together', () => {
        const loop = newToolLoop(null)
        const scope = buildTurnScope({ mode: 'utility', workspace: { id: 'w1' }, folder: SAME_FOLDER })

        applyTurnScope(loop, scope)

        expect(loop.folder).toBe(SAME_FOLDER)
        expect(loop.advertised).toBe(scope.advertised)
    })

    test('guard: a scope without a folder leaves a folder already on the loop as it was', () => {
        const loop = newToolLoop(null)
        loop.folder = SAME_FOLDER

        applyTurnScope(loop, buildTurnScope({ mode: 'utility', workspace: { id: 'w1' } }))

        expect(loop.folder).toBe(SAME_FOLDER)
    })
})

describe('D1-3a: the grants of a scope', () => {
    const GRANTS: ToolLoopGrants = {
        run: 'r1',
        entries: [{ alias: 'docs', grant: 'g1', handle: 'h1', rights: ['read'], rootKey: 'rk', sub: { kind: 'assistant', id: 'a1' }, duration: 'session' }],
    }

    test('L1 apply_turn_scope_sets_grants_and_a_scope_without_leaves_them', () => {
        const withGrants = buildTurnScope({ mode: 'utility', workspace: null, pure: true, grants: GRANTS })
        const without = buildTurnScope({ mode: 'utility', workspace: null, pure: true })
        const loop = newToolLoop(null)
        const other = newToolLoop(null)
        other.grants = GRANTS

        expect(withGrants.grants).toBe(GRANTS)
        expect(without.grants).toBeNull()
        applyTurnScope(loop, withGrants)
        applyTurnScope(other, without)

        expect(loop.grants).toBe(GRANTS)
        expect(other.grants).toBe(GRANTS)
        const bare = newToolLoop(null)
        applyTurnScope(bare, without)
        expect('grants' in bare).toBe(false)
    })
})

describe('the read-only scope of a sub-task', () => {
    test('buildTurnScope carries readOnly and applyTurnScope marks the loop; a scope that is not read-only leaves the loop unmarked', () => {
        const readOnly = buildTurnScope({ mode: 'utility', workspace: null, pure: true, readOnly: true })
        const ordinary = buildTurnScope({ mode: 'utility', workspace: null, pure: true })
        const marked = newToolLoop(null)
        const plain = newToolLoop(null)

        applyTurnScope(marked, readOnly)
        applyTurnScope(plain, ordinary)

        expect(readOnly.readOnly).toBe(true)
        expect(ordinary.readOnly).toBe(false)
        expect(marked.readOnly).toBe(true)
        expect(plain.readOnly).toBeUndefined()
        expect(marked.advertised).toBe(readOnly.advertised)
    })
})

describe('T2: which routes stream a reply that offers tools', () => {
    const values = <T extends Record<string, string | number>>(all: T): T[keyof T][] => Object.values(all).filter((value) => typeof value === typeof Object.values(all).at(-1)) as T[keyof T][]
    const openAI: ToolStreamRoute = { pin: null, model: { provider: LLMProvider.OpenAI, format: LLMFormat.OpenAICompatible } }

    const anthropic: ToolStreamRoute = { pin: null, model: { provider: LLMProvider.Anthropic, format: LLMFormat.Anthropic } }

    const google: ToolStreamRoute = { pin: null, model: { provider: LLMProvider.GoogleCloud, format: LLMFormat.GoogleCloud } }
    const vertex: ToolStreamRoute = { pin: null, model: { provider: LLMProvider.VertexAI, format: LLMFormat.VertexAIGemini } }

    test('T23 (RR) exactly four provider and format pairs are allowed: OpenAI\'s, Anthropic\'s and Google\'s two own', () => {
        const allowed: string[] = []
        for (const provider of values(LLMProvider)) {
            for (const format of values(LLMFormat)) {
                if (streamsWithTools({ pin: null, model: { provider: provider as LLMProvider, format: format as LLMFormat } })) {
                    allowed.push(`${provider}:${format}`)
                }
            }
        }
        expect(allowed.sort()).toEqual([
            `${LLMProvider.OpenAI}:${LLMFormat.OpenAICompatible}`, `${LLMProvider.Anthropic}:${LLMFormat.Anthropic}`,
            `${LLMProvider.GoogleCloud}:${LLMFormat.GoogleCloud}`, `${LLMProvider.VertexAI}:${LLMFormat.VertexAIGemini}`,
        ].sort())
    })

    test.each<[string, ToolStreamRoute]>([['Google', google], ['Vertex', vertex]])('T23 (RR) %s is refused with a pin, an own endpoint or Simplified tool usage', (_name, route) => {
        expect(streamsWithTools(route)).toBe(true)
        expect(streamsWithTools({ ...route, pin: {} })).toBe(false)
        expect(streamsWithTools({ ...route, model: { ...route.model, endpoint: 'https://other.test/v1' } })).toBe(false)
        expect(streamsWithTools({ ...route, simplifiedToolUse: true })).toBe(false)
    })

    test('an OpenAI Responses model with tools does not stream', () => {
        const responses: ToolStreamRoute = { pin: null, model: { id: 'gpt4o-response-api', provider: LLMProvider.OpenAI, format: LLMFormat.OpenAIResponseAPI } }
        expect(streamsWithTools(openAI)).toBe(true)
        expect(streamsWithTools(responses)).toBe(false)
    })

    test('NanoGPT streams with tools unpinned, and not pinned', () => {
        const nanogpt: ToolStreamRoute = { pin: null, model: { id: 'nanogpt', provider: LLMProvider.NanoGPT, format: LLMFormat.NanoGPT } }
        expect(streamsWithTools(nanogpt)).toBe(true)
        expect(streamsWithTools({ ...nanogpt, pin: {} })).toBe(false)
        expect(streamsWithTools({ ...nanogpt, simplifiedToolUse: true })).toBe(false)
    })

    test.each<[string, Partial<ToolStreamRoute>]>([
        ['a pin', { pin: {} }],
        ['an own endpoint', { model: { ...anthropic.model, endpoint: 'https://other.test/v1' } }],
        ['Simplified tool usage', { simplifiedToolUse: true }],
    ])('A-T1 (RR) refused on Anthropic too: %s', (_name, change) => {
        expect(streamsWithTools(anthropic)).toBe(true)
        expect(streamsWithTools({ ...anthropic, ...change })).toBe(false)
    })

    test.each<[string, ToolStreamRoute]>([
        ['a pin', { ...openAI, pin: {} }],
        ['an own endpoint', { pin: null, model: { ...openAI.model, endpoint: 'https://other.test/v1' } }],
        ['Simplified tool usage', { ...openAI, simplifiedToolUse: true }],
        ['a missing provider', { pin: null, model: { format: LLMFormat.OpenAICompatible } }],
        ['a missing format', { pin: null, model: { provider: LLMProvider.OpenAI } }],
    ])('refused: %s', (_name, route) => {
        expect(streamsWithTools(openAI)).toBe(true)
        expect(streamsWithTools(route)).toBe(false)
    })
})

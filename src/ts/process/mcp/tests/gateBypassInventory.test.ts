/**
 * Which paths reach an MCP client without the authorization gate (#1265 S4, TS-13). The approval log is written by the gate, so
 * a path around the gate leaves no entry. The inventory is a source scan: only the user's own Playground call
 * (`callMCPToolByUser`) and the iris client's read-only delegation to the risuaccess client may reach a client without
 * `authorizeToolCall`. A new route must be added here on purpose. The scan is textual and cannot see a client reached through
 * a variable alias or a dynamic import; that limit is accepted (A13), and the gate tests prove the routes it can see.
 */
import { describe, expect, test } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const ROOT = join(process.cwd(), 'src')

function sources(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) {
            if (name !== 'tests' && name !== 'node_modules') {
                sources(path, out)
            }
        } else if (/\.(ts|svelte)$/.test(name) && !/\.test\./.test(name)) {
            out.push(path)
        }
    }
    return out
}

const rel = (path: string) => relative(ROOT, path).split(sep).join('/')

function callersOf(pattern: RegExp): string[] {
    return sources(ROOT)
        .filter((path) => pattern.test(readFileSync(path, 'utf8')))
        .map(rel)
        .sort()
}

describe('routes to an MCP client', () => {
    test('only mcp.ts dispatches to a client, and only callMCPTool (after the gate) and callMCPToolByUser call the dispatcher', () => {
        expect(callersOf(/\bdispatchToClient\(/)).toEqual(['ts/process/mcp/mcp.ts'])
        const text = readFileSync(join(ROOT, 'ts/process/mcp/mcp.ts'), 'utf8')
        const calls = [...text.matchAll(/\bdispatchToClient\(/g)].length
        // The definition, the gated call and the Playground call.
        expect(calls).toBe(3)
        const gated = text.slice(text.indexOf('export async function callMCPTool('), text.indexOf('export async function callMCPToolByUser('))
        expect(gated.indexOf('authorizeToolCall(')).toBeGreaterThan(-1)
        expect(gated.indexOf('authorizeToolCall(')).toBeLessThan(gated.indexOf('dispatchToClient('))
    })

    test('the app-data family reaches no client method: no appdata source calls one, and it is built only by the registry case', () => {
        const appdata = sources(join(ROOT, 'ts/process/mcp/appdata'))
        expect(appdata.length).toBeGreaterThan(5)
        for (const path of appdata) {
            expect(readFileSync(path, 'utf8'), rel(path)).not.toMatch(/\.callTool\(/)
        }
        expect(callersOf(/\bnew AppDataClient\(/)).toEqual(['ts/process/mcp/mcp.ts'])
    })

    test('only the Playground calls callMCPToolByUser', () => {
        expect(callersOf(/\bcallMCPToolByUser\(/)).toEqual(['lib/Playground/PlaygroundMCP.svelte', 'ts/process/mcp/mcp.ts'])
    })

    test('a client method is called only by mcp.ts and the workspace stdio owner', () => {
        const members = sources(join(ROOT, 'ts'))
            .filter((path) => /\.callTool\(/.test(readFileSync(path, 'utf8')))
            .map(rel)
            .sort()
        expect(members).toEqual(['ts/process/mcp/mcp.ts', 'ts/process/mcp/workspaceStdio.ts'])
    })

    test('the workspace stdio owner is called for a tool only from the wsmcp: branch that the gated dispatcher reaches', () => {
        expect(callersOf(/\bcallWorkspaceStdio\b/)).toEqual(['ts/process/mcp/mcp.ts', 'ts/process/mcp/workspaceStdio.ts'])
        const text = readFileSync(join(ROOT, 'ts/process/mcp/mcp.ts'), 'utf8')
        const stdioBranch = text.slice(text.indexOf('async function callWorkspaceStdioServer('), text.indexOf('async function dispatchToClient('))
        expect(stdioBranch).toMatch(/callWorkspaceStdio\(/)
        expect(text.match(/\bcallWorkspaceStdio\(/g)?.length).toBe(1)
        expect(text.match(/\bcallWorkspaceStdioServer\(/g)?.length).toBe(2)
        const wsBranch = text.slice(text.indexOf('async function callWorkspaceServer('), text.indexOf('async function callWorkspaceStdioServer('))
        expect(wsBranch).toMatch(/callWorkspaceStdioServer\(/)
    })

    test('the workspace stdio listing is called only by the listing in runServerTools.ts besides its own module', () => {
        expect(callersOf(/\blistWorkspaceStdio\b/)).toEqual(['ts/process/mcp/workspaceStdio.ts', 'ts/process/utility/runServerTools.ts'])
        const text = readFileSync(join(ROOT, 'ts/process/utility/runServerTools.ts'), 'utf8')
        expect(text.match(/\blistWorkspaceStdio\(/g)?.length).toBe(1)
    })

    test('T33c the workspace-server listing and run clients never call a client method; the wsmcp: call is made inside mcp.ts', () => {
        for (const path of ['ts/process/utility/runServerTools.ts', 'ts/process/mcp/runServerClients.ts', 'ts/process/mcp/libraryTransport.ts']) {
            expect(readFileSync(join(ROOT, path), 'utf8'), path).not.toMatch(/\.callTool\(/)
        }
        const text = readFileSync(join(ROOT, 'ts/process/mcp/mcp.ts'), 'utf8')
        const branch = text.slice(text.indexOf('async function callWorkspaceServer('), text.indexOf('async function dispatchToClient('))
        expect(branch).toMatch(/\.callTool\(/)
        expect(branch).toMatch(/getRunServerClient\(/)
        expect(branch).not.toMatch(/ensureMCP\(|createMCPClient\(|registerMCP\(/)
    })

    test('T33b only the library transport, the speech clip transport and the confirmed-address send of a module reach the library native fetch, and no plugin or module surface imports the library transport', () => {
        expect(callersOf(/\blibraryNativeFetch\b/)).toEqual([
            'ts/network/untrustedFetch.ts',
            'ts/process/mcp/libraryTransport.ts',
            'ts/process/mcp/moduleAddress.ts',
            'ts/process/utility/schedules/runServices.ts',
            'ts/process/utility/speech/transport.ts',
        ])
        // A scheduled run's servers hand the wrapper to the library transport, only as the inner function of the noting fetch.
        const services = readFileSync(join(ROOT, 'ts/process/utility/schedules/runServices.ts'), 'utf8')
        expect(services).not.toMatch(/\b(untrustedNativeFetch|untrustedGlobalFetch|globalFetch|fetchNative|userScriptFetch)\b/)
        expect(services).not.toMatch(/\.callTool\(/)
        expect(services).not.toMatch(/\blibraryNativeFetch\s*\(/)
        const uses = services.split(/\r?\n/).filter((line) => /\blibraryNativeFetch\b/.test(line)).map((line) => line.trim())
        expect(uses).toEqual([
            "{ prepareHttpAccess, prepareStdioAccess }, { createLibraryTransport }, { MCPClient }, { libraryNativeFetch, nodeLibraryCaps },",
            "{ fetch: notedFetch(row, seams.fetch ?? libraryNativeFetch) },",
        ])
        // The speech route is deliberate and uses only the policy-carrying wrapper, never the unpoliced natives.
        const speech = readFileSync(join(ROOT, 'ts/process/utility/speech/transport.ts'), 'utf8')
        expect(speech).not.toMatch(/\b(untrustedNativeFetch|untrustedGlobalFetch|globalFetch|fetchNative|userScriptFetch)\b/)
        const importers = callersOf(/from\s+["'][^"']*\blibraryTransport["']/)
        expect(importers).toEqual([
            'ts/process/mcp/library/mcpOAuthSignIn.ts',
            'ts/process/mcp/library/mcpOAuthStore.ts',
            'ts/process/mcp/mcplib.ts',
            'ts/process/mcp/moduleAddress.ts',
            'ts/process/mcp/runServerClients.ts',
            'ts/process/utility/runServerTools.ts',
            'ts/process/utility/schedules/runServices.ts',
        ])
        for (const path of importers) {
            expect(path.startsWith('ts/plugins/'), path).toBe(false)
        }
        // The module path takes only the type of a send function, never the transport itself.
        const moduleAddress = readFileSync(join(ROOT, 'ts/process/mcp/moduleAddress.ts'), 'utf8')
        expect(moduleAddress.match(/^import .*\blibraryTransport['"].*$/gm)?.map((line) => line.trim())).toEqual(["import type { LibrarySend } from './libraryTransport'"])
    })

    // The OAuth modules.
    test.each([
        'ts/process/mcp/library/mcpOAuthSignIn.ts',
        'ts/process/mcp/library/mcpOAuthStore.ts',
        'ts/process/mcp/library/mcpOAuthFlow.ts',
    ])('DX1 %s reaches the network only through the OAuth egress and writes slot values only through the model', (path) => {
        const text = readFileSync(join(ROOT, path), 'utf8')
        const named: string[] = []
        for (const match of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*["'][^"']*\blibraryTransport["']/g)) {
            for (const part of match[1].split(',')) {
                const name = part.trim()
                if (name !== '' && !name.startsWith('type ')) {
                    named.push(name)
                }
            }
        }
        expect(named.filter((name) => name !== 'createOAuthEgress'), path).toEqual([])
        expect(text, path).not.toMatch(/\b(fetchNative|globalFetch|untrustedNativeFetch|untrustedGlobalFetch|libraryNativeFetch|createLibraryTransport|setConnectionKey|writeConnectionKey)\b/)
        expect(text, path).not.toMatch(/(?<![\w.])fetch\(/)
        expect(text, path).not.toMatch(/XMLHttpRequest|WebSocket/)
    })

    test('P9 mcpOAuthNode.ts requests only the server sign-in routes and names no slot writer', () => {
        const text = readFileSync(join(ROOT, 'ts/process/mcp/library/mcpOAuthNode.ts'), 'utf8')
        const addresses = [...text.matchAll(/\/(?:api|proxy)[\w/-]*/g)].map((match) => match[0])
        expect(addresses.length).toBeGreaterThan(0)
        for (const address of addresses) {
            expect(address.startsWith('/api/mcp-oauth/'), address).toBe(true)
        }
        expect(text).not.toMatch(/https?:/)
        expect(text).not.toMatch(/\b(writeOAuthSlotValue|writeServerRecord|setConnectionKey|writeConnectionKey|connectionKey)\b/)
        expect(text).not.toMatch(/\b(fetchNative|globalFetch|untrustedNativeFetch|untrustedGlobalFetch|libraryNativeFetch|createOAuthEgress)\b/)
    })

    // The script host is reachable only along one chain: scriptTool, called from the script branch of the gated dispatcher.
    describe('the script host', () => {
        const MCP_TEXT = () => readFileSync(join(ROOT, 'ts/process/mcp/mcp.ts'), 'utf8')
        const SCRIPT_BRANCH = (text: string) => text.slice(text.indexOf('async function callScriptServer('), text.indexOf('async function dispatchToClient('))

        test('(a) runScriptCall is called only from the script branch of mcp.ts, which only dispatchToClient calls', () => {
            expect(callersOf(/\brunScriptCall\(/)).toEqual(['ts/process/mcp/mcp.ts', 'ts/process/mcp/scriptTool.ts'])
            const text = MCP_TEXT()
            expect(text.match(/\brunScriptCall\(/g)?.length).toBe(1)
            expect(SCRIPT_BRANCH(text).match(/\brunScriptCall\(/g)?.length).toBe(1)
            expect(text.match(/\bcallScriptServer\(/g)?.length).toBe(2)
        })

        test('(b) the script branch is the first statement of dispatchToClient and needs the run workspace before it runs a script', () => {
            const text = MCP_TEXT()
            const head = ':Promise<RPCToolCallContent[]> {'
            const start = text.indexOf(head, text.indexOf('async function dispatchToClient('))
            expect(start).toBeGreaterThan(-1)
            expect(text.slice(start + head.length).replace(/\s+/g, '').startsWith('if(mcpURL===SCRIPT_URL){returnawaitcallScriptServer(')).toBe(true)
            const branch = SCRIPT_BRANCH(text)
            expect(branch).toMatch(/toolLoop\??\.workspace/)
            expect(branch.indexOf('not found on any MCP')).toBeGreaterThan(-1)
            expect(branch.indexOf('not found on any MCP')).toBeLessThan(branch.indexOf('runScriptCall('))
            expect(branch).not.toMatch(/ensureMCP\(|createMCPClient\(|registerMCP\(/)
        })

        test('(c) the script host is created only by the host module, the measurement entry and scriptTool, once, with the shared caps', () => {
            expect(callersOf(/\bcreateScriptHost\(/)).toEqual([
                'ts/process/mcp/script/scriptHost.ts',
                'ts/process/mcp/script/scriptMeasure.ts',
                'ts/process/mcp/scriptTool.ts',
            ])
            const text = readFileSync(join(ROOT, 'ts/process/mcp/scriptTool.ts'), 'utf8')
            expect(text.match(/\bcreateScriptHost\(/g)?.length).toBe(1)
            expect(text).toMatch(/\bSCRIPT_CAPS\b/)
        })

        test('(d) only mcp.ts imports scriptTool, and scriptTool has one value export, runScriptCall', () => {
            expect(callersOf(/['"`][^'"`]*\bscriptTool['"`]/)).toEqual(['ts/process/mcp/mcp.ts'])
            const text = readFileSync(join(ROOT, 'ts/process/mcp/scriptTool.ts'), 'utf8')
            const exported = [...text.matchAll(/^export\s+(?!type\b|interface\b)(?:async\s+)?(?:function|const|let|class)\s+(\w+)/gm)].map((match) => match[1])
            expect(exported).toEqual(['runScriptCall'])
            expect(text).not.toMatch(/^export\s*\{/m)
        })

        test('(e) the script listing is called only by the run owner, and the approvals lookup only by the listing, scriptTool and its own module', () => {
            expect(callersOf(/\blistWorkspaceScriptTools\(/)).toEqual([
                'ts/process/utility/runScriptTools.ts',
                'ts/process/utility/utilityConversation.svelte.ts',
            ])
            expect(callersOf(/\blookupScriptApproval\(/)).toEqual([
                'ts/process/mcp/scriptApprovals.ts',
                'ts/process/mcp/scriptTool.ts',
                'ts/process/utility/runScriptTools.ts',
            ])
        })

        test('(f) the Worker port and the Worker entry are named only by the host module and the measurement entry', () => {
            expect(callersOf(/\bcreateScriptWorkerPort\b/)).toEqual([
                'ts/process/mcp/script/scriptHost.ts',
                'ts/process/mcp/script/scriptMeasure.ts',
            ])
            expect(callersOf(/['"`][^'"`]*script\.worker\.ts['"`]/)).toEqual(['ts/process/mcp/script/scriptHost.ts'])
        })

        test('(g) the approvals writers are called only by their module, the script actions and the config mutators, never by a component', () => {
            const actions = 'ts/process/utility/workspace/scriptActions.ts'
            expect(callersOf(/\bapproveScript\(/)).toEqual(['ts/process/mcp/scriptApprovals.ts', actions])
            expect(callersOf(/\bresetCorruptScriptApprovals\(/)).toEqual(['ts/process/mcp/scriptApprovals.ts', actions])
            expect(callersOf(/\brevokeScriptApproval\(/)).toEqual([
                'ts/process/mcp/scriptApprovals.ts',
                actions,
                'ts/process/utility/workspace/workspaceConfig.ts',
            ])
            for (const pattern of [/\bapproveScript\(/, /\bresetCorruptScriptApprovals\(/, /\brevokeScriptApproval\(/]) {
                expect(callersOf(pattern).filter((path) => path.endsWith('.svelte')), String(pattern)).toEqual([])
            }
        })
    })

    test('the model-driven request paths reach tools through callTool, which is callMCPTool', () => {
        const text = readFileSync(join(ROOT, 'ts/process/mcp/mcp.ts'), 'utf8')
        const start = text.indexOf('export async function callTool(')
        expect(start).toBeGreaterThan(-1)
        const slice = text.slice(start, text.indexOf('\n}', start))
        const body = slice.slice(slice.indexOf('{') + 1)
        // The only calls are the display count, callMCPTool (exactly once) and the count's end: nothing can reach a client
        // or skip the gate from here.
        expect(body.match(/\bcallMCPTool\(/g)).toHaveLength(1)
        expect(new Set([...body.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)].map((match) => match[1]))).toEqual(new Set(['toolCallStartOf', 'callMCPTool', 'endCall']))
        expect(body.replace(/\s+/g, ' ').trim()).toBe(
            'const endCall = toolCallStartOf(ctx?.toolLoop); try { return await callMCPTool(methodName, args, ctx); } finally { endCall(); }',
        )
    })
})

describe('the Node page route (M2-T12, M2-T13)', () => {
    test('M2-T12 the library proxy route is named, and its sender called, in production only by the network wrapper', () => {
        expect(callersOf(/\/proxy-library\b/)).toEqual(['ts/network/untrustedFetch.ts'])
        expect(callersOf(/\bnodeLibraryFetch\b/)).toEqual(['ts/network/untrustedFetch.ts'])
    })

    test('M2-T13 only the attended owner lists workspace servers, so a scheduled run advertises none', () => {
        expect(callersOf(/\blistWorkspaceServerTools\(/).filter((path) => path !== 'ts/process/utility/runServerTools.ts')).toEqual([
            'ts/process/utility/utilityConversation.svelte.ts',
        ])
    })
})

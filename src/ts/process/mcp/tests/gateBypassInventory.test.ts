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

    test('only the Playground calls callMCPToolByUser', () => {
        expect(callersOf(/\bcallMCPToolByUser\(/)).toEqual(['lib/Playground/PlaygroundMCP.svelte', 'ts/process/mcp/mcp.ts'])
    })

    test('a client method is called only by mcp.ts, the iris client delegating to the risuaccess client, and the workspace stdio owner', () => {
        const members = sources(join(ROOT, 'ts'))
            .filter((path) => /\.callTool\(/.test(readFileSync(path, 'utf8')))
            .map(rel)
            .sort()
        expect(members).toEqual(['ts/process/mcp/irisclient.ts', 'ts/process/mcp/mcp.ts', 'ts/process/mcp/workspaceStdio.ts'])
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

    test('T33b only the library transport reaches the library native fetch, and no plugin or module surface imports the transport', () => {
        expect(callersOf(/\blibraryNativeFetch\b/)).toEqual(['ts/network/untrustedFetch.ts', 'ts/process/mcp/libraryTransport.ts'])
        const importers = callersOf(/from\s+["'][^"']*\blibraryTransport["']/)
        expect(importers).toEqual([
            'ts/process/mcp/library/mcpOAuthSignIn.ts',
            'ts/process/mcp/library/mcpOAuthStore.ts',
            'ts/process/mcp/mcplib.ts',
            'ts/process/mcp/runServerClients.ts',
            'ts/process/utility/runServerTools.ts',
        ])
        for (const path of importers) {
            expect(path.startsWith('ts/plugins/'), path).toBe(false)
        }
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

    test('the model-driven request paths reach tools through callTool, which is callMCPTool', () => {
        const text = readFileSync(join(ROOT, 'ts/process/mcp/mcp.ts'), 'utf8')
        expect(text).toMatch(/export async function callTool\([^)]*\)\s*\{\s*return await callMCPTool\(/)
    })
})

/**
 * Which code may change the MCP server records and a workspace's `enabledMcp` list (#1268 S1, S5). The record writers and the
 * enable mutators are called only by the server pages named below; a UI or a flow that starts using one must add itself here
 * on purpose. The scan is textual: it cannot see a call through an alias or a dynamic import, and the model and mutator tests
 * prove the writers.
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

const rel = (path: string): string => relative(ROOT, path).split(sep).join('/')

function filesMatching(pattern: RegExp): string[] {
    return sources(ROOT)
        .filter(path => pattern.test(readFileSync(path, 'utf8')))
        .map(rel)
        .sort()
}

const MODEL = 'ts/process/mcp/library/mcpServerModel.svelte.ts'
const CONFIG = 'ts/process/utility/workspace/workspaceConfig.ts'
const OWNER = 'ts/process/mcp/library/mcpOAuthStore.ts'
const SIGNIN = 'ts/process/mcp/library/mcpOAuthSignIn.ts'
const CONSENT = 'ts/network/mcpServerNetworkConsent.ts'
const APPROVAL = 'ts/process/mcp/stdioApproval.ts'
const MCP = 'ts/process/mcp/mcp.ts'
const EDITOR = 'lib/Utility/McpServerEditor.svelte'
const LIBRARY = 'lib/Utility/McpServerLibrary.svelte'
const SHEET = 'lib/Utility/McpServerSheet.svelte'
const WS_SERVERS = 'lib/Utility/WorkspaceServers.svelte'
const LOOSE_TOOLS = 'lib/Utility/LooseTools.svelte'
const SERVER_PAGES = [EDITOR, LIBRARY, SHEET, WS_SERVERS, LOOSE_TOOLS, 'lib/Utility/mcpServerRows.ts']

describe('T51 the MCP record writers are called only by the server pages', () => {
    test.each([
        ['addServerRecord', [EDITOR, MODEL]],
        ['removeServerRecord', [LIBRARY, MODEL]],
        ['copyStarter', [LIBRARY, MODEL]],
        ['enableMcpServer', [SHEET, CONFIG]],
        ['removeMcpServer', [WS_SERVERS, CONFIG]],
        ['acceptMcpChange', [WS_SERVERS, CONFIG]],
        ['signInServer', [EDITOR, SIGNIN]],
        ['signOutServer', [EDITOR, OWNER]],
        ['grantServerLanConsent', [EDITOR, MCP, CONSENT]],
        ['recordServerConsent', [EDITOR, CONSENT]],
        ['revokeServerLanConsent', [EDITOR, LIBRARY, MCP, CONSENT]],
        ['resetWorkspaceStdioDecline', [WS_SERVERS, LOOSE_TOOLS, APPROVAL]],
    ])('%s is named only in its page and the file that defines it', (name, files) => {
        expect(filesMatching(new RegExp(`\\b${name}\\b`))).toEqual([...files].sort())
    })

    test('the server pages never name a writer reason literal or the connection key helpers', () => {
        const reasons = /['"](?:oauth-write|sign-out|wrap-swap|restore-apply|boot-wrap)['"]/
        for (const file of SERVER_PAGES) {
            const source = readFileSync(join(ROOT, file), 'utf8')
            expect(source, file).not.toMatch(reasons)
            expect(source, file).not.toMatch(/\bconnectionKeyForUi\b/)
            expect(source, file).not.toMatch(/\bconnectionKey\(/)
        }
    })

    test('the OAuth token owner and the editor are the only callers of the record writer; the owner alone calls the checked slot-value writer and the write refusal', () => {
        expect(filesMatching(/\bwriteServerRecord\b/)).toEqual([EDITOR, OWNER, MODEL])
        expect(filesMatching(/\bwriteOAuthSlotValue\b/)).toEqual([OWNER, MODEL])
        expect(filesMatching(/\boauthWriteRefusal\b/)).toEqual([OWNER, MODEL])
    })

    test('only the model assigns the record list; the import overlay replaces it with the page value and the copy for a .bin drops it', () => {
        expect(filesMatching(/\.utilityMcpServers\s*=(?!=)/)).toEqual([MODEL, 'ts/storage/store2/legacy/importTree.ts'])
        expect(filesMatching(/\bdelete\s+[\w.]+\.utilityMcpServers\b/)).toEqual(['ts/drive/backuplocal.ts', 'ts/storage/store2/legacy/importTree.ts'])
    })

    test('only workspaceConfig.ts writes enabledMcp', () => {
        expect(filesMatching(/\benabledMcp\s*[:=](?!=)/).filter(file => file !== 'ts/storage/database.svelte.ts')).toEqual([CONFIG])
    })

    test('only the reader and the model build or delete a record oauth object', () => {
        expect(filesMatching(/\boauth\s*=(?!=)/)).toEqual([MODEL, 'ts/process/mcp/library/mcpServerRecord.ts'])
        expect(filesMatching(/\bdelete\s+[\w.]+\.oauth\b/)).toEqual([MODEL])
    })
})

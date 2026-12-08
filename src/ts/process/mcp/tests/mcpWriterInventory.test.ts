/**
 * Which code may change the MCP server records and a workspace's `enabledMcp` list (#1268 S1). The record writers and the
 * three enable mutators have no caller yet; a UI or a flow that starts using one must add itself here on purpose. The scan
 * is textual: it cannot see a call through an alias or a dynamic import, and the model and mutator tests prove the writers.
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

describe('T51 the MCP record writers have no caller', () => {
    test.each([
        ['addServerRecord', MODEL],
        ['removeServerRecord', MODEL],
        ['copyStarter', MODEL],
        ['enableMcpServer', CONFIG],
        ['removeMcpServer', CONFIG],
        ['acceptMcpChange', CONFIG],
    ])('%s is named only in the file that defines it', (name, definingFile) => {
        expect(filesMatching(new RegExp(`\\b${name}\\b`))).toEqual([definingFile])
    })

    test('the OAuth token owner is the only caller of the record writer, the checked slot-value writer and the write refusal', () => {
        expect(filesMatching(/\bwriteServerRecord\b/)).toEqual([OWNER, MODEL])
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

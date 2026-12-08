/**
 * The built-in starters a user copies into an ordinary server record. A starter is never run in place: the copy carries
 * its id as `starter` and gets a fresh `rev`.
 */

export interface McpStarter {
    id: string
    name: string
    kind: 'http' | 'stdio'
    /** Whether the starter needs a desktop host (stdio). */
    desktopOnly: boolean
    http?: { url: string }
    stdio?: { command: string, args: string[], env: [string, string][] }
}

/** The exact pinned version of the filesystem server; null would refuse the copy, so a placeholder is never copied. */
export const FILESYSTEM_STARTER_VERSION: string | null = '2.4.2'

export const MCP_STARTERS: readonly McpStarter[] = [
    {
        id: 'deepwiki',
        name: 'DeepWiki',
        kind: 'http',
        desktopOnly: false,
        http: { url: 'https://mcp.deepwiki.com/mcp' },
    },
    {
        id: 'filesystem',
        name: 'Filesystem',
        kind: 'stdio',
        desktopOnly: true,
        // The pinned version and the folder argument are filled in when the starter is copied.
        stdio: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem'], env: [] },
    },
]

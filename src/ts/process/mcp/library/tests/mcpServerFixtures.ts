import type { McpServerRecord } from '../mcpServerRecord'

/**
 * The shape the S1 record writer produces, spelled out as a literal so a test over the reader, the hash or a travel path
 * does not depend on a writer: strings stay below 64 characters (msgpackr under Node refuses longer ones in a `.bin`
 * database entry). Fields no S1 writer produces (`keyWrapped`, `oauth`, OAuth slots, a `v: 2` record, a newer build's key)
 * are added by hand in the test that needs them and are labelled there.
 */
export const WRITER_SHAPED_ID = '0b9c1d2e-3f40-4a51-8b62-73c84d95e6f7'

export const SLOT_KEY_CANARY = 'SLOT-KEY-CANARY-7f3a'
export const URL_CANARY = 'https://canary-mcp.invalid/mcp'

export const WRITER_SHAPED: McpServerRecord = {
    v: 1,
    id: WRITER_SHAPED_ID,
    kind: 'http',
    name: 'Docs server',
    http: { url: URL_CANARY },
    secrets: [
        { id: `mcp:${WRITER_SHAPED_ID}:token`, name: 'Docs server (token)', key: SLOT_KEY_CANARY, slot: 'token', use: 'bearer' },
        { id: `mcp:${WRITER_SHAPED_ID}:team`, name: 'Docs server (team)', key: '', slot: 'team', use: 'header', header: 'X-Team' },
    ],
    rev: '0123456789abcdef0123456789abcdef',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
}

export const WRITER_SHAPED_STDIO_ID = '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d'

export const WRITER_SHAPED_STDIO: McpServerRecord = {
    v: 1,
    id: WRITER_SHAPED_STDIO_ID,
    kind: 'stdio',
    name: 'Local files',
    stdio: { command: 'npx', args: ['-y', 'some-server'], env: [['LOG_LEVEL', 'info']] },
    secrets: [
        { id: `mcp:${WRITER_SHAPED_STDIO_ID}:API_TOKEN`, name: 'Local files (API_TOKEN)', key: '', slot: 'API_TOKEN', use: 'env' },
    ],
    rev: 'fedcba9876543210fedcba9876543210',
    starter: 'filesystem',
    createdAt: 1700000000000,
    updatedAt: 1700000000001,
}

/** A deep copy, so a test can change it without touching the shared literal. */
export function cloned<T>(value: T): T {
    return structuredClone(value)
}

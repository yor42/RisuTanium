// @vitest-environment node
/**
 * The Undo limits of the Node server: the pure `resolveUndoLimits` of `server/node/undoLimits.cjs`, and the lines and caps
 * field of the real `server/node/server.cjs`.
 */
import { createRequire } from 'node:module'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { FOLDER_UNDO_BLOB_MAX, FOLDER_UNDO_CAPS } from 'src/ts/process/mcp/folder/folderUndoPlan'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'

type Limits = { changes: number, bytes: number, days: number }
type Rule = { name: string, field: keyof Limits, min: number, max: number | null, fallback: number }

// Loaded per row: the server rows below start the real server and need no module of their own.
const limitsModule = () => createRequire(import.meta.url)('../../../../server/node/undoLimits.cjs') as {
    resolveUndoLimits(env: Record<string, string | undefined>, log: (line: string) => void): Limits
    UNDO_LIMIT_RULES: Rule[]
}

const CHANGES = 'RISU_WORKSPACE_UNDO_MAX_CHANGES'
const BYTES = 'RISU_WORKSPACE_UNDO_MAX_BYTES'
const DAYS = 'RISU_WORKSPACE_UNDO_MAX_DAYS'
const DEFAULTS: Limits = { changes: 50, bytes: 52428800, days: 30 }
const START_LINE = '[Workspace] Undo limits: 50 changes, 52428800 bytes, 30 days'
const INVALID = {
    [CHANGES]: 'RISU_WORKSPACE_UNDO_MAX_CHANGES is not a whole number from 1 to 500. Using the default, 50.',
    [BYTES]: 'RISU_WORKSPACE_UNDO_MAX_BYTES is not a whole number of at least 5242880. Using the default, 52428800.',
    [DAYS]: 'RISU_WORKSPACE_UNDO_MAX_DAYS is not a whole number from 1 to 3650. Using the default, 30.',
}
const FIELD = { [CHANGES]: 'changes', [BYTES]: 'bytes', [DAYS]: 'days' } as const

function resolve(env: Record<string, string>): { limits: Limits, lines: string[] } {
    const lines: string[] = []
    const limits = limitsModule().resolveUndoLimits(env, (line) => { lines.push(line) })
    return { limits, lines }
}

describe('resolveUndoLimits', () => {
    test.each([
        [CHANGES, '1', 1],
        [CHANGES, '500', 500],
        [CHANGES, ' 200 ', 200],
        [CHANGES, '0050', 50],
        [BYTES, '5242880', 5242880],
        [BYTES, '9007199254740991', 9007199254740991],
        [BYTES, '9007199254740992', 9007199254740991],
        [BYTES, '9999999999999999', 9007199254740991],
        [BYTES, '9'.repeat(400), 9007199254740991],
        [DAYS, '1', 1],
        [DAYS, '3650', 3650],
    ] as const)('%s=%s is accepted without a line', (name, text, value) => {
        expect(resolve({ [name]: text })).toEqual({ limits: { ...DEFAULTS, [FIELD[name]]: value }, lines: [] })
    })

    test.each([
        ['unset', {}],
        ['empty', { [CHANGES]: '', [BYTES]: '', [DAYS]: '' }],
        ['spaces', { [CHANGES]: '  ', [BYTES]: ' ', [DAYS]: '\t' }],
    ])('%s variables give the defaults in silence', (_name, env) => {
        expect(resolve(env)).toEqual({ limits: DEFAULTS, lines: [] })
    })

    const forms = ['0', '-1', '+5', '1.5', '1e2', '0x10', '1,000', '50 MiB', '2OO', '"200"']
    const invalid: [string, string][] = [
        ...[CHANGES, BYTES, DAYS].flatMap((name) => forms.map((text): [string, string] => [name, text])),
        [CHANGES, '501'], [CHANGES, '9'.repeat(400)],
        [DAYS, '3651'], [DAYS, '9'.repeat(400)],
        [BYTES, '5242879'], [BYTES, '1e20'], [BYTES, 'Infinity'],
    ]

    test.each(invalid)('%s=%s gives its own default and one line, and leaves the other two', (name, text) => {
        const env: Record<string, string> = { [CHANGES]: '7', [BYTES]: '6000000', [DAYS]: '9' }
        env[name] = text
        const field = FIELD[name as keyof typeof FIELD]
        const expected: Limits = { changes: 7, bytes: 6000000, days: 9 }
        expected[field] = DEFAULTS[field]
        expect(resolve(env)).toEqual({ limits: expected, lines: [INVALID[name as keyof typeof INVALID]] })
    })

    test('the server defaults are the page\'s fixed limits, and the lowest byte value is the largest copy', () => {
        const rule = (field: keyof Limits) => limitsModule().UNDO_LIMIT_RULES.find((candidate) => candidate.field === field) as Rule
        expect([rule('changes').fallback, rule('bytes').fallback, rule('days').fallback])
            .toEqual([FOLDER_UNDO_CAPS.entries, FOLDER_UNDO_CAPS.bytes, FOLDER_UNDO_CAPS.days])
        expect(rule('bytes').min).toBe(FOLDER_UNDO_BLOB_MAX)
        expect(rule('bytes').max).toBeNull()
    })
})

describe('the Undo limits of the running server', () => {
    let fixture: NodeServerFixture | null = null

    afterEach(async () => {
        await fixture?.stop()
        fixture = null
    }, 60_000)

    const limitLines = (server: NodeServerFixture): string[] =>
        server.output().split(/\r?\n/).filter((line) => line.includes('RISU_WORKSPACE_UNDO_') || line.includes('Undo limits:'))

    async function capsOf(server: NodeServerFixture): Promise<unknown> {
        const response = await fetch(`${server.baseUrl}/api/caps`, { headers: { 'risu-auth': await server.authHeader() } })
        return await response.json()
    }

    test('an invalid variable is named before the line of the limits in use, which the caps carry', async () => {
        fixture = await startNodeServer({ env: { [CHANGES]: '60', [BYTES]: '10MB', [DAYS]: ' 45 ' } })
        const server = fixture
        await vi.waitFor(() => expect(limitLines(server)).toEqual([
            `[Workspace] ${INVALID[BYTES]}`,
            '[Workspace] Undo limits: 60 changes, 52428800 bytes, 45 days',
        ]), { timeout: 10_000 })
        expect(await capsOf(server)).toMatchObject({ workspaceUndo: { changes: 60, bytes: 52428800, days: 45 } })
    }, 60_000)

    test('a start without any variable logs the limits in use once', async () => {
        fixture = await startNodeServer()
        const server = fixture
        await vi.waitFor(() => expect(limitLines(server)).toEqual([START_LINE]), { timeout: 10_000 })
    }, 60_000)
})

/**
 * The parsed form of a `stdio:` MCP URL, the hash an approval is keyed by, and the consent prompt text.
 *
 * Invariants pinned here: the hash follows what runs (command, argument order, environment), not the JSON text;
 * anything that cannot be started by the shell plugin parses as invalid; the prompt shows every part as an
 * escaped literal, so a crafted value cannot add, hide or reorder lines.
 */
import { describe, expect, test } from 'vitest'
import {
    commandEnvOf, consentViewOf, formatStdioConsent, formatWorkspaceStdioConsent, parseMcpUrl, stdioSpecHash, workspaceSpawnHash,
    type StdioSpec, type WorkspaceStdioSpec,
} from '../stdioSpec'

/** Built from code points so the source holds no invisible character. */
const RLO = String.fromCharCode(0x202e)
const ZWSP = String.fromCharCode(0x200b)
const BOM = String.fromCharCode(0xfeff)

const spawnOf = (url: string): StdioSpec => {
    const parsed = parseMcpUrl(url)
    if (parsed.kind !== 'stdio-spawn') {
        throw new Error(`expected a spawn, got ${parsed.kind}`)
    }
    return parsed.spec
}

const hashOf = async (url: string) => await stdioSpecHash(spawnOf(url))

describe('parseMcpUrl', () => {
    test('a url key wins over a command', () => {
        expect(parseMcpUrl('stdio:{"url":"https://u.test/mcp","command":"npx","args":[]}')).toEqual({ kind: 'stdio-url', url: 'https://u.test/mcp' })
    })

    test('a command with args names a program; a single arg string is one argument; env defaults to empty', () => {
        expect(spawnOf('stdio:{"command":"npx","args":"x"}')).toEqual({ command: 'npx', args: ['x'], env: {} })
    })

    test.each([
        ['not json', 'stdio:{nope'],
        ['no command', 'stdio:{"args":["a"]}'],
        ['no args', 'stdio:{"command":"npx"}'],
        ['a non-string command', 'stdio:{"command":5,"args":["a"]}'],
        ['a non-string argument', 'stdio:{"command":"npx","args":["a",1]}'],
        ['a non-string env value', 'stdio:{"command":"npx","args":["a"],"env":{"K":1}}'],
        ['an env that is not an object', 'stdio:{"command":"npx","args":["a"],"env":5}'],
    ])('%s is invalid and never a spawn', (_label, url) => {
        expect(parseMcpUrl(url).kind).toBe('stdio-invalid')
    })

    test('a URL that is not stdio is other', () => {
        expect(parseMcpUrl('https://x.test/mcp').kind).toBe('other')
        expect(parseMcpUrl('internal:dice').kind).toBe('other')
    })
})

describe('stdioSpecHash', () => {
    const base = 'stdio:{"command":"npx","args":["-y","@x/server"],"env":{"A":"1","B":"2"}}'

    test('JSON whitespace and key order do not change it; a single arg string equals a one-element array', async () => {
        const reordered = 'stdio:{ "env": {"B":"2",  "A":"1"}, "args": ["-y", "@x/server"], "command": "npx" }'
        expect(await hashOf(reordered)).toBe(await hashOf(base))
        expect(await hashOf('stdio:{"command":"npx","args":"x"}')).toBe(await hashOf('stdio:{"command":"npx","args":["x"]}'))
    })

    test.each([
        ['argument order', 'stdio:{"command":"npx","args":["@x/server","-y"],"env":{"A":"1","B":"2"}}'],
        ['an extra argument', 'stdio:{"command":"npx","args":["-y","@x/server","--more"],"env":{"A":"1","B":"2"}}'],
        ['an env value', 'stdio:{"command":"npx","args":["-y","@x/server"],"env":{"A":"1","B":"3"}}'],
        ['a removed env entry', 'stdio:{"command":"npx","args":["-y","@x/server"],"env":{"A":"1"}}'],
        ['the command', 'stdio:{"command":"node","args":["-y","@x/server"],"env":{"A":"1","B":"2"}}'],
    ])('%s changes it', async (_label, changed) => {
        expect(await hashOf(changed)).not.toBe(await hashOf(base))
    })

    test('golden vectors (compatibility guard): rows written by an earlier build keep matching, computed outside the module with node:crypto', async () => {
        expect(await hashOf('stdio:{"command":"node","args":["s.js"],"env":{"B":"2","A":"1"}}'))
            .toBe('620d5f6458bcd104d410fbe6080090fed3bf24fc29202946b38c2ca69ada7700')
        expect(await hashOf('stdio:{"command":"npx","args":["-y","@modelcontextprotocol/server-filesystem@2025.1.14","/home/user/docs"]}'))
            .toBe('c6c152e0400b10823b883db7c0ac4facc93a5e77fd490181637deaf502e084fb')
    })
})

describe('formatStdioConsent', () => {
    test('every argument is on its own quoted line and hidden characters are escaped', () => {
        const text = formatStdioConsent('Mod', {
            command: 'node',
            args: ['a\nb', 'x' + RLO + 'y', 'z' + ZWSP + 'w', BOM + 'q', 'say "hi"'],
            env: { K: 'v' },
        })
        const lines = text.split('\n')
        expect(lines).toContain('Command: "node"')
        expect(lines).toContain('Argument 1: "a\\u000ab"')
        expect(lines).toContain('Argument 2: "x\\u202ey"')
        expect(lines).toContain('Argument 3: "z\\u200bw"')
        expect(lines).toContain('Argument 4: "\\ufeffq"')
        expect(lines).toContain('Argument 5: "say \\"hi\\""')
        expect(lines).toContain('Environment "K": "v"')
        for (const hidden of [RLO, ZWSP, BOM]) {
            expect(text).not.toContain(hidden)
        }
    })

    test('a module name with a newline and a bidi mark stays on the title line, quoted and escaped', () => {
        const text = formatStdioConsent('A\nCommand: "node"' + RLO, { command: 'npx', args: ['x'], env: {} })
        const lines = text.split('\n')
        expect(lines[0]).toContain('"A\\u000aCommand: \\"node\\"\\u202e"')
        expect(lines.filter((line) => line.startsWith('Command:'))).toEqual(['Command: "npx"'])
        expect(text).not.toContain(RLO)
    })
})
describe('workspaceSpawnHash', () => {
    const defHash = '0123456789abcdef'.repeat(4)

    test('golden vector: two secrets of mixed case and a non-ASCII value, computed outside the module with node:crypto', () => {
        expect(workspaceSpawnHash(defHash, [['zeta', 'v\u00e4lue-\u00fc'], ['Alpha', 'x']]))
            .toBe('6bb544f8c12881bb1b0400669cfdef777f441a25dc84706a2ef46be8018a2fca')
    })

    test('golden vector (compatibility guard): one secret, computed outside the module with node:crypto', () => {
        expect(workspaceSpawnHash('def-hash-golden', [['api_token', 's3cret']]))
            .toBe('4d8870952e212955c43b76ed275fd3096361b596bff233083b20f93cd248f492')
    })

    test('slot name case and entry order do not change it; a changed value, name or definition does', () => {
        const base = workspaceSpawnHash(defHash, [['A', '1'], ['B', '2']])
        expect(workspaceSpawnHash(defHash, [['b', '2'], ['a', '1']])).toBe(base)
        expect(workspaceSpawnHash(defHash, [['A', '1'], ['B', '3']])).not.toBe(base)
        expect(workspaceSpawnHash(defHash, [['A', '1'], ['C', '2']])).not.toBe(base)
        expect(workspaceSpawnHash('f'.repeat(64), [['A', '1'], ['B', '2']])).not.toBe(base)
    })

    test('it is not the module hash of the same program, so the two key spaces cannot meet', async () => {
        const moduleHash = await stdioSpecHash({ command: 'node', args: [], env: {} })
        expect(workspaceSpawnHash(moduleHash, [])).not.toBe(moduleHash)
        expect(workspaceSpawnHash(defHash, [])).not.toBe(await stdioSpecHash({ command: 'node', args: [], env: {} }))
    })
})

describe('commandEnvOf', () => {
    test('plain entries and secret entries make one environment', () => {
        const spec: WorkspaceStdioSpec = { command: 'node', args: [], plainEnv: [['P', '1']], secretEnv: [['S', '2']] }
        expect(commandEnvOf(spec)).toEqual({ P: '1', S: '2' })
    })
})

describe('formatWorkspaceStdioConsent', () => {
    const CANARY = 'CANARY-SECRET-VALUE-9f3a'
    const spec: WorkspaceStdioSpec = {
        command: 'node',
        args: ['server.js', 'say "hi"'],
        plainEnv: [['NODE_OPTIONS', '--max-old-space-size=512']],
        secretEnv: [['API_TOKEN', CANARY]],
    }

    test('names the workspace and the server, shows the program, every argument and a plain value, and masks a secret by name', () => {
        const text = formatWorkspaceStdioConsent('Workspace A', 'My server', consentViewOf(spec))
        const lines = text.split('\n')
        expect(lines[0]).toContain('"My server"')
        expect(lines[0]).toContain('"Workspace A"')
        expect(lines).toContain('Command: "node"')
        expect(lines).toContain('Argument 1: "server.js"')
        expect(lines).toContain('Argument 2: "say \\"hi\\""')
        expect(lines).toContain('Environment "NODE_OPTIONS": "--max-old-space-size=512"')
        expect(lines).toContain('Environment "API_TOKEN": (secret)')
    })

    test('the view carries the secret names and no value field', () => {
        const view = consentViewOf(spec)
        expect(view.secretNames).toEqual(['API_TOKEN'])
        expect(JSON.stringify(view)).not.toContain(CANARY)
        expect(Object.keys(view).sort()).toEqual(['args', 'command', 'plainEnv', 'secretNames'])
    })

    test('the prompt never carries a secret value', () => {
        expect(formatWorkspaceStdioConsent('Workspace A', 'My server', consentViewOf(spec))).not.toContain(CANARY)
    })

    test('a workspace or server name with a newline and a bidi mark stays on the title line, quoted and escaped', () => {
        const text = formatWorkspaceStdioConsent('W\nCommand: "x"' + RLO, 'S' + ZWSP, consentViewOf(spec))
        const lines = text.split('\n')
        expect(lines.filter((line) => line.startsWith('Command:'))).toEqual(['Command: "node"'])
        expect(text).not.toContain(RLO)
        expect(text).not.toContain(ZWSP)
    })
})

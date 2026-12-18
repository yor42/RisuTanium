import { sha256 } from "@noble/hashes/sha2.js";
import { sha256Hex } from "src/ts/assetHash";
import { language } from "src/lang";

export type StdioSpec = {
    command: string;
    args: string[];
    env: Record<string, string>;
};

/**
 * What a workspace server's program is started with. `secretEnv` holds the values of the record's `use:'env'` slots,
 * keyed by slot name; they are never shown, logged or audited and live only as long as the spawn needs them.
 */
export type WorkspaceStdioSpec = {
    command: string;
    args: string[];
    plainEnv: [string, string][];
    secretEnv: [string, string][];
};

export type ParsedMcpUrl =
    | { kind: 'stdio-spawn', spec: StdioSpec }
    | { kind: 'stdio-url', url: string }
    | { kind: 'stdio-invalid', reason: string }
    | { kind: 'other' };

/**
 * Reads an MCP URL the way the spawn site does, so that the consent gate and the spawn cannot read one URL
 * differently: a `url` key wins; otherwise a truthy `command` and `args` name a program. A command, argument or
 * environment value that is not a string never runs.
 */
export function parseMcpUrl(mcp: string): ParsedMcpUrl {
    if (!mcp.startsWith('stdio:')) {
        return { kind: 'other' };
    }
    let data: unknown;
    try {
        data = JSON.parse(mcp.slice('stdio:'.length));
    } catch (error) {
        return { kind: 'stdio-invalid', reason: String(error) };
    }
    if (typeof data !== 'object' || data === null) {
        return { kind: 'stdio-invalid', reason: 'MCP JSON does not contain a valid URL' };
    }
    const record = data as Record<string, unknown>;
    if (record.url) {
        return { kind: 'stdio-url', url: record.url as string };
    }
    if (!record.command || !record.args) {
        return { kind: 'stdio-invalid', reason: 'MCP JSON does not contain a valid URL' };
    }
    if (typeof record.command !== 'string') {
        return { kind: 'stdio-invalid', reason: 'MCP command must be a string' };
    }
    const args: unknown[] = Array.isArray(record.args) ? record.args : [record.args];
    if (!args.every((arg): arg is string => typeof arg === 'string')) {
        return { kind: 'stdio-invalid', reason: 'MCP arguments must be strings' };
    }
    const env: Record<string, string> = {};
    const rawEnv = record.env || {};
    if (typeof rawEnv !== 'object') {
        return { kind: 'stdio-invalid', reason: 'MCP env must be an object' };
    }
    for (const [key, value] of Object.entries(rawEnv)) {
        if (typeof value !== 'string') {
            return { kind: 'stdio-invalid', reason: 'MCP env values must be strings' };
        }
        env[key] = value;
    }
    return { kind: 'stdio-spawn', spec: { command: record.command, args: args as string[], env } };
}

/** SHA-256 hex of the parsed spec: JSON whitespace and key order do not change it, any change of what runs does. */
export async function stdioSpecHash(spec: StdioSpec): Promise<string> {
    const entries = Object.entries(spec.env).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const text = JSON.stringify(['risu-mcp-stdio/1', spec.command, spec.args, entries]);
    return await sha256Hex(new TextEncoder().encode(text));
}

function byName(a: [string, string], b: [string, string]): number {
    return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
}

/**
 * The identity of one workspace spawn: the definition hash (command, args, plain env, slot names, revision) plus the
 * secret values, so a changed secret is a different spawn. Names are upper-cased because the program's environment
 * sees one name per case-insensitive name. Synchronous, so a recheck before `Command.create` has no await.
 */
export function workspaceSpawnHash(defHash: string, secretEnv: readonly [string, string][]): string {
    const entries = secretEnv.map(([name, value]): [string, string] => [name.toUpperCase(), value]).sort(byName);
    const text = JSON.stringify(['risu-mcp-spawn/1', defHash, entries]);
    return Array.from(sha256(new TextEncoder().encode(text)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The environment the program is started with: plain entries, then secret entries. */
export function commandEnvOf(spec: WorkspaceStdioSpec): Record<string, string> {
    return Object.fromEntries([...spec.plainEnv, ...spec.secretEnv]);
}

function isHiddenCode(code: number): boolean {
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f) || (code >= 0x200b && code <= 0x200f) || (code >= 0x2028 && code <= 0x202e)
        || code === 0x2060 || (code >= 0x2066 && code <= 0x2069) || code === 0xfeff
}

/** A quoted literal in which quotes, backslashes, controls, bidi and zero-width characters are written as escapes. */
export function quoteForConsent(text: string): string {
    let out = '"';
    for (const ch of text) {
        if (ch === '"' || ch === '\\') {
            out += '\\' + ch;
        }
        else if (isHiddenCode(ch.charCodeAt(0))) {
            out += '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0');
        }
        else {
            out += ch;
        }
    }
    return out + '"';
}

function isInvisibleLabelCode(code: number): boolean {
    return isHiddenCode(code) || code === 0x061c || code === 0x00ad || code === 0x180e
        || (code >= 0xfff9 && code <= 0xfffb) || (code >= 0xe0000 && code <= 0xe007f);
}

/** One whitespace-collapsed, trimmed line: whitespace, controls and invisible or bidi characters become one space. */
function collapseLabel(text: string): string {
    let out = '';
    for (const ch of text) {
        const code = ch.codePointAt(0) ?? 0;
        out += /\s/u.test(ch) || isInvisibleLabelCode(code) ? ' ' : ch;
    }
    return out.replace(/ +/g, ' ').trim();
}

function clipLabel(text: string, max: number): string {
    const points = Array.from(text);
    return points.length > max ? points.slice(0, max).join('') + '…' : text;
}

/**
 * Untrusted label text (a title or a name) as one line that fits inside a double-quoted literal: whitespace and
 * invisible characters collapsed, clipped to `max` code points, then quotes and backslashes escaped.
 */
export function consentLabelText(text: string, max = 80): string {
    return clipLabel(collapseLabel(text), max).replace(/[\\"]/g, '\\$&')
}

/** Label lines as at most four non-empty single lines; idempotent over `consentLabelText` output. */
export function consentLabelLines(lines?: readonly string[]): string[] {
    const out: string[] = [];
    for (const line of lines ?? []) {
        const one = clipLabel(collapseLabel(String(line)), 160);
        if (one !== '') {
            out.push(one);
        }
    }
    return out.slice(0, 4);
}

/** The consent prompt: the module name, the program, every argument and every environment entry, one per line. */
export function formatStdioConsent(moduleName: string, spec: StdioSpec): string {
    const lines = [
        language.alerts.mcpStdioConsent(quoteForConsent(moduleName)),
        '',
        language.alerts.mcpStdioConsentCommand(quoteForConsent(spec.command)),
    ];
    spec.args.forEach((arg, i) => {
        lines.push(language.alerts.mcpStdioConsentArgument(i + 1, quoteForConsent(arg)));
    });
    for (const [key, value] of Object.entries(spec.env)) {
        lines.push(language.alerts.mcpStdioConsentEnvironment(quoteForConsent(key), quoteForConsent(value)));
    }
    lines.push('', language.alerts.mcpStdioConsentQuestion);
    return lines.join('\n');
}

/** What the consent prompt of a workspace server may show: secret entries are present by name only. */
export type WorkspaceStdioConsentView = {
    command: string;
    args: string[];
    plainEnv: [string, string][];
    secretNames: string[];
};

/** The prompt's view of a spec: the secret values are dropped here, so nothing after it can print one. */
export function consentViewOf(spec: WorkspaceStdioSpec): WorkspaceStdioConsentView {
    return { command: spec.command, args: spec.args, plainEnv: spec.plainEnv, secretNames: spec.secretEnv.map(([name]) => name) };
}

/**
 * The consent prompt of a workspace server: the workspace and the server, the program, every argument, each plain
 * environment entry with its value and each secret entry by name only. It receives no secret value.
 */
export function formatWorkspaceStdioConsent(workspaceName: string, serverName: string, spec: WorkspaceStdioConsentView): string {
    const lines = [
        language.alerts.mcpWorkspaceStdioConsent(quoteForConsent(serverName), quoteForConsent(workspaceName)),
        '',
        language.alerts.mcpStdioConsentCommand(quoteForConsent(spec.command)),
    ];
    spec.args.forEach((arg, i) => {
        lines.push(language.alerts.mcpStdioConsentArgument(i + 1, quoteForConsent(arg)));
    });
    for (const [key, value] of spec.plainEnv) {
        lines.push(language.alerts.mcpStdioConsentEnvironment(quoteForConsent(key), quoteForConsent(value)));
    }
    for (const key of spec.secretNames) {
        lines.push(language.alerts.mcpStdioConsentSecretEnvironment(quoteForConsent(key)));
    }
    lines.push('', language.alerts.mcpWorkspaceStdioConsentQuestion);
    return lines.join('\n');
}

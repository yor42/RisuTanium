/**
 * The stored record of one MCP server and its pure reader. The list lives under the `Database.utilityMcpServers`
 * config-root field. This file has no writer and no DBState code (the carrier helpers take the database as a parameter). A record this build cannot read is kept as it is by
 * every writer and is shown as needing a newer version; the reader never judges the limits or the URL, so a later
 * build's larger limit or a rule that changed since the record was saved never makes it unreadable.
 */
import { storedConnections, type Connection, type ConnectionHolder } from '../../../connections/connections'

export type SlotUse = 'header' | 'bearer' | 'env' | 'oauth-refresh' | 'oauth-client-secret'

export interface Slot {
    /** `mcp:<recordId>:<slot>`. */
    id: string
    /** A display label, "<server name> (<slot>)". */
    name: string
    key: string
    keyWrapped?: string
    slot: string
    use: SlotUse
    /** The header name; present exactly for `use: 'header'`. */
    header?: string
}

export interface McpServerRecord {
    v: 1
    id: string
    kind: 'http' | 'stdio'
    name: string
    http?: { url: string }
    stdio?: { command: string, args: string[], env: [string, string][] }
    secrets?: Slot[]
    rev: string
    oauth?: { url: string, clientId: string, tokenUrl: string, at: number }
    starter?: string
    createdAt: number
    updatedAt: number
    /** Unknown top-level keys of a newer build are kept. */
    [extra: string]: unknown
}

export type ServerReadFailure = 'notAnObject' | 'unknownVersion' | 'unknownKind' | 'badField'
export type ServerReadResult = { ok: true, record: McpServerRecord } | { ok: false, reason: ServerReadFailure, field?: string }

/** The writer-only limits. The reader never applies them. */
export const SERVER_LIMITS = {
    records: 64,
    nameCodePoints: 64,
    url: 2048,
    command: 256,
    args: 64,
    arg: 1024,
    env: 64,
    envValue: 4096,
    slots: 16,
    slotValue: 8192,
} as const

/** Header names a slot may never set: the transport owns them. Lower case. */
export const REFUSED_HEADER_NAMES: ReadonlySet<string> = new Set([
    'host', 'content-length', 'content-type', 'accept', 'mcp-session-id', 'connection', 'transfer-encoding', 'cookie', 'authorization',
])

/**
 * Environment variable names that can change which program, module, library or package source a child process runs.
 * A secret env slot may not name one of these (the reader makes such a record unreadable, the writer refuses it); the
 * same name stays valid as plain env, which the consent always shows. Names are upper-cased before every check.
 * Not prefixes on purpose: `NODE_`, `GO`, `DENO_` and `BUN_` also start real credentials such as `NODE_AUTH_TOKEN`,
 * `GOOGLE_API_KEY` and `DENO_AUTH_TOKENS`. Proxy variables stay out because they often carry credentials.
 */
export const CODE_ENV_NAMES: ReadonlySet<string> = new Set([
    'PATH', 'PATHEXT', 'COMSPEC', 'SHELL', 'BASH_ENV', 'ENV', 'ZDOTDIR', 'PROMPT_COMMAND', 'SHELLOPTS', 'BASHOPTS', 'PS4', 'IFS',
    'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'PSMODULEPATH', 'BROWSER',
    'GCONV_PATH', 'GLIBC_TUNABLES',
    'NODE_OPTIONS', 'NODE_PATH', 'NODE_EXTRA_CA_CERTS', 'NODE_TLS_REJECT_UNAUTHORIZED', 'NODE_REPL_EXTERNAL_MODULE', 'ELECTRON_RUN_AS_NODE',
    'CLASSPATH', 'JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS', 'JAVA_HOME',
    'VIRTUAL_ENV', 'CONDA_PREFIX', 'GEM_HOME', 'GEM_PATH', 'BUNDLE_GEMFILE',
    'GOFLAGS', 'GOPATH', 'GOROOT', 'GOBIN', 'GOPROXY', 'GOTOOLCHAIN', 'GOENV', 'GOINSECURE', 'GONOSUMDB', 'GOSUMDB', 'GOPRIVATE',
    'RUSTC_WRAPPER', 'RUSTUP_TOOLCHAIN', 'CARGO_HOME',
    'COR_ENABLE_PROFILING', 'COR_PROFILER', 'COR_PROFILER_PATH', 'CORECLR_ENABLE_PROFILING', 'CORECLR_PROFILER', 'CORECLR_PROFILER_PATH',
    'DOTNET_STARTUP_HOOKS', 'DOTNET_ROOT', 'DOTNET_ADDITIONAL_DEPS',
    'SSL_CERT_FILE', 'SSL_CERT_DIR', 'REQUESTS_CA_BUNDLE', 'CURL_CA_BUNDLE',
    'GIT_SSH', 'GIT_SSH_COMMAND', 'GIT_EXEC_PATH',
    'LUA_PATH', 'LUA_CPATH', 'LUA_INIT',
    'DENO_DIR', 'DENO_CERT', 'DENO_TLS_CA_STORE', 'BUN_CONFIG_REGISTRY', 'BUN_INSTALL', 'BUN_INSTALL_CACHE_DIR',
    'MAVEN_OPTS', 'GRADLE_OPTS', 'SYSTEMROOT', 'WINDIR',
])

export const CODE_ENV_PREFIXES: readonly string[] = [
    'LD_', 'DYLD_', 'NPM_CONFIG_', 'YARN_', 'PIP_', 'PIPX_', 'UV_', 'PYTHON', 'PERL', 'RUBY', 'DOCKER_', 'COREPACK_', 'GIT_CONFIG_', 'LUA_INIT_',
]

export function isCodeEnvName(name: string): boolean {
    const upper = name.toUpperCase()
    return CODE_ENV_NAMES.has(upper) || CODE_ENV_PREFIXES.some(prefix => upper.startsWith(prefix))
}

const REV_PATTERN = /^[0-9a-f]{32}$/
const SLOT_PATTERN = /^[A-Za-z0-9_-]{1,128}$/
export const ENV_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
const HEADER_TOKEN_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/
const NAME_CONTROL_PATTERN = /[\u0000-\u001f\u007f-\u009f]/
const SLOT_KEYS: ReadonlySet<string> = new Set(['id', 'name', 'key', 'keyWrapped', 'slot', 'use', 'header'])
const OAUTH_KEYS: ReadonlySet<string> = new Set(['url', 'clientId', 'tokenUrl', 'at'])
const SLOT_USES: ReadonlySet<string> = new Set(['header', 'bearer', 'env', 'oauth-refresh', 'oauth-client-secret'])
const KNOWN_KEYS: ReadonlySet<string> = new Set(['v', 'id', 'kind', 'name', 'http', 'stdio', 'secrets', 'rev', 'oauth', 'starter', 'createdAt', 'updatedAt'])

/** The record id is also a slot-id segment, so it never holds `:`. */
export function isServerId(value: unknown): value is string {
    return typeof value === 'string' && value.length >= 1 && value.length <= 128 && !value.includes(':')
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOnly(value: Record<string, unknown>, keys: ReadonlySet<string>): boolean {
    return Object.keys(value).every(key => keys.has(key))
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value)
}

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function bad(field: string): ServerReadResult {
    return { ok: false, reason: 'badField', field }
}

type SlotRead = { ok: true, slot: Slot } | { ok: false, field: string }

function readSlot(raw: unknown, recordId: string, kind: 'http' | 'stdio'): SlotRead {
    if (!isRecordObject(raw) || !hasOnly(raw, SLOT_KEYS)) {
        return { ok: false, field: 'secrets' }
    }
    const { id, name, key, keyWrapped, slot, use, header } = raw
    if (typeof slot !== 'string' || !SLOT_PATTERN.test(slot)) {
        return { ok: false, field: 'secrets.slot' }
    }
    if (typeof id !== 'string' || id !== `mcp:${recordId}:${slot}`) {
        return { ok: false, field: 'secrets.id' }
    }
    if (typeof name !== 'string') {
        return { ok: false, field: 'secrets.name' }
    }
    if (typeof key !== 'string') {
        return { ok: false, field: 'secrets.key' }
    }
    if (keyWrapped !== undefined && typeof keyWrapped !== 'string') {
        return { ok: false, field: 'secrets.keyWrapped' }
    }
    if (typeof use !== 'string' || !SLOT_USES.has(use)) {
        return { ok: false, field: 'secrets.use' }
    }
    const slotUse = use as SlotUse
    if (slotUse === 'env' ? kind !== 'stdio' : kind !== 'http') {
        return { ok: false, field: 'secrets.use' }
    }
    if (slotUse === 'env' && (!ENV_NAME_PATTERN.test(slot) || isCodeEnvName(slot))) {
        return { ok: false, field: 'secrets.slot' }
    }
    if (slotUse === 'header') {
        if (typeof header !== 'string' || !HEADER_TOKEN_PATTERN.test(header)) {
            return { ok: false, field: 'secrets.header' }
        }
    } else if (header !== undefined) {
        return { ok: false, field: 'secrets.header' }
    }
    const read: Slot = { id, name, key, slot, use: slotUse }
    if (typeof keyWrapped === 'string') {
        read.keyWrapped = keyWrapped
    }
    if (typeof header === 'string') {
        read.header = header
    }
    return { ok: true, slot: read }
}

function readSlots(raw: unknown, recordId: string, kind: 'http' | 'stdio', plainEnvNames: ReadonlySet<string>): { ok: true, slots: Slot[] } | { ok: false, field: string } {
    if (!Array.isArray(raw)) {
        return { ok: false, field: 'secrets' }
    }
    const slots: Slot[] = []
    const slotNames = new Set<string>()
    const envNames = new Set<string>()
    const headerNames = new Set<string>()
    const singleUses = new Set<SlotUse>()
    for (const entry of raw) {
        const read = readSlot(entry, recordId, kind)
        if (read.ok === false) {
            return { ok: false, field: read.field }
        }
        const slot = read.slot
        if (slotNames.has(slot.slot)) {
            return { ok: false, field: 'secrets.slot' }
        }
        slotNames.add(slot.slot)
        if (slot.use === 'env') {
            const upper = slot.slot.toUpperCase()
            if (envNames.has(upper) || plainEnvNames.has(upper)) {
                return { ok: false, field: 'secrets.slot' }
            }
            envNames.add(upper)
        }
        if (slot.use === 'header' && slot.header !== undefined) {
            const lower = slot.header.toLowerCase()
            if (headerNames.has(lower)) {
                return { ok: false, field: 'secrets.header' }
            }
            headerNames.add(lower)
        }
        if (slot.use === 'bearer' || slot.use === 'oauth-refresh' || slot.use === 'oauth-client-secret') {
            if (singleUses.has(slot.use)) {
                return { ok: false, field: 'secrets.use' }
            }
            singleUses.add(slot.use)
        }
        slots.push(slot)
    }
    return { ok: true, slots }
}

type EnvRead = { ok: true, command: string, args: string[], env: [string, string][] } | { ok: false }

function readStdio(raw: unknown): EnvRead {
    if (!isRecordObject(raw) || !hasOnly(raw, new Set(['command', 'args', 'env']))) {
        return { ok: false }
    }
    const { command, args, env } = raw
    if (typeof command !== 'string' || !isStringArray(args) || !Array.isArray(env)) {
        return { ok: false }
    }
    const tuples: [string, string][] = []
    for (const pair of env) {
        if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || typeof pair[1] !== 'string') {
            return { ok: false }
        }
        tuples.push([pair[0], pair[1]])
    }
    return { ok: true, command, args: [...args], env: tuples }
}

/**
 * Reads one stored entry. Never throws. Unknown top-level keys are kept; an unknown key inside `http`, `stdio`, `oauth` or a
 * slot, or a present branch object of the other kind, makes the record unreadable.
 */
export function readServerRecord(raw: unknown): ServerReadResult {
    try {
        if (!isRecordObject(raw)) {
            return { ok: false, reason: 'notAnObject' }
        }
        if (raw.v !== 1) {
            return { ok: false, reason: 'unknownVersion' }
        }
        const kind = raw.kind
        if (kind !== 'http' && kind !== 'stdio') {
            return { ok: false, reason: 'unknownKind' }
        }
        const { id, name, http, stdio, secrets, rev, oauth, starter, createdAt, updatedAt } = raw
        if (!isServerId(id)) {
            return bad('id')
        }
        if (typeof name !== 'string') {
            return bad('name')
        }
        if (typeof rev !== 'string' || !REV_PATTERN.test(rev)) {
            return bad('rev')
        }
        if (!isFiniteNumber(createdAt)) {
            return bad('createdAt')
        }
        if (!isFiniteNumber(updatedAt)) {
            return bad('updatedAt')
        }
        if (starter !== undefined && typeof starter !== 'string') {
            return bad('starter')
        }
        const record: McpServerRecord = { v: 1, id, kind, name, rev, createdAt, updatedAt }
        const plainEnvNames = new Set<string>()
        if (kind === 'http') {
            if (stdio !== undefined) {
                return bad('stdio')
            }
            if (!isRecordObject(http) || !hasOnly(http, new Set(['url'])) || typeof http.url !== 'string') {
                return bad('http')
            }
            record.http = { url: http.url }
        } else {
            if (http !== undefined) {
                return bad('http')
            }
            const read = readStdio(stdio)
            if (!read.ok) {
                return bad('stdio')
            }
            for (const [envName] of read.env) {
                const upper = envName.toUpperCase()
                if (plainEnvNames.has(upper)) {
                    return bad('stdio.env')
                }
                plainEnvNames.add(upper)
            }
            record.stdio = { command: read.command, args: read.args, env: read.env }
        }
        if (secrets !== undefined) {
            const slots = readSlots(secrets, id, kind, plainEnvNames)
            if (slots.ok === false) {
                return bad(slots.field)
            }
            record.secrets = slots.slots
        }
        if (oauth !== undefined) {
            if (!isRecordObject(oauth) || !hasOnly(oauth, OAUTH_KEYS)) {
                return bad('oauth')
            }
            const { url, clientId, tokenUrl, at } = oauth
            if (typeof url !== 'string' || typeof clientId !== 'string' || typeof tokenUrl !== 'string' || !isFiniteNumber(at)) {
                return bad('oauth')
            }
            record.oauth = { url, clientId, tokenUrl, at }
        }
        if (typeof starter === 'string') {
            record.starter = starter
        }
        for (const key of Object.keys(raw)) {
            if (!KNOWN_KEYS.has(key)) {
                record[key] = raw[key]
            }
        }
        return { ok: true, record }
    } catch {
        return { ok: false, reason: 'notAnObject' }
    }
}

export interface ServerListEntry {
    index: number
    raw: unknown
    read: ServerReadResult
    /** The index of the first entry that holds the same raw string id, set on every later holder. */
    duplicateOf?: number
    /** Whether more than one entry, readable or not, holds this raw string id; a writer refuses every such holder. */
    shared: boolean
}

export type ServerListResult = { ok: true, entries: ServerListEntry[] } | { ok: false }

/**
 * Reads a stored list. Absent is an empty list; any other non-array is unreadable and left alone by writers. Duplicate ids
 * are found by the raw string id over every entry, readable or not.
 */
export function readServerList(raw: unknown): ServerListResult {
    if (raw === undefined) {
        return { ok: true, entries: [] }
    }
    if (!Array.isArray(raw)) {
        return { ok: false }
    }
    const first = new Map<string, number>()
    const counts = new Map<string, number>()
    const entries: ServerListEntry[] = raw.map((entry: unknown, index) => {
        const result: ServerListEntry = { index, raw: entry, read: readServerRecord(entry), shared: false }
        const rawId = isRecordObject(entry) ? entry.id : undefined
        if (typeof rawId === 'string') {
            counts.set(rawId, (counts.get(rawId) ?? 0) + 1)
            const earlier = first.get(rawId)
            if (earlier === undefined) {
                first.set(rawId, index)
            } else {
                result.duplicateOf = earlier
            }
        }
        return result
    })
    for (const entry of entries) {
        const rawId = isRecordObject(entry.raw) ? entry.raw.id : undefined
        if (typeof rawId === 'string' && (counts.get(rawId) ?? 0) > 1) {
            entry.shared = true
        }
    }
    return { ok: true, entries }
}

function isLiveSlot(value: unknown, id: string): value is Slot {
    return isRecordObject(value) && value.id === id
}

/**
 * The live raw slot objects of every readable, non-shared record, in list order, never the reader's copies: a vault
 * write on a copy would not reach the database. A record this build cannot read, a record whose id more than one entry
 * holds, and a list that is not an array yield nothing (MC-350), so such slots are never wrapped, unwrapped or named in
 * the export confirm; only crafted or corrupt data reaches that state. A carrier id already yielded is skipped.
 */
export function mcpSlotCarriers(db: { utilityMcpServers?: unknown }): Slot[] {
    const list = readServerList(db.utilityMcpServers)
    if (list.ok === false) {
        return []
    }
    const seen = new Set<string>()
    const carriers: Slot[] = []
    for (const entry of list.entries) {
        if (entry.read.ok === false || entry.shared || !isRecordObject(entry.raw) || !Array.isArray(entry.raw.secrets)) {
            continue
        }
        const rawSlots: unknown[] = entry.raw.secrets
        const readSlots = entry.read.record.secrets ?? []
        for (let index = 0; index < readSlots.length; index++) {
            const live = rawSlots[index]
            if (seen.has(readSlots[index].id) || !isLiveSlot(live, readSlots[index].id)) {
                continue
            }
            seen.add(readSlots[index].id)
            carriers.push(live)
        }
    }
    return carriers
}

/**
 * Every object whose key the vault owns: the stored connections, then the MCP server slots; the first holder of an id
 * wins. A slot value is read only from the slot object this returns (identity): a connection with a crafted `mcp:` id
 * hides the slot of that id, and a copy or a re-read object counts as no value.
 */
export function vaultCarriers(db: ConnectionHolder & { utilityMcpServers?: unknown }): Array<Connection | Slot> {
    const carriers: Array<Connection | Slot> = []
    const seen = new Set<string>()
    for (const carrier of [...storedConnections(db), ...mcpSlotCarriers(db)]) {
        if (!seen.has(carrier.id)) {
            seen.add(carrier.id)
            carriers.push(carrier)
        }
    }
    return carriers
}

/** Whether a carrier id belongs to an MCP server secret slot. */
export function isMcpCarrierId(id: string): boolean {
    return id.startsWith('mcp:')
}

export type UrlAdmission =
    | { ok: true, url: string }
    | { ok: false, reason: 'invalid' | 'scheme' | 'userinfo' | 'needs-lan' | 'needs-consent' | 'public-http' }

function isPrivateIpv4(host: string): boolean {
    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
    if (match === null) {
        return false
    }
    const [a, b, c, d] = match.slice(1).map(Number)
    if (a > 255 || b > 255 || c > 255 || d > 255) {
        return false
    }
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
}

/** A host name, or an address in 100.64.0.0/10, which VPN overlays such as Tailscale use. `host` is a WHATWG-parsed host. */
function isNamedHost(host: string): boolean {
    if (host === '' || host.startsWith('[')) {
        return false
    }
    const match = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host)
    return match === null || (Number(match[1]) === 100 && Number(match[2]) >= 64 && Number(match[2]) <= 127)
}

function isPrivateIpv6(host: string): boolean {
    if (!host.startsWith('[') || !host.endsWith(']')) {
        return false
    }
    const first = host.slice(1, -1).split(':')[0]
    if (!/^[0-9a-f]{1,4}$/i.test(first)) {
        return false
    }
    const value = parseInt(first, 16)
    return (value & 0xfe00) === 0xfc00 || (value & 0xffc0) === 0xfe80
}

/**
 * Whether the record is bound to OAuth: `http` with an `oauth` binding, no user header or bearer slot (such a server has its
 * own key), and an `oauth.url` equal to its `http.url`. The run-time check, the Node listing and the row badge all judge it
 * here, so they cannot drift apart.
 */
export function oauthBoundShape(record: McpServerRecord): boolean {
    if (record.kind !== 'http' || record.http === undefined || record.oauth === undefined) {
        return false
    }
    if ((record.secrets ?? []).some(slot => slot.use === 'header' || slot.use === 'bearer')) {
        return false
    }
    return record.oauth.url === record.http.url
}

function isLoopbackHost(host: string): boolean {
    return host === 'localhost' || host === '[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
}

/**
 * Whether a server URL may be used. `https:` passes for any host. Plain `http:` is for this device (loopback), with
 * `lanAllowed` for private IP literals (10/8, 172.16/12, 192.168/16, 169.254/16, fc00::/7, fe80::/10), and with
 * `confirmed` for a host name or an address in 100.64/10: `confirmed` is the user's answer for exactly this address, which
 * no general permission replaces. A public address over `http:` is refused, and so is an IPv4-mapped IPv6 literal. The host is read from the
 * WHATWG-parsed URL, never from the text. Userinfo is refused and the fragment is stripped from the returned URL.
 * Mirrors the rule of `admitMcpImportUrl` in mcp.ts for the cases both judge; a test pins the parity.
 */
export function admitServerUrl(url: string, lanAllowed: boolean, confirmed = false): UrlAdmission {
    let parsed: URL
    try {
        parsed = new URL(url)
    } catch {
        return { ok: false, reason: 'invalid' }
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false, reason: 'scheme' }
    }
    if (parsed.username !== '' || parsed.password !== '') {
        return { ok: false, reason: 'userinfo' }
    }
    parsed.hash = ''
    if (parsed.protocol === 'http:') {
        const host = parsed.hostname
        if (isNamedHost(host) && !isLoopbackHost(host)) {
            if (!confirmed) {
                return { ok: false, reason: 'needs-consent' }
            }
        } else if (!isLoopbackHost(host)) {
            if (!isPrivateIpv4(host) && !isPrivateIpv6(host)) {
                return { ok: false, reason: 'public-http' }
            }
            if (!lanAllowed) {
                return { ok: false, reason: 'needs-lan' }
            }
        }
    }
    return { ok: true, url: parsed.href }
}

/** Whether the URL could be admitted once the user allowed its address: the structural question every writer asks. */
export function couldAdmitServerUrl(url: string): boolean {
    return admitServerUrl(url, true, true).ok
}

/** A display name: 1..64 code points and no control character. */
export function isValidServerName(name: string): boolean {
    const length = Array.from(name).length
    return length >= 1 && length <= SERVER_LIMITS.nameCodePoints && !NAME_CONTROL_PATTERN.test(name)
}

export type ServerDefinitionDraft =Pick<McpServerRecord, 'kind' | 'name'> & {
    http?: McpServerRecord['http']
    stdio?: McpServerRecord['stdio']
    secrets?: McpServerRecord['secrets']
}

export type ServerDefinitionRefusal =
    | 'kind' | 'name' | 'url' | 'not-admitted' | 'command' | 'args' | 'env' | 'slots' | 'slot-use' | 'slot-name' | 'slot-value' | 'header' | 'code-env' | 'other-kind'

/**
 * The validation set every writer applies to a definition before it commits (add, copy a starter, user edit): the kind,
 * the soft limits, no OAuth slot use, no code-selecting variable as a secret env slot, no refused header name and an
 * admissible URL (`couldAdmitServerUrl`: the user's answer for the address is asked for elsewhere).
 */
export function validateServerDefinition(draft: ServerDefinitionDraft): { ok: true } | { ok: false, reason: ServerDefinitionRefusal } {
    if (draft.kind !== 'http' && draft.kind !== 'stdio') {
        return { ok: false, reason: 'kind' }
    }
    if (!isValidServerName(draft.name)) {
        return { ok: false, reason: 'name' }
    }
    if (draft.kind === 'http') {
        if (draft.stdio !== undefined) {
            return { ok: false, reason: 'other-kind' }
        }
        const url = draft.http?.url
        if (typeof url !== 'string' || url.length > SERVER_LIMITS.url) {
            return { ok: false, reason: 'url' }
        }
        if (!couldAdmitServerUrl(url)) {
            return { ok: false, reason: 'not-admitted' }
        }
    } else {
        if (draft.http !== undefined) {
            return { ok: false, reason: 'other-kind' }
        }
        const stdio = draft.stdio
        if (stdio === undefined || stdio.command === '' || stdio.command.length > SERVER_LIMITS.command) {
            return { ok: false, reason: 'command' }
        }
        if (stdio.args.length > SERVER_LIMITS.args || stdio.args.some(arg => arg.length > SERVER_LIMITS.arg)) {
            return { ok: false, reason: 'args' }
        }
        if (stdio.env.length > SERVER_LIMITS.env || stdio.env.some(([name, value]) => !ENV_NAME_PATTERN.test(name) || value.length > SERVER_LIMITS.envValue)) {
            return { ok: false, reason: 'env' }
        }
    }
    const secrets = draft.secrets ?? []
    if (secrets.length > SERVER_LIMITS.slots) {
        return { ok: false, reason: 'slots' }
    }
    for (const slot of secrets) {
        if (slot.use === 'oauth-refresh' || slot.use === 'oauth-client-secret') {
            return { ok: false, reason: 'slot-use' }
        }
        // The names the OAuth writer gives its own slots: a user slot of that name would make a later record unreadable.
        if (slot.slot === 'oauth-refresh' || slot.slot === 'oauth-client-secret') {
            return { ok: false, reason: 'slot-name' }
        }
        if (slot.use === 'env' && isCodeEnvName(slot.slot)) {
            return { ok: false, reason: 'code-env' }
        }
        if (slot.use === 'header' && (slot.header === undefined || !HEADER_TOKEN_PATTERN.test(slot.header) || REFUSED_HEADER_NAMES.has(slot.header.toLowerCase()))) {
            return { ok: false, reason: 'header' }
        }
        if (slot.key.length > SERVER_LIMITS.slotValue) {
            return { ok: false, reason: 'slot-value' }
        }
    }
    return { ok: true }
}

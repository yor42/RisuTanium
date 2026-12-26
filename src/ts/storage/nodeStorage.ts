import { language } from "src/lang"
import { alertError, alertInput, waitAlert } from "../alert"
import { base64url, getKeypairStore, saveKeypairStore } from "../util"
import { createAssetTokenSource } from "./nodeAssetToken"
import { getPageSoftwareNodeKey, webCryptoAvailable, webCryptoNodeKey, type NodeKey } from "./nodeKey"
import { retryTransientRequest } from "./store/nodeHttpStore"
import { withinLimit } from "./requestLimit"
import { awaitRunnerEnrolment, isRunnerPage, markRunnerBooting, setRunnerKeySource } from "../process/utility/schedules/runnerPage"

/**
 * Thrown by NodeStorage.setItem() when the self-hosted Node server rejects a
 * write because the revision it was based on has moved (HTTP 409) — i.e.
 * another writer has saved this key since this client last read it. Distinct
 * from the NodeStorageWriteError thrown for any other failure so callers
 * (saveDb()) can react differently: a conflict is an expected, recoverable
 * state, not a transient I/O failure worth blindly retrying the same write.
 */
export class NodeStorageConflictError extends Error {
    constructor(public readonly currentRevision: number | undefined) {
        super('NodeStorage write rejected: local revision is out of date with the server.')
        this.name = 'NodeStorageConflictError'
    }
}

/**
 * Thrown by NodeStorage.setItem() for any non-conflict failure status. The
 * message names the key, size and status, and the server's `code` and `message`
 * when its answer is a JSON object that has them (a proxy's page is not echoed).
 * For error details and logs; the UI keeps its own localized messages.
 */
export class NodeStorageWriteError extends Error {
    constructor(
        public readonly key: string,
        public readonly size: number,
        public readonly status: number,
        responseText: string,
    ) {
        super(`setItem failed for "${key}" (${size} bytes): HTTP ${status}${serverDetailOf(responseText)}`)
        this.name = 'NodeStorageWriteError'
    }
}

function serverDetailOf(responseText: string): string {
    try {
        const body: unknown = JSON.parse(responseText)
        if (typeof body !== 'object' || body === null) {
            return ''
        }
        const { code, message } = body as { code?: unknown, message?: unknown }
        const parts = [code, message].filter((part): part is string => typeof part === 'string').map((part) => part.slice(0, 500))
        return parts.length === 0 ? '' : `. Server: ${parts.join(' | ')}`
    } catch {
        return ''
    }
}

/**
 * Whether this page has been authenticated against the Node server, and the
 * check in flight. One state serves every entry point of a page (the storage
 * class, the store built over it, the proxy-auth path), so a page shows at most
 * one password prompt per outcome however many calls start before the first
 * check settles. A failed check is dropped when it settles: the next call asks
 * again.
 */
export interface NodeAuthState {
    checked: boolean
    pending: Promise<void> | null
}

export function createNodeAuthState(): NodeAuthState {
    return { checked: false, pending: null }
}

const pageAuthState = createNodeAuthState()

export class NodeStorage{

    constructor(private readonly auth: NodeAuthState = pageAuthState) {}

    // Last revision this instance observed for each key, from either a
    // getItem() read or a setItem() write's own response. Sent back as
    // if-match-revision on the NEXT setItem() for that key, so the server can
    // tell whether this client's view is still current. Deliberately never
    // updated from a 409 response's reported currentRevision — see setItem()
    // below for why blindly adopting it would defeat the whole check.
    private knownRevisions = new Map<string, number>()
    JSONStringlifyAndbase64Url(obj:any){
        return base64url(Buffer.from(JSON.stringify(obj), 'utf-8'))
    }

    async createAuth(){
        const key = await this.getNodeKey()
        const date = Math.floor(Date.now() / 1000)
        
        const header = {
            alg: "ES256",
            typ: "JWT",   
        }
        const payload = {
            iat: date,
            exp: date + 5 * 60, //5 minutes expiration
            pub: await key.publicJwk()
        }
        const sig = await key.sign(
            Buffer.from(
                this.JSONStringlifyAndbase64Url(header) + "." + this.JSONStringlifyAndbase64Url(payload)
            )
        )
        const sigString = base64url(sig)
        return this.JSONStringlifyAndbase64Url(header) + "." + this.JSONStringlifyAndbase64Url(payload) + "." + sigString
    }

    async getProxyAuth() {
        await this.checkAuth()
        const auth = await this.createAuth()
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem('risuauth', auth)
        }
        return auth
    }

    /** The `risu-auth` header value for one request, after the page's auth check has settled. Writes no `localStorage` key. */
    async authHeader() {
        await this.checkAuth()
        return await this.createAuth()
    }

    private assetTokenSource: (() => Promise<string>) | null = null

    /**
     * The token an asset URL carries, after the page's auth check has settled
     * (the server knows the key pair only from a login). The same token on every
     * call and, through `localStorage`, on every page load for this key pair.
     */
    async assetReadToken(): Promise<string> {
        await this.checkAuth()
        this.assetTokenSource ??= createAssetTokenSource({
            getKey: () => this.getNodeKey(),
            storage: typeof localStorage === 'undefined' ? null : localStorage,
        })
        return await this.assetTokenSource()
    }

    /**
     * The page's signer: the WebCrypto key pair when the page has `crypto.subtle`,
     * otherwise the software key. A WebCrypto failure is never answered with a
     * software key.
     */
    private async getNodeKey(): Promise<NodeKey> {
        return webCryptoAvailable() ? webCryptoNodeKey(await this.getKeyPair()) : await getPageSoftwareNodeKey()
    }

    async getKeyPair():Promise<CryptoKeyPair>{
        
        const storedKey = await getKeypairStore('node')

        if(storedKey){
            return storedKey
        }

        const keyPair = await crypto.subtle.generateKey(
            {
                name: "ECDSA",
                namedCurve: "P-256"
            },
            false,
            ["sign", "verify"],
        );

        await saveKeypairStore('node', keyPair)

        return keyPair

    }

    async setItem(key:string, value:Uint8Array) {
        await this.checkAuth()
        const headers: Record<string, string> = {
            'content-type': 'application/octet-stream',
            'file-path': Buffer.from(key, 'utf-8').toString('hex'),
            'risu-auth': await this.createAuth()
        }
        const knownRevision = this.knownRevisions.get(key)
        if(knownRevision !== undefined){
            headers['if-match-revision'] = String(knownRevision)
        }
        const da = await fetch('/api/write', {
            method: "POST",
            body: value as any,
            headers
        })
        if(da.status === 409){
            const data = await da.json().catch(() => ({}))
            // Deliberately NOT updating knownRevisions to data.currentRevision
            // here: doing so would make the NEXT setItem() attempt for this
            // key send a now-matching if-match-revision header with this
            // SAME (still-stale) content, and the server would accept it —
            // silently overwriting whatever the other writer just saved,
            // exactly the last-write-wins outcome this check exists to
            // prevent. Leaving it stale means every retry keeps correctly
            // failing until a fresh getItem() (e.g. after the user reloads)
            // establishes a real up-to-date revision.
            throw new NodeStorageConflictError(data?.currentRevision)
        }
        if(da.status < 200 || da.status >= 300){
            throw new NodeStorageWriteError(key, value.byteLength, da.status, await da.text().catch(() => ''))
        }
        const data = await da.json()
        if(data.error){
            throw new Error(`setItem failed for "${key}": ${String(data.error)}`)
        }
        if(typeof data.revision === 'number'){
            this.knownRevisions.set(key, data.revision)
        }
    }
    async getItem(key:string):Promise<Buffer> {
        const { data, revision } = await this.readItem(key)
        if(revision !== undefined){
            this.knownRevisions.set(key, revision)
        }
        return data
    }
    /**
     * Reads `key` without adopting the revision the server reports for it.
     * A reader that is not the writer of `key` uses this so the revision the
     * next `setItem()` sends still reflects what this client last wrote or
     * loaded; `getItem()` would replace it, and a write that another client
     * made in between would then go through instead of conflicting.
     */
    async peekItem(key:string):Promise<Buffer> {
        return (await this.readItem(key)).data
    }
    private async readItem(key:string):Promise<{ data: Buffer, revision: number | undefined }> {
        await this.checkAuth()
        const da = await fetch('/api/read', {
            method: "GET",
            headers: {
                'file-path': Buffer.from(key, 'utf-8').toString('hex'),
                'risu-auth': await this.createAuth()
            }
        })
        if(da.status < 200 || da.status >= 300){
            throw "getItem Error"
        }

        let revision: number | undefined
        const revisionHeader = da.headers.get('x-risu-revision')
        if(revisionHeader !== null){
            const parsed = parseInt(revisionHeader, 10)
            if(Number.isFinite(parsed)){
                revision = parsed
            }
        }

        const data = Buffer.from(await da.arrayBuffer())
        if (data.length == 0){
            return { data: null, revision }
        }
        return { data, revision }
    }
    async keys():Promise<string[]>{
        await this.checkAuth()
        const da = await fetch('/api/list', {
            method: "GET",
            headers:{
                'risu-auth': await this.createAuth()
            }
        })
        if(da.status < 200 || da.status >= 300){
            throw "listItem Error"
        }
        const data = await da.json()
        if(data.error){
            throw data.error
        }
        return data.content
    }
    async removeItem(key:string|string[]){
        await this.checkAuth()
        // Each key must be hex-encoded individually, then joined with the plain-text
        // '$$' separator — not the other way around. Hex-encoding the whole joined
        // string produces a single hex blob with no literal '$' characters in it, so
        // the server's header.split('$$') (which runs before any hex-decoding) would
        // never actually find a separator and would treat the entire multi-key
        // request as one nonexistent composite path.
        const keys = Array.isArray(key) ? key : [key]
        const filePath = keys.map(k => Buffer.from(k, 'utf-8').toString('hex')).join('$$')
        // Positionally aligned with filePath's '$$' segments — an empty entry
        // means "no known revision for this key," which the server treats as
        // an unconditional delete for that one key (same back-compat
        // reasoning as setItem() omitting if-match-revision entirely). Server
        // rejects the whole batch with 409 if any key's revision has moved
        // since this client last observed it, rather than silently deleting
        // content it never actually read (e.g. someone else's newer write).
        const revisionHeader = keys
            .map((k) => this.knownRevisions.get(k))
            .map((rev) => rev === undefined ? '' : String(rev))
            .join('$$')
        const da = await fetch('/api/remove', {
            method: "GET",
            headers: {
                'file-path': filePath,
                'if-match-revision': revisionHeader,
                'risu-auth': await this.createAuth()
            }
        })
        // The server keeps advancing each key's revision counter even after
        // deletion (a "tombstone" revision) — NOT forgetting it matters: if
        // this client (or any other) later recreates the same key via
        // setItem(), it needs to present that tombstone as its
        // if-match-revision, or that write would fall back to unconditional
        // and could silently overwrite a DIFFERENT client's own recreation of
        // the key in the meantime. Applied both on success AND on a partial
        // I/O failure after commit (see below) — the server attaches whatever
        // revisions it already committed to that error response too, since
        // leaving the client with no way to learn they moved would strand it
        // presenting stale values indefinitely.
        const applyKnownRevisions = (revisionsByHexKey: Record<string, number> | undefined) => {
            if(!revisionsByHexKey){
                return
            }
            for(const k of keys){
                const hexKey = Buffer.from(k, 'utf-8').toString('hex')
                const revision = revisionsByHexKey[hexKey]
                if(typeof revision === 'number'){
                    this.knownRevisions.set(k, revision)
                }
            }
        }
        if(da.status === 409){
            const data = await da.json().catch(() => ({}))
            throw new NodeStorageConflictError(data?.currentRevision)
        }
        if(da.status < 200 || da.status >= 300){
            const data = await da.json().catch(() => ({}))
            applyKnownRevisions(data?.revisions)
            throw data?.error ?? "removeItem Error"
        }
        const data = await da.json()
        if(data.error){
            throw data.error
        }
        applyKnownRevisions(data.revisions)
    }

    private checkAuth(): Promise<void> {
        const auth = this.auth
        if(auth.checked){
            return Promise.resolve()
        }
        auth.pending ??= this.runAuthCheck().then(
            () => {
                auth.checked = true
                auth.pending = null
            },
            (error) => {
                auth.pending = null
                throw error
            }
        )
        return auth.pending
    }

    /** Registers this browser's key pair with the server under the password digest; a refusal is shown to the user and thrown. */
    private async login(digest: string){
        const publicKey = await (await this.getNodeKey()).publicJwk()
        const s = await fetch('/api/login',{
            method: "POST",
            body: JSON.stringify({
                password: digest,
                publicKey: publicKey
            }),
            headers: {
                'content-type': 'application/json'
            }
        })
        if(s.status < 200 || s.status >= 300){
            let message = `Login failed (${s.status})`
            try {
                const body = await s.json()
                if(body?.error){
                    message = body.error
                }
            } catch {}
            alertError(message)
            await waitAlert()
            throw message
        }
    }

    private async runAuthCheck(){
        const data = await (await fetch('/api/test_auth',{
            headers: {
                'risu-auth': await this.createAuth()
            }
        })).json()

        let status = data.status
        if(isRunnerPage()){
            // The runner page never sets the password and never logs in: its key is registered only by an enrol request.
            if(status === 'unset' || status === 'incorrect'){
                setRunnerKeySource(async () => await (await this.getNodeKey()).publicJwk())
                await awaitRunnerEnrolment()
            }
            else{
                markRunnerBooting()
            }
            return
        }
        if(status === 'unset'){
            const digest = await digestPassword(await promptNonBlankPassword(language.setNodePassword))
            const set = await fetch('/api/set_password',{
                method: "POST",
                body:JSON.stringify({
                    password: digest
                }),
                headers: {
                    'content-type': 'application/json'
                }
            })
            if(set.status >= 200 && set.status < 300){
                // The server knows a key pair only after a login, so the password
                // just set is used once more to register this browser's pair.
                await this.login(digest)
                return
            }
            if(set.status !== 400 || await set.text() !== 'already set'){
                throw `Setting the password failed (${set.status})`
            }
            // Another tab set the password first, so ask for it like on a new device.
            status = 'incorrect'
        }
        if(status === 'incorrect'){
            await this.login(await digestPassword(await promptNonBlankPassword(language.inputNodePassword)))
        }
    }

    listItem = this.keys
}

const sharedNodeStorage = new NodeStorage()

export async function getNodeServerProxyAuth() {
    return await sharedNodeStorage.getProxyAuth()
}

/**
 * Whether the server's proxy may reach the local network (`RISU_PROXY_ALLOW_PRIVATE`),
 * read from `/api/caps`. Any failure answers false: the warning is shown only
 * for a state the server confirmed.
 */
export async function nodeServerPrivateProxyEnabled(): Promise<boolean> {
    try {
        const response = await fetch('/api/caps', { headers: { 'risu-auth': await sharedNodeStorage.authHeader() } })
        if (!response.ok) {
            return false
        }
        const body: unknown = await response.json()
        return typeof body === 'object' && body !== null && 'privateProxy' in body && body.privateProxy === true
    } catch {
        return false
    }
}

/** The `risu-auth` header value of this page, after its auth check has settled. */
export async function nodeServerAuthHeader(): Promise<string> {
    return await sharedNodeStorage.authHeader()
}

/** How much Undo history the server's operator keeps for each assistant workspace. */
export type NodeUndoLimits = { readonly changes: number, readonly bytes: number, readonly days: number }

/**
 * What `/api/caps` told this page about the server; every flag is false, the offset 0 and `workspaceUndo` null when the
 * answer is unusable.
 */
export type NodeCaps = {
    readonly ok: boolean
    readonly workspace: boolean
    readonly libraryProxy: boolean
    readonly privateProxy: boolean
    /** Whether the server has a paired schedule runner (the Node schedule gate); only the JSON value `true` counts. */
    readonly scheduleRunner: boolean
    /** Server time minus page time at the midpoint of the request, in ms. */
    readonly serverClockOffset: number
    /**
     * `'default'`: the server sends no limits, so the page's fixed ones apply. `null`: the limits are unknown, and nothing
     * may be removed because of a limit.
     */
    readonly workspaceUndo: NodeUndoLimits | 'default' | null
    /** Whether the server keeps and renews MCP sign-ins; only the JSON value `1` counts, and a failed read has no flag. */
    readonly mcpTokens?: boolean
    /**
     * Whether the server starts local MCP programs for this page: 1 is `on`, 0 is `off`, anything else and a server
     * without the field is `absent`. A failed read has no field.
     */
    readonly mcpPrograms?: 'on' | 'off' | 'absent'
}

/** Where `nodeCaps` reads; the defaults are the page's own. */
export type NodeCapsSource = {
    url?: string
    fetch?: (url: string, init: RequestInit) => Promise<Response>
    authHeader?: () => Promise<string>
}

const NO_CAPS: NodeCaps = { ok: false, workspace: false, libraryProxy: false, privateProxy: false, scheduleRunner: false, serverClockOffset: 0, workspaceUndo: null }

/**
 * The server's Undo limits from the `workspaceUndo` field of `/api/caps`. A missing field means a server that has no such
 * setting. A field that is present but does not hold all three numbers is unknown as a whole: the number it lacks could be
 * a raised one, and filling in a default would delete copies. The ranges are the server's to check.
 */
function parseWorkspaceUndo(value: unknown): NodeUndoLimits | 'default' | null {
    if (value === undefined) {
        return 'default'
    }
    if (typeof value !== 'object' || value === null) {
        return null
    }
    const { changes, bytes, days } = value as Record<string, unknown>
    const count = (entry: unknown): entry is number => typeof entry === 'number' && Number.isSafeInteger(entry) && entry >= 1
    return count(changes) && count(bytes) && count(days) ? { changes, bytes, days } : null
}

let capsSource: NodeCapsSource = {}
/** The read this page answers from; `settled` is null until it has ended. */
let capsMemo: { answer: Promise<NodeCaps>, settled: NodeCaps | null } | null = null
let capsLimitMs: number | null = null

/** Test seam: replaces the source of `nodeCaps` and drops its memo. */
export function setNodeCapsSourceForTests(source?: NodeCapsSource): void {
    capsSource = source ?? {}
    capsMemo = null
}

async function readNodeCaps(signal: AbortSignal | undefined): Promise<NodeCaps> {
    try {
        const doFetch = capsSource.fetch ?? ((url, init) => globalThis.fetch(url, init))
        const auth = await (capsSource.authHeader ?? nodeServerAuthHeader)()
        const before = Date.now()
        const response = await doFetch(capsSource.url ?? '/api/caps', { headers: { 'risu-auth': auth }, cache: 'no-store', ...(signal === undefined ? {} : { signal }) })
        const after = Date.now()
        if (!response.ok) {
            return NO_CAPS
        }
        const body: unknown = await response.json()
        if (typeof body !== 'object' || body === null) {
            return NO_CAPS
        }
        const fields = body as Record<string, unknown>
        const now = fields.now
        const offset = typeof now === 'number' && Number.isFinite(now) ? now - (before + after) / 2 : 0
        return {
            ok: true,
            workspace: fields.workspace === 1,
            libraryProxy: fields.libraryProxy === 1,
            privateProxy: fields.privateProxy === true,
            scheduleRunner: fields.scheduleRunner === true,
            serverClockOffset: offset,
            workspaceUndo: parseWorkspaceUndo(fields.workspaceUndo),
            mcpTokens: fields.mcpTokens === 1,
            mcpPrograms: fields.mcpPrograms === 1 ? 'on' : fields.mcpPrograms === 0 ? 'off' : 'absent',
        }
    } catch {
        return NO_CAPS
    }
}

/**
 * The server's capabilities, read once per page life; the answer is memoized, a failed one included, and the promise
 * never rejects. Only the runner page asks again, between two runs (`forgetUnusableNodeCaps`).
 */
export function nodeCaps(): Promise<NodeCaps> {
    if (capsMemo === null) {
        const memo: NonNullable<typeof capsMemo> = { answer: withinLimit(capsLimitMs, readNodeCaps).catch(() => NO_CAPS), settled: null }
        void memo.answer.then((caps) => { memo.settled = caps })
        capsMemo = memo
    }
    return capsMemo.answer
}

/**
 * The longest a `nodeCaps` read may take from now on, the reading of its answer included; null is no limit, and a read that
 * passes it is a failed one. Set only by the start-up of the runner page. A read begun before is dropped, because it could
 * wait without end.
 */
export function setNodeCapsLimit(ms: number | null): void {
    capsLimitMs = ms
    capsMemo = null
}

/**
 * Drops a remembered failure, or a remembered answer without a workspace, so that the next `nodeCaps` asks again. The runner
 * page calls it as a run starts and never within one: all readers of one run (the folder tools, the server tools, the Undo
 * limits and the journal's clock) must see one answer. An answer with a workspace stays for the page life, and a read still
 * under way is kept.
 */
export function forgetUnusableNodeCaps(): void {
    const caps = capsMemo?.settled ?? null
    if (caps !== null && !(caps.ok && caps.workspace)) {
        capsMemo = null
    }
}

/** What `serverExportAvailable` reads and waits through; the defaults are the page's own. */
export interface ServerExportProbeOptions {
    fetch?: (url: string, init: RequestInit) => Promise<Response>
    authHeader?: () => Promise<string>
    sleep?: (ms: number) => Promise<void>
    now?: () => number
}

/**
 * Whether this server advertises the streamed `.bin` export: `exportStream` with `exportStreamVersion` 1 in its
 * `/api/caps`. The caller asks only on a Node-served page that is not the desktop app. A 429 is waited out and a
 * read that fails in transit or answers 500, 502, 503 or 504 is retried three times; after that, or on any other
 * failure, the answer is false and the export takes the page's own writer.
 */
export async function serverExportAvailable(options: ServerExportProbeOptions = {}): Promise<boolean> {
    const doFetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init))
    const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
    const now = options.now ?? (() => Date.now())
    try {
        const auth = await (options.authHeader ?? nodeServerAuthHeader)()
        const response = await retryTransientRequest(() => doFetch('/api/caps', { headers: { 'risu-auth': auth }, cache: 'no-store' }), sleep, now)
        if (!response.ok) {
            return false
        }
        const body: unknown = await response.json()
        return typeof body === 'object' && body !== null
            && 'exportStream' in body && body.exportStream === true
            && 'exportStreamVersion' in body && body.exportStreamVersion === 1
    } catch {
        return false
    }
}

/**
 * Asks until the answer has a non-whitespace character. A blank or non-string
 * answer is never hashed (the digest of an empty password is a usable login);
 * an accepted answer is returned exactly as typed, because stored digests
 * depend on the exact input.
 */
async function promptNonBlankPassword(message:string): Promise<string> {
    for(;;){
        const answer: unknown = await alertInput(message)
        if(typeof answer === 'string' && answer.trim() !== ''){
            return answer
        }
        alertError(language.nodePasswordEmpty)
        await waitAlert()
    }
}

async function digestPassword(message:string) {
    const response = await fetch('/api/crypto', {
        body: JSON.stringify({
            data: message
        }),
        headers: {
            'content-type': 'application/json'
        },
        method: "POST"
    })

    if(response.status < 200 || response.status >= 300){
        let message = `Password crypto failed (${response.status})`
        try {
            const body = await response.json()
            if(body?.error){
                message = body.error
            }
        } catch {}
        throw message
    }
    const crypt = await response.text()
    
    return crypt;
}

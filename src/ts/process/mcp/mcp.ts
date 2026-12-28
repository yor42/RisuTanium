import { getDatabase } from "src/ts/storage/database.svelte";
import { MCPClient, type MCPTool, type RPCToolCallContent } from "./mcplib";
import { DBState } from "src/ts/stores.svelte";
import { getModuleMcpEntries, getModuleMcps } from "../modules";
import { parseMcpUrl, type StdioSpec } from "./stdioSpec";
import { admitStdio, type StdioOwner } from "./stdioApproval";
import { alertConfirm, alertError, alertInput, alertNormal, alertToast } from "src/ts/alert";
import { ALERT_INPUT_CANCEL } from "src/ts/alertCancel";
import { language } from "src/lang";
import { fillLang } from "src/lang/fill";
import { v4 } from "uuid";
import type { MCPClientLike } from "./internalmcp";
import localforage from "localforage";
import { MCP_TOOL_CALLS_STORE } from "src/ts/drive/rtb/sideStoreConfig";
import { CustomPluginMCPClient, registeredCustomPluginMCPs } from "./pluginmcp";
import { awaitPluginHook } from "../../plugins/pluginReload";
import type { RunSubject } from "../chatOrigin";
import { budgetGate, dispatchGateOf, reportToolStep, stepResultTag, toolCallStartOf, unattendedOf, type ToolLoopState, type ToolStepOutcome, type ToolStepVia, type UnattendedRun } from "../request/toolLoop";
import { withAfterToolContext } from "../utility/workspace/hookEngine";
import { carryResultImages } from "../request/toolResultImages";
import { authorizeToolCall, type SlotApproval } from "./toolAuthorize";
import { exceptionCap, noteExecutionRefusal } from "./unattended";
import { snapshotArgs } from "./approvalSlot";
import { markUserCall } from "./risuaccess/approvalBinding";
import { linkedAbort, raceAbort } from "../abortRace";
import { isWorkspaceServerUrl, parseWorkspaceServerUrl } from "./workspaceServerUrl";
import { getRunServerClient } from "./runServerClients";
import { capResult } from "./serverToolText";
import { mcpResultBytes, noteProgramStarted, programStartMs, readMcpLimits } from "./mcpLimits";
import { beginModuleImport, moduleAddressNeedsConsent, moduleConsentId, moduleSend } from "./moduleAddress";
import { grantServerLanConsent, plainHttpWarning, revokeServerLanConsent } from "../../network/mcpServerNetworkConsent";
import { spawnStdioClient, stdioSpawnRefusal } from "./stdioSpawn";
import { programListed } from "./ownPrograms";
import { createNodeProgramLink, nodeProgramState, NodeProgramRefusal, type NodeProgramLink, type NodeProgramState } from "./nodePrograms";
import { SCRIPT_URL } from "./toolCapability";

export type MCPToolWithURL = MCPTool & {
    mcpURL: string;
};

/**
 * What a tool call carries besides its name and arguments: the request's subject (the graph memory,
 * `risuaccess` and `aiaccess` clients read it) and, when the caller knows it, the URL of the client that
 * listed the tool.
 */
export type MCPCallContext = {
    subject?: RunSubject;
    mcpURL?: string;
    /** The calling turn's tool-loop state, which a client that runs a model of its own shares instead of starting a new one. */
    toolLoop?: ToolLoopState;
    /** The request shows the pictures a client attaches to a result (`toolResultImages`); without it a client attaches none. */
    showsImages?: boolean;
};

type MCPClientInstance = MCPClient | MCPClientLike;

/** The live clients, keyed by URL. `registry` holds the usage of exactly these URLs. */
export const MCPs:Record<string,MCPClientInstance> = {};

type RegistryEntry = {
    lastUsed: number;
    inFlight: number;
};

const registry = new Map<string, RegistryEntry>();
const creations = new Map<string, Promise<MCPClientInstance | undefined>>();

/**
 * A module's program on a Node server, by the client that talks to it. `ended`: the server's program is gone, so the
 * client must not be registered or kept.
 */
type ModuleProgram = { link: NodeProgramLink, ended: boolean };

const modulePrograms = new WeakMap<MCPClientInstance, ModuleProgram>();

/** A program address on a build that cannot start programs itself: what its server does, and the modules that name it. */
type HostProgram = { state: NodeProgramState, owners: StdioOwner[] };

/** A live module program on a Node server not heard from for this long is asked about before it is used. */
const NODE_PROGRAM_QUIET_MS = 15_000;

/**
 * A client that no running activity lists is kept this long after it was last created, listed, scanned or
 * called, so that a switch away from a module set and back does not rebuild it (a rebuilt `internal:fs`
 * asks for its directory again).
 */
const MCP_IDLE_GUARD_MS = 5 * 60 * 1000;

/** Callable from every module set; listed only by the sets whose modules name it. */
const callOnlyMCPUrls = [
    'internal:risuai',
]

function stampMCP(url:string) {
    const entry = registry.get(url);
    if(entry) {
        entry.lastUsed = Date.now();
    }
}

function registerMCP(url:string, client:MCPClientInstance) {
    MCPs[url] = client;
    registry.set(url, { lastUsed: Date.now(), inFlight: 0 });
}

/**
 * Shuts down the clients that neither the selection nor the running activity lists, that have no call in
 * flight and that were not used within the guard period. Never throws: a client whose `destroy()` throws is
 * removed anyway.
 */
function sweepMCPs(selectionUrls:string[], activityUrls:string[]) {
    try {
        const keep = new Set([...selectionUrls, ...activityUrls]);
        const now = Date.now();
        for(const url of Object.keys(MCPs)) {
            const entry = registry.get(url);
            if(keep.has(url) || (entry && (entry.inFlight > 0 || now - entry.lastUsed < MCP_IDLE_GUARD_MS))) {
                continue;
            }
            const client = MCPs[url];
            delete MCPs[url];
            registry.delete(url);
            try {
                client.destroy();
            } catch (error) {
                console.error(`MCP: Failed to shut down the client of ${url}:`, error);
            }
        }
    } catch (error) {
        console.error('MCP: Failed to sweep idle clients:', error);
    }
}

/** The text of a refusal to start that names its reason, or null for every other failure. */
function moduleRefusalText(code:string, moduleName:string, command:string):string | null {
    switch(code) {
        case 'not-installed': return language.utility.servers.notInstalled(moduleName, command);
        case 'too-many': return language.utility.servers.hostBusy(moduleName);
        default: return null;
    }
}

/** A module's program that is neither built in nor on the user's list. */
class UnlistedProgramError extends Error {
    constructor(readonly command:string, readonly moduleName:string) {
        super(language.utility.servers.notAllowed(moduleName));
    }
}

/** The programs this page has already told the user it skips. */
const noticedUnlisted = new Set<string>();

/** Says which module's program is skipped, once per page and program, without blocking anything. */
function noticeUnlisted(refused:UnlistedProgramError) {
    if(noticedUnlisted.has(refused.command)) {
        return;
    }
    noticedUnlisted.add(refused.command);
    alertToast(refused.message);
}

/**
 * Starts a module's program on the Node server and returns its handshaken client. The start is bound and ends when the
 * program does. Stopping the client only leaves the program, which other pages may use. A program that ends by itself
 * takes its client out of the registry; the client is not destroyed, so an open call still gets its error answer.
 */
async function startModuleProgram(mcp:string, spec:StdioSpec, owners:StdioOwner[]):Promise<MCPClient> {
    const link = createNodeProgramLink({ owners: owners.map((owner) => `mod:${owner.moduleId}`), endForAll: () => false });
    const program:ModuleProgram = { link, ended: false };
    const start = new AbortController();
    // A program that has not answered its start by then is left.
    const startMs = programStartMs(mcp, await readMcpLimits());
    const bound = setTimeout(() => start.abort(), startMs);
    let client:MCPClient | undefined;
    try {
        client = await spawnStdioClient(mcp, spec.command, spec.args, spec.env, {
            client: {},
            signal: start.signal,
            loadShell: link.loadShell,
            beforeCreate: () => true,
            onClose: () => {
                program.ended = true;
                start.abort();
                if(client !== undefined && MCPs[mcp] === client) {
                    delete MCPs[mcp];
                    registry.delete(mcp);
                }
            },
        }, startMs);
        modulePrograms.set(client, program);
        noteProgramStarted(mcp);
        return client;
    } catch (error) {
        if(error instanceof NodeProgramRefusal && error.code === 'not-allowed') {
            throw new UnlistedProgramError(spec.command, owners[0].moduleName);
        }
        const refusal = error instanceof NodeProgramRefusal ? moduleRefusalText(error.code, owners[0].moduleName, spec.command) : null;
        if(refusal !== null) {
            throw new Error(refusal);
        }
        // A program that ended or hung before its handshake reads as one that never answered.
        if(start.signal.aborted) {
            throw new Error('MCP did not respond');
        }
        if(error instanceof Error && error.message === 'MCP did not respond') {
            throw error;
        }
        throw new Error(`Failed to parse MCP JSON: ${error}`);
    } finally {
        clearTimeout(bound);
    }
}

async function createMCPClient(mcp:string, host?:HostProgram):Promise<MCPClientInstance | undefined> {
    // A workspace server's client belongs to one run (`runServerClients`); this registry never builds, stores or
    // sweeps one, whatever the module or the caller names.
    if(isWorkspaceServerUrl(mcp)) {
        return undefined;
    }
    let mcpUrl = mcp;

    if(mcp.startsWith('internal:')) {
        let client:MCPClientInstance;
        switch(mcp) {
            case 'internal:fs':{
                const { FileSystemClient } = await import('./filesystemclient');
                client = new FileSystemClient();
                break;
            }
            case 'internal:risuai':{
                const { RisuAccessClient } = await import('./risuaccess');
                client = new RisuAccessClient();
                break;
            }
            case 'internal:aiaccess':{
                const { AIAccessClient } = await import('./aiaccess');
                client = new AIAccessClient();
                break;
            }
            case 'internal:googlesearch': {
                const { GoogleSearchClient } = await import('./googlesearchclient');
                client = new GoogleSearchClient();
                break;
            }
            case 'internal:graphmem':{
                const { GraphMemClient } = await import('./graphmem');
                client = new GraphMemClient();
                break;
            }
            case 'internal:dice':{
                const { DiceClient } = await import('./dice');
                client = new DiceClient();
                break;
            }
            case 'internal:workspace':{
                const { WorkspaceClient } = await import('./workspaceclient');
                client = new WorkspaceClient();
                break;
            }
            case 'internal:folder':{
                const { FolderClient } = await import('./folderclient');
                client = new FolderClient();
                break;
            }
            case 'internal:iris':{
                const { IrisClient } = await import('./irisclient');
                client = new IrisClient();
                break;
            }
            case 'internal:appdata':{
                const { AppDataClient } = await import('./appdata/appDataClient');
                client = new AppDataClient();
                break;
            }
            case 'internal:pure':{
                const { PureClient } = await import('./pureclient');
                client = new PureClient();
                break;
            }
            case 'internal:checklist':{
                const { ChecklistClient } = await import('./checklistclient');
                client = new ChecklistClient();
                break;
            }
            case 'internal:remind':{
                const { RemindClient } = await import('./remindclient');
                client = new RemindClient();
                break;
            }
            case 'internal:delegate':{
                const { DelegateClient } = await import('./delegateclient');
                client = new DelegateClient();
                break;
            }
            default:
                throw new Error(`Unknown internal MCP: ${mcp}`);
        }

        await client.checkHandshake();
        return client;
    }

    if(mcp.startsWith('plugin:')){
        const customMCP = registeredCustomPluginMCPs.get(mcp);
        if(customMCP){
            await customMCP.checkHandshake();
            return customMCP;
        }
    }
    if(mcp.startsWith('stdio:')){
        // These refusals and failures keep their own texts, so they stay outside the wrapper below.
        if(host !== undefined && host.state !== 'absent') {
            const program = parseMcpUrl(mcp);
            if(program.kind === 'stdio-spawn') {
                if(host.state === 'off') {
                    throw new Error(language.errors.mcpHostProgramsOff(host.owners[0].moduleName));
                }
                return await startModuleProgram(mcp, program.spec, host.owners);
            }
        }
        try {
            const parsed = parseMcpUrl(mcp);
            if(parsed.kind === 'stdio-url') {
                mcpUrl = parsed.url;
            }
            else if(parsed.kind === 'stdio-spawn') {
                const { command, args, env } = parsed.spec;

                const refusal = stdioSpawnRefusal();
                if(refusal !== null){
                    throw new Error(refusal);
                }

                const client = await spawnStdioClient(mcp, command, args, env, undefined, programStartMs(mcp, await readMcpLimits()));
                noteProgramStarted(mcp);
                return client;
            }
            else {
                throw new Error(parsed.kind === 'stdio-invalid' ? parsed.reason : 'MCP JSON does not contain a valid URL');
            }
        }
        catch (error) {
            throw new Error(`Failed to parse MCP JSON: ${error}`);
        }
    }

    const registerRefresh:typeof MCPClient.prototype.registerRefreshToken = (arg) => {
        DBState.db.authRefreshes.push({
            url: mcp,
            ...arg
        })
    }

    const getRefresh:typeof MCPClient.prototype.getRefreshToken = async () => {
        return DBState.db.authRefreshes.find(refresh => refresh.url === mcp);
    }

    try {

        if(
            !mcpUrl.startsWith('https://') &&
            !mcpUrl.startsWith('http://')
        ){
            throw new Error('Invalid MCP URL');
        }

        const mcpClient = new MCPClient(mcpUrl, { send: moduleSend(mcp, mcpUrl) });
        mcpClient.registerRefreshToken = registerRefresh;
        mcpClient.getRefreshToken = getRefresh;
        await mcpClient.checkHandshake()
        return mcpClient;
    } catch (error) {
        console.error(`MCP: Failed to initialize MCP at ${mcp}:`, error);
        return undefined;
    }
}

/**
 * The live client of `url`, created when there is none. Concurrent callers share one creation, and a
 * creation is forgotten once it settles, so a failed one can be retried. A network failure yields no
 * client; an unknown `internal:` URL or a `stdio:` URL that neither this build nor its server can run rejects.
 * A URL that names a program to start yields no client, live or new, unless `stdioAdmitted`, which only the
 * consent gate sets. `host` is given for such a URL where this build cannot start programs itself.
 */
async function ensureMCP(url:string, stdioAdmitted:boolean, host?:HostProgram):Promise<MCPClientInstance | undefined> {
    if((stdioSpawnRefusal() === null || host?.state === 'on') && !stdioAdmitted && parseMcpUrl(url).kind === 'stdio-spawn') {
        return undefined;
    }
    // No module owns the address, so there is nothing to refuse by name.
    if(host?.state === 'off' && host.owners.length === 0) {
        return undefined;
    }
    const known = MCPs[url];
    const program = known ? modulePrograms.get(known) : undefined;
    if(program && program.link.quietFor() >= NODE_PROGRAM_QUIET_MS) {
        // A program that is gone takes its client out of the registry before this returns.
        await program.link.check();
    }
    // Read after the wait: another caller may have dropped the client or started its successor meanwhile.
    const live = MCPs[url];
    if(live) {
        stampMCP(url);
        return live;
    }
    let creation = creations.get(url);
    if(!creation) {
        creation = (async () => {
            try {
                const client = await createMCPClient(url, host);
                if(client && modulePrograms.get(client)?.ended !== true) {
                    registerMCP(url, client);
                }
                return client;
            } finally {
                creations.delete(url);
            }
        })();
        creations.set(url, creation);
    }
    return await creation;
}

/**
 * The URLs one activity works on: its module set (the subject's, or the selection's without a subject), then
 * `extraUrls`, without repeats. `selectionUrls` is what the selection lists, which no sweep takes.
 */
function activityUrlsOf(extraUrls:string[], subject?:RunSubject, extraOwners?:Map<string, StdioOwner[]>) {
    const entries = getModuleMcpEntries(subject);
    const own = entries.map(entry => entry.url);
    const urls = Array.from(new Set(own));
    const owners = new Map<string, StdioOwner[]>();
    for(const entry of entries) {
        const list = owners.get(entry.url) ?? [];
        list.push({ moduleId: entry.moduleId, moduleName: entry.moduleName });
        owners.set(entry.url, list);
    }
    for(const url of extraUrls) {
        if(!urls.includes(url)) {
            urls.push(url);
        }
    }
    for(const [url, list] of extraOwners ?? []) {
        owners.set(url, [...(owners.get(url) ?? []), ...list]);
    }
    const selectionUrls = subject ? getModuleMcps() : own;
    return { urls, selectionUrls, owners };
}

/**
 * Starts an activity: stamps the clients it lists, sweeps, then ensures `ensureUrls` (its whole list unless
 * given). Returns the client each ensure returned, in list order, skipping a URL that yielded none. A URL that
 * names a program to start is ensured only after the consent gate admitted it for one of its `owners`. A program
 * that is neither built in nor on the user's list is skipped and named once; for a URL in `required` it is an error
 * instead. The desktop finds that out before any question, a server when it is asked to start. Where this build cannot
 * start programs, its server is asked whether it runs them, only when such a URL is ensured.
 */
async function beginMCPActivity(urls:string[], selectionUrls:string[], owners:Map<string, StdioOwner[]>, ensureUrls:string[] = urls, required:ReadonlySet<string> = new Set()) {
    for(const url of urls) {
        stampMCP(url);
    }
    sweepMCPs(selectionUrls, urls);
    const ensured:[string, MCPClientInstance][] = [];
    let serverState:NodeProgramState | null = null;
    for(const url of ensureUrls) {
        let admitted = false;
        let host:HostProgram | undefined;
        const parsed = parseMcpUrl(url);
        try {
            if(parsed.kind === 'stdio-spawn') {
                if(stdioSpawnRefusal() === null) {
                    const urlOwners = owners.get(url) ?? [];
                    // Read on every activity, so a program taken off the list is not used by a later one.
                    if(await programListed(parsed.spec.command)) {
                        admitted = await admitStdio(parsed.spec, urlOwners, url);
                    }
                    else if(urlOwners.length > 0) {
                        throw new UnlistedProgramError(parsed.spec.command, urlOwners[0].moduleName);
                    }
                }
                else {
                    serverState ??= await nodeProgramState();
                    host = { state: serverState, owners: owners.get(url) ?? [] };
                    if(host.state === 'on') {
                        admitted = await admitStdio(parsed.spec, host.owners, url);
                    }
                }
            }
            const client = await ensureMCP(url, admitted, host);
            if(client) {
                ensured.push([url, client]);
            }
        } catch (error) {
            if(!(error instanceof UnlistedProgramError) || required.has(url)) {
                throw error;
            }
            noticeUnlisted(error);
        }
    }
    return ensured;
}

export async function initializeMCPs(additionalMCPs?:string[], subject?:RunSubject) {
    const { urls, selectionUrls, owners } = activityUrlsOf(additionalMCPs ?? [], subject);
    await beginMCPActivity(urls, selectionUrls, owners);
}

export async function getMCPTools(additionalMCPs?:string[], subject?:RunSubject) {
    const { urls, selectionUrls, owners } = activityUrlsOf(additionalMCPs ?? [], subject);
    const ensured = await beginMCPActivity(urls, selectionUrls, owners);
    const tools:MCPToolWithURL[] = [];
    for(const [url, client] of ensured) {
        stampMCP(url);
        const list = () => client.getToolList();
        // A reload answers a plugin's waiting list with nothing, and the request would go on without any plugin step.
        const listed = client instanceof CustomPluginMCPClient ? awaitPluginHook(undefined, list) : list();
        const t = (await listed).map(tool => {
            return {
                ...tool,
                mcpURL: url
            }
        })

        tools.push(...t);
    }
    return tools;
}

export async function getMCPMeta(additionalMCPs?:string[], subject?:RunSubject, extraOwners?:Map<string, StdioOwner[]>) {
    const { urls, selectionUrls, owners } = activityUrlsOf(additionalMCPs ?? [], subject, extraOwners);
    // `extraOwners` names the addresses being imported, which must not be skipped.
    const ensured = await beginMCPActivity(urls, selectionUrls, owners, urls, new Set(extraOwners?.keys()));
    const meta:Record<string, typeof MCPClient.prototype.serverInfo> = {};
    for(const [url, client] of ensured) {
        stampMCP(url);
        meta[url] = client.serverInfo
    }
    return meta;
}

/** A client's `callTool`, which takes the subject and the turn's tool-loop state as an optional third argument that most clients ignore. */
type SubjectAwareClient = {
    callTool(toolName:string, args:any, ctx?:{ subject?: RunSubject, toolLoop?: ToolLoopState, showsImages?: boolean }):Promise<RPCToolCallContent[]>;
};

/** Thrown inside the race's work when the arguments no longer match the snapshot an automatic approval was given for; `callMCPTool` turns it into a refusal. Never exported. */
class SlotArgsChanged extends Error {}

async function callOnClient(url:string, client:MCPClientInstance, methodName:string, args:any, callCtx:{ subject?: RunSubject, toolLoop?: ToolLoopState, showsImages?: boolean }, approvedSnapshot?:string) {
    const entry = registry.get(url);
    // The count is taken inside the race's work and released by the very promise the race handles: a call that is
    // never started takes no count, a rejecting call leaves no unhandled rejection, and an abandoned call keeps
    // its count until the real call settles, so a sweep never closes a client it still uses.
    const release = () => {
        if(entry) {
            entry.inFlight--;
            entry.lastUsed = Date.now();
        }
    };
    const raced = await raceAbort(callCtx.toolLoop?.signal, () => {
        // The first statement of the work: nothing is awaited between this compare and the handler reading the arguments,
        // and it comes before the count is taken so a refused call leaves none behind.
        if(approvedSnapshot !== undefined && snapshotArgs(args) !== approvedSnapshot) {
            throw new SlotArgsChanged();
        }
        if(entry) {
            entry.inFlight++;
            entry.lastUsed = Date.now();
        }
        const target:SubjectAwareClient = client;
        const call = () => target.callTool(methodName, args, callCtx);
        // A plugin's tool is a plugin hook: a reload during its wait ends the send, so no later request of it goes out.
        const guarded = client instanceof CustomPluginMCPClient ? () => awaitPluginHook(callCtx.toolLoop?.signal, call) : call;
        return (async () => guarded())().finally(release);
    }, { label: 'An MCP tool call' });
    // A stopped call returns nothing; the caller reports it as stopped.
    return raced.settled ? raced.value : [];
}

/**
 * A model-driven tool call. The call is decided by `authorizeToolCall` before any client is looked up or
 * started, so a refused or denied call ensures nothing, and an approval that arrives after a sweep still
 * ensures a live client. The routing URL is required: a call that names none is refused.
 */
export async function callMCPTool(methodName:string, args:any, ctx?:MCPCallContext):Promise<RPCToolCallContent[]> {
    const subject = ctx?.subject;
    const mcpURL = ctx?.mcpURL;
    const toolLoop = ctx?.toolLoop;
    // The run's token budget is asked before anything else: a call it stops reaches neither the approval nor a client.
    if(await budgetGate(toolLoop) === 'stop') {
        reportToolStep(toolLoop, methodName, args, 'stopped', undefined, undefined, mcpURL);
        return [{ type: 'text', text: stoppedBeforeText(methodName) }];
    }
    // A refusal, denial or stop before dispatch is reported by the authorization; an authorized call is reported
    // here, once, after it ends.
    let via:ToolStepVia | undefined;
    let approval:SlotApproval | undefined;
    const refusal = await authorizeToolCall(methodName, args, { subject, mcpURL, toolLoop, onVia: (covered) => { via = covered; }, onSlotApproval: (approved) => { approval = approved; } });
    if(refusal) {
        return refusal;
    }
    // A call let through as auto-approved with no snapshot to hold it to cannot be checked, so it does not run.
    if(via === 'auto' && approval === undefined) {
        return await refuseSlotCall(methodName, args, approval, toolLoop, mcpURL);
    }
    // Asked after the budget and approval waits and before the dispatch, with nothing awaited in between: a run that can no
    // longer keep its work dispatches nothing.
    if(dispatchGateOf(toolLoop) === 'stop') {
        reportToolStep(toolLoop, methodName, args, 'stopped', undefined, undefined, mcpURL);
        return [{ type: 'text', text: stoppedBeforeText(methodName) }];
    }
    let result:RPCToolCallContent[];
    try {
        result = await dispatchToClient(mcpURL, methodName, args, subject, toolLoop, approval?.snapshot, ctx?.showsImages === true);
    } catch(error) {
        if(error instanceof SlotArgsChanged) {
            return await refuseSlotCall(methodName, args, approval, toolLoop, mcpURL);
        }
        reportToolStep(toolLoop, methodName, args, 'error', undefined, undefined, mcpURL);
        throw error;
    }
    // `reportToolStep` keeps the via of a `ran` step only: an `error` or `stopped` dispatch carries none.
    // The outcome is judged on the unmodified result; after-tool context is added afterwards and never changes it.
    const outcome = dispatchOutcome(methodName, result, toolLoop);
    // A client's tag carries the reason of a refusal and the undo of a write; each is passed only with the outcome that owns it.
    const tag = stepResultTag(result);
    // An unattended run takes the policy once for a refusal the backend made at execution time; its text and outcome stay.
    const unattended = unattendedOf(toolLoop);
    if(unattended !== undefined) {
        noteExecutionRefusal(unattended, methodName, mcpURL, args, outcome, tag);
        if(unattended.onDone !== undefined) {
            try {
                await unattended.onDone(methodName, mcpURL, args, outcome);
            } catch(error) {
                console.error(error);
            }
        }
    }
    reportToolStep(toolLoop, methodName, args, outcome, outcome === 'refused' ? tag?.reason : undefined, via, mcpURL, outcome === 'ran' && tag !== undefined ? { undo: tag.undo, folder: tag.folder } : undefined);
    return carryResultImages(result, withAfterToolContext(result, methodName, args, mcpURL, toolLoop, outcome));
}

/**
 * Refuses an auto-approved call that must not run: one whose arguments changed before it ran, or one with no approval
 * snapshot to hold it to (fail-closed). It never throws and does not depend on the audit write: the refusal is recorded
 * (awaited, as `refused`/`settings`) from the approved snapshot only, never from the live arguments. The step
 * shows the approved arguments when an approval snapshot exists, else the call's own arguments.
 */
async function refuseSlotCall(methodName:string, args:unknown, approval:SlotApproval | undefined, toolLoop:ToolLoopState | undefined, mcpURL:string | undefined):Promise<RPCToolCallContent[]> {
    let approvedArgs:unknown = undefined;
    if(approval) {
        try {
            approvedArgs = JSON.parse(approval.snapshot);
        } catch {
            approvedArgs = undefined;
        }
    }
    try {
        const { appendAuditAwaited } = await import('./toolAudit');
        await appendAuditAwaited({ dec: 'refused', src: 'settings', why: null, cap: approval?.cap ?? null, tool: methodName, url: mcpURL, args: approvedArgs, toolLoop }, toolLoop?.signal);
    } catch(error) {
        console.error(error);
    }
    reportToolStep(toolLoop, methodName, approval ? approvedArgs : args, 'refused', undefined, undefined, mcpURL);
    return [{ type: 'text', text: `Tool ${methodName} was not run: its arguments changed after they were approved.` }];
}

function stoppedBeforeText(methodName:string):string {
    return `Stopped before ${methodName} ran.`;
}

/** Whether a result is the failure a client or the dispatch produces: an `Error...` or `Unknown tool:` text, the not-found text, or a workspace `{"error": ...}` answer. */
function isErrorResult(methodName:string, result:RPCToolCallContent[]):boolean {
    // A client may answer with nothing at all; that is not a failure this check can name.
    const first = result?.[0];
    if(!first || first.type !== 'text') {
        return false;
    }
    const text = first.text;
    if(/^Error\b/.test(text) || text.startsWith('Unknown tool:') || text === `Tool ${methodName} not found on any MCP`) {
        return true;
    }
    if(text.startsWith('{')) {
        try {
            const parsed:unknown = JSON.parse(text);
            return !!parsed && typeof parsed === 'object' && typeof (parsed as Record<string, unknown>).error === 'string';
        } catch {
            return false;
        }
    }
    return false;
}

function dispatchOutcome(methodName:string, result:RPCToolCallContent[], toolLoop:ToolLoopState | undefined):ToolStepOutcome {
    const marked = resultOutcome.get(result);
    if(marked !== undefined) {
        return marked;
    }
    const first = result?.[0];
    if(toolLoop?.signal?.aborted === true || (first?.type === 'text' && first.text === stoppedBeforeText(methodName))) {
        return 'stopped';
    }
    // A client's own word on how the call ended, ahead of reading the text; a stop already won above and drops its undo.
    const tag = stepResultTag(result);
    if(tag !== undefined) {
        return tag.outcome;
    }
    return isErrorResult(methodName, result) ? 'error' : 'ran';
}

/**
 * A call the user made on purpose from the Playground: it asks no approval and is never classified, because
 * the user typed the arguments and pressed the button. The arguments object is marked as the user's own call,
 * which is the only authority besides an approval record that lets a mutating `internal:risuai` tool write.
 */
export async function callMCPToolByUser(mcpURL:string, methodName:string, args:any):Promise<RPCToolCallContent[]> {
    markUserCall(args);
    return await dispatchToClient(mcpURL, methodName, args, undefined, undefined);
}

/**
 * A call to a tool a workspace server offered in this run. An HTTP server's client belongs to the run: this never
 * creates one, so a call with no run (the Playground), an unknown or stale URL and a closed client find nothing. A stdio
 * server's program belongs to the run's workspace (`workspaceStdio`), never to this registry. In a run nobody watches both
 * kinds belong to the run's own picked servers.
 */
async function callWorkspaceServer(mcpURL:string, methodName:string, args:any, toolLoop:ToolLoopState | undefined):Promise<RPCToolCallContent[]> {
    const notFound:RPCToolCallContent[] = [{ type: 'text', text: `Tool ${methodName} not found on any MCP` }];
    const parsed = parseWorkspaceServerUrl(mcpURL);
    if(parsed === null || toolLoop === undefined) {
        return notFound;
    }
    // Ahead of the stdio branch: a run nobody watches must never reach a workspace's program, which may ask.
    const unattended = unattendedOf(toolLoop);
    if(unattended !== undefined) {
        return await callPickedServer(unattended, mcpURL, methodName, args, toolLoop, notFound);
    }
    if(parsed.kind === 'stdio') {
        return await callWorkspaceStdioServer(mcpURL, methodName, args, toolLoop, notFound);
    }
    if(parsed.kind !== 'http') {
        return notFound;
    }
    const held = getRunServerClient(toolLoop, mcpURL);
    if(held === null) {
        return notFound;
    }
    if(toolLoop.signal?.aborted === true) {
        return [{ type: 'text', text: stoppedBeforeText(methodName) }];
    }
    const stopped = ():boolean => toolLoop.signal?.aborted === true;
    const link = linkedAbort(toolLoop.signal, held.transport.closedSignal);
    try {
        const raced = await raceAbort(link.signal, async () => await held.client.callTool(methodName, args), { label: 'A workspace server tool call' });
        if(!raced.settled) {
            return [{ type: 'text', text: stopped()
                ? stoppedBeforeText(methodName)
                : `Error calling ${methodName}: the server connection was closed.` }];
        }
        return capResult(raced.value ?? [], await mcpResultBytes());
    } catch {
        if(stopped()) {
            return [{ type: 'text', text: stoppedBeforeText(methodName) }];
        }
        return [{ type: 'text', text: `Error calling ${methodName}: the server did not answer.` }];
    } finally {
        link.dispose();
    }
}

/**
 * A call of a server picked for a run nobody watches: the run holds the client, so no other client is looked up or made.
 * Nothing awaits before the port's call, which sends. A call the port did not send leaves a `revoked` entry.
 */
async function callPickedServer(run:UnattendedRun, mcpURL:string, methodName:string, args:unknown, toolLoop:ToolLoopState, notFound:RPCToolCallContent[]):Promise<RPCToolCallContent[]> {
    if(run.services === undefined) {
        return notFound;
    }
    if(toolLoop.signal?.aborted === true) {
        return [{ type: 'text', text: stoppedBeforeText(methodName) }];
    }
    const answer = await run.services.call(mcpURL, methodName, args);
    if(answer.notSent === true) {
        try {
            const { appendAuditAwaited } = await import('./toolAudit');
            await appendAuditAwaited({ dec: 'revoked', src: 'settings', cap: exceptionCap(mcpURL, methodName, args), tool: methodName, url: mcpURL, args, toolLoop, target: null });
        } catch(error) {
            console.error(error);
        }
    }
    let content:RPCToolCallContent[];
    try {
        content = capResult(answer.content, await mcpResultBytes());
    } catch {
        return [{ type: 'text', text: `Error calling ${methodName}: the server did not answer.` }];
    }
    return answer.outcome === undefined ? content : tagged(content, answer.outcome);
}

/**
 * The outcome a result must be reported with when its text alone would not say it: a declined or sealed start is no
 * run, so it never resets the error counter, and a refused one is not an error. Read first by `dispatchOutcome`.
 */
const resultOutcome = new WeakMap<RPCToolCallContent[], ToolStepOutcome>();

function tagged(result:RPCToolCallContent[], outcome:ToolStepOutcome):RPCToolCallContent[] {
    resultOutcome.set(result, outcome);
    return result;
}

async function callWorkspaceStdioServer(mcpURL:string, methodName:string, args:any, toolLoop:ToolLoopState, notFound:RPCToolCallContent[]):Promise<RPCToolCallContent[]> {
    const { callWorkspaceStdio } = await import('./workspaceStdio');
    const used = await callWorkspaceStdio(mcpURL, methodName, args, toolLoop);
    if(used.ok === true) {
        return capResult(used.value ?? [], await mcpResultBytes());
    }
    switch(used.why) {
        case 'declined':
        case 'declinedEarlier':
            return tagged([{ type: 'text', text: `${methodName} was not run: the user declined to start this server's program. Do not retry it.` }], 'denied');
        case 'sealed':
            return tagged([{ type: 'text', text: `${methodName} was not run: this server's program can't be started because the saved approvals can't be read on this page. Do not retry it.` }], 'refused');
        case 'stopped':
            return [{ type: 'text', text: stoppedBeforeText(methodName) }];
        case 'ended':
            return [{ type: 'text', text: `Error calling ${methodName}: the server program stopped.` }];
        case 'threw':
            return [{ type: 'text', text: `Error calling ${methodName}: the server did not answer.` }];
        case 'failed':
            return [{ type: 'text', text: `Error calling ${methodName}: the server program did not start.` }];
        default:
            return notFound;
    }
}

/**
 * A call to an approved workspace script. The script exists only in a run that has a workspace, so a call with no run (the
 * Playground) finds nothing. The run itself, with its approvals read and its checks, lives in `scriptTool`; the model only
 * ever sees the texts below, and script text never decides the step's outcome.
 */
async function callScriptServer(methodName:string, args:any, toolLoop:ToolLoopState | undefined):Promise<RPCToolCallContent[]> {
    if(toolLoop === undefined || toolLoop.workspace === undefined) {
        return [{ type: 'text', text: `Tool ${methodName} not found on any MCP` }];
    }
    const { runScriptCall } = await import('./scriptTool');
    const outcome = await runScriptCall(methodName, args, toolLoop);
    switch(outcome.kind) {
        case 'ran':
            return tagged(capResult([{ type: 'text', text: outcome.text }]), 'ran');
        case 'refused':
            return tagged([{ type: 'text', text: `${methodName} was not run: this script is not approved on this device. Do not retry it.` }], 'refused');
        case 'bad-args':
            return tagged([{ type: 'text', text: `Error calling ${methodName}: the arguments do not match the script's parameters (${outcome.detail}).` }], 'error');
        case 'stopped':
            return tagged([{ type: 'text', text: stoppedBeforeText(methodName) }], 'stopped');
        case 'failed':
            return tagged([{ type: 'text', text: `Error calling ${methodName}: ${scriptFailureText(outcome.reason, outcome.detail)}` }], 'error');
    }
}

function scriptFailureText(reason:'time-cap' | 'memory-cap' | 'lua-error' | 'bad-result' | 'unavailable', detail:string | undefined):string {
    switch(reason) {
        case 'time-cap':
            return `the script ran longer than ${detail ?? 'the allowed'} seconds and was stopped.`;
        case 'memory-cap':
            return 'the script ran out of memory.';
        case 'lua-error':
            return `the script failed: ${detail ?? 'unknown error'}`;
        case 'bad-result':
            return `the script returned ${detail ?? 'a value'} instead of text or a number.`;
        case 'unavailable':
            return 'the script could not start.';
    }
}

async function dispatchToClient(mcpURL:string | undefined, methodName:string, args:any, subject:RunSubject | undefined, toolLoop:ToolLoopState | undefined, approvedSnapshot?:string, showsImages?:boolean):Promise<RPCToolCallContent[]> {
    if(mcpURL === SCRIPT_URL) {
        return await callScriptServer(methodName, args, toolLoop);
    }
    if(mcpURL !== undefined && isWorkspaceServerUrl(mcpURL)) {
        return await callWorkspaceServer(mcpURL, methodName, args, toolLoop);
    }
    if(mcpURL) {
        const { urls, selectionUrls, owners } = activityUrlsOf([mcpURL, ...callOnlyMCPUrls], subject);
        const ensured = await beginMCPActivity(urls, selectionUrls, owners, [mcpURL], new Set([mcpURL]));
        const routed = ensured.find(([url]) => url === mcpURL);
        if(toolLoop?.signal?.aborted === true) {
            return [{ type: 'text', text: stoppedBeforeText(methodName) }]
        }
        if(routed) {
            return await callOnClient(mcpURL, routed[1], methodName, args, { subject, toolLoop, ...(showsImages ? { showsImages } : {}) }, approvedSnapshot);
        }
    }
    return  [{
        type: 'text',
        text: `Tool ${methodName} not found on any MCP`
    }]
}

//Currently just a wrapper for getMCPTools, but can be extended later for more than MCPs
export async function getTools(subject?:RunSubject){
    return await getMCPTools(undefined, subject);
}

//The model's entry to a tool call: counts the call for display, then is exactly callMCPTool. Nothing is awaited before callMCPTool, and the counting never changes its result.
export async function callTool(methodName:string, args:any, ctx?:MCPCallContext) {
    const endCall = toolCallStartOf(ctx?.toolLoop);
    try {
        return await callMCPTool(methodName, args, ctx);
    }
    finally {
        endCall();
    }
}

/**
 * Plain `http://` is for this device only: `localhost`, an IPv4 address in `127.0.0.0/8` and `[::1]`, on any port.
 * `https:` passes. The scheme and host are read from the parsed URL, never from the text, so a userinfo URL such as
 * `http://localhost@evil.invalid/` is judged by its real host `evil.invalid`.
 */
function admitHttpUrl(url: string): boolean {
    let parsed: URL
    try {
        parsed = new URL(url)
    } catch {
        return false
    }
    if(parsed.protocol === 'https:'){
        return true
    }
    if(parsed.protocol !== 'http:'){
        return false
    }
    const host = parsed.hostname
    return host === 'localhost' || host === '[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
}

/**
 * The check at the explicit Import MCP prompt. `internal:` and `plugin:` pass. A `stdio:` value that names a program,
 * or whose body is invalid, passes here and meets its own refusal or consent later; one that carries an inner `url`
 * must pass the same rule as a top-level URL, because the client connects to that inner URL. It gates this prompt only:
 * a module that arrives in a file, a plugin write or a restore keeps the run-time rule.
 */
export function admitMcpImportUrl(text: string): boolean {
    if(text.startsWith('internal:') || text.startsWith('plugin:')){
        return true
    }
    if(text.startsWith('stdio:')){
        const parsed = parseMcpUrl(text)
        if(parsed.kind === 'stdio-url'){
            return typeof parsed.url === 'string' && admitHttpUrl(parsed.url)
        }
        return true
    }
    return admitHttpUrl(text)
}

/** The http address of an Import MCP entry that works once the user confirmed it, or null when there is none. */
function importAddressToConfirm(text: string): string | null {
    const parsed = text.startsWith('stdio:') ? parseMcpUrl(text) : null
    const address = parsed === null ? text : parsed.kind === 'stdio-url' ? parsed.url : null
    return typeof address === 'string' && moduleAddressNeedsConsent(address) ? address : null
}

export async function importMCPModule(){
    const x = await alertInput(language.alerts.mcpEnterModuleUrl, [
        ['internal:aiaccess', 'LLM Call Client (internal:aiaccess)'],
        ['internal:risuai', 'Risu Access Client (internal:risuai)'],
        ['internal:fs', 'File System Client (internal:fs)'],
        ['internal:googlesearch', 'Google Search Client (internal:googlesearch)'],
        ['internal:dice', 'Dice Tool Client (internal:dice)'],
        ['internal:graphmem', 'Graph Memory Client (internal:graphmem)'],
        ['https://mcp.paypal.com/sse', 'PayPal MCP (https://mcp.paypal.com/sse)'],
        ['https://mcp.linear.app/sse', 'Linear MCP (https://mcp.linear.app/sse)'],
        ['https://rag-mcp-2.whatsmcp.workers.dev/sse', 'OneContext MCP (https://rag-mcp-2.whatsmcp.workers.dev/sse)'],
        ['https://browser.mcp.cloudflare.com/sse', 'Cloudflare Browser MCP (https://browser.mcp.cloudflare.com/sse)'],
        ['https://mcp.deepwiki.com/mcp', 'DeepWiki MCP (https://mcp.deepwiki.com/mcp)'],
    ], undefined, { cancel: ALERT_INPUT_CANCEL })

    if(x === ALERT_INPUT_CANCEL){
        return
    }

    const id = v4()
    let confirmedHere = false
    if(!admitMcpImportUrl(x)){
        const address = importAddressToConfirm(x)
        if(address === null){
            alertError(language.errors.invalidUrl);
            return;
        }
        // The address is the user's own entry, so their yes covers it: for this module and this origin, on this device.
        confirmedHere = (await grantServerLanConsent(moduleConsentId(id), x, address, alertConfirm, plainHttpWarning(address))).granted
        if(!confirmedHere){
            return
        }
    }
    const endImport = beginModuleImport(x, id)
    let added = false
    try {
        // A client that declined the sign-in stays quiet for automatic activity; this explicit import asks again.
        const existing = MCPs[x]
        if(existing instanceof MCPClient && existing.oauthDeclined){
            existing.clearOAuthDecline()
            await existing.checkHandshake()
        }
        const metas = (await getMCPMeta([x], undefined, new Map([[x, [{ moduleId: id, moduleName: x }]]])))
        console.log(metas)
        // A declined client may carry stale metadata, so this check precedes the missing-metadata one. The
        // cancel was the user's answer: no module and no error.
        const client = MCPs[x]
        if(client instanceof MCPClient && client.oauthDeclined){
            return
        }
        const meta = metas[x];
        if(!meta) {
            alertError(language.errors.mcpModuleNotFound);
            return;
        }
        const db = getDatabase();
        db.modules.push({
            name: meta.serverInfo.name,
            description: "MCP from " + x,
            mcp: {
                url: x
            },
            id,
            lorebook: [{
                comment: "MCP Info",
                content: `@@mcp\n\n<MCP Info>Name:${meta.serverInfo.name}\nVersion:${meta.serverInfo.version}\nInst:${meta.instructions ?? 'None'}</MCP Info>`,
                key: '',
                alwaysActive: true,
                secondkey: "",
                insertorder: 0,
                mode: "normal",
                selective: false
            }]
        })
        added = true
        alertNormal(fillLang(language.alerts.mcpModuleImported, { name: meta.serverInfo.name }));

    } catch (error) {
        alertError(error)
    } finally {
        endImport()
        if(confirmedHere && !added){
            await revokeServerLanConsent(moduleConsentId(id))
        }
    }
}

export type toolCallData = {
    call: {
        id: string,
        name: string,
        arg: any
    },
    response: RPCToolCallContent[],
}

const inst = localforage.createInstance(MCP_TOOL_CALLS_STORE);

export async function encodeToolCall(call:toolCallData){
    call.call.id = call.call.id || v4();
    await inst.setItem(call.call.id, call)
    return `<tool_call>${call.call.id}\uf100${call.call.name}</tool_call>\n\n`;
}

export async function decodeToolCall(text:string):Promise<toolCallData|undefined> {
    text = text.trim();
    if(text.startsWith('<tool_call>')){
        text = text.slice('<tool_call>'.length, 0).trim();
    }
    if(text.endsWith('</tool_call>')){
        text = text.slice(0, -'</tool_call>'.length).trim();
    }
    const [callId, callName] = text.split('\uf100');
    if(!callId) {
        return undefined;
    }
    const call = await inst.getItem<toolCallData>(callId);
    if(!call) {
        return undefined;
    }
    return call;
}
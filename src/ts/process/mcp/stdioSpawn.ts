import { invoke } from "@tauri-apps/api/core";
import { v4 } from "uuid";
import { isTauri } from "src/ts/platform";
import { isAndroidTransport } from "src/ts/storage/tauriByteTransport";
import { sleep } from "src/ts/util";
import { detach, raceAbort } from "../abortRace";
import { MCPClient, type JsonRPC } from "./mcplib";
import { isBuiltinProgram } from "./ownPrograms";

/**
 * Why this build cannot start a program for a `stdio:` MCP, or null when it can. Only the desktop app starts
 * programs; the refusal comes before any consent prompt, so nothing is asked that could not be honoured.
 */
export function stdioSpawnRefusal():string|null {
    if(!isTauri){
        return 'stdio MCPs are only supported in Local Version';
    }
    return isAndroidTransport() ? 'stdio MCPs are only supported in the desktop app' : null;
}

/**
 * The part of the shell plugin that a start uses. The desktop's plugin fits it, and so does the shell that a Node server
 * page injects (`createNodeProgramLink`).
 */
export type ShellModule = {
    Command: {
        create(command: string, args: string[], options?: { env?: Record<string, string>, processGroup?: boolean }): ShellCommand;
    };
};

export type ShellCommand = {
    stdout: { on(event: 'data', callback: (line: string) => void): unknown };
    on(event: 'close', callback: () => void): unknown;
    spawn(): Promise<{ write(data: string): Promise<void>, kill(): Promise<void> }>;
};

type ClientOptions = NonNullable<ConstructorParameters<typeof MCPClient>[1]>;

/** Thrown by the workspace branch when the start was abandoned before or while the program ran. Nothing is left running. */
export class StdioStartCancelled extends Error {}

/**
 * The workspace branch of the spawn. Without these options the spawn is the module's: same transport, no life hooks.
 * - `signal` is the life of the start: its end kills the child, whenever it comes.
 * - `beforeCreate` is asked after the shell loaded and right before `Command.create`; `false` creates nothing. A boolean
 *   answer is judged with no await in between; only a promise is awaited.
 * - `onClose` runs when the program exits by itself.
 * - `killTree` starts the program as its own process group, so a kill ends its whole tree.
 * - `quiet` keeps the messages out of the console: the received line, the ping and the sent data.
 */
export type WorkspaceSpawnOptions = {
    client: ClientOptions;
    signal: AbortSignal;
    loadShell?: () => Promise<ShellModule>;
    beforeCreate: () => boolean | Promise<boolean>;
    onClose: () => void;
    killTree?: true;
    quiet?: true;
};

/**
 * The most pings one start writes. More would fill the pipe of a program that never reads, and a write that does not fit
 * blocks the app on Windows.
 */
const START_PINGS_MAX = 30;

export type StdioLine =
    | { kind: 'response', message: JsonRPC }
    | { kind: 'request', id: string | number, method: string }
    | { kind: 'ignored' };

/**
 * Sorts one stdout event of a workspace program. Only an object with `jsonrpc` "2.0" is a message; a response needs an
 * id and a result or an error; a request needs a method and an id. Log text, non-object JSON, batches, notifications and
 * id-less or null-id errors are ignored: no such line may end a wait or break the transport.
 */
export function classifyStdioLine(line:string):StdioLine {
    const text = line.trim();
    if(text === ''){
        return { kind: 'ignored' };
    }
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        return { kind: 'ignored' };
    }
    if(typeof data !== 'object' || data === null || Array.isArray(data)){
        return { kind: 'ignored' };
    }
    const message = data as Record<string, unknown>;
    if(message.jsonrpc !== '2.0'){
        return { kind: 'ignored' };
    }
    const id = message.id;
    if(typeof id !== 'string' && typeof id !== 'number'){
        return { kind: 'ignored' };
    }
    if(typeof message.method === 'string'){
        return { kind: 'request', id, method: message.method };
    }
    if('method' in message || !('result' in message || 'error' in message)){
        return { kind: 'ignored' };
    }
    return { kind: 'response', message: message as unknown as JsonRPC };
}

function loadPluginShell():Promise<ShellModule> {
    return import('@tauri-apps/plugin-shell');
}

/**
 * Starts a program and returns its handshaken client. Without `opts` this is the module path: the same stdio framing
 * and notification settling, but no hooks, no abort listener, no kill when a step fails and an unbounded handshake; its
 * close listener only ends the ping wait. With `opts` it is a workspace
 * server's start: every step after the program started is abandoned when `opts.signal` aborts, the child is killed
 * exactly once (by the first of the abort, a failed step and the client's destroy), and a failure is thrown. A program
 * is waited for until it answers or `startMs` is over, one second at a time; only the first `START_PINGS_MAX` seconds
 * write a ping, and an answer to any of them counts, so a program that reads late still starts. With the desktop's own
 * shell, a program that is not built in is first granted natively, which refuses one that is not on the user's list.
 */
export async function spawnStdioClient(clientUrl:string, command:string, args:string[], env:Record<string, string>, opts?:WorkspaceSpawnOptions, startMs = 10_000):Promise<MCPClient> {
    const { Command } = await (opts?.loadShell ?? loadPluginShell)();
    // Before `beforeCreate`, so no await separates that answer from `Command.create`.
    if(!opts?.loadShell && !isBuiltinProgram(command)){
        await invoke('mcp_own_program_allow', { program: command });
    }
    if(opts){
        if(opts.signal.aborted){
            throw new StdioStartCancelled();
        }
        const answer = opts.beforeCreate();
        const admitted = typeof answer === 'boolean' ? answer : await answer;
        // A promised answer leaves time for the life to end.
        if(admitted === false || opts.signal.aborted){
            throw new StdioStartCancelled();
        }
    }
    const listeners = new Set<(message: JsonRPC) => void | Promise<void>>();
    const cmd = Command.create(command, args, opts?.killTree ? { env: env, processGroup: true } : {
        env: env
    })
    let gotPong = false;
    let exited = false;
    let pingIds: string[] = [];
    // Set once `spawn()` returned; a server request that arrives earlier is dropped.
    let started: Awaited<ReturnType<typeof cmd.spawn>> | null = null;
    // Both branches speak the stdio framing of the MCP specification: one message per write, ended by a newline. The
    // newline is JSON whitespace, so a program that parses the bare text still reads it.
    const writeMessage = (message: object): Promise<void> => {
        const text = JSON.stringify(message);
        return started!.write(text + '\n');
    };
    const receive = (line: string) => {
        const parsed = classifyStdioLine(line);
        if(parsed.kind === 'response'){
            if(typeof parsed.message.id === 'string' && pingIds.includes(parsed.message.id)){
                gotPong = true
                return
            }
            for(const listener of [...listeners]) {
                listener(parsed.message);
            }
        }
        else if(parsed.kind === 'request' && started){
            // Only `ping` is answered with a result; this client declares no capability, so every other request is unknown.
            const answer = parsed.method === 'ping'
                ? { jsonrpc: '2.0', id: parsed.id, result: {} }
                : { jsonrpc: '2.0', id: parsed.id, error: { code: -32601, message: 'Method not found' } };
            detach('MCP: a workspace server request could not be answered', () => writeMessage(answer));
        }
    };
    cmd.stdout.on('data', ((line) => {
        if(!opts?.quiet){
            console.log('MCP JSON:', line);
        }
        if(opts){
            receive(line);
            return;
        }
        try {
            const data = JSON.parse(line);
            if(pingIds.includes(data.id)){
                gotPong = true
                return
            }
            for(const listener of listeners) {
                listener(data);
            }
        } catch (error) {
            console.error('Failed to parse MCP JSON:', error);
        }
    }))
    if(opts){
        // Attached before `spawn()`: a write to a program that already exited succeeds without writing, so the exit is
        // the only sign of it.
        const onClose = opts.onClose;
        cmd.on('close', () => detach('MCP: a workspace server close handler failed', onClose));
    }
    else{
        cmd.on('close', () => { exited = true; });
    }
    const child = await cmd.spawn();
    started = child;

    let killed = false;
    const killOnce = () => {
        if(killed){
            return;
        }
        killed = true;
        detach('MCP: a workspace server program could not be stopped', () => child.kill());
    };
    let stopListening = () => {};
    if(opts){
        // No await sits between `spawn()` returning and the listener: an end during the start is seen here or by the listener.
        if(opts.signal.aborted){
            killOnce();
            throw new StdioStartCancelled();
        }
        const signal = opts.signal;
        signal.addEventListener('abort', killOnce, { once: true });
        stopListening = () => signal.removeEventListener('abort', killOnce);
    }

    const client = new MCPClient(clientUrl, opts?.client ?? {});
    client.customTransport = {
        send: async (data) => {
            if(!opts?.quiet){
                console.log('Sending data to MCP:', data);
            }
            await writeMessage(data)
            if(data.id === undefined){
                // A compliant server never answers a notification, yet the client waits for a message without an id. The
                // transport settles it once the write resolved; a request keeps waiting for its own reply. No
                // server message settles it: only a response with an id reaches the listeners.
                for(const listener of [...listeners]) {
                    listener({ jsonrpc: '2.0', id: data.id });
                }
            }
        },
        addListener: (callback) => {
            listeners.add(callback);
        },
        removeListener: (callback) => {
            listeners.delete(callback);
        },
    }

    client.onDestroy = () => {
        if(opts){
            killOnce();
            stopListening();
        }
        else{
            child.kill();
        }
        for(const listener of listeners) {
            client.customTransport?.removeListener(listener);
        }
    }

    // A step of the workspace branch is abandoned when the life ends; the module's steps are plain awaits.
    const step = async <T>(work:() => Promise<T>, label:string):Promise<T> => {
        if(!opts){
            return await work();
        }
        const raced = await raceAbort(opts.signal, work, { label });
        if(!raced.settled){
            throw new StdioStartCancelled();
        }
        return raced.value;
    };

    try {
        //ping-pong before handshake, ensure MCP is ready
        const pings = Math.ceil(startMs / 1000);
        for(let i=0;i<pings;i++){
            if(i < START_PINGS_MAX){
                const pingId = v4();
                pingIds.push(pingId);
                if(!opts?.quiet){
                    console.log('Sending ping to MCP:', pingId);
                }
                await step(() => writeMessage({
                    jsonrpc: "2.0",
                    id: pingId,
                    method: "ping"
                }), 'MCP: a workspace server ping was abandoned')
            }
            await step(() => sleep(1000), 'MCP: a workspace server wait was abandoned')
            if(gotPong || exited){
                break;
            }
        }

        if(!gotPong){
            throw new Error('MCP did not respond');
        }

        await step(async () => await client.checkHandshake(), 'MCP: a workspace server handshake was abandoned');
    }
    catch (error) {
        if(opts){
            killOnce();
            stopListening();
        }
        throw error;
    }
    stopListening();
    return client;
}

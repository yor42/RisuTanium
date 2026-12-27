import { language } from "src/lang";

/**
 * The byte store is loaded on first use: importing this module must not run the platform detection that the
 * store module runs at load.
 */
async function getAppStore() {
    const { getAppStore: select } = await import("src/ts/storage/store/appStore");
    return await select();
}

async function originHash(origin: string): Promise<string> {
    const { sha256Hex } = await import("src/ts/assetHash");
    return await sha256Hex(new TextEncoder().encode(origin));
}

/**
 * Per-server permission to reach a private-network address, kept only in this byte-store key: never in a server
 * record, the database, a `.rtb` or a `.bin`, so a restore or an import can never arm it. The file is
 * `{v:1, servers:{<entryId>:{<sha256(origin)>:{at}}}}`; a grant is bound to the origin it was given for, so editing
 * the server to another host drops it.
 */
export const MCP_SERVER_NETWORK_KEY = 'consent/mcp-server-network.json';

const FORMAT_VERSION = 1;

type GrantMap = { [entryId: string]: { [hash: string]: { at: number } } };

type ConsentState =
    | { mode: 'loaded', servers: GrantMap }
    | { mode: 'unwritable', servers: GrantMap };

/**
 * Set once the stored file could not be read (it threw, did not parse, is empty or is a newer format). The stored
 * bytes are then kept as they are and never written for the rest of the page; grants hold in memory only.
 */
let unwritableMemory: GrantMap | null = null;
let writeChain: Promise<void> = Promise.resolve();

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeServers(bytes: Uint8Array): GrantMap | null {
    let data: unknown;
    try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
        return null;
    }
    if (!isPlainRecord(data) || data.v !== FORMAT_VERSION || !isPlainRecord(data.servers)) {
        return null;
    }
    const servers: GrantMap = {};
    for (const [entryId, grants] of Object.entries(data.servers)) {
        if (!isPlainRecord(grants)) {
            return null;
        }
        const read: { [hash: string]: { at: number } } = {};
        for (const [hash, grant] of Object.entries(grants)) {
            if (!isPlainRecord(grant) || typeof grant.at !== 'number') {
                return null;
            }
            read[hash] = { at: grant.at };
        }
        servers[entryId] = read;
    }
    return servers;
}

function copyServers(servers: GrantMap): GrantMap {
    const copy: GrantMap = {};
    for (const [entryId, grants] of Object.entries(servers)) {
        copy[entryId] = { ...grants };
    }
    return copy;
}

async function readState(): Promise<ConsentState> {
    if (unwritableMemory !== null) {
        return { mode: 'unwritable', servers: unwritableMemory };
    }
    try {
        const store = await getAppStore();
        const { bytes } = await store.read(MCP_SERVER_NETWORK_KEY);
        if (bytes === null) {
            return { mode: 'loaded', servers: {} };
        }
        const servers = decodeServers(bytes);
        if (servers === null) {
            unwritableMemory = {};
            return { mode: 'unwritable', servers: unwritableMemory };
        }
        return { mode: 'loaded', servers };
    } catch (error) {
        console.error('Network: Failed to read the server network consent:', error);
        unwritableMemory = {};
        return { mode: 'unwritable', servers: unwritableMemory };
    }
}

function originOf(url: string): string | null {
    try {
        const parsed = new URL(url);
        return parsed.origin === 'null' ? null : parsed.origin;
    } catch {
        return null;
    }
}

/** Whether this server may reach a private-network address at the origin of `url`. Any failure means no. */
export async function hasServerLanConsent(entryId: string, url: string): Promise<boolean> {
    const origin = originOf(url);
    if (origin === null) {
        return false;
    }
    const state = await readState();
    const grants = Object.hasOwn(state.servers, entryId) ? state.servers[entryId] : undefined;
    if (grants === undefined) {
        return false;
    }
    return Object.hasOwn(grants, await originHash(origin));
}

async function mutate(change: (servers: GrantMap) => void): Promise<{ persisted: boolean }> {
    const state = await readState();
    if (state.mode !== 'loaded') {
        change(state.servers);
        return { persisted: false };
    }
    let persisted = false;
    writeChain = writeChain.then(async () => {
        try {
            // Read again inside the chain so two grants made back to back both survive.
            const fresh = await readState();
            if (fresh.mode !== 'loaded') {
                change(fresh.servers);
                return;
            }
            const servers = copyServers(fresh.servers);
            change(servers);
            const bytes = new TextEncoder().encode(JSON.stringify({ v: FORMAT_VERSION, servers }));
            const store = await getAppStore();
            await store.write(MCP_SERVER_NETWORK_KEY, bytes, 'unconditional');
            persisted = true;
        } catch (error) {
            console.error('Network: Failed to save the server network consent:', error);
        }
    });
    await writeChain;
    return { persisted };
}

/**
 * Asks the person, through `confirm`, whether the server may reach a private-network address and stores the answer
 * for the origin of `url`. A refusal, or a URL with no origin, writes nothing. The text shown names the server and the
 * host, and says that requests and saved secrets go to that host; `message` replaces it, for an address that needs the
 * unencrypted-connection warning (`plainHttpWarning`).
 */
export async function grantServerLanConsent(
    entryId: string,
    serverName: string,
    url: string,
    confirm: (message: string) => Promise<boolean>,
    message?: string,
): Promise<{ granted: boolean, persisted: boolean }> {
    const origin = originOf(url);
    if (origin === null || entryId === '__proto__') {
        return { granted: false, persisted: false };
    }
    const host = new URL(url).host;
    if (!(await confirm(message ?? language.utility.servers.lanWarning(serverName, host)))) {
        return { granted: false, persisted: false };
    }
    return { granted: true, ...(await storeServerConsent(entryId, origin)) };
}

async function storeServerConsent(entryId: string, origin: string): Promise<{ persisted: boolean }> {
    const hash = await originHash(origin);
    return await mutate((servers) => {
        const grants = Object.hasOwn(servers, entryId) ? servers[entryId] : {};
        grants[hash] = { at: Date.now() };
        servers[entryId] = grants;
    });
}

/** The warning for an http address at a host name or in 100.64/10. It names the origin, which is all the answer covers. */
export function plainHttpWarning(url: string): string {
    return language.utility.servers.plainHttpWarning(originOf(url) ?? url);
}

/** Stores a yes the user already gave to `plainHttpWarning` for the origin of `url`, for a server that has just been saved. */
export async function recordServerConsent(entryId: string, url: string): Promise<{ persisted: boolean }> {
    const origin = originOf(url);
    return origin === null || entryId === '__proto__' ? { persisted: false } : await storeServerConsent(entryId, origin);
}

/** Removes every grant of one server. Absent grants are not an error. */
export async function revokeServerLanConsent(entryId: string): Promise<{ persisted: boolean }> {
    return await mutate((servers) => {
        delete servers[entryId];
    });
}

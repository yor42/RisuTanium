/**
 * How large the in-app workspaces may get: the user's own values, kept only in one device-local byte-store key. Never in
 * the database, a `.bin` or a `.rtb`, so a restore, an import, a sync or a card cannot change them. They only stop
 * growth: nothing that loads, restores or merges workspaces reads them, so data that arrives larger stays whole.
 */

import type { WorkspaceLimits } from './workspaceModel.svelte'

export const WORKSPACE_LIMITS_KEY = 'consent/workspace-limits.json'

const FORMAT_VERSION = 1
const MIB = 1024 * 1024

export const WORKSPACE_LIMIT_KEYS = ['fileMiB', 'workspaceMiB', 'workspaceFiles', 'totalMiB'] as const
export type WorkspaceLimitKey = typeof WORKSPACE_LIMIT_KEYS[number]
export type WorkspaceLimitValues = Record<WorkspaceLimitKey, number>

/** The same starting values as the model's `WORKSPACE_LIMITS`, which a commit takes when it is given none. */
export const WORKSPACE_LIMIT_DEFAULTS: Readonly<WorkspaceLimitValues> = { fileMiB: 1, workspaceMiB: 25, workspaceFiles: 500, totalMiB: 100 }
export const WORKSPACE_LIMIT_MIN = 1
/** The highest values, on a PC or a Node server. */
export const WORKSPACE_LIMIT_MAX: Readonly<WorkspaceLimitValues> = { fileMiB: 16, workspaceMiB: 1000, workspaceFiles: 10000, totalMiB: 1000 }

/**
 * The largest workspace, and the largest total of all workspaces, that a phone or tablet can be set to, in MiB. All
 * workspace text is loaded into the page at start, so this bounds the memory that text takes on the device.
 */
export const WORKSPACE_PHONE_MAX_MIB = 100

export interface WorkspaceLimitState {
    /** The values in force on this page. */
    values: WorkspaceLimitValues
    /** The keys whose value holds on this page only, because it could not be stored. */
    held: WorkspaceLimitKey[]
    /** The highest value this device takes for each key. */
    max: WorkspaceLimitValues
}

export type SetWorkspaceLimitResult = { ok: true, persisted: boolean } | { ok: false }

type Stored =
    | { kind: 'absent' }
    | { kind: 'record', record: Record<string, unknown> }
    /** A file this build cannot read, or a failed read. Either way the stored bytes are kept. */
    | { kind: 'unknown' }

/** The values of the last successful read on this page. */
let lastRead: WorkspaceLimitValues | null = null
let held: Partial<WorkspaceLimitValues> = {}
let writeChain: Promise<void> = Promise.resolve()

/** The byte store is loaded on first use, so importing this module runs no platform detection. */
async function getAppStore() {
    const { getAppStore: select } = await import('../../../storage/store/appStore')
    return await select()
}

async function deviceMaximum(): Promise<WorkspaceLimitValues> {
    let phone = false
    try {
        const { isMobile, isIOS } = await import('../../../platform')
        phone = isMobile || isIOS()
    } catch (error) {
        console.error('Workspaces: Failed to detect the device:', error)
    }
    return phone
        ? { ...WORKSPACE_LIMIT_MAX, workspaceMiB: WORKSPACE_PHONE_MAX_MIB, totalMiB: WORKSPACE_PHONE_MAX_MIB }
        : { ...WORKSPACE_LIMIT_MAX }
}

function inRange(value: unknown, max: number): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= WORKSPACE_LIMIT_MIN && value <= max
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function valuesOf(record: Record<string, unknown>): WorkspaceLimitValues {
    const values: WorkspaceLimitValues = { ...WORKSPACE_LIMIT_DEFAULTS }
    for (const key of WORKSPACE_LIMIT_KEYS) {
        const value = record[key]
        if (inRange(value, WORKSPACE_LIMIT_MAX[key])) {
            values[key] = value
        }
    }
    return values
}

async function readStored(): Promise<Stored> {
    try {
        const store = await getAppStore()
        const { bytes } = await store.read(WORKSPACE_LIMITS_KEY)
        if (bytes === null) {
            lastRead = { ...WORKSPACE_LIMIT_DEFAULTS }
            return { kind: 'absent' }
        }
        const data: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
        if (isPlainRecord(data) && data.v === FORMAT_VERSION) {
            lastRead = valuesOf(data)
            return { kind: 'record', record: data }
        }
    } catch (error) {
        console.error('Workspaces: Failed to read the limits:', error)
    }
    return { kind: 'unknown' }
}

/** The values in force and how they came to be, read from the store on every call. Never throws. */
export async function readWorkspaceLimitState(): Promise<WorkspaceLimitState> {
    await readStored()
    const max = await deviceMaximum()
    const values: WorkspaceLimitValues = { ...(lastRead ?? WORKSPACE_LIMIT_DEFAULTS) }
    for (const key of WORKSPACE_LIMIT_KEYS) {
        values[key] = held[key] ?? Math.min(values[key], max[key])
    }
    return { values, held: WORKSPACE_LIMIT_KEYS.filter(key => held[key] !== undefined), max }
}

/** The limits in force in the model's units. Never throws. */
export async function readWorkspaceLimits(): Promise<WorkspaceLimits> {
    const { values } = await readWorkspaceLimitState()
    return {
        fileBytes: values.fileMiB * MIB,
        workspaceBytes: values.workspaceMiB * MIB,
        workspaceFiles: values.workspaceFiles,
        totalBytes: values.totalMiB * MIB,
    }
}

/**
 * Stores one limit. A value that is not a whole number inside this device's range is refused and changes nothing. A
 * change that cannot be stored holds on this page for its own key only, and a file that could not be read is never
 * replaced.
 */
export async function setWorkspaceLimit(key: WorkspaceLimitKey, value: number): Promise<SetWorkspaceLimitResult> {
    if (!inRange(value, (await deviceMaximum())[key])) {
        return { ok: false }
    }
    let persisted = false
    writeChain = writeChain.then(async () => {
        // Read inside the chain, so two changes made back to back both survive.
        const stored = await readStored()
        if (stored.kind !== 'unknown') {
            // Only the changed key is put in: the other stored values and unknown keys stay as they are.
            const record = { ...(stored.kind === 'record' ? stored.record : {}), v: FORMAT_VERSION, [key]: value }
            try {
                const store = await getAppStore()
                await store.write(WORKSPACE_LIMITS_KEY, new TextEncoder().encode(JSON.stringify(record)), 'unconditional')
                persisted = true
                lastRead = valuesOf(record)
            } catch (error) {
                console.error('Workspaces: Failed to save the limits:', error)
            }
        }
        if (persisted) {
            delete held[key]
        } else {
            held[key] = value
        }
    })
    await writeChain
    return { ok: true, persisted }
}

export function resetWorkspaceLimitsForTests(): void {
    lastRead = null
    held = {}
    writeChain = Promise.resolve()
}

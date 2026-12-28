/**
 * Test-only: a run nobody watches as `buildLoop` registers it, and real store2 placeholders. The run has no target and no
 * asker, its run id stands in for the conversation, and its sink counts only its own suggestions. A test file mocks
 * `src/ts/stores.svelte`, the app store and the key vault (the mocks cannot live here).
 */
import { DBState } from 'src/ts/stores.svelte'
import type { Database } from 'src/ts/storage/database.svelte'
import { newToolLoop, type ToolLoopState } from 'src/ts/process/request/toolLoop'
import { suppressInterceptorsFor } from 'src/ts/process/request/interceptorSuppression'
import { registerAppDataRun, stillAllowed } from 'src/ts/process/mcp/appdata/appDataRun'
import { AppDataClient } from 'src/ts/process/mcp/appdata/appDataClient'
import { IrisClient } from 'src/ts/process/mcp/irisclient'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { assembleDatabase, stubFromEntry } from 'src/ts/storage/store2/codec'
import { previousOfTree } from 'src/ts/storage/store2/previousOfTree'
import { createResidency } from 'src/ts/storage/store2/residency'
import { registerResidency } from 'src/ts/storage/store2/residencyActive'
import { createSaveEncoder } from 'src/ts/storage/store2/saveEncoder'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import { createClock, seedTree, testEnv } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall, fakeLists, seededEnv } from 'src/ts/storage/tests/store2/codecFixtures'
import { createIrisCardSink } from '../irisCardSink'
import { registerIrisProposalSink } from '../irisProposalSink'

export const RUN_ID = 'run-1'
export const ASSISTANT = 'as-1'
export const EPOCH = 'e1'

export const textOf = (result: ReadonlyArray<{ type: string, text?: string }>): string => result.map((part) => part.text ?? '').join('\n')

export function unattendedRun(options: { limit?: number, toolLimits?: { delete: number, create: number } } = {}) {
    const loop: ToolLoopState = newToolLoop(new AbortController().signal)
    suppressInterceptorsFor(loop.signal)
    loop.unattended = {} as NonNullable<ToolLoopState['unattended']>
    const refused: string[] = []
    registerAppDataRun(loop, {
        target: null,
        grantKey: { conversationId: RUN_ID, assistantId: ASSISTANT, readsEpoch: EPOCH },
        allowed: () => true,
        onRefused: (tool) => { refused.push(tool) },
    })
    const held = createIrisCardSink({
        limit: options.limit ?? 20, storedPending: 0, toolLimits: options.toolLimits ?? { delete: 5, create: 5 },
        turnBytesLimit: 262144, signal: loop.signal as AbortSignal, allowed: () => stillAllowed(loop),
    })
    registerIrisProposalSink(loop, held.sink)
    const call = async (tool: string, args: unknown): Promise<string> => {
        const client = tool.startsWith('app_') ? new AppDataClient() : new IrisClient()
        return textOf(await client.callTool(tool, args, { toolLoop: loop }))
    }
    return { loop, refused, held, call }
}

/**
 * Saves the characters of the installed database with the real encoder and puts every one back as the store2 stub of its
 * entry. The rest of the database stays as it is.
 */
export async function putBackCharacters(): Promise<void> {
    const memory = createMemoryBackend()
    const env = testEnv(createClock(), 4242)
    const db = buildSmall(1) as unknown as Record<string, unknown>
    const characters = DBState.db.characters as unknown as Array<{ chaId: string }>
    db.characters = characters.map((row) => JSON.parse(JSON.stringify(row)) as unknown)
    db.characterOrder = characters.map((row) => row.chaId)
    db.archiveCharacters = true
    const seeded = await seedTree(memory, db as unknown as Database, env, fakeLists)
    const read = await readTreeBytes(memory, seeded.manifestKey, { resident: () => new Set() })
    if (read.status !== 'ok') {
        throw new Error(`The seeded tree read ${read.status}.`)
    }
    const booted = assembleDatabase(read.tree.manifest, read.tree.source, { character: (entry) => stubFromEntry(entry) })
    const encoder = createSaveEncoder({ previous: previousOfTree(read.tree), lists: fakeLists, env: seededEnv(77), now: () => 1 })
    registerResidency(createResidency({ backend: memory, context: { lists: fakeLists, env: seededEnv(77), encoder } }))
    DBState.db.characters = booted.characters
}

import type { Database } from '../../database.svelte'
import { assembleDatabase, unitMapSource, type EncodedTree } from '../../store2/codec'
import type { KeyEnv } from '../../store2/format'
import { encodeUnit, refOfFrame, UNIT_TYPE, type ConversationPage, type Manifest, type Ref } from '../../store2/format'
import { firstCommitKey } from '../../store2/commitKey'

import type { Store2Backend } from '../../store2/backend/types'
import { oracleFrame } from './goldenVectors'
import { asDatabase, bodyOf, buildSmall, bytesOf, unitOf, type Obj } from './codecFixtures'

/**
 * Fixtures of the saved Utility conversation tests: conversations built like the writer builds them, encoded by the real
 * encoder, and units damaged the two ways a store can be damaged: a byte flipped in real encoder output (by the caller)
 * or a real body re-framed (`reframed`), with every Ref above it rewritten so only the body is wrong.
 */

export const turn = (id: string, role: string, content: string, extra: Obj = {}): Obj => ({ id, role, content, at: 1000, state: 'done', ...extra })

export const conversation = (id: string, turns: Obj[], record: Obj = {}): Obj => ({
    id,
    record: { mode: 'utility', workspaceId: null, preset: null, title: id, createdAt: 1, updatedAt: 2, ...record },
    turns,
})

export function dbWith(conversations: Obj[]): Database {
    return asDatabase({ ...(buildSmall(1) as unknown as Obj), archiveCharacters: false, utilityConversations: conversations })
}

export function assembled(tree: EncodedTree): Obj[] {
    const database = assembleDatabase(tree.manifest, unitMapSource(tree.units)) as unknown as Obj
    return (database.utilityConversations ?? []) as Obj[]
}

export function plain<T = unknown>(value: unknown): T {
    return JSON.parse(JSON.stringify(value)) as T
}

/** The identities an encode wrote anew (not reused), sorted. */
export const reusedOf = (tree: EncodedTree): string[] => tree.units.filter(unit => !unit.reused).map(unit => unit.identity).sort()

export interface Edit {
    identity: string
    /** Changes the unit's parsed body in place. */
    edit?: (body: Obj) => void
    /** Replaces the whole payload with this JSON text (a body the format cannot parse). */
    raw?: string
}

export interface Reframed {
    manifest: Manifest
    source: Map<string, Uint8Array>
}

/**
 * The tree with the edited units re-framed under their own keys and every Ref above them rewritten (a chunk's and a
 * record's Ref in the page, the page's Ref in the manifest), so the page and the manifest still check and only the edited
 * body is as the edit made it. Chunk and record identities (`uct:`, `uc:`) and the page (`ucp:0`) can be edited.
 */
export function reframed(tree: EncodedTree, edits: Edit[]): Reframed {
    const source = new Map<string, Uint8Array>(tree.units.map(unit => [unit.key, bytesOf(unit)]))
    const manifest = structuredClone(tree.manifest)
    const byIdentity = new Map(tree.units.map(unit => [unit.identity, unit] as const))
    const typeOf = (identity: string) => identity.startsWith('uct:') ? UNIT_TYPE.utilityTurnChunk : identity.startsWith('ucp:') ? UNIT_TYPE.utilityConversationPage : UNIT_TYPE.utilityConversationRecord
    const frame = (identity: string, edit: Edit): Ref => {
        const unit = byIdentity.get(identity)
        if (unit === undefined) {
            throw new Error(`No unit ${identity}.`)
        }
        let bytes: Uint8Array
        if (edit.raw !== undefined) {
            bytes = oracleFrame(typeOf(identity), edit.raw)
        } else {
            const body = bodyOf(unit) as Obj
            edit.edit?.(body)
            bytes = encodeUnit(typeOf(identity) as 33, body as never)
        }
        source.set(unit.key, bytes)
        return refOfFrame(unit.key, bytes)
    }
    const pageUnit = unitOf(tree, 'ucp:0')
    const page = bodyOf(pageUnit) as unknown as ConversationPage & Obj
    for (const edit of edits.filter(item => item.identity.startsWith('uct:'))) {
        const tail = byIdentity.get(edit.identity)!.ref[0]
        const ref = frame(edit.identity, edit)
        for (const entry of page.conversations) {
            entry.chunks.forEach((held, k) => {
                if (held[0] === tail) {
                    entry.chunks[k] = [ref[0], ref[1], ref[2], held[3]] as never
                }
            })
        }
    }
    for (const edit of edits.filter(item => item.identity.startsWith('uc:'))) {
        const tail = byIdentity.get(edit.identity)!.ref[0]
        const ref = frame(edit.identity, edit)
        for (const entry of page.conversations) {
            if (entry.record[0] === tail) {
                entry.record = [ref[0], ref[1], ref[2]] as never
            }
        }
    }
    edits.find(item => item.identity === 'ucp:0')?.edit?.(page)
    const pageBytes = encodeUnit(UNIT_TYPE.utilityConversationPage, page as never)
    source.set(pageUnit.key, pageBytes)
    manifest.fixed.utilityConversations = [refOfFrame(pageUnit.key, pageBytes)]
    return { manifest, source }
}

/** Writes `built` (every unit and the manifest, under the manifest key of `tree`) and the commit key that names it. */
export async function seedReframed(backend: Store2Backend, tree: EncodedTree, built: Reframed, env: KeyEnv): Promise<string> {
    for (const [key, bytes] of built.source) {
        if (key !== tree.manifestKey) {
            await backend.putUnit(key, bytes)
        }
    }
    await backend.putUnit(tree.manifestKey, encodeUnit(UNIT_TYPE.manifest, built.manifest))
    const first = firstCommitKey({ current: { key: tree.manifestKey, at: env.now() }, staging: null, manifests: [built.manifest] }, env)
    await backend.casCommit((await backend.readCommit()).token, encodeUnit(UNIT_TYPE.commit, first))
    return tree.manifestKey
}

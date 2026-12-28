import { sha256Hex } from 'src/ts/assetHash'
import { toPlainJson } from 'src/ts/storage/store2/codec/normalize'
import { canonicalJson } from 'src/ts/storage/store2/format/canonicalJson'
import type { ScheduleArm, ScheduleArmAuth } from './scheduleState'

/**
 * The hash that ties an arm to the definition the person confirmed.
 *
 * `hash = SHA-256(UTF-8(canonicalJson({hv:1, item, model?})))` as lowercase hex, where `item` is the definition's JSON image
 * (`toPlainJson`: what `JSON.stringify` and a parse would give) without its top-level `paused` and `updatedAt`. Pausing or
 * editing the timestamp therefore never disarms, and every other member counts at any depth, a nested `paused` and a member
 * this build does not know included. `model` is the extra input of an action whose run depends on more than the definition;
 * with no argument the key is absent, never `null`. The `hv` inside the input versions its shape: a change to what enters the
 * hash or how it is encoded takes a new `hv`, and an arm of another `hv` reads unarmed.
 *
 * The hash fails closed: a definition that is not a plain object, a cycle or `bigint` anywhere in it or in the model, and a
 * model with no JSON image give `null`, and `null` never arms. A native component treats the hash as an opaque equality token
 * and never recomputes it.
 */
const HASH_VERSION = 1

/**
 * The exact canonical string the hash encodes, or `null` where the hash is `null`. Synchronous and never throws, so a caller can
 * compare two readings of a definition without hashing.
 */
export function scheduleArmHashInput(definition: unknown, model?: unknown): string | null {
    try {
        const plain = toPlainJson(definition)
        if (typeof plain !== 'object' || plain === null || Array.isArray(plain)) {
            return null
        }
        const item = { ...plain }
        delete item.paused
        delete item.updatedAt
        const input: Record<string, unknown> = { hv: HASH_VERSION, item }
        if (model !== undefined) {
            const plainModel = toPlainJson(model)
            if (plainModel === undefined) {
                return null
            }
            input.model = plainModel
        }
        return canonicalJson(input)
    } catch {
        return null
    }
}

export async function scheduleArmHash(definition: unknown, model?: unknown): Promise<string | null> {
    try {
        const input = scheduleArmHashInput(definition, model)
        return input === null ? null : await sha256Hex(new TextEncoder().encode(input))
    } catch {
        return null
    }
}

/** Whether `arm` confirms exactly the definition whose hash is `hash`. A `null` hash is never armed. */
export function isArmed(arm: unknown, hash: string | null): arm is ScheduleArm {
    if (hash === null || typeof arm !== 'object' || arm === null) {
        return false
    }
    const candidate = arm as Partial<Record<keyof ScheduleArm, unknown>>
    return candidate.hv === HASH_VERSION && candidate.hash === hash && typeof candidate.at === 'number' && Number.isFinite(candidate.at)
}

/** `auth` rides beside the hash and never enters it; it is written only with `tools` on, and `files`, `services` and `appData` only then too, `deletes` only with `files` on as well. */
export function makeArm(hash: string, at: number, auth?: ScheduleArmAuth): ScheduleArm {
    if (auth?.tools === true) {
        const picks = auth.services?.map(({ id, hash: pick }) => ({ id, hash: pick })) ?? []
        return { hv: 1, hash, at, auth: { tools: true, files: auth.files === true, ...(picks.length === 0 ? {} : { services: picks }), ...(auth.appData === true ? { appData: true } : {}), ...(auth.files === true && auth.deletes === true ? { deletes: true } : {}) } }
    }
    return { hv: 1, hash, at }
}

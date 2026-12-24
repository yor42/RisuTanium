import { v4 as uuidv4 } from 'uuid'

/**
 * The producer of the assistant record's `readsEpoch`: a random token stored on every write of the app-data switch, so a
 * conversation grant or a run made under an earlier token stops counting once the record carries another. A leaf: it imports
 * only `uuid`, so node-run modules such as the `.bin` import flip may load it without a page store.
 */
export function mintReadsEpoch(): string {
    return uuidv4()
}

/** The record with its app-data switch written, `readsAppData` and a fresh `readsEpoch`; every other key stays as stored. */
export function withReadsSwitch(raw: Record<string, unknown>, on: boolean): Record<string, unknown> {
    return { ...raw, readsAppData: on, readsEpoch: mintReadsEpoch() }
}

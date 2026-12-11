import type { Database } from 'src/ts/storage/database.svelte'

/**
 * Asset names and databases of the referenced-assets export tests, written the way the application writes them: a stored
 * asset is `assets/<64 hex digits>.<ext>` (the name `saveAsset` makes), a character holds it as `image` or as the second
 * element of an `emotionImages` / `additionalAssets` row, and the chat list is the minimal one a stored character has.
 */

/** A stored asset name of the hashed form: 64 lower-case hex digits and an extension. */
export function hashedName(seed: string, extension: string): string {
    return `${seed.repeat(Math.ceil(64 / seed.length)).slice(0, 64)}.${extension}`
}

/** The store key of an asset name. */
export function assetKeyOf(name: string): string {
    return `assets/${name}`
}

export interface CharacterFields {
    chaId: string
    name?: string
    /** Asset names; each becomes the `assets/<name>` value the field holds. */
    image?: string
    emotionImages?: string[]
    additionalAssets?: string[]
    /** The entity or unit key of a stub. */
    coldstorage?: string
    trashTime?: number
}

/** A character as a store2 page holds it, with only the asset fields the test needs. */
export function characterOf(fields: CharacterFields): Record<string, unknown> {
    const character: Record<string, unknown> = {
        chaId: fields.chaId,
        name: fields.name ?? fields.chaId,
        type: 'character',
        chatPage: 0,
        chats: [{ id: `${fields.chaId}-chat`, message: [], note: '', name: '', localLore: [] }],
    }
    if (fields.image !== undefined) {
        character.image = assetKeyOf(fields.image)
    }
    if (fields.emotionImages !== undefined) {
        character.emotionImages = fields.emotionImages.map((name, index) => [`emotion-${index}`, assetKeyOf(name)])
    }
    if (fields.additionalAssets !== undefined) {
        character.additionalAssets = fields.additionalAssets.map((name, index) => [`asset-${index}`, assetKeyOf(name), 'png'])
    }
    if (fields.coldstorage !== undefined) {
        character.coldstorage = fields.coldstorage
    }
    if (fields.trashTime !== undefined) {
        character.trashTime = fields.trashTime
    }
    return character
}

export function databaseOf(fields: Record<string, unknown>): Database {
    return { characters: [], personas: [], characterOrder: [], botPresets: [], ...fields } as unknown as Database
}

/** The entries of a backup file in order: `[u32 name length][name][u32 data length][data]`, read with an independent layout. */
export function entriesOfBackup(bytes: Uint8Array): { name: string, data: Uint8Array }[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const out: { name: string, data: Uint8Array }[] = []
    let offset = 0
    while (offset + 4 <= bytes.length) {
        const nameLength = view.getUint32(offset, true)
        offset += 4
        const name = new TextDecoder().decode(bytes.subarray(offset, offset + nameLength))
        offset += nameLength
        const dataLength = view.getUint32(offset, true)
        offset += 4
        out.push({ name, data: bytes.subarray(offset, offset + dataLength) })
        offset += dataLength
    }
    return out
}

/** Names that occur more than once, for an assertion that every entry name or pushed key occurs once. */
export function duplicatesOf(names: readonly string[]): string[] {
    const seen = new Set<string>()
    const repeated = new Set<string>()
    for (const name of names) {
        if (seen.has(name)) {
            repeated.add(name)
        }
        seen.add(name)
    }
    return [...repeated]
}

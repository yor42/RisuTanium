/**
 * Test-only transcription of upstream's keep-set collector (`getUncleanables` / `getUncleanablesSync` in upstream
 * RisuAI `src/ts/globalApi.svelte.ts`, commit b50f29ab6, the function bodies compared by upstream's bootstrap before it
 * deletes unreferenced assets), in `basename` mode. It lists every field upstream reads as an asset reference, so a test can
 * require the fork's export selection to hold every name upstream would keep. It is a copy by hand, like
 * `upstreamPresetMirror.ts`: it says what upstream read when it was transcribed, nothing about later upstream changes.
 *
 * Upstream resolves a cold-storage character through its legacy unit store; here the resolver is a parameter, so a test
 * supplies the cold body it wants resolved.
 */

interface MirrorCharacter {
    coldstorage?: string
    chaId?: string
    type?: string
    image?: string
    emotionImages?: [string, string][]
    additionalAssets?: [string, string, string?][]
    vits?: { files: Record<string, string> }
    ccAssets?: { uri: string }[]
}

interface MirrorModule {
    assets?: [string, string, string?][]
    icon?: string
}

export interface MirrorDatabase {
    customBackground?: string
    userIcon?: string
    characters?: MirrorCharacter[]
    modules?: MirrorModule[]
    personas?: { icon?: string, embeddedModule?: MirrorModule }[]
    characterOrder?: unknown[]
}

const BACKSLASH = /\\/g

/** Upstream's `getBasename`. */
function getBasename(data: string): string {
    const splited = data.replace(BACKSLASH, '/').split('/')
    return splited[splited.length - 1]
}

/** Upstream's `getUncleanables`: a cold character whose `chaId` matches replaces its stub before the collection. */
export function upstreamUncleanables(db: MirrorDatabase, coldCharacter: (key: string) => MirrorCharacter | undefined): string[] {
    const chars: MirrorCharacter[] = []
    for (let cha of db.characters ?? []) {
        if (cha?.coldstorage) {
            const cold = coldCharacter(cha.coldstorage)
            if (cold && cold.chaId === cha.chaId) {
                cha = cold
            }
        }
        chars.push(cha)
    }
    return upstreamUncleanablesSync(db, chars)
}

export function upstreamUncleanablesSync(db: MirrorDatabase, chars: MirrorCharacter[] = db.characters ?? []): string[] {
    const uncleanable = new Set<string>()
    const addUncleanable = (data: string | undefined): void => {
        if (!data) {
            return
        }
        uncleanable.add(getBasename(data))
    }

    addUncleanable(db.customBackground)
    addUncleanable(db.userIcon)

    for (const cha of chars) {
        if (cha.image) {
            addUncleanable(cha.image)
        }
        if (cha.emotionImages) {
            for (const em of cha.emotionImages) {
                addUncleanable(em[1])
            }
        }
        if (cha.type !== 'group') {
            if (cha.additionalAssets) {
                for (const em of cha.additionalAssets) {
                    addUncleanable(em[1])
                }
            }
            if (cha.vits) {
                for (const key of Object.keys(cha.vits.files)) {
                    addUncleanable(cha.vits.files[key])
                }
            }
            if (cha.ccAssets) {
                for (const asset of cha.ccAssets) {
                    addUncleanable(asset.uri)
                }
            }
        }
    }

    if (db.modules) {
        for (const module of db.modules) {
            if (module.assets) {
                for (const asset of module.assets) {
                    addUncleanable(asset[1])
                }
            }
            if (module.icon) {
                addUncleanable(module.icon)
            }
        }
    }

    if (db.personas) {
        for (const persona of db.personas) {
            addUncleanable(persona.icon)
            if (persona.embeddedModule) {
                if (persona.embeddedModule.assets) {
                    for (const asset of persona.embeddedModule.assets) {
                        addUncleanable(asset[1])
                    }
                }
                if (persona.embeddedModule.icon) {
                    addUncleanable(persona.embeddedModule.icon)
                }
            }
        }
    }

    if (db.characterOrder) {
        for (const item of db.characterOrder) {
            if (typeof item === 'object' && item !== null && 'imgFile' in item) {
                addUncleanable((item as { imgFile?: string }).imgFile)
            }
        }
    }
    return Array.from(uncleanable)
}

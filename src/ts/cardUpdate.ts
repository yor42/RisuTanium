import type { character } from "./storage/database.svelte"
import type { JsonObject, JsonValue } from "./storage/blockFrame"
import { isJsonObject, sameJsonValue, toPlainJson } from "./storage/store2/codec/normalize"
import { isColdStub } from "./storage/store2/codec/stub"
import { markCharacterForSave } from "./storage/characterSaveMarks"
import { characterFormatUpdate } from "./characters"
import { hasWorkIn } from "./process/chatOrigin"
import { restoreInProgress } from "./drive/restoreInProgress"
import { markBootWrite } from "./bootWindow"
import { DBState } from "./stores.svelte"

/**
 * Which kinds of data the card file a character was read from carries. `risuExt` is "the card has a `risuai`
 * extension", `genData` "that extension holds `newGenData`", `module` "an embedded module was merged", `v3Assets` "a v3
 * card lists assets". The reader decides them before any merge of its own.
 */
export type CardCarriage = {format:'v2'|'v3'|'old', risuExt:boolean, v3Assets:boolean, module:boolean, genData:boolean}

export type CardUpdateSectionId = 'name'|'core'|'prompts'|'greetings'|'examples'|'creator'|'lore'|'regex'|'triggers'|'look'|'advanced'

/** `flag` marks the sections that may hold the user's own additions (lore, regex, triggers). */
export const CARD_UPDATE_SECTIONS: readonly {id:CardUpdateSectionId, flag:boolean}[] = [
    {id: 'name', flag: false},
    {id: 'core', flag: false},
    {id: 'prompts', flag: false},
    {id: 'greetings', flag: false},
    {id: 'examples', flag: false},
    {id: 'creator', flag: false},
    {id: 'lore', flag: true},
    {id: 'regex', flag: true},
    {id: 'triggers', flag: true},
    {id: 'look', flag: false},
    {id: 'advanced', flag: false},
]

/** A field as stored: `had` false is an absent field (or one holding `undefined`), whatever `value` says. */
export type StoredValue = {had:boolean, value:unknown}

export type UpdateEntry = {
    section: CardUpdateSectionId
    path: string[]
    /** The incoming card's installed shape at the path. */
    after: StoredValue
    /** The raw live value at the path, cloned: what Restore writes back. */
    before: StoredValue
    /** The live card's installed shape at the path. */
    shaped: StoredValue
    effective: boolean
}

export type CardUpdateProjection = {
    entries: UpdateEntry[]
    /** Set when live `extentions` is absent or not a plain object and an entry sits under it. */
    parent?: StoredValue
}

export type CardUpdateClone = <T>(value:T) => T
export type CardUpdateDeps = {clone:CardUpdateClone, now:() => number, newId:() => string}

export type CardTargetRefusal = 'gone'|'stub'|'group'|'trashed'|'work'|'groupWork'|'restore'
export type CardApplyRefusal = CardTargetRefusal|'nothingSelected'|'noChange'|'unreadable'
export type CardRestoreRefusal = CardTargetRefusal|'snapshotGone'|'editedSince'|'unreadable'

export type CardUpdateResult = {
    ref: character
    chaId: string
    snapshotRef: character
    snapshotChaId: string
    trashedAt: number
    entries: UpdateEntry[]
    parent?: StoredValue
    name: string
    sectionCount: number
}

export type SectionOffer = {id:CardUpdateSectionId, flag:boolean, offered:boolean, reason?:'format'|'noRisuSettings'}

const ABSENT:StoredValue = {had: false, value: undefined}

export function sameStored(a:StoredValue, b:StoredValue):boolean {
    return a.had === b.had && (!a.had || sameJsonValue(a.value, b.value))
}

/**
 * The shape every comparison uses: the character as it stands after the open-time normaliser and the codec's JSON
 * round trip, without chats. The normaliser is the one the app runs when it opens a character; it works on a detached
 * copy and writes no slot. Throws when the character cannot be stored as JSON.
 */
export function installedShape(c:character):JsonObject {
    const copy = toPlainJson({...c, chats: []})
    if(!isJsonObject(copy)){
        throw new Error('The character is not an object.')
    }
    const normalised = characterFormatUpdate(copy as unknown as character)
    const shape = toPlainJson(normalised)
    if(!isJsonObject(shape)){
        throw new Error('The character is not an object.')
    }
    return shape
}

/** The shape of an incoming character, or `unreadable` when it cannot be stored as JSON. */
export function shapeIncoming(c:character):JsonObject|'unreadable' {
    try {
        return installedShape(c)
    } catch (error) {
        console.error(error)
        return 'unreadable'
    }
}

const hasImage = (incomingShape:JsonObject):boolean => typeof incomingShape.image === 'string' && incomingShape.image !== ''

/** The top-level fields a section carries for this card. `extentions` entries are decided by the projection. */
function carriedFields(id:CardUpdateSectionId, carriage:CardCarriage, incomingShape:JsonObject):string[] {
    const spec = carriage.format !== 'old'
    const v3 = carriage.format === 'v3'
    const R = carriage.risuExt
    const fields:string[] = []
    switch(id){
        case 'name':
            fields.push('name')
            if(v3){
                fields.push('nickname')
            }
            break
        case 'core':
            fields.push('desc', 'personality', 'scenario')
            break
        case 'prompts':
            fields.push('systemPrompt')
            if(spec){
                fields.push('replaceGlobalNote')
            }
            break
        case 'greetings':
            fields.push('firstMessage')
            if(spec){
                fields.push('alternateGreetings')
            }
            if(v3){
                fields.push('group_only_greetings')
            }
            break
        case 'examples':
            fields.push('exampleMessage')
            break
        case 'creator':
            fields.push('creatorNotes', 'creator', 'tags')
            if(spec){
                fields.push('characterVersion', 'additionalData')
            }
            if(v3){
                fields.push('creation_date', 'modification_date')
            }
            if(v3 || R){
                fields.push('source')
            }
            if(R){
                fields.push('license')
            }
            break
        case 'lore':
            fields.push('globalLore', 'loreSettings', 'loreExt')
            if(R){
                fields.push('lorePlus')
            }
            break
        case 'regex':
            if(R || carriage.module){
                fields.push('customscript')
            }
            break
        case 'triggers':
            if(R || carriage.module){
                fields.push('triggerscript', 'lowLevelAccess')
            }
            break
        case 'look': {
            if(hasImage(incomingShape)){
                fields.push('image')
            }
            const assets = v3 ? carriage.v3Assets : (carriage.format === 'v2' && R)
            if(assets){
                fields.push('emotionImages', 'additionalAssets')
            }
            if(v3 && carriage.v3Assets){
                fields.push('ccAssets')
            }
            if(R){
                fields.push('viewScreen', 'largePortrait', 'inlayViewScreen', 'backgroundHTML', 'hideChatIcon', 'prebuiltAssetCommand', 'prebuiltAssetExclude', 'prebuiltAssetStyle')
            }
            break
        }
        case 'advanced':
            if(carriage.genData){
                fields.push('newGenData')
            }
            if(R){
                fields.push('bias', 'utilityBot', 'sdData', 'defaultVariables', 'additionalText', 'customModuleToggle', 'moduleNamespace', 'onboarding')
            }
            break
    }
    return fields
}

/** Every section, offered when it carries at least one field (or, for `advanced`, the `extentions` merge). */
export function offeredSections(carriage:CardCarriage, incomingShape:JsonObject):SectionOffer[] {
    return CARD_UPDATE_SECTIONS.map(({id, flag}) => {
        const offered = carriedFields(id, carriage, incomingShape).length > 0 || (id === 'advanced' && carriage.risuExt)
        if(offered){
            return {id, flag, offered}
        }
        return {id, flag, offered, reason: carriage.format === 'old' ? 'format' : 'noRisuSettings'}
    })
}

function storedAt(root:JsonObject, path:readonly string[]):StoredValue {
    let node:JsonValue|undefined = root
    for(let i = 0; i < path.length; i++){
        if(!isJsonObject(node) || !Object.hasOwn(node, path[i])){
            return ABSENT
        }
        node = node[path[i]]
    }
    return {had: true, value: node}
}

function rawAt(root:object, path:readonly string[], clone:CardUpdateClone):StoredValue {
    let node:unknown = root
    for(const key of path){
        if(typeof node !== 'object' || node === null){
            return ABSENT
        }
        node = (node as Record<string, unknown>)[key]
    }
    return node === undefined ? ABSENT : {had: true, value: clone(node)}
}

const isRisutaniumKey = (key:string) => key.startsWith('risutanium_')

/**
 * The entries the given sections would write: one per carried field, whether or not it differs. An entry is
 * `effective` when the incoming installed shape differs from the live installed shape at its path. Throws when the live
 * character cannot be shaped or cloned.
 */
export function projectUpdate(target:character, incomingShape:JsonObject, carriage:CardCarriage, sections:readonly CardUpdateSectionId[], clone:CardUpdateClone):CardUpdateProjection {
    const liveShape = installedShape(target)
    const entries:UpdateEntry[] = []
    const add = (section:CardUpdateSectionId, path:string[], after:StoredValue) => {
        const shaped = storedAt(liveShape, path)
        entries.push({section, path, after, before: rawAt(target, path, clone), shaped, effective: !sameStored(shaped, after)})
    }
    const incoming = (path:string[]) => storedAt(incomingShape, path)
    for(const id of sections){
        for(const field of carriedFields(id, carriage, incomingShape)){
            add(id, [field], incoming([field]))
        }
        if(id === 'look' && hasImage(incomingShape)){
            const image = entries.find((e) => e.section === 'look' && e.path.length === 1 && e.path[0] === 'image')
            if(image?.effective){
                add('look', ['extentions', 'pngExif'], incoming(['extentions', 'pngExif']))
            }
        }
        if(id === 'advanced' && carriage.risuExt){
            const keys = new Set<string>()
            for(const shape of [incomingShape, liveShape]){
                const ext = shape.extentions
                if(isJsonObject(ext)){
                    for(const key of Object.keys(ext)){
                        keys.add(key)
                    }
                }
            }
            for(const key of keys){
                if(!isRisutaniumKey(key) && key !== 'pngExif'){
                    add('advanced', ['extentions', key], incoming(['extentions', key]))
                }
            }
        }
        if(id === 'greetings'){
            const greetings = entries.find((e) => e.section === 'greetings' && e.path[0] === 'alternateGreetings')
            const index = liveShape.firstMsgIndex
            if(greetings?.effective && typeof index === 'number'){
                const after = greetings.after.had && Array.isArray(greetings.after.value) ? greetings.after.value.length : 0
                if(index >= after){
                    add('greetings', ['firstMsgIndex'], {had: true, value: -1})
                }
            }
        }
    }
    const projection:CardUpdateProjection = {entries}
    if(entries.some((e) => e.path[0] === 'extentions')){
        const raw = (target as unknown as Record<string, unknown>).extentions
        if(typeof raw !== 'object' || raw === null || Array.isArray(raw)){
            projection.parent = raw === undefined ? ABSENT : {had: true, value: clone(raw)}
        }
    }
    return projection
}

export type CardUpdateSummary = {
    sections: {id:CardUpdateSectionId, flag:boolean, offered:boolean, reason?:'format'|'noRisuSettings', changed:boolean, entryCount:number, removeCount:number}[]
    anyChange: boolean
    nameMismatch: boolean
    /** The versions as shown; '' means "no version". Null when the card carries none. */
    versionOld: string|null
    versionNew: string|null
    greetingsChanged: boolean
    imageNew: boolean
}

const versionText = (value:unknown):string => typeof value === 'string' && value !== 'undefined' ? value : ''

function removedCount(entry:UpdateEntry):number {
    if(!entry.shaped.had){
        return 0
    }
    if(Array.isArray(entry.shaped.value)){
        const kept = entry.after.had && Array.isArray(entry.after.value) ? entry.after.value.length : 0
        return Math.max(0, entry.shaped.value.length - kept)
    }
    return entry.after.had ? 0 : 1
}

/** What the update would change, per section, for a sheet to show. Computed once; never inside a reactive tracker. */
export function summarizeUpdate(target:character, incomingShape:JsonObject, carriage:CardCarriage, clone:CardUpdateClone):CardUpdateSummary {
    const offers = offeredSections(carriage, incomingShape)
    const projection = projectUpdate(target, incomingShape, carriage, offers.filter((o) => o.offered).map((o) => o.id), clone)
    const sections = offers.map((offer) => {
        const own = projection.entries.filter((e) => e.section === offer.id && e.effective)
        return {...offer, changed: own.length > 0, entryCount: own.length, removeCount: own.reduce((sum, e) => sum + removedCount(e), 0)}
    })
    const effective = projection.entries.filter((e) => e.effective)
    const find = (field:string) => projection.entries.find((e) => e.path.length === 1 && e.path[0] === field)
    const name = find('name')
    const version = find('characterVersion')
    return {
        sections,
        anyChange: effective.length > 0,
        nameMismatch: !!name && name.after.had && name.shaped.had && name.after.value !== name.shaped.value,
        versionOld: version ? versionText(version.shaped.value) : null,
        versionNew: version ? versionText(version.after.value) : null,
        greetingsChanged: effective.some((e) => e.section === 'greetings' && e.path[0] !== 'firstMsgIndex'),
        imageNew: effective.some((e) => e.section === 'look' && e.path.length === 1 && e.path[0] === 'image'),
    }
}

/**
 * The slot an update or Restore targets, by identity: `gone` unless `ref` still sits in the library with the same chaId
 * (never found by chaId alone). Refused too: an archived stub, a group, a trashed card, running work on the card or on a
 * group that lists it, and an open backup restore.
 */
export function resolveLiveTarget(ref:character, chaId:string):{ok:true, index:number, live:character}|{ok:false, reason:CardTargetRefusal} {
    const characters = DBState.db.characters
    const index = characters.indexOf(ref)
    if(index === -1 || characters[index].chaId !== chaId){
        return {ok: false, reason: 'gone'}
    }
    const live = characters[index]
    if(isColdStub(live)){
        return {ok: false, reason: 'stub'}
    }
    if(live.type === 'group'){
        return {ok: false, reason: 'group'}
    }
    if(live.trashTime){
        return {ok: false, reason: 'trashed'}
    }
    if(hasWorkIn({chaId})){
        return {ok: false, reason: 'work'}
    }
    for(const slot of characters){
        if(slot.type === 'group' && Array.isArray(slot.characters) && slot.characters.includes(chaId) && hasWorkIn({chaId: slot.chaId})){
            return {ok: false, reason: 'groupWork'}
        }
    }
    if(restoreInProgress()){
        return {ok: false, reason: 'restore'}
    }
    return {ok: true, index, live}
}

function writeEntry(live:Record<string, unknown>, path:readonly string[], value:StoredValue, copy:unknown):void {
    if(path.length === 1){
        if(value.had){
            live[path[0]] = copy
        }
        else{
            delete live[path[0]]
        }
        return
    }
    const parent = live[path[0]]
    if(typeof parent !== 'object' || parent === null){
        return
    }
    const bag = parent as Record<string, unknown>
    if(value.had){
        bag[path[1]] = copy
    }
    else{
        delete bag[path[1]]
    }
}

/**
 * Writes the effective entries of the given sections into the card in place and puts the old card, without chats, into
 * Trash. One synchronous stretch: everything that can throw (shapes, projection, clones) runs before the first write.
 */
export function applyCardUpdate(ref:character, chaId:string, incomingShape:JsonObject, carriage:CardCarriage, sections:readonly CardUpdateSectionId[], deps:CardUpdateDeps):{ok:true, result:CardUpdateResult}|{ok:false, reason:CardApplyRefusal} {
    const target = resolveLiveTarget(ref, chaId)
    if('reason' in target){
        return target
    }
    if(sections.length === 0){
        return {ok: false, reason: 'nothingSelected'}
    }
    const live = target.live
    let entries:UpdateEntry[]
    let parent:StoredValue|undefined
    let copies:unknown[]
    let snapshot:character
    const trashedAt = deps.now()
    try {
        const projection = projectUpdate(live, incomingShape, carriage, sections, deps.clone)
        entries = projection.entries.filter((e) => e.effective)
        if(entries.length === 0){
            return {ok: false, reason: 'noChange'}
        }
        parent = projection.parent
        copies = entries.map((e) => e.after.had ? deps.clone(e.after.value) : undefined)
        snapshot = deps.clone({...live, chats: []})
        snapshot.chats = [{id: deps.newId(), message: [], note: '', name: 'Chat 1', localLore: []}]
        snapshot.chatPage = 0
        snapshot.chatFolders = []
        snapshot.chaId = deps.newId()
        snapshot.trashTime = trashedAt
    } catch (error) {
        console.error(error)
        return {ok: false, reason: 'unreadable'}
    }
    markBootWrite()
    const slot = DBState.db.characters.push(snapshot) - 1
    const snapshotRef = DBState.db.characters[slot] as character
    const record = live as unknown as Record<string, unknown>
    if(parent && entries.some((e) => e.path.length === 2 && e.after.had)){
        record.extentions = {}
    }
    entries.forEach((e, i) => writeEntry(record, e.path, e.after, copies[i]))
    markCharacterForSave(live.chaId)
    markCharacterForSave(snapshotRef.chaId)
    return {ok: true, result: {
        ref,
        chaId,
        snapshotRef,
        snapshotChaId: snapshotRef.chaId,
        trashedAt,
        entries,
        parent,
        name: live.name,
        sectionCount: new Set(entries.map((e) => e.section)).size,
    }}
}

/**
 * Puts the written entries back, only while every one still holds what the update wrote (judged on the installed
 * shape) and the Trash snapshot is still the one the update pushed. The snapshot stays in Trash.
 */
export function restorePrevious(result:CardUpdateResult, deps:Pick<CardUpdateDeps, 'clone'>):{ok:true}|{ok:false, reason:CardRestoreRefusal} {
    const target = resolveLiveTarget(result.ref, result.chaId)
    if('reason' in target){
        return target
    }
    const characters = DBState.db.characters
    if(characters.indexOf(result.snapshotRef) === -1 || result.snapshotRef.trashTime !== result.trashedAt){
        return {ok: false, reason: 'snapshotGone'}
    }
    const live = target.live
    let copies:unknown[]
    try {
        const liveShape = installedShape(live)
        if(!result.entries.every((e) => sameStored(storedAt(liveShape, e.path), e.after))){
            return {ok: false, reason: 'editedSince'}
        }
        copies = result.entries.map((e) => e.before.had ? deps.clone(e.before.value) : undefined)
    } catch (error) {
        console.error(error)
        return {ok: false, reason: 'unreadable'}
    }
    const record = live as unknown as Record<string, unknown>
    result.entries.forEach((e, i) => writeEntry(record, e.path, e.before, copies[i]))
    if(result.parent){
        const ext = record.extentions
        if(typeof ext === 'object' && ext !== null && !Array.isArray(ext) && Object.keys(ext).length === 0){
            if(result.parent.had){
                record.extentions = deps.clone(result.parent.value)
            }
            else{
                delete record.extentions
            }
        }
    }
    markCharacterForSave(live.chaId)
    return {ok: true}
}

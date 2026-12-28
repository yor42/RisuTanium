// The per-field half of a Studio write: which live target an owner key addresses (and why it may be
// refused), the live reader the history model plans against, the op builders for an edit, and the
// functions that `applyStudioWrite` hands to `writeLiveCharacter` / `writeLiveChat`. Nothing here
// marks a character or touches a history record; only the service calls these.

import { clearCharEmotionCache, DBState } from '../../stores.svelte'
import type { RisuModule } from '../../process/modules'
import { toAssetList, type AssetTuple } from '../../storage/assetList'
import type { JsonValue } from '../../storage/blockFrame'
import { isModuleStub } from '../../storage/moduleStub'
import { toPlainJson } from '../../storage/store2/codec/normalize'
import { firstMessageIndexOf } from '../../process/firstMessage'
import type { Chat, character, groupChat } from '../../storage/database.svelte'
import { ASSET_FOLDER_KEY, ASSET_RETAINED_KEY } from '../assets/assetOwnerKeys'
import { OBJ_LIST_FIELDS, OBJ_LIST_HOLDERS, OBJ_PROPS, type ObjHolderRow, type ObjListName, type ObjPropRow } from '../history/objectLists'
import type { ObjEntry, ObjWrite } from '../history/objectListOps'
import { parseTargetPath, rewritableTextAt } from '../assets/referenceTargets'
import { selectedStudioCharacterId, studioScreen } from '../studioScreen.svelte'
import { cloneValue, factsOf, freshSeed, isHeldBy, isUsableContainer, propertyOf, slotOf, valueMatchesKind, valuesEqual, type SetValue } from '../history/fieldAccess'
import { fmAfterRemove, textFieldOf, type ExifValue, type FieldValue, type FmValue, type LiveReader, type Op, type PortraitOp, type PortraitRow, type PortraitValue, type RestoreContext, type SetPath, type StepLabel, type WriteOp } from '../history/historyModel'
import { parseStoredOwnerKey, type OwnerKey } from '../history/ownerPhase'
import { moduleSlotsWithId, orderAssetWrites, type RetainedResult } from './assetSetters'
import { grantedCharacterId } from './characterWriteGrant'

export type SetterRefusal =
    | 'not-selected'
    | 'duplicate-id'
    | 'group'
    | 'restricted'
    | 'gone'
    | 'no-unique-chat'
    | 'precondition'

type LiveCharacter = character | groupChat

export interface LiveTarget {
    character: character
    // The chat a chat owner addresses; null for a character owner.
    chat: Chat | null
}

// The one live slot of a module owner: the first holder of the id, never a stub.
export interface ModuleTarget {
    module: RisuModule
    index: number
}

export type OwnerTarget = LiveTarget | ModuleTarget

export function isModuleTarget(target: OwnerTarget): target is ModuleTarget {
    return 'module' in target
}

function holdersOf(chaId: string): LiveCharacter[] {
    return (DBState.db.characters ?? []).filter((candidate) => candidate?.chaId === chaId)
}

// Groups and private characters get no forms, no records and no stored history (L5).
export function isRestrictedCharacter(candidate: LiveCharacter): boolean {
    return candidate.type === 'group' || candidate.license === 'private'
}

// True when the character with this id exists and is a group or private; false for a missing one.
export function isRestrictedChaId(chaId: string): boolean {
    const first = holdersOf(chaId)[0]
    return first !== undefined && isRestrictedCharacter(first)
}

export function uniqueChatById(chats: readonly Chat[] | undefined, chatId: string): Chat | null {
    if (!Array.isArray(chats) || chatId === '') {
        return null
    }
    const matches = chats.filter((chat) => chat?.id === chatId)
    return matches.length === 1 ? matches[0] : null
}

// A module owner is selected only while the open module is its own: the owner is refused as `not-selected`
// otherwise. An id several slots hold resolves to its first holder (stubs count for the order); a later copy is never
// published, so it is refused `not-selected`. A stub as the first holder is `gone`; no body key of a stub is read.
function resolveModuleTarget(moduleId: string, openModuleId: () => string | null): { ok: true; target: ModuleTarget } | { ok: false; reason: SetterRefusal } {
    if (openModuleId() !== moduleId) {
        return { ok: false, reason: 'not-selected' }
    }
    const slots = moduleSlotsWithId(DBState.db.modules, moduleId)
    if (slots.length === 0) {
        return { ok: false, reason: 'gone' }
    }
    const [slot] = slots
    if (isModuleStub(slot.module)) {
        return { ok: false, reason: 'gone' }
    }
    return { ok: true, target: { module: slot.module as RisuModule, index: slot.index } }
}

// The guards of every Studio write, in their fixed order. A failed guard writes and marks nothing. A module owner
// resolves only with `openModuleId`; without it a module owner is `gone`, as for a caller that has no module panel.
export function resolveLiveTarget(owner: OwnerKey): { ok: true; target: LiveTarget } | { ok: false; reason: SetterRefusal }
export function resolveLiveTarget(owner: OwnerKey, openModuleId: () => string | null): { ok: true; target: OwnerTarget } | { ok: false; reason: SetterRefusal }
export function resolveLiveTarget(owner: OwnerKey, openModuleId?: () => string | null): { ok: true; target: OwnerTarget } | { ok: false; reason: SetterRefusal } {
    // A session key is not a live character or module: it answers `gone` here and is resolved only through
    // ownerTargets.ts, so no adapter is reached from this file.
    const parsed = parseStoredOwnerKey(owner)
    if (!parsed) {
        return { ok: false, reason: 'gone' }
    }
    if (parsed.kind === 'module') {
        return openModuleId ? resolveModuleTarget(parsed.moduleId, openModuleId) : { ok: false, reason: 'gone' }
    }
    const chaId = parsed.chaId
    // A write block that names this character writes it without its being open; every other guard below still holds.
    if (chaId !== grantedCharacterId() && (chaId !== selectedStudioCharacterId() || chaId !== studioScreen.chaId)) {
        return { ok: false, reason: 'not-selected' }
    }
    const holders = holdersOf(chaId)
    // writeLiveCharacter writes the FIRST holder of a chaId, which may not be the selected one.
    if (holders.length > 1) {
        return { ok: false, reason: 'duplicate-id' }
    }
    const live = holders[0]
    if (!live) {
        return { ok: false, reason: 'gone' }
    }
    if (live.type === 'group') {
        return { ok: false, reason: 'group' }
    }
    if (live.license === 'private') {
        return { ok: false, reason: 'restricted' }
    }
    if (live.coldstorage) {
        return { ok: false, reason: 'gone' }
    }
    if (parsed.kind === 'character') {
        return { ok: true, target: { character: live, chat: null } }
    }
    const chat = uniqueChatById(live.chats, parsed.chatId)
    return chat ? { ok: true, target: { character: live, chat } } : { ok: false, reason: 'no-unique-chat' }
}

export function fmValueOf(chat: Chat): FmValue {
    return typeof chat.fmIndex === 'number' ? { had: true, value: chat.fmIndex } : { had: false }
}

// The value a holder carries under the path's property, as a `FieldValue`: absent when the holder is missing, the key
// is missing or the value is not of the path's registered type (a `keepForeign` path reads such a value as a foreign
// reading instead, see below). A nested path reads its container: an absent or null
// container reads as its seed, a usable one by key, and anything else (a string, an array) as absent.
function readHeld(holder: object | null | undefined, path: SetPath): FieldValue {
    if (!holder) {
        return { had: false }
    }
    const { container, key } = slotOf(path)
    let value: unknown
    if (container === null) {
        value = fieldsView(holder)[key]
    } else {
        const box = fieldsView(holder)[container]
        if (box === undefined || box === null) {
            value = freshSeed(container)[key]
        } else if (isUsableContainer(box)) {
            value = box[key]
        } else {
            return { had: false }
        }
    }
    const facts = factsOf(path)
    if (facts.keepForeign === true) {
        // Classified by the stored form (what a save keeps), so every reading is one the history parser accepts. A
        // value `toPlainJson` refuses (a bigint or a cycle) reads as absent.
        let plain: JsonValue | undefined
        try {
            plain = toPlainJson(value)
        } catch {
            plain = undefined
        }
        if (plain === undefined) {
            return { had: false }
        }
        return valueMatchesKind(path, plain) ? { had: true, value: plain } : { had: 'foreign', value: plain }
    }
    // The reader copies a bias list and never normalizes it: a value that is not strictly of the path's kind (a `null`
    // cell, a non-finite number, a 3-tuple, a non-array, a string on a number path) reads as absent, so no edit of it is
    // ever built.
    return valueMatchesKind(path, value) ? { had: true, value: cloneValue(value) } : { had: false }
}

// The stored list at a holder's property: an array as it is, an absent value (undefined or null) as an empty list, and
// anything else as null (a list the writers cannot edit).
export function listOfHolder(holder: object, property: string): unknown[] | null {
    const stored = fieldsView(holder)[property]
    if (stored === undefined || stored === null) {
        return []
    }
    return Array.isArray(stored) ? stored : null
}

// The raw stored value of a holder's list property as a plain JSON copy (the copy the save codec writes), with whether
// the property holds anything; null when the value has no JSON form.
function rawListOf(holder: object, property: string): { present: boolean; value: JsonValue | undefined } | null {
    const stored = fieldsView(holder)[property]
    if (stored === undefined) {
        return { present: false, value: undefined }
    }
    try {
        const value = toPlainJson(stored)
        return value === undefined ? null : { present: true, value }
    } catch {
        return null
    }
}

// The property of an object list on one kind of holder, or null when the list has no row there.
function listPropertyOf(list: ObjListName, kind: 'character' | 'chat' | 'module'): string | null {
    const row: ObjHolderRow | undefined = OBJ_LIST_HOLDERS[list]
    return row?.[kind] ?? null
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function createLiveReader(target: LiveTarget): LiveReader {
    const { character: live, chat } = target
    const kind = chat ? 'chat' : 'character'
    return {
        // A chat owner reads the chat's list and never the character's.
        objList(list) {
            const property = listPropertyOf(list, kind)
            return property === null ? null : listOfHolder(chat ?? live, property)
        },
        objListRaw(list) {
            const property = listPropertyOf(list, kind)
            return property === null ? null : rawListOf(chat ?? live, property)
        },
        prop(name) {
            const row: ObjPropRow | undefined = OBJ_PROPS[name]
            if (!row || !row.holders.includes(kind)) {
                return null
            }
            const stored = fieldsView(live)[name]
            if (stored === undefined) {
                return { had: false }
            }
            if (!isJsonObject(stored)) {
                return null
            }
            try {
                const copy = toPlainJson(stored)
                return isJsonObject(copy) ? { had: true, value: copy as ObjEntry } : null
            } catch {
                return null
            }
        },
        // A path no holder of this reader holds reads as absent; a value of the wrong type reads as absent too.
        field(path): FieldValue {
            if (isHeldBy(path, 'character')) {
                return readHeld(live, path)
            }
            return isHeldBy(path, 'chat') ? readHeld(chat, path) : { had: false }
        },
        greetings() {
            return Array.isArray(live.alternateGreetings) ? live.alternateGreetings : null
        },
        fmIndex(chatId) {
            const found = uniqueChatById(live.chats, chatId)
            return found ? fmValueOf(found) : null
        },
        text(target) {
            return rewritableTextAt({ kind: 'character', source: live }, target)
        },
        assetRows(array) {
            if (array === 'assets') {
                return null
            }
            // An absent or null character asset list reads as an empty one, as the classic panel's `??= []` treats it; the
            // emotion list keeps the strict read.
            const stored: unknown = live[array]
            return array === 'additionalAssets' && (stored === undefined || stored === null) ? [] : rowsOfList(stored)
        },
        folderValue() {
            return live.extentions?.[ASSET_FOLDER_KEY]
        },
        portrait() {
            return readPortrait(live)
        },
        pngExif() {
            return readPngExif(live)
        },
    }
}

// A character's portrait as plain copies: the image and the alternates field by field. An image that is not a string, or
// alternates that are not an array of rows with exactly the four string keys, are unreadable (null): Studio never edits them.
function readPortrait(live: character): PortraitValue | null {
    const fields = fieldsView(live)
    const image = fields.image
    const alternates = fields.ccAssets
    let imageValue: PortraitValue['image']
    if (image === undefined) {
        imageValue = { had: false }
    } else if (typeof image === 'string') {
        imageValue = { had: true, value: image }
    } else {
        return null
    }
    if (alternates === undefined) {
        return { image: imageValue, alternates: { had: false } }
    }
    if (!Array.isArray(alternates)) {
        return null
    }
    const rows: PortraitRow[] = []
    for (const row of alternates as unknown[]) {
        if (!isJsonObject(row) || Object.keys(row).length !== 4) {
            return null
        }
        const { type, uri, name, ext } = row
        if (typeof type !== 'string' || typeof uri !== 'string' || typeof name !== 'string' || typeof ext !== 'string') {
            return null
        }
        rows.push({ type, uri, name, ext })
    }
    return { image: imageValue, alternates: { had: true, rows } }
}

// The map the PNG text notes are kept in: absent, or a plain object under a plain-object `extentions`. A map or an
// `extentions` of any other shape is unreadable, so no write ever assigns into a value that is not an object.
function readPngExif(live: character): ExifValue | null {
    const extentions: unknown = live.extentions
    if (extentions === undefined || extentions === null) {
        return { had: false }
    }
    if (!isJsonObject(extentions)) {
        return null
    }
    const stored = extentions.pngExif
    if (stored === undefined) {
        return { had: false }
    }
    if (!isJsonObject(stored)) {
        return null
    }
    try {
        const copy = toPlainJson(stored)
        return copy === undefined ? null : { had: true, value: copy }
    } catch {
        return null
    }
}

// The rows of an asset list when it is an array of string arrays, else null (an unreadable list is never edited).
function rowsOfList(value: unknown): readonly (readonly string[])[] | null {
    if (!Array.isArray(value)) {
        return null
    }
    return value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === 'string')) ? (value as string[][]) : null
}

// The reader of a module owner: asset rows of `assets`, the folder document under its prefixed key, and the module's
// own registry paths (the toggle definition and the S5 paths). A module has no first messages or chats.
export function createModuleLiveReader(module: RisuModule): LiveReader {
    return {
        objList(list) {
            const property = listPropertyOf(list, 'module')
            return property === null ? null : listOfHolder(module, property)
        },
        objListRaw(list) {
            const property = listPropertyOf(list, 'module')
            return property === null ? null : rawListOf(module, property)
        },
        // The list's property is not an own key, or holds `undefined`; a stored `null` is a property.
        objListAbsent(list) {
            const property = listPropertyOf(list, 'module')
            return property !== null && (!Object.hasOwn(module, property) || fieldsView(module)[property] === undefined)
        },
        prop: () => null,
        field: (path) => (isHeldBy(path, 'module') ? readHeld(module, path) : { had: false }),
        greetings: () => null,
        fmIndex: () => null,
        text(target) {
            return rewritableTextAt({ kind: 'module', source: module }, target)
        },
        assetRows(array) {
            return array === 'assets' ? rowsOfList(module.assets) : null
        },
        folderValue() {
            return module[ASSET_FOLDER_KEY]
        },
    }
}

// ---------------------------------------------------------------- op builders (edits)

export interface EditBuild {
    ok: true
    label: StepLabel
    ops: Op[]
    writes: WriteOp[]
    // Identifies a coalescible edit; null for add and delete.
    coalesceKey: string | null
    // A list edit that moves the context chat's first message, on a chat without a unique id, also sets `fmIndex` to
    // this value on `chats[chatPage]` (a delete passes the index the chat follows its text to). Null: no page write.
    pageFm: number | null
}

export type EditBuildResult = EditBuild | { ok: false; reason: 'precondition' | 'unchanged' }

// `coalesce: false` gives a step that never joins, and is never joined by, a neighbouring typing step. `true` joins
// by the path, and a string is the open-step key itself.
export function buildFieldEdit(path: SetPath, input: SetValue, live: LiveReader, coalesce: boolean | string = true): EditBuildResult {
    if (!valueMatchesKind(path, input)) {
        return { ok: false, reason: 'precondition' }
    }
    // A bias list is copied here, so no op, write or record holds the caller's array (a reactive proxy, or one the
    // classic editor mutates in place).
    const value = cloneValue(input)
    const before = live.field(path)
    // An absent required key cannot be put back by an undo (the builtin writers never delete it), so the edit is
    // refused before anything is written, marked or recorded.
    if (!before.had && !factsOf(path).editWhenAbsent) {
        return { ok: false, reason: 'precondition' }
    }
    if (before.had && valuesEqual(before.value, value)) {
        return { ok: false, reason: 'unchanged' }
    }
    const after: FieldValue = { had: true, value }
    const ops: Op[] = [{ op: 'set', path, before, after }]
    const writes: WriteOp[] = [{ op: 'set', path, value: after }]
    // An edit of the creator notes re-shows them in chat: when the quote was dismissed, the same step clears that
    // flag, so one undo restores both. A merge `textEdit` does not pass through this builder and leaves it alone.
    if (path === 'creatorNotes') {
        const dismissed = live.field('removedQuotes')
        if (dismissed.had && dismissed.value === true) {
            const cleared: FieldValue = { had: true, value: false }
            ops.push({ op: 'set', path: 'removedQuotes', before: dismissed, after: cleared })
            writes.push({ op: 'set', path: 'removedQuotes', value: cleared })
        }
    }
    return {
        ok: true,
        label: { kind: 'field', field: path },
        ops,
        writes,
        coalesceKey: typeof coalesce === 'string' ? coalesce : coalesce ? path : null,
        pageFm: null,
    }
}

// A whole-value edit that leaves the path "not set" (`{ had: false }`): one `set` op whose `after` is absent. Only a
// session-only path (no builtin holder) can be cleared; the session adapter decides whether its copy accepts the removal,
// and an absent value is already what is asked for (`unchanged`).
export function buildFieldClear(path: SetPath, live: LiveReader): EditBuildResult {
    if (factsOf(path).holders.length > 0) {
        return { ok: false, reason: 'precondition' }
    }
    const before = live.field(path)
    if (!before.had) {
        return { ok: false, reason: 'unchanged' }
    }
    const after: FieldValue = { had: false }
    return {
        ok: true,
        label: { kind: 'field', field: path },
        ops: [{ op: 'set', path, before, after }],
        writes: [{ op: 'set', path, value: after }],
        coalesceKey: null,
        pageFm: null,
    }
}

// A whole-value edit that leaves the path stored as a foreign `null` (an optional key switched off the way the classic
// page writes it): one `set` op whose `after` is that foreign reading. Only a session-only path that keeps foreign
// readings can take it; an adapter that refuses the write leaves the copy as it was, and a live value that already is
// `null` is already what is asked for (`unchanged`).
export function buildFieldNull(path: SetPath, live: LiveReader): EditBuildResult {
    const facts = factsOf(path)
    if (facts.holders.length > 0 || facts.keepForeign !== true) {
        return { ok: false, reason: 'precondition' }
    }
    const before = live.field(path)
    if (before.had === 'foreign' && before.value === null) {
        return { ok: false, reason: 'unchanged' }
    }
    const after: FieldValue = { had: 'foreign', value: null }
    return {
        ok: true,
        label: { kind: 'field', field: path },
        ops: [{ op: 'set', path, before, after }],
        writes: [{ op: 'set', path, value: after }],
        coalesceKey: null,
        pageFm: null,
    }
}

// The step part that moves the context chat (`chats[chatPage]`) to `after`: its `chatFm` op, the write when the chat
// has a unique id, and the page write when it has none (the op then records `chatId: null`, which an undo cannot
// replay). Null when the character has no context chat.
export function chatFmFollow(target: LiveTarget, after: number): { op: Op; write: WriteOp | null; pageFm: number | null } | null {
    const context = target.character.chats?.[target.character.chatPage]
    if (!context) {
        return null
    }
    const chatId = uniqueContextChatId(target, context)
    const next: FmValue = { had: true, value: after }
    return {
        op: { op: 'chatFm', chatId, before: fmValueOf(context), after: next },
        write: chatId === null ? null : { op: 'chatFm', chatId, value: next },
        pageFm: chatId === null ? after : null,
    }
}

// The id by which the context chat can be addressed: its own id when no other chat shares it, else null.
function uniqueContextChatId(target: LiveTarget, context: Chat): string | null {
    return context.id && uniqueChatById(target.character.chats, context.id) === context ? context.id : null
}

// The open chat a restore follows: by its unique id, or, without one, by the stored value (the commit then writes it by
// page index). Null when the character has no context chat.
export function restoreContextOf(target: LiveTarget): RestoreContext | null {
    const context = target.character.chats?.[target.character.chatPage]
    if (!context) {
        return null
    }
    const chatId = uniqueContextChatId(target, context)
    return chatId === null ? { chatId: null, fm: fmValueOf(context) } : { chatId }
}

// An append may make the stored index of a chat that reads as the default (an integer at or past the old length) name
// an appended entry. The step pins every such chat to -1, so the appended text never becomes its first message silently.
export function staleFmPin(target: LiveTarget | undefined, oldLength: number): { op: Op; write: WriteOp | null; pageFm: number | null } | null {
    if (!target) {
        return null
    }
    const context = target.character.chats?.[target.character.chatPage]
    if (!context || typeof context.fmIndex !== 'number' || !Number.isInteger(context.fmIndex) || context.fmIndex < oldLength) {
        return null
    }
    return chatFmFollow(target, -1)
}

// `target` is optional so that a caller with no chat context builds the bare insert; the service always passes it.
export function buildGreetingAdd(live: LiveReader, target?: LiveTarget): EditBuildResult {
    const list = live.greetings()
    if (list === null) {
        return { ok: false, reason: 'precondition' }
    }
    const index = list.length
    const ops: Op[] = [{ op: 'listInsert', index, value: '' }]
    const writes: WriteOp[] = [{ op: 'listInsert', index, value: '' }]
    const pin = staleFmPin(target, index)
    if (pin) {
        ops.push(pin.op)
        if (pin.write) {
            writes.push(pin.write)
        }
    }
    return { ok: true, label: { kind: 'greetingAdd' }, ops, writes, coalesceKey: null, pageFm: pin?.pageFm ?? null }
}

export function buildGreetingEdit(index: number, value: string, live: LiveReader): EditBuildResult {
    const list = live.greetings()
    const before = list?.[index]
    if (before === undefined) {
        return { ok: false, reason: 'precondition' }
    }
    if (before === value) {
        return { ok: false, reason: 'unchanged' }
    }
    return {
        ok: true,
        label: { kind: 'greetingEdit' },
        ops: [{ op: 'listSet', index, before, after: value }],
        writes: [{ op: 'listSet', index, value }],
        coalesceKey: `alternateGreetings:${index}`,
        pageFm: null,
    }
}

// One step with the removal and the follow of the context chat (`chats[chatPage]`) to the text it shows: an earlier
// entry moves it down one, its own entry sends it to the default first message, a later entry or a chat that already
// shows the default leaves it. Other chats are not adjusted. A context chat without a unique id is followed by index,
// and its op records `chatId: null`, which an undo cannot replay.
export function buildGreetingDelete(index: number, deletedId: string, target: LiveTarget, live: LiveReader): EditBuildResult {
    const list = live.greetings()
    const value = list?.[index]
    if (value === undefined) {
        return { ok: false, reason: 'precondition' }
    }
    const ops: Op[] = [{ op: 'listRemove', index, value, deletedId }]
    const writes: WriteOp[] = [{ op: 'listRemove', index }]
    let pageFm: number | null = null
    // The effective index is read before the removal; a stale stored value shows the default and gets no op.
    const context = target.character.chats?.[target.character.chatPage]
    const shown = context ? firstMessageIndexOf(target.character, context) : -1
    const nextShown = fmAfterRemove(shown, index)
    const follow = nextShown === shown ? null : chatFmFollow(target, nextShown)
    if (follow) {
        ops.push(follow.op)
        if (follow.write) {
            writes.push(follow.write)
        }
        pageFm = follow.pageFm
    }
    return { ok: true, label: { kind: 'greetingRemove' }, ops, writes, coalesceKey: null, pageFm }
}

// ---------------------------------------------------------------- write functions for writeLive*

// The one builtin-holder write of a set path: a value of the path's type is assigned under its property; an absent
// value deletes the key when the path's `absent` says so and leaves it otherwise. A foreign value (stored as a type the
// path does not hold) is put back as a plain copy. A value of the wrong type writes nothing, and the key is never
// written as `undefined`. A nested path writes inside its container: an absent value
// never creates or deletes the container, and a value of the right type creates a missing or unusable container from a
// fresh copy of its seed before assigning the key, leaving every other key of an existing container as it is.
function writeHeld(holder: object, path: SetPath, value: FieldValue): void {
    const fields = fieldsView(holder)
    const { container, key } = slotOf(path)
    if (!value.had) {
        if (factsOf(path).absent === 'delete') {
            if (container === null) {
                delete fields[key]
            } else if (isUsableContainer(fields[container])) {
                delete (fields[container] as Record<string, unknown>)[key]
            }
        }
    } else if (value.had === 'foreign' || valueMatchesKind(path, value.value)) {
        // A foreign write puts the stored value back as a fresh plain copy, never the record's own object; a bias list
        // is assigned as a plain array copy: the classic editor binds its rows in place, so the stored step must never
        // share them.
        const written = value.had === 'foreign' ? toPlainJson(value.value) : cloneValue(value.value)
        if (written === undefined) {
            return
        }
        if (container === null) {
            fields[key] = written
            return
        }
        if (!isUsableContainer(fields[container])) {
            fields[container] = freshSeed(container)
        }
        ;(fields[container] as Record<string, unknown>)[key] = written
    }
}

function setCharacterField(live: character, path: SetPath, value: FieldValue): void {
    if (isHeldBy(path, 'character')) {
        writeHeld(live, path, value)
    }
}

function setFm(chat: Chat, value: FmValue): void {
    if (value.had) {
        chat.fmIndex = value.value
    } else {
        delete chat.fmIndex
    }
}

// What an asset write adds to the owner write, beside the planned writes. The folder document is the result of
// applying the plan's folder ops to the value stored now (computed before anything is written); the retained
// recompute reads the field's present value inside the write and decides what the field becomes.
export interface AssetWriteExtras {
    folder: { kind: 'keep' } | { kind: 'set'; doc: unknown } | { kind: 'remove' }
    retained: ((existing: unknown) => RetainedResult) | null
}

// An identity cast giving a holder string-keyed access, used by the registry text writes and by the set-path reader and
// writers. The holder is a character, a module or one of their entries; each caller checks the slot type it needs.
function fieldsView(holder: object): Record<string, unknown> {
    return holder as Record<string, unknown>
}

function assignIfString(holder: object | null | undefined, field: string, value: string): void {
    if (holder) {
        const fields = fieldsView(holder)
        if (typeof fields[field] === 'string') {
            fields[field] = value
        }
    }
}

// A `textSet` on a registry text of the live character: the whole value the plan computed, assigned in place where
// the slot holds a string. It creates no container. A target the history router sends to a `set` (the text fields) or
// a `listSet` (the first message entries) is never written here.
function writeCharacterText(live: character, target: string, value: string): void {
    const parsed = parseTargetPath('character', target)
    if (parsed === null || 'greeting' in parsed) {
        return
    }
    if (textFieldOf(target) !== null) {
        return
    }
    if ('trigger' in parsed) {
        assignIfString(live.triggerscript?.[parsed.trigger]?.[parsed.section]?.[parsed.entry], parsed.field, value)
    } else if ('entry' in parsed) {
        assignIfString((parsed.entry === 'lore' ? live.globalLore : live.customscript)?.[parsed.index], parsed.field, value)
    } else if ('nested' in parsed) {
        assignIfString(live[parsed.nested], parsed.field, value)
    } else {
        assignIfString(live, parsed.field, value)
    }
}

// Rows of a character's asset lists, in place: the character is marked by the write call that wraps this.
function editCharacterRows(live: character, write: Extract<WriteOp, { op: 'assetRowRemove' | 'assetRowInsert' | 'assetRowSet' }>): void {
    if (write.array === 'assets') {
        return
    }
    // The list holds rows of strings; a row that came from a plan has exactly the cells the list's rows have.
    const rows: unknown[] | undefined = live[write.array]
    if (!Array.isArray(rows)) {
        // An insert into an absent or null asset list creates it by assigning the finished array. The local array is never
        // touched again: a reactive proxy keeps a stale length for a raw array assigned into it, so later writes re-read
        // the list through the character.
        const stored: unknown = live[write.array]
        if (write.op === 'assetRowInsert' && write.array === 'additionalAssets' && (stored === undefined || stored === null)) {
            const created: string[][] = []
            created.splice(write.index, 0, [...write.tuple])
            // The list's rows are `[name, path, ext]`; a plan's tuple has the list's own cells.
            live.additionalAssets = created as [string, string, string][]
        }
        return
    }
    if (write.op === 'assetRowRemove') {
        rows.splice(write.index, 1)
    } else if (write.op === 'assetRowInsert') {
        rows.splice(write.index, 0, [...write.tuple])
    } else {
        rows[write.index] = [...write.after]
    }
}

// One portrait write, in place: `image` and `ccAssets` are set or deleted as the op's `after` says, the alternates as fresh
// plain rows; the exif map is set (creating `extentions` only to hold it) or deleted when the op carries the pair. No other
// key of the character or of `extentions` changes, so the folder document that lives there stays as it is.
function writeCharacterPortrait(live: character, write: PortraitOp): void {
    const fields = fieldsView(live)
    const { image, alternates } = write.after
    if (image.had) {
        fields.image = image.value
    } else {
        delete fields.image
    }
    if (alternates.had) {
        fields.ccAssets = alternates.rows.map((row) => ({ type: row.type, uri: row.uri, name: row.name, ext: row.ext }))
    } else {
        delete fields.ccAssets
    }
    if (write.pngExif === undefined) {
        return
    }
    const exif = write.pngExif.after
    if (!exif.had) {
        if (isJsonObject(live.extentions)) {
            delete live.extentions.pngExif
        }
        return
    }
    const copy = toPlainJson(exif.value)
    if (copy === undefined) {
        return
    }
    if (live.extentions === undefined || live.extentions === null) {
        live.extentions = {}
    }
    if (isJsonObject(live.extentions)) {
        live.extentions.pngExif = copy
    }
}

function writeCharacterFolder(live: character, folder: AssetWriteExtras['folder']): void {
    if (folder.kind === 'set') {
        // `extentions` is created only when a document must be written and none exists.
        live.extentions ??= {}
        live.extentions[ASSET_FOLDER_KEY] = folder.doc
    } else if (folder.kind === 'remove' && live.extentions) {
        delete live.extentions[ASSET_FOLDER_KEY]
    }
}

type TextEdit = { holder: Record<string, unknown>; key: string; text: string }

// The single text by which `next` differs from `live`, or null. Both trees must have the same container kinds, array
// lengths and keys in the same order, and exactly one leaf may differ, a string on both sides under a key other than
// `id`, which names a row. Assigning that text alone then gives the serialised value of a whole write. Anything else,
// structural changes above all, must replace the value: matching rows by position would let text held in one row
// reach another.
function oneTextEdit(live: unknown, next: JsonValue): TextEdit | null {
    const found: TextEdit[] = []
    const matches = (a: unknown, b: unknown): boolean => {
        if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
            return Object.is(a, b)
        }
        if (Array.isArray(a) !== Array.isArray(b) || (Array.isArray(a) && Array.isArray(b) && a.length !== b.length)) {
            return false
        }
        const from = a as Record<string, unknown>
        const to = b as Record<string, unknown>
        const keys = Object.keys(from)
        const nextKeys = Object.keys(to)
        return keys.length === nextKeys.length && keys.every((key, i) => {
            if (key !== nextKeys[i]) {
                return false
            }
            const before = from[key]
            const after = to[key]
            if (typeof before === 'string' && typeof after === 'string') {
                if (before === after) {
                    return true
                }
                if (key === 'id' || found.length > 0) {
                    return false
                }
                found.push({ holder: from, key, text: after })
                return true
            }
            return matches(before, after)
        })
    }
    return matches(live, next) && found.length === 1 ? found[0] : null
}

// One obj write on a live holder (a character or a chat), in place. Every list is re-read through its property at the
// moment of use and never held as a local array: a reactive proxy keeps a stale length for a raw array assigned into
// it. An absent list is created by assigning the finished array; a stored non-list is written only by an
// `objListSet`, which replaces the whole property value.
function writeObjInPlace(holder: object, kind: 'character' | 'chat', write: ObjWrite): void {
    const fields = fieldsView(holder)
    if (write.op === 'propSet') {
        if (kind !== 'character' || !Object.hasOwn(OBJ_PROPS, write.prop)) {
            return
        }
        if (!write.value.had) {
            delete fields[write.prop]
        } else {
            const copy = toPlainJson(write.value.value)
            if (copy !== undefined) {
                fields[write.prop] = copy
            }
        }
        return
    }
    if (write.op === 'propField') {
        const target = fields[write.prop]
        // Set in place: the property object and its other keys are never replaced.
        if (kind !== 'character' || !Object.hasOwn(OBJ_PROPS, write.prop) || !isJsonObject(target)) {
            return
        }
        if (!write.value.had) {
            delete target[write.key]
        } else {
            const copy = toPlainJson(write.value.value)
            if (copy !== undefined) {
                // A one-text edit keeps every object of the value, so only the readers of that text see a change.
                const edit = oneTextEdit(target[write.key], copy)
                if (edit === null) {
                    target[write.key] = copy
                } else {
                    edit.holder[edit.key] = edit.text
                }
            }
        }
        return
    }
    if (write.op === 'objListSet') {
        // Decided before the stored-non-list early return below: this write is the one that replaces such a value.
        const replaced = listPropertyOf(write.list, kind)
        const copy = replaced === null ? undefined : toPlainJson(write.value)
        if (replaced !== null && copy !== undefined) {
            fields[replaced] = copy
        }
        return
    }
    const property = listPropertyOf(write.list, kind)
    if (property === null || listOfHolder(holder, property) === null) {
        return
    }
    if (write.op === 'objInsert') {
        const copy = toPlainJson(write.entry)
        if (copy === undefined) {
            return
        }
        if (!Array.isArray(fields[property])) {
            const created: unknown[] = []
            created.splice(write.index, 0, copy)
            fields[property] = created
        } else {
            ;(fields[property] as unknown[]).splice(write.index, 0, copy)
        }
    } else if (write.op === 'objRemove') {
        if (Array.isArray(fields[property])) {
            ;(fields[property] as unknown[]).splice(write.index, 1)
        }
    } else {
        const list = fields[property]
        const element = Array.isArray(list) ? list[write.index] : undefined
        if (!isJsonObject(element) || !Object.hasOwn(OBJ_LIST_FIELDS[write.list].fields, write.field)) {
            return
        }
        if (!write.value.had) {
            delete element[write.field]
        } else {
            const copy = toPlainJson(write.value.value)
            if (copy !== undefined) {
                element[write.field] = copy
            }
        }
    }
}

// The body of the one `writeLiveCharacter` call of a character owner's action.
export function applyCharacterWrites(live: character | groupChat, writes: readonly WriteOp[], pageFm: number | null, extras?: AssetWriteExtras): void {
    if (live.type === 'group') {
        return
    }
    let emotionRemoved = false
    let folderWritten = false
    // Rows first, then the folder document, then the rest; the folder document is written once, from its result.
    for (const write of extras ? orderAssetWrites(writes) : writes) {
        if (extras && !folderWritten && write.op !== 'assetRowRemove' && write.op !== 'assetRowInsert' && write.op !== 'assetRowSet' && write.op !== 'portraitSet') {
            writeCharacterFolder(live, extras.folder)
            folderWritten = true
        }
        switch (write.op) {
            case 'assetRowRemove':
            case 'assetRowInsert':
            case 'assetRowSet':
                editCharacterRows(live, write)
                // A removed or re-pointed emotion row invalidates the cached resolved path.
                if (write.array === 'emotionImages' && (write.op === 'assetRowRemove' || (write.op === 'assetRowSet' && write.before[1] !== write.after[1]))) {
                    emotionRemoved = true
                }
                break
            case 'textSet':
                writeCharacterText(live, write.target, write.value)
                break
            case 'assetFolderSet':
            case 'assetFolderOrder':
                break
            case 'portraitSet':
                writeCharacterPortrait(live, write)
                break
            case 'set':
                setCharacterField(live, write.path, write.value)
                break
            case 'listSet':
                live.alternateGreetings[write.index] = write.value
                break
            case 'listInsert':
                live.alternateGreetings.splice(write.index, 0, write.value)
                break
            case 'listRemove':
                live.alternateGreetings.splice(write.index, 1)
                break
            case 'chatFm': {
                const chat = uniqueChatById(live.chats, write.chatId)
                if (chat) {
                    setFm(chat, write.value)
                }
                break
            }
            case 'objInsert':
            case 'objRemove':
            case 'objSet':
            case 'propSet':
            case 'propField':
            case 'objListSet':
                writeObjInPlace(live, 'character', write)
                break
        }
    }
    if (extras) {
        // A plan with only row writes reaches the folder document here.
        if (!folderWritten) {
            writeCharacterFolder(live, extras.folder)
        }
        if (extras.retained) {
            writeRetained(live, extras.retained(live[ASSET_RETAINED_KEY]))
        }
    }
    if (emotionRemoved) {
        clearCharEmotionCache(live.chaId)
    }
    if (pageFm !== null) {
        const page = live.chats?.[live.chatPage]
        if (page) {
            page.fmIndex = pageFm
        }
    }
}

// Sets the retained field as a new value, removes it, or leaves it; never writes `undefined` under the key.
function writeRetained(owner: { [ASSET_RETAINED_KEY]?: unknown }, result: RetainedResult): void {
    if (result.kind === 'set') {
        owner[ASSET_RETAINED_KEY] = result.value
    } else if (result.kind === 'remove') {
        delete owner[ASSET_RETAINED_KEY]
    }
}

// The one assignment of a module owner's asset write: a new module object with the rows (a new array), the folder
// document and the retained field set from this write, and the texts the plan edits. The live module is not touched.
export function buildWrittenModule(live: RisuModule, writes: readonly WriteOp[], extras: AssetWriteExtras): RisuModule {
    const next: RisuModule = { ...live }
    let rows: string[][] | null = null
    // Each touched obj list is one new array, filled from the live list on the first obj write of the call. The elements
    // made in this call (inserted copies and element copies) are tracked by identity, never by index: inserts and
    // removes of the same batch shift indexes.
    const objLists = new Map<string, unknown[]>()
    const ownElements = new Set<object>()
    // The properties a `created` remove undid: such a property is deleted again when its list ends empty.
    const createdProps = new Set<string>()
    // The properties a list replacement wrote, by value. A property in this map reads through its replaced value, so a
    // later list op of the same call seeds from it (an empty list) or skips it (a stored non-list).
    const replaced = new Map<string, unknown>()
    // A stored non-list (the repair-needed shape) is never edited by a list op: its writes are skipped.
    const objListOf = (property: string): unknown[] | null => {
        let list = objLists.get(property)
        if (!list) {
            let stored: unknown[] | null
            if (replaced.has(property)) {
                const value = replaced.get(property)
                stored = Array.isArray(value) ? value : null
            } else {
                stored = listOfHolder(live, property)
            }
            if (stored === null) {
                return null
            }
            list = [...stored]
            objLists.set(property, list)
        }
        return list
    }
    for (const write of orderAssetWrites(writes)) {
        if (write.op === 'assetRowRemove' || write.op === 'assetRowInsert' || write.op === 'assetRowSet') {
            if (write.array !== 'assets') {
                continue
            }
            rows ??= (live.assets ?? []).map((row) => [...row])
            if (write.op === 'assetRowRemove') {
                rows.splice(write.index, 1)
            } else if (write.op === 'assetRowInsert') {
                rows.splice(write.index, 0, [...write.tuple])
            } else {
                rows[write.index] = [...write.after]
            }
        } else if (write.op === 'objListSet') {
            const property = listPropertyOf(write.list, 'module')
            const copy = property === null ? undefined : toPlainJson(write.value)
            if (property !== null && copy !== undefined) {
                // Earlier edits of this call to the property are superseded by the replacement.
                objLists.delete(property)
                createdProps.delete(property)
                replaced.set(property, copy)
            }
        } else if (write.op === 'objInsert' || write.op === 'objRemove' || write.op === 'objSet') {
            const property = listPropertyOf(write.list, 'module')
            if (property === null) {
                continue
            }
            const list = objListOf(property)
            if (list === null) {
                continue
            }
            if (write.op === 'objInsert') {
                const copy = toPlainJson(write.entry)
                if (copy !== undefined) {
                    if (typeof copy === 'object' && copy !== null) {
                        ownElements.add(copy)
                    }
                    list.splice(write.index, 0, copy)
                }
            } else if (write.op === 'objRemove') {
                list.splice(write.index, 1)
                if (write.created === true) {
                    createdProps.add(property)
                }
            } else {
                const element = list[write.index]
                if (!isJsonObject(element) || !Object.hasOwn(OBJ_LIST_FIELDS[write.list].fields, write.field)) {
                    continue
                }
                let target = element
                if (!ownElements.has(element)) {
                    target = { ...element }
                    ownElements.add(target)
                    list[write.index] = target
                }
                if (!write.value.had) {
                    delete target[write.field]
                } else {
                    const copy = toPlainJson(write.value.value)
                    if (copy !== undefined) {
                        target[write.field] = copy
                    }
                }
            }
        } else if (write.op === 'textSet') {
            writeModuleText(next, write.target, write.value)
        } else if (write.op === 'set' && isHeldBy(write.path, 'module')) {
            // A foreign write puts the stored value back, a value of the path's type is assigned, and anything else deletes
            // the key on the copy when the path's `absent` says delete; the live module is never written.
            const fields = fieldsView(next)
            if (write.value.had === 'foreign') {
                // A foreign write puts the stored value back as a fresh plain copy, never the record's own object.
                fields[propertyOf(write.path)] = toPlainJson(write.value.value)
            } else if (write.value.had && valueMatchesKind(write.path, write.value.value)) {
                fields[propertyOf(write.path)] = cloneValue(write.value.value)
            } else if (factsOf(write.path).absent === 'delete') {
                delete fields[propertyOf(write.path)]
            }
        }
    }
    for (const [property, list] of objLists) {
        if (createdProps.has(property) && list.length === 0) {
            delete fieldsView(next)[property]
        } else {
            fieldsView(next)[property] = list
        }
    }
    for (const [property, value] of replaced) {
        if (!objLists.has(property)) {
            fieldsView(next)[property] = value
        }
    }
    if (rows) {
        // The rows are fresh copies, so the list can hold them as they are; a plain array here would put the whole
        // list into the reactive graph.
        next.assets = toAssetList(rows as AssetTuple[])
    }
    if (extras.folder.kind === 'set') {
        next[ASSET_FOLDER_KEY] = extras.folder.doc
    } else if (extras.folder.kind === 'remove') {
        delete next[ASSET_FOLDER_KEY]
    }
    if (extras.retained) {
        writeRetained(next, extras.retained(live[ASSET_RETAINED_KEY]))
    }
    return next
}

function replaceAt<T>(list: readonly T[], at: number, item: T): T[] {
    return list.map((current, index) => (index === at ? item : current))
}

function withField<T extends object>(source: T, field: string, value: unknown): T {
    const copy = { ...source }
    fieldsView(copy)[field] = value
    return copy
}

function holdsString(holder: object, field: string): boolean {
    return typeof fieldsView(holder)[field] === 'string'
}

// A `textSet` on a registry text of the module under construction. Every container on the path (the list, the entry,
// the trigger's section array and leaf) is replaced by a copy taken from `next`, never from the live module, so
// several writes into one list compose; the live module is not touched. A slot that holds no string is left alone,
// and so is `cjs` (flag-only).
function writeModuleText(next: RisuModule, target: string, value: string): void {
    const parsed = parseTargetPath('module', target)
    if (parsed === null) {
        return
    }
    if ('trigger' in parsed) {
        const list = next.trigger
        const entry = list?.[parsed.trigger]
        const group = entry?.[parsed.section]
        const leaf = group?.[parsed.entry]
        if (list && entry && group && leaf && holdsString(leaf, parsed.field)) {
            const leafCopy = withField(leaf, parsed.field, value)
            next.trigger = replaceAt(list, parsed.trigger, withField(entry, parsed.section, replaceAt(group, parsed.entry, leafCopy)))
        }
    } else if ('entry' in parsed) {
        if (parsed.entry === 'lore') {
            const list = next.lorebook
            const entry = list?.[parsed.index]
            if (list && entry && holdsString(entry, parsed.field)) {
                next.lorebook = replaceAt(list, parsed.index, withField(entry, parsed.field, value))
            }
        } else {
            const list = next.regex
            const entry = list?.[parsed.index]
            if (list && entry && holdsString(entry, parsed.field)) {
                next.regex = replaceAt(list, parsed.index, withField(entry, parsed.field, value))
            }
        }
    } else if ('field' in parsed && !('nested' in parsed) && parsed.field === 'backgroundEmbedding' && typeof next.backgroundEmbedding === 'string') {
        next.backgroundEmbedding = value
    }
}

// Called once after a module slot is replaced. The production port resets the `getModules` memo and tells module
// screens, as the module loader does; it is injected because `process/modules` cannot be imported from here without a
// cycle.
export type ModuleSlotReplaced = () => void

// Replaces a module slot: one assignment, then the port. Every Studio module write goes through it.
function replaceModuleSlot(index: number, next: RisuModule, replaced: ModuleSlotReplaced | undefined): void {
    DBState.db.modules[index] = next
    replaced?.()
}

// Assigns the first holder's slot of the id in the database once, found again by id at write time. Refuses (writes
// nothing) when no slot holds the id or the first holder is a stub.
export function writeLiveModule(moduleId: string, build: (live: RisuModule) => RisuModule, replaced?: ModuleSlotReplaced): boolean {
    const slots = moduleSlotsWithId(DBState.db.modules, moduleId)
    if (slots.length === 0 || isModuleStub(slots[0].module)) {
        return false
    }
    replaceModuleSlot(slots[0].index, build(slots[0].module as RisuModule), replaced)
    return true
}

// The body of the one `writeLiveChat` call of a chat owner's action: the set paths the chat holds.
export function applyChatWrites(live: Chat, writes: readonly WriteOp[]): void {
    for (const write of writes) {
        if (write.op === 'set' && isHeldBy(write.path, 'chat')) {
            writeHeld(live, write.path, write.value)
        } else if (write.op === 'objInsert' || write.op === 'objRemove' || write.op === 'objSet' || write.op === 'objListSet') {
            writeObjInPlace(live, 'chat', write)
        }
    }
}

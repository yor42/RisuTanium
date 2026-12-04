/**
 * The kind of an Iris suggestion that edits one list of the open character (lorebook, regex scripts or alternate
 * greetings). A leaf: it holds types and one type guard and imports no value, so the card, the session and the apply
 * branch can tell the kind apart without loading the planner or the Studio history graph.
 *
 * A proposal holds plain frozen data only: each target is named by what it looked like when it was read (its index, its
 * id and its canonical JSON), never by a live row.
 */

export type IrisListName = 'globalLore' | 'customscript' | 'alternateGreetings'
export type IrisListOp = 'add' | 'change' | 'delete' | 'move'

/** The lore settings Iris may set. */
export type IrisLoreField = 'comment' | 'key' | 'secondkey' | 'content' | 'alwaysActive' | 'selective' | 'insertorder' | 'useRegex'
export type IrisLoreValues = {
    comment: string
    key: string
    secondkey: string
    content: string
    alwaysActive: boolean
    selective: boolean
    insertorder: number
    useRegex: boolean
}
export type IrisLoreSet = Partial<IrisLoreValues>

/** What a stored field held: absent, or a value. */
export type IrisReading = { had: false } | { had: true, value: string | number | boolean }
export type IrisLoreBefore = Partial<Record<IrisLoreField, IrisReading>>

/**
 * The regex settings Iris may set. `flag` set to a text sets the flag text and turns custom flags on; `null` turns custom
 * flags off and keeps the stored flag text.
 */
export type IrisRegexField = 'comment' | 'in' | 'out' | 'type' | 'flag'
export type IrisRegexSet = { comment?: string, in?: string, out?: string, type?: string, flag?: string | null }
export type IrisRegexValues = { comment: string, in: string, out: string, type: string, flag: string | null }
export type IrisRegexBefore = { comment?: string, in?: string, out?: string, type?: string, flag?: IrisReading, ableFlag?: IrisReading }

/**
 * A lore row as read: its position, its unique id when exactly one row held it, its canonical JSON and how many rows of the
 * list were equal to it. `key` is the folder key of a folder row that exactly one folder row held (the folder's identity,
 * for internal use only: no text that leaves the proposal may show it), and null for every other row.
 */
export type IrisLoreTarget = { index: number, id: string | null, json: string, twins: number, key: string | null }
/** A regex row as read: its position, its canonical JSON and how many rows of the list were equal to it. */
export type IrisRegexTarget = { index: number, json: string, twins: number }

export type IrisListSize = { chars: number, lines: number }

/** One value of a card row. `afterFull` marks the After text that the card never collapses (a regex script). */
export type IrisListCardSetting = {
    title: string
    before: string | null
    after: string | null
    beforeSize: IrisListSize
    afterSize: IrisListSize
    afterFull: boolean
}

/**
 * Where a row sits among the rows shown under one container. `folder` is the container's display name (empty for an
 * unnamed folder) and null only at the top level; `before` is the sibling shown directly after the row, null when it is last.
 */
export type IrisListPosition = { n: number, total: number, folder: string | null, top: boolean, before: { name: string, folder: boolean } | null }

/** What the card shows of one change. The full name stays here; `header` is the escaped, clipped name the row title shows. */
export type IrisListCardRow = {
    op: IrisListOp
    name: string
    header: string
    settings: readonly IrisListCardSetting[]
    from: IrisListPosition | null
    to: IrisListPosition | null
    /** Set on the row of a folder operation, whose name is a folder name. */
    folder?: true
}

type Base = {
    /** The one-line label that leaves the card: the operation and the normalised name. */
    label: string
    row: IrisListCardRow
}

/**
 * Where an added entry, a created folder or a moved row goes: the top level, a folder as it was read, or a folder an earlier
 * change of the same suggestion creates (named by that change's position, never by a key).
 */
export type IrisLoreDest = { kind: 'top' } | { kind: 'folder', target: IrisLoreTarget } | { kind: 'created', change: number }

export type IrisLoreChange = Base & (
    | { op: 'add', values: IrisLoreValues, into: IrisLoreDest }
    | { op: 'addFolder', name: string, ref: string | null, into: IrisLoreDest }
    | { op: 'change', target: IrisLoreTarget, set: IrisLoreSet, before: IrisLoreBefore }
    | { op: 'renameFolder', target: IrisLoreTarget, name: string, before: IrisReading }
    | { op: 'delete', target: IrisLoreTarget }
    | { op: 'deleteFolder', target: IrisLoreTarget }
    /** `into` is null when the move keeps the container the row is shown in; `anchorContainer` is the container the anchor was shown in. */
    | { op: 'move', target: IrisLoreTarget, container: string | null, anchor: IrisLoreTarget | null, anchorContainer: string | null, into: IrisLoreDest | null }
)

export type IrisRegexChange = Base & (
    | { op: 'add', values: IrisRegexValues }
    | { op: 'change', target: IrisRegexTarget, set: IrisRegexSet, before: IrisRegexBefore }
    | { op: 'delete', target: IrisRegexTarget }
    | { op: 'move', target: IrisRegexTarget, anchor: IrisRegexTarget | null }
)

/** A greeting is named by its index in the whole list, which the proposal also keeps. */
export type IrisGreetingChange = Base & (
    | { op: 'add', text: string }
    | { op: 'change', index: number, before: string, text: string }
    | { op: 'delete', index: number, before: string }
    | { op: 'move', index: number, before: string, anchor: number | null }
)

type ProposalBase = {
    id: string
    /** The Iris bucket of the character the proposal was made for. */
    key: string
    chaId: string
    characterName: string
    /** At most 20 outside sites the new texts add, and how many more links were left unnamed. */
    addedHosts: readonly string[]
    addedMore: number
}

export type IrisLoreProposal = ProposalBase & { list: 'globalLore', changes: readonly IrisLoreChange[] }
export type IrisRegexProposal = ProposalBase & { list: 'customscript', changes: readonly IrisRegexChange[] }
export type IrisGreetingProposal = ProposalBase & { list: 'alternateGreetings', changes: readonly IrisGreetingChange[], snapshot: readonly string[] }

export type IrisListProposal = IrisLoreProposal | IrisRegexProposal | IrisGreetingProposal

/** `list` is a property only a list proposal owns, so the guard never matches another kind of proposal. */
export function isListProposal(proposal: object): proposal is IrisListProposal {
    return 'list' in proposal
}

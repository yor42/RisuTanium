/**
 * The `steps` member of a scheduled run's record, of the entry of a waiting call, and of the turn that is imported from them:
 * how it is cut to fit each of them, and the reader a page rebuilds it with. Steps are the first thing to give way, so they
 * never cut or cost the reply, the tool report, the server rows or the call. It imports no platform module, so the Node runner
 * page and the attended page load it alike.
 */
import { escapeBidiControls } from '../../mcp/bidiEscape'
import { cutToCodePoints, STEP_NAME_MAX, STEP_SUMMARY_MAX, STEPS_MAX, turnBudget, turnBytes, type Step, type Turn } from '../conversations/conversationModel'
import type { PauseEntry } from './pausedCall'
import { HEADER_LINE_BYTES } from './schedTools'

/** What a run collected: the stored rows and the calls that have none. */
export type RunSteps = { rows: Step[], omitted: number }

export const NO_STEPS: RunSteps = { rows: [], omitted: 0 }

/** The member as a record holds it. */
export type StepsMember = { rows: Step[], omitted?: number }

/** The most bytes the member may take, in a record header and in the entry of a waiting call. */
export const STEPS_MEMBER_BYTES = 12 * 1024
/**
 * The most bytes the blob, tool report and server member of a waiting call may take with steps. The server takes 28 KiB; the
 * rest is what the landing record's `call` and `earlier` need inside its header line.
 */
export const ENTRY_GROUP_BYTES = 23 * 1024
/**
 * The most bytes a create or again request may take without its cards. With the largest cards it then still fits the
 * server's limit, and without them that of an older server.
 */
export const CREATE_REQUEST_BYTES = (256 + 16) * 1024
/** Kept free for the request's members beside the entry: the key or claim id, the generation and the hours. */
const CREATE_ENVELOPE_BYTES = 512
/** What `,"steps":` adds to the object that gets the member. */
const MEMBER_NAME_BYTES = 9

const OUTCOMES: readonly string[] = ['ran', 'denied', 'refused', 'error', 'stopped']
const VIAS: readonly string[] = ['dialog', 'grant', 'run', 'server', 'auto', 'auto-create']

function byteLength(text: string): number {
    return new TextEncoder().encode(text).length
}

const jsonBytes = (value: unknown): number => byteLength(JSON.stringify(value))

/** The steps of a run's earlier parts followed by a later part's: the first `STEPS_MAX` kept and the rest counted. */
export function addSteps(earlier: RunSteps, later: RunSteps): RunSteps {
    const rows = [...earlier.rows, ...later.rows]
    return { rows: rows.slice(0, STEPS_MAX), omitted: earlier.omitted + later.omitted + Math.max(0, rows.length - STEPS_MAX) }
}

/**
 * The longest start of the rows, with the others counted, whose member takes at most `budget` bytes; the count alone when no
 * row fits, and null when there is nothing to say or not even the count fits.
 */
function fitMember(steps: RunSteps, budget: number): StepsMember | null {
    for (let keep = steps.rows.length; keep >= 0; keep--) {
        const omitted = steps.omitted + steps.rows.length - keep
        if (keep === 0 && omitted === 0) {
            return null
        }
        const member: StepsMember = { rows: steps.rows.slice(0, keep), ...(omitted > 0 ? { omitted } : {}) }
        if (jsonBytes(member) <= budget) {
            return member
        }
    }
    return null
}

/**
 * A record header line that already fits, with `steps` added as the last member of its blob, cut to the member's limit and
 * the line's. The line as given when there is nothing to add or no room even for the count.
 */
export function withSteps(headerLine: string, steps: RunSteps): string {
    const member = fitMember(steps, Math.min(STEPS_MEMBER_BYTES, HEADER_LINE_BYTES - byteLength(headerLine) - MEMBER_NAME_BYTES))
    if (member === null) {
        return headerLine
    }
    const header = JSON.parse(headerLine) as { blob: Record<string, unknown> }
    header.blob.steps = member
    return JSON.stringify(header)
}

/**
 * The entry of a waiting call with `blob.steps`, cut so that the call can still wait: by the member's limit, by the size of
 * blob, tools and external together and by the size of the whole request. The entry as given when nothing can be added.
 */
export function withEntrySteps(entry: PauseEntry, steps: RunSteps): PauseEntry {
    const group = jsonBytes(entry.blob) + jsonBytes(entry.tools) + (entry.external === undefined ? 0 : jsonBytes(entry.external))
    const budget = Math.min(
        STEPS_MEMBER_BYTES,
        ENTRY_GROUP_BYTES - group - MEMBER_NAME_BYTES,
        CREATE_REQUEST_BYTES - CREATE_ENVELOPE_BYTES - jsonBytes(entry) - MEMBER_NAME_BYTES,
    )
    const member = fitMember(steps, budget)
    return member === null ? entry : { ...entry, blob: { ...entry.blob, steps: member } }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function cleanText(text: string, max: number): string {
    return cutToCodePoints(escapeBidiControls(text.replace(/[\u0000-\u001F]/g, '')), max)
}

function readRow(value: unknown): Step | null {
    if (!isRecord(value)) {
        return null
    }
    const { name, summary, outcome, via } = value
    if (typeof name !== 'string' || typeof summary !== 'string' || typeof outcome !== 'string' || !OUTCOMES.includes(outcome)) {
        return null
    }
    return {
        name: cleanText(name, STEP_NAME_MAX),
        summary: cleanText(summary, STEP_SUMMARY_MAX),
        outcome,
        ...(typeof via === 'string' && VIAS.includes(via) ? { via } : {}),
    }
}

/**
 * Rebuilds the member of a record field by field, so nothing but a step's name, summary, outcome and `via` is ever kept. A
 * row that cannot be read, and a row over `STEPS_MAX`, is counted instead. Null when the value is not the member's shape.
 */
export function readStepsMember(value: unknown): RunSteps | null {
    if (!isRecord(value) || !Array.isArray(value.rows)) {
        return null
    }
    const stored = value.omitted
    if (stored !== undefined && (typeof stored !== 'number' || !Number.isSafeInteger(stored) || stored < 0)) {
        return null
    }
    const rows: Step[] = []
    let omitted = typeof stored === 'number' ? stored : 0
    for (const each of value.rows as unknown[]) {
        const row = rows.length < STEPS_MAX ? readRow(each) : null
        if (row === null) {
            omitted += 1
        } else {
            rows.push(row)
        }
    }
    return { rows, omitted }
}

/** The turn with these steps and this count; with neither another step nor a count, the asked calls carry no mark. */
function withStepParts(turn: Turn, steps: readonly Step[], omitted: number): Turn {
    const next: Turn = { ...turn }
    delete next.steps
    delete next.stepsOmitted
    const others = omitted > 0 || steps.some((step) => step.asked !== true)
    if (steps.length > 0) {
        next.steps = others ? [...steps] : steps.map((step) => {
            const plain: Step = { ...step }
            delete plain.asked
            return plain
        })
    }
    if (omitted > 0) {
        next.stepsOmitted = omitted
    }
    return next
}

/**
 * The turn of an import with its steps giving way to its text: the steps after the first `askedCalls` leave from the end into
 * `stepsOmitted`, then the count itself, then the marks, until the turn meets `turnBytesLimit`. The first `askedCalls` steps are
 * the calls the run asked about and never leave here, marked or not. It runs before the turn is bounded, which cuts the text
 * before the steps. A turn that fits, or holds no steps and no count, is returned as given.
 */
export function fitTurnSteps(turn: Turn, turnBytesLimit: number, askedCalls = 0): Turn {
    const budget = turnBudget(turnBytesLimit)
    let steps = turn.steps ?? []
    let omitted = turn.stepsOmitted ?? 0
    if ((turn.steps === undefined && turn.stepsOmitted === undefined) || turnBytes(turn) <= budget) {
        return turn
    }
    // Text that is over the limit by itself needs no search: everything that can give way does.
    const bare = withStepParts(turn, steps.slice(0, askedCalls), 0)
    if (turnBytes(bare) > budget) {
        return bare
    }
    let next = turn
    while (turnBytes(next) > budget) {
        if (steps.length > askedCalls) {
            steps = steps.slice(0, -1)
            omitted += 1
        } else if (omitted > 0) {
            omitted = 0
        } else {
            break
        }
        next = withStepParts(turn, steps, omitted)
    }
    return next
}

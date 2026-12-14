// Literal fixtures of `risutaniumPersonaModules` for the persona module set tests. No app imports, so a test can load it
// before the feature exists. Each canonical literal equals what the writers produce (entries sorted by persona, refs
// sorted inside each entry).

export const PID_P = 'persona-p'
export const PID_Q = 'persona-q'
export const PID_R = 'persona-r'

/** Persona P holds m1; canonical. */
export const SET_P_M1 = { v: 1, sets: [{ persona: PID_P, modules: ['m1'] }] }

/** Persona Q holds m2; canonical. */
export const SET_Q_M2 = { v: 1, sets: [{ persona: PID_Q, modules: ['m2'] }] }

/** Persona R holds m3; canonical. */
export const SET_R_M3 = { v: 1, sets: [{ persona: PID_R, modules: ['m3'] }] }

/** Two personas, canonical order. */
export const SET_PQ = { v: 1, sets: [{ persona: PID_P, modules: ['m1'] }, { persona: PID_Q, modules: ['m2'] }] }

/** The same data as SET_PQ in a different entry and ref order: readable, never written by a writer. */
export const SET_PQ_UNSORTED = { v: 1, sets: [{ persona: PID_Q, modules: ['m2'] }, { persona: PID_P, modules: ['m9', 'm1'] }] }

/** SET_PQ_UNSORTED after one writer pass over an unrelated no-op: canonical form. */
export const SET_PQ_UNSORTED_CANONICAL = { v: 1, sets: [{ persona: PID_P, modules: ['m1', 'm9'] }, { persona: PID_Q, modules: ['m2'] }] }

/** Shapes v1 refuses. */
export const UNREADABLE_VALUES: ReadonlyArray<readonly [string, unknown]> = [
    ['string', 'sets'],
    ['number', 7],
    ['array', []],
    ['wrong v', { v: 2, sets: [] }],
    ['missing v', { sets: [] }],
    ['missing sets', { v: 1 }],
    ['sets not an array', { v: 1, sets: {} }],
    ['unknown root key', { v: 1, sets: [], extra: true }],
    ['unknown entry key', { v: 1, sets: [{ persona: PID_P, modules: [], extra: 1 }] }],
    ['missing persona', { v: 1, sets: [{ modules: [] }] }],
    ['missing modules', { v: 1, sets: [{ persona: PID_P }] }],
    ['empty persona', { v: 1, sets: [{ persona: '', modules: [] }] }],
    ['non-string persona', { v: 1, sets: [{ persona: 5, modules: [] }] }],
    ['persona too long', { v: 1, sets: [{ persona: 'x'.repeat(1025), modules: [] }] }],
    ['duplicate persona', { v: 1, sets: [{ persona: PID_P, modules: [] }, { persona: PID_P, modules: ['a'] }] }],
    ['modules not an array', { v: 1, sets: [{ persona: PID_P, modules: 'a' }] }],
    ['empty ref', { v: 1, sets: [{ persona: PID_P, modules: [''] }] }],
    ['non-string ref', { v: 1, sets: [{ persona: PID_P, modules: [1] }] }],
    ['ref too long', { v: 1, sets: [{ persona: PID_P, modules: ['x'.repeat(1025)] }] }],
    ['duplicate ref', { v: 1, sets: [{ persona: PID_P, modules: ['a', 'a'] }] }],
    ['too many refs', { v: 1, sets: [{ persona: PID_P, modules: Array.from({ length: 2001 }, (_, i) => `r${i}`) }] }],
]

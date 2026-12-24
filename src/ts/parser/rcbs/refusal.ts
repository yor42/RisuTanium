// A refusal is the engine path declining one render so the fork renders the whole text. It is a host-defined error:
// the SDK exports none, and every non-refusal throw counts as an engine error instead.
//
// The kind says why, the stage says where. Only the kinds in `CACHEABLE_KINDS` are remembered by the negative cache;
// every other kind depends on state that changes between two parses of the same text (the chat, the clock, a nested
// call in flight) and is decided again each time.
export type RefusalKind =
    | 'unsupported'
    | 'date-family'
    | 'write-not-allowed'
    | 'host-text'
    | 'kept-tag'
    | 're-entry'
    | 'no-chat'
    | 'engine'

export type RefusalStage = 'template' | 'ingress' | 'evaluation' | 'backstop' | 'engine'

export class HostRefusal extends Error {
    readonly kind: RefusalKind
    readonly stage: RefusalStage

    constructor(kind: RefusalKind, stage: RefusalStage) {
        super(`rcbs refusal: ${kind} at ${stage}`)
        this.name = 'HostRefusal'
        this.kind = kind
        this.stage = stage
    }
}

// The single list the negative cache consults.
export const CACHEABLE_KINDS: ReadonlySet<RefusalKind> = new Set<RefusalKind>(['engine', 'unsupported', 'write-not-allowed', 'kept-tag'])

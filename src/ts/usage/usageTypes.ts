/**
 * Normalised token usage of one provider response.
 * All fields are non-negative integers. `input` excludes cache reads and writes;
 * `output` includes reasoning and thought tokens.
 */
export interface TokenUsage {
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
}

/** The request modes a usage purpose can fall back to. Mirrors `ModelModeExtended`. */
export type UsageMode = 'model' | 'submodel' | 'memory' | 'emotion' | 'otherAx' | 'translate'

/** Persisted in ledger keys: the codes are never respelled; a new code is only added. */
export type UsagePurpose = 'chat' | 'utility' | 'hybrid' | 'plugin' | UsageMode

/** One settled request attempt. `reported` and `estimated` are never both set. */
export interface UsageEntry {
    modelKey: string
    purpose: UsagePurpose
    reported: TokenUsage | null
    estimated: { input: number, output: number } | null
}

/** What a provider call site sees: it reports each response's usage and flags a failed attempt. */
export interface UsageMeter {
    report(usage: TokenUsage): void
    markFailed(): void
}

/**
 * What a live streamed reply's requests produced and were answered with, kept to estimate every request when the server
 * reports no usage. `rounds` are the finished requests, `open` is whether a request is running, and `prefixLength` is the
 * length of the reply text in front of that request's own text.
 */
export interface UsageTrail {
    rounds: Array<{ output: string, answers: string[] }>
    open: boolean
    prefixLength: number
    /**
     * A request ended with tool calls, before any of them runs; `output` is what it produced. While no usage was
     * reported, the rough size of all finished requests goes to the attempt's progress call, so that a token limit sees it
     * before the tools of the round. It never waits and never throws.
     */
    noteToolRound(output: string): void
    /** The request after a tool round is open: the tool answers it carries and the reply text in front of its own. */
    noteFollowUp(answers: readonly string[], prefixLength: number): void
}

/** What the settling side sees: the sum of every report and the failed flag. */
export interface UsageMeterState extends UsageMeter {
    reported(): TokenUsage | null
    failed(): boolean
    trail?: UsageTrail
}

/**
 * Prices as decimal strings. A catalog price is USD per token; a user override
 * (`usagePriceOverrides`) is USD per 1M tokens. A missing field means unpriced.
 */
export interface PriceOverride {
    input?: string
    output?: string
    cacheRead?: string
    cacheWrite?: string
}

export type PriceSource = 'catalog' | 'override'

export type DecimalString = string

/** Months of usage statistics kept by the retention setting; an absent setting keeps every month. */
export type UsageRetentionMonths = 3 | 6 | 12 | 24

export interface CostResult {
    status: 'priced' | 'partial' | 'unpriced'
    /** Exact USD amount; absent when unpriced. For `partial` it covers only the priced kinds. */
    usd?: DecimalString
}

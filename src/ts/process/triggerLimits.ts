/**
 * How many nested runs a trigger may start through `runtrigger`,
 * `v2RunTrigger` and the `/trigger` command. A nested run beyond a limit is
 * skipped and the run that asked for it continues.
 *
 * A trigger without low-level access is held to the normal limit, as upstream:
 * the count covers the run's own calls in sequence as well as the count it
 * inherited, so a loop that starts more nested runs than the limit has its
 * later calls skipped. Every nested run, a low-level trigger's included,
 * advances that count, so a normal trigger later in the same run sees them.
 *
 * A low-level trigger is not held to that count (upstream leaves it
 * unbounded). It is bounded by depth instead, so a trigger that calls itself
 * cannot nest until the stack overflows and aborts the send, and by a total
 * over the whole top-level run, so a trigger that calls itself more than once
 * per level stops instead of running an exponential number of runs.
 */
export const NORMAL_NESTED_TRIGGER_LIMIT = 10
export const LOW_LEVEL_NESTED_TRIGGER_DEPTH = 100
export const LOW_LEVEL_NESTED_TRIGGER_TOTAL = 10000

/**
 * The nested runs started so far anywhere under one top-level run. Shared by
 * reference with every run nested under it.
 */
export type NestedRunBudget = { used: number }

/**
 * Whether a trigger may start one more nested run. `count` is the starting
 * run's normal count, `depth` how many runs deep that run is nested (0 for a
 * top-level run).
 */
export function mayStartNestedRun(lowLevelAccess: boolean, count: number, depth: number, budget: NestedRunBudget): boolean {
    if(lowLevelAccess){
        return depth < LOW_LEVEL_NESTED_TRIGGER_DEPTH && budget.used < LOW_LEVEL_NESTED_TRIGGER_TOTAL
    }
    return count < NORMAL_NESTED_TRIGGER_LIMIT
}

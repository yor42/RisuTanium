import { createYieldBudget, yieldToEventLoop, type YieldBudget } from "../storage/saveYield";

/**
 * A pass that runs several `triggerlua` effects gives the event loop one turn between two runs once this much time
 * has passed since the pass's first run started or since its last yield. Chains of short runs never yield.
 */
export const TRIGGER_LUA_YIELD_BUDGET_MS = 50

/**
 * A hidden page has nothing to paint or tap, and a hidden Android WebView can freeze in the middle of a yield, which
 * would stall a background send. The chain then continues as one task.
 */
function pageHidden(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden'
}

/**
 * The budget of one `runTrigger` pass. It is created at the pass's first `triggerlua` run, so its clock starts there.
 * Where `scheduler.yield` exists, `yieldToEventLoop` continues ahead of other default-priority tasks, which keeps the
 * window in which another writer can reach the chat as narrow as a yield can be; the fallbacks queue behind them.
 */
export function createTriggerLuaYield(): YieldBudget {
    return createYieldBudget({
        budgetMs: TRIGGER_LUA_YIELD_BUDGET_MS,
        yieldFn: yieldToEventLoop,
        skip: pageHidden,
    })
}

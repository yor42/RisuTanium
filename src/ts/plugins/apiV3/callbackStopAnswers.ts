/**
 * What a plugin callback answers once its host has stopped, attached to the callback itself. A plugin removes a
 * registration by handing back the same function, so the callback is never wrapped in another one.
 */
type StoppedAnswer = (args: unknown[]) => unknown

const stoppedAnswers = new WeakMap<Function, StoppedAnswer>()

/** A callback with no set answer settles with undefined, which script handlers and interceptors read as "no change". */
export function answerWhenStopped(callback: Function, answer: StoppedAnswer): void {
    if (typeof callback !== 'function') return
    stoppedAnswers.set(callback, answer)
}

export function stoppedAnswer(callback: Function, args: unknown[]): unknown {
    return stoppedAnswers.get(callback)?.(args)
}

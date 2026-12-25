/**
 * Runs `work` and rejects once `limitMs` has passed, whatever `work` is waiting for: its signal is aborted and its later
 * result is dropped. Everything `work` awaits is inside the limit, so a caller that reads the answer's body in `work` is
 * covered for the body too. A null limit runs `work` as it is, with no signal and no timer.
 */
export async function withinLimit<T>(limitMs: number | null, work: (signal: AbortSignal | undefined) => Promise<T>): Promise<T> {
    if (limitMs === null) {
        return await work(undefined)
    }
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const limit = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
            reject(new Error('The request passed its time limit'))
            controller.abort()
        }, limitMs)
    })
    try {
        return await Promise.race([work(controller.signal), limit])
    } finally {
        clearTimeout(timer)
    }
}

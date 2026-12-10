// The commit controller of the memo editor. Typed text is held here and never written per keystroke: it is committed after
// one second without an edit, on blur, on `dispose` and by the page's leave rule (`registerLeaveFlush`), so a hide, Back or
// a swipe-away keeps what was typed. Only the leave flush requests a save: the other commits are ordinary edits that the
// debounced save picks up, and a leave flush runs where that debounce may not.

import { flushSync } from 'svelte'
import { announceCharMetaUnreadable } from './characterMetaNotice'
import { setMemo, type CharMetaHost } from './characterMeta'
import { requestSaveNow } from './globalApi.svelte'
import { DBState } from './stores.svelte'
import { registerLeaveFlush } from './process/saveOnHide'

export const MEMO_IDLE_MS = 1000

type TimerHandle = ReturnType<typeof setTimeout>

export interface MemoControllerDeps {
    /** The reactive host, read at each commit: a write into a copy would never mark the config unit. */
    host: () => CharMetaHost
    chaId: string
    requestSave: () => void
    setTimer: (fn: () => void, ms: number) => TimerHandle
    clearTimer: (handle: TimerHandle) => void
    register: (flush: () => void) => () => void
    /** Runs the reactive effects that mark the write, so the mark lands before the save request. */
    settle: () => void
    announceUnreadable: () => void
}

export interface MemoController {
    /** Holds `text` and re-arms the idle timer. */
    edit(text: string): void
    /** Commits now (the field lost focus). */
    blur(): void
    /** The leave flush: commits, then requests a save only when the memo actually changed. */
    flush(): void
    /** Clears the timer, commits pending text and unregisters the leave flush. */
    dispose(): void
}

export function createMemoController(deps: Partial<MemoControllerDeps> & { chaId: string }): MemoController {
    const host = deps.host ?? (() => DBState.db)
    const requestSave = deps.requestSave ?? requestSaveNow
    const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    const clearTimer = deps.clearTimer ?? ((handle) => clearTimeout(handle))
    const settle = deps.settle ?? flushSync
    const announceUnreadable = deps.announceUnreadable ?? announceCharMetaUnreadable
    let held: string | null = null
    let timer: TimerHandle | null = null
    let announced = false
    let disposed = false

    const stopTimer = (): void => {
        if (timer !== null) {
            clearTimer(timer)
            timer = null
        }
    }

    /** Writes the held text; true only when the stored memo changed. */
    const commit = (): boolean => {
        stopTimer()
        if (held === null) {
            return false
        }
        const text = held
        held = null
        const result = setMemo(host(), deps.chaId, text)
        if (result === 'unreadable') {
            if (!announced) {
                announced = true
                announceUnreadable()
            }
            return false
        }
        return result === 'written'
    }

    const flush = (): void => {
        if (commit()) {
            settle()
            requestSave()
        }
    }
    const unregister = (deps.register ?? registerLeaveFlush)(flush)

    return {
        edit(text) {
            if (disposed) {
                return
            }
            held = text
            stopTimer()
            timer = setTimer(() => {
                timer = null
                commit()
            }, MEMO_IDLE_MS)
        },
        blur() {
            commit()
        },
        flush,
        dispose() {
            if (disposed) {
                return
            }
            disposed = true
            commit()
            unregister()
        },
    }
}

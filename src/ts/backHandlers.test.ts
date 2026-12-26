// @vitest-environment happy-dom

/**
 * The Back registry and quit guard. `pageCovered` and `closeDialogForBack` are the collaborators and are mocked: the
 * contract under test is dispatch order, the failure containment and the guard's timing.
 * Every test is a feature test of the new module (F); none can pass on a base without it.
 * Time is `Date.now` under fake timers.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const { covered, closeDialog } = vi.hoisted(() => ({ covered: vi.fn(() => false), closeDialog: vi.fn() }))
vi.mock('./alertPrompts', () => ({ pageCovered: covered }))
vi.mock('./alertBack', () => ({ closeDialogForBack: closeDialog }))

// flushSync runs for real unless a test arms a failure.
const flushFailure = vi.hoisted(() => ({ error: null as Error | null }))
vi.mock('svelte', async (importOriginal) => {
    const actual = await importOriginal<typeof import('svelte')>()
    return {
        ...actual,
        flushSync: (...args: Parameters<typeof actual.flushSync>) => {
            if (flushFailure.error) {
                throw flushFailure.error
            }
            return actual.flushSync(...args)
        },
    }
})

import {
    QUIT_WINDOW_MS,
    backCloseHandler,
    dispatchBack,
    ensureBackHook,
    installBackGuard,
    dispatchLayers,
    openLayerCount,
    registerBackHandler,
    resetBackHandlersForTests,
} from './backHandlers'

const showToast = vi.fn()

function setVisibility(state: 'hidden' | 'visible'): void {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
    covered.mockReturnValue(false)
    closeDialog.mockReset()
    showToast.mockReset()
    resetBackHandlersForTests()
})

afterEach(() => {
    resetBackHandlersForTests()
    delete (document as unknown as Record<string, unknown>).visibilityState
    vi.useRealTimers()
})

describe('registry', () => {
    test('(F) handlers run newest first and the first true ends the press', () => {
        const calls: string[] = []
        registerBackHandler(() => (calls.push('old'), true))
        registerBackHandler(() => (calls.push('mid'), true))
        registerBackHandler(() => (calls.push('new'), false))
        expect(dispatchBack()).toBe(true)
        expect(calls).toEqual(['new', 'mid'])
    })

    test('(F) the host hook is the dispatcher and survives its property being deleted', () => {
        registerBackHandler(() => true)
        expect(window.__risuTaniumBack?.()).toBe(true)
        delete window.__risuTaniumBack
        expect(window.__risuTaniumBack).toBeUndefined()
        ensureBackHook()
        expect(window.__risuTaniumBack?.()).toBe(true)
    })

    test('(F) the hook property is not writable', () => {
        ensureBackHook()
        const hook = window.__risuTaniumBack
        expect(() => {
            'use strict'
            ;(window as unknown as Record<string, unknown>).__risuTaniumBack = () => true
        }).toThrow()
        expect(window.__risuTaniumBack).toBe(hook)
    })

    test('(F) unregister removes only its own handler and is idempotent', () => {
        const calls: string[] = []
        const offA = registerBackHandler(() => (calls.push('a'), false))
        registerBackHandler(() => (calls.push('b'), false))
        offA()
        offA()
        dispatchBack()
        expect(calls).toEqual(['b'])
    })

    test('(F) the same function registered twice is two registrations', () => {
        const handler = vi.fn(() => false)
        const off = registerBackHandler(handler)
        registerBackHandler(handler)
        off()
        dispatchBack()
        expect(handler).toHaveBeenCalledTimes(1)
    })

    test('(F) a throwing handler is logged and older handlers and the guard still run', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        installBackGuard({ showToast })
        const older = vi.fn(() => false)
        registerBackHandler(older)
        registerBackHandler(() => {
            throw new Error('boom')
        })
        expect(dispatchBack()).toBe(true)
        expect(older).toHaveBeenCalledTimes(1)
        expect(showToast).toHaveBeenCalledTimes(1)
        expect(error).toHaveBeenCalled()
        error.mockRestore()
    })

    test('(F) a handler unregistering during dispatch makes the loop skip nothing', () => {
        const calls: string[] = []
        registerBackHandler(() => (calls.push('oldest'), false))
        const offMiddle = registerBackHandler(() => (calls.push('middle'), false))
        registerBackHandler(() => {
            calls.push('newest')
            offMiddle()
            return false
        })
        dispatchBack()
        expect(calls).toEqual(['newest', 'middle', 'oldest'])
        calls.length = 0
        dispatchBack()
        expect(calls).toEqual(['newest', 'oldest'])
    })
})

describe('quit guard', () => {
    test('(F) without a guard an unhandled press is false and shows nothing', () => {
        expect(dispatchBack()).toBe(false)
        expect(showToast).not.toHaveBeenCalled()
    })

    test('(F) with zero handlers the first press warns and arms, the second within the window quits', () => {
        installBackGuard({ showToast })
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(1500)
        expect(dispatchBack()).toBe(false)
        expect(showToast).toHaveBeenCalledTimes(1)
    })

    test('(F) a gap of 1 s and one just under the window both quit', () => {
        installBackGuard({ showToast })
        dispatchBack()
        vi.advanceTimersByTime(1000)
        expect(dispatchBack()).toBe(false)
        dispatchBack()
        vi.advanceTimersByTime(QUIT_WINDOW_MS - 1)
        expect(dispatchBack()).toBe(false)
    })

    test('(F) a stale arm warns again instead of quitting', () => {
        installBackGuard({ showToast })
        dispatchBack()
        vi.advanceTimersByTime(QUIT_WINDOW_MS)
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(2)
    })

    test('(F) a second press 2500 ms after the warning warns again', () => {
        installBackGuard({ showToast })
        expect(dispatchBack()).toBe(true)
        vi.advanceTimersByTime(2500)
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(2)
    })

    test('(F) a clock moved back past the arm warns again instead of quitting', () => {
        installBackGuard({ showToast })
        expect(dispatchBack()).toBe(true)
        vi.setSystemTime(1_000_000 - 500)
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(2)
        vi.advanceTimersByTime(500)
        expect(dispatchBack()).toBe(false)
    })

    test('(F) the quitting press clears the arm: a third press warns again', () => {
        installBackGuard({ showToast })
        dispatchBack()
        expect(dispatchBack()).toBe(false)
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(2)
    })

    test('(F) the page going hidden drops the arm; becoming visible alone does not arm', () => {
        installBackGuard({ showToast })
        dispatchBack()
        setVisibility('hidden')
        setVisibility('visible')
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(2)
    })

    test('(F) a visible change does not drop the arm', () => {
        installBackGuard({ showToast })
        dispatchBack()
        setVisibility('visible')
        expect(dispatchBack()).toBe(false)
    })

    test('(F) a press handled by a handler neither warns nor arms', () => {
        installBackGuard({ showToast })
        const off = registerBackHandler(() => true)
        expect(dispatchBack()).toBe(true)
        off()
        expect(showToast).not.toHaveBeenCalled()
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(1)
    })

    test('(F) a covered press is consumed, closes the dialog once, runs no handler, neither warns nor flushes', () => {
        const flush = vi.fn()
        installBackGuard({ showToast, flush })
        const handler = vi.fn(() => true)
        registerBackHandler(handler)
        covered.mockReturnValue(true)
        expect(dispatchBack()).toBe(true)
        expect(closeDialog).toHaveBeenCalledTimes(1)
        expect(handler).not.toHaveBeenCalled()
        expect(showToast).not.toHaveBeenCalled()
        vi.runAllTimers()
        expect(flush).not.toHaveBeenCalled()
        covered.mockReturnValue(false)
        expect(dispatchBack()).toBe(true)
        expect(handler).toHaveBeenCalledTimes(1)
        expect(closeDialog).toHaveBeenCalledTimes(1)
    })

    test('(F) a covered press with no guard installed is still consumed', () => {
        covered.mockReturnValue(true)
        expect(dispatchBack()).toBe(true)
        expect(closeDialog).toHaveBeenCalledTimes(1)
    })

    test('(F) a covered press resets the arm: after the dialog the next press warns, the one after quits', () => {
        installBackGuard({ showToast })
        dispatchBack()
        covered.mockReturnValue(true)
        expect(dispatchBack()).toBe(true)
        covered.mockReturnValue(false)
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(2)
        expect(dispatchBack()).toBe(false)
    })

    test('(F) a throwing dialog close is logged and the press is still consumed', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        closeDialog.mockImplementation(() => {
            throw new Error('onCancel failed')
        })
        covered.mockReturnValue(true)
        expect(dispatchBack()).toBe(true)
        expect(error).toHaveBeenCalled()
        error.mockRestore()
    })

    test('(F) the flush runs once, after the answer, on the warning press and not on the quitting press', () => {
        const flush = vi.fn()
        installBackGuard({ showToast, flush })
        expect(dispatchBack()).toBe(true)
        expect(flush).not.toHaveBeenCalled()
        vi.advanceTimersByTime(0)
        expect(flush).toHaveBeenCalledTimes(1)
        expect(dispatchBack()).toBe(false)
        vi.runAllTimers()
        expect(flush).toHaveBeenCalledTimes(1)
    })

    test('(F) a press handled by a handler does not flush', () => {
        const flush = vi.fn()
        installBackGuard({ showToast, flush })
        registerBackHandler(() => true)
        dispatchBack()
        vi.runAllTimers()
        expect(flush).not.toHaveBeenCalled()
    })

    test('(F) a throwing flush is logged after the answer and the warning still shows and arms', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        installBackGuard({ showToast, flush: () => { throw new Error('save failed') } })
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(1)
        expect(error).not.toHaveBeenCalled()
        expect(() => vi.runAllTimers()).not.toThrow()
        expect(error).toHaveBeenCalled()
        expect(dispatchBack()).toBe(false)
        error.mockRestore()
    })

    test('(F) a throwing showToast still flushes after that press, which quits', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        const flush = vi.fn()
        installBackGuard({ showToast: () => { throw new Error('no toast') }, flush })
        expect(dispatchBack()).toBe(false)
        expect(flush).not.toHaveBeenCalled()
        vi.runAllTimers()
        expect(flush).toHaveBeenCalledTimes(1)
        error.mockRestore()
    })

    test('(F) a throwing showToast returns false and leaves nothing armed', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        let failing = true
        installBackGuard({
            showToast: () => {
                if (failing) {
                    throw new Error('no toast')
                }
                showToast()
            },
        })
        expect(dispatchBack()).toBe(false)
        failing = false
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(1)
        error.mockRestore()
    })

    test('(F) installing the guard again replaces the old one and its visibility listener', () => {
        const first = vi.fn()
        installBackGuard({ showToast: first })
        installBackGuard({ showToast })
        dispatchBack()
        expect(first).not.toHaveBeenCalled()
        expect(showToast).toHaveBeenCalledTimes(1)
    })
})

describe('quit arm after a handled press', () => {
    test('(R) a handled press drops the arm: after it the next unhandled press warns again, not quits', () => {
        installBackGuard({ showToast })
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(1)
        let open = true
        registerBackHandler(() => {
            const handled = open
            open = false
            return handled
        })
        vi.advanceTimersByTime(500)
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(500)
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(2)
        expect(dispatchBack()).toBe(false)
    })
})

describe('backCloseHandler', () => {
    function makeSurface(initialOpen: boolean) {
        const state = { open: initialOpen }
        const close = vi.fn(() => {
            state.open = false
        })
        const handler = backCloseHandler({
            isOpen: () => state.open,
            snapshot: () => state.open,
            close,
        })
        return { state, close, handler }
    }

    test('(G) an open surface is closed and the press is handled without a warning', () => {
        installBackGuard({ showToast })
        const { state, close, handler } = makeSurface(true)
        registerBackHandler(handler)
        expect(dispatchBack()).toBe(true)
        expect(close).toHaveBeenCalledTimes(1)
        expect(state.open).toBe(false)
        expect(showToast).not.toHaveBeenCalled()
    })

    test('(G) a closed surface is not handled: it neither closes nor blurs and the guard runs', () => {
        installBackGuard({ showToast })
        const input = document.createElement('input')
        document.body.appendChild(input)
        input.focus()
        const { close, handler } = makeSurface(false)
        registerBackHandler(handler)
        expect(dispatchBack()).toBe(true)
        expect(close).not.toHaveBeenCalled()
        expect(document.activeElement).toBe(input)
        expect(showToast).toHaveBeenCalledTimes(1)
        input.remove()
    })

    test('(G) a close that changes nothing falls through to the older handler and the guard (no stuck Back)', () => {
        installBackGuard({ showToast })
        const older = vi.fn(() => false)
        registerBackHandler(older)
        const close = vi.fn()
        registerBackHandler(backCloseHandler({ isOpen: () => true, snapshot: () => 1, close }))
        expect(dispatchBack()).toBe(true)
        expect(close).toHaveBeenCalledTimes(1)
        expect(older).toHaveBeenCalledTimes(1)
        expect(showToast).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(500)
        expect(dispatchBack()).toBe(false)
    })

    test('(G) a surface still registered while it animates closed does not trap Back', () => {
        installBackGuard({ showToast })
        const state = { open: true, closing: false }
        registerBackHandler(
            backCloseHandler({
                isOpen: () => true,
                snapshot: () => state.open,
                close: () => {
                    if (!state.closing) {
                        state.open = false
                        state.closing = true
                    }
                },
            }),
        )
        expect(dispatchBack()).toBe(true)
        expect(showToast).not.toHaveBeenCalled()
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(1)
    })

    test('(G) the focused field is blurred before close: blur, focusout, then close with body focused', () => {
        const input = document.createElement('input')
        document.body.appendChild(input)
        input.focus()
        const order: string[] = []
        input.addEventListener('blur', () => order.push('blur'))
        input.addEventListener('focusout', () => order.push('focusout'))
        const state = { open: true }
        registerBackHandler(
            backCloseHandler({
                isOpen: () => state.open,
                snapshot: () => state.open,
                close: () => {
                    order.push(document.activeElement === document.body ? 'close:body' : 'close:other')
                    state.open = false
                },
            }),
        )
        expect(dispatchBack()).toBe(true)
        expect(order).toEqual(['blur', 'focusout', 'close:body'])
        input.remove()
    })

    test('(G) a close that changed state and then threw is logged and still handles the press', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        installBackGuard({ showToast })
        const older = vi.fn(() => true)
        registerBackHandler(older)
        const state = { open: true }
        registerBackHandler(
            backCloseHandler({
                isOpen: () => state.open,
                snapshot: () => state.open,
                close: () => {
                    state.open = false
                    throw new Error('subscriber failed')
                },
            }),
        )
        expect(dispatchBack()).toBe(true)
        expect(older).not.toHaveBeenCalled()
        expect(error).toHaveBeenCalled()
        error.mockRestore()
    })

    test('(G) a close that threw without changing anything falls through', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        installBackGuard({ showToast })
        const older = vi.fn(() => true)
        registerBackHandler(older)
        registerBackHandler(
            backCloseHandler({
                isOpen: () => true,
                snapshot: () => 0,
                close: () => {
                    throw new Error('boom')
                },
            }),
        )
        expect(dispatchBack()).toBe(true)
        expect(older).toHaveBeenCalledTimes(1)
        error.mockRestore()
    })

    test('(G) a prompt raised by the blur takes the press and the surface is not closed', () => {
        installBackGuard({ showToast })
        const input = document.createElement('input')
        document.body.appendChild(input)
        input.focus()
        input.addEventListener('blur', () => covered.mockReturnValue(true))
        const close = vi.fn()
        registerBackHandler(backCloseHandler({ isOpen: () => true, snapshot: () => 0, close }))
        expect(dispatchBack()).toBe(true)
        expect(close).not.toHaveBeenCalled()
        expect(showToast).not.toHaveBeenCalled()
        input.remove()
    })

    test('(G) nested surfaces close newest first, then the guard warns', () => {
        installBackGuard({ showToast })
        const surfaces = ['a', 'b', 'c'].map(() => makeSurface(true))
        for (const surface of surfaces) {
            registerBackHandler(surface.handler)
        }
        for (const index of [2, 1, 0]) {
            expect(dispatchBack()).toBe(true)
            expect(surfaces.map((surface) => surface.state.open)).toEqual(
                surfaces.map((_, at) => at < index),
            )
        }
        expect(showToast).not.toHaveBeenCalled()
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(1)
    })
})

describe('caught errors are recorded where the console line is printed', () => {
    // Assertions read only the public record, so a base without the calls fails on a missing entry.
    const recordedMessages = (): string[] => (window.__risuTaniumErrors ?? []).map((record) => record.message)
    const MARK = 'T8 marker '

    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        flushFailure.error = null
    })

    afterEach(() => {
        flushFailure.error = null
        vi.restoreAllMocks()
    })

    test('(R) a throwing handler is recorded and the press carries on', () => {
        registerBackHandler(() => {
            throw new Error(`${MARK}handler`)
        })
        expect(dispatchBack()).toBe(false)
        expect(recordedMessages()).toContain(`${MARK}handler`)
    })

    test('(R) a throwing dialog close is recorded and the press is consumed', () => {
        covered.mockReturnValue(true)
        closeDialog.mockImplementation(() => {
            throw new Error(`${MARK}dialog`)
        })
        expect(dispatchBack()).toBe(true)
        expect(recordedMessages()).toContain(`${MARK}dialog`)
    })

    test('(R) a throwing surface close is recorded and judged by the snapshot', () => {
        registerBackHandler(backCloseHandler({
            isOpen: () => true,
            snapshot: () => 0,
            close: () => {
                throw new Error(`${MARK}close`)
            },
        }))
        expect(dispatchBack()).toBe(false)
        expect(recordedMessages()).toContain(`${MARK}close`)
    })

    test('(R) flushSync throwing inside the close handler is recorded', () => {
        const close = vi.fn()
        registerBackHandler(backCloseHandler({ isOpen: () => true, snapshot: () => 0, close }))
        flushFailure.error = new Error(`${MARK}flushSync`)
        expect(dispatchBack()).toBe(false)
        expect(close).not.toHaveBeenCalled()
        expect(recordedMessages()).toContain(`${MARK}flushSync`)
    })

    test('(R) a throwing save request is recorded after the answer', () => {
        installBackGuard({
            showToast,
            flush: () => {
                throw new Error(`${MARK}flush`)
            },
        })
        expect(dispatchBack()).toBe(true)
        vi.runAllTimers()
        expect(recordedMessages()).toContain(`${MARK}flush`)
    })

    test('(R) a throwing warning is recorded and the press quits', () => {
        showToast.mockImplementation(() => {
            throw new Error(`${MARK}warning`)
        })
        installBackGuard({ showToast })
        expect(dispatchBack()).toBe(false)
        expect(recordedMessages()).toContain(`${MARK}warning`)
    })
})

describe('hideToast follows the arm', () => {
    const hideToast = vi.fn()
    // Types are stripped under vitest, so the option is passed at runtime on a base that does not declare it.
    const install = (extra: Record<string, unknown> = {}) =>
        installBackGuard({ showToast, hideToast, ...extra } as Parameters<typeof installBackGuard>[0])
    const recordedSites = (): string[] => (window.__risuTaniumErrors ?? []).map((record) => record.site)

    beforeEach(() => {
        hideToast.mockReset()
        vi.spyOn(console, 'error').mockImplementation(() => {})
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    test('(R) B-R9a a handled press while armed hides the warning once', () => {
        install()
        dispatchBack()
        registerBackHandler(() => true)
        expect(dispatchBack()).toBe(true)
        expect(hideToast).toHaveBeenCalledTimes(1)
    })

    test('(R) B-R9b a covered press while armed hides the warning once', () => {
        install()
        dispatchBack()
        covered.mockReturnValue(true)
        expect(dispatchBack()).toBe(true)
        expect(hideToast).toHaveBeenCalledTimes(1)
    })

    test('(R) B-R9c the page going hidden while armed hides the warning once', () => {
        install()
        dispatchBack()
        setVisibility('hidden')
        expect(hideToast).toHaveBeenCalledTimes(1)
    })

    test('(R) B-R9d the quitting press hides the warning once', () => {
        install()
        dispatchBack()
        expect(dispatchBack()).toBe(false)
        expect(hideToast).toHaveBeenCalledTimes(1)
    })

    test('(G) B-R9e nothing is hidden on the arming press or while unarmed', () => {
        install()
        expect(dispatchBack()).toBe(true)
        expect(hideToast).not.toHaveBeenCalled()
        hideToast.mockClear()
        resetBackHandlersForTests()
        install()
        registerBackHandler(() => true)
        dispatchBack()
        covered.mockReturnValue(true)
        dispatchBack()
        setVisibility('hidden')
        expect(hideToast).not.toHaveBeenCalled()
    })

    test('(G) B-R9f a failing arming press hides nothing and leaves nothing armed', () => {
        install({
            showToast: () => {
                throw new Error('no toast')
            },
        })
        expect(dispatchBack()).toBe(false)
        expect(hideToast).not.toHaveBeenCalled()
    })

    test('(R) B-R10 a throwing hideToast is recorded and the quitting press still quits', () => {
        hideToast.mockImplementation(() => {
            throw new Error('hide failed')
        })
        install()
        dispatchBack()
        expect(dispatchBack()).toBe(false)
        expect(recordedSites()).toContain('back.hideWarning')
    })
})

describe('dispatchLayers and openLayerCount', () => {
    test('(F) a press that no layer takes is not turned into the quit guard', () => {
        installBackGuard({ showToast })
        expect(dispatchLayers()).toBe(false)
        expect(showToast).not.toHaveBeenCalled()
        registerBackHandler(() => true)
        expect(dispatchLayers()).toBe(true)
        expect(showToast).not.toHaveBeenCalled()
    })

    test('(G) the Android press still warns on an unhandled press and quits on the next', () => {
        installBackGuard({ showToast })
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(1)
        expect(dispatchBack()).toBe(false)
    })

    test('(F) a layer press drops the arm', () => {
        installBackGuard({ showToast })
        dispatchBack()
        const unregister = registerBackHandler(() => true)
        dispatchLayers()
        unregister()
        expect(dispatchBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(2)
    })

    test('(F) the count is every open registration, plus one for a covering dialog', () => {
        expect(openLayerCount()).toBe(0)
        let surfaceOpen = false
        let probed = false
        registerBackHandler(() => true)
        registerBackHandler(backCloseHandler({ isOpen: () => surfaceOpen, snapshot: () => surfaceOpen, close: () => {} }))
        registerBackHandler(() => false, () => probed)
        expect(openLayerCount()).toBe(1)
        surfaceOpen = true
        expect(openLayerCount()).toBe(2)
        probed = true
        expect(openLayerCount()).toBe(3)
        covered.mockReturnValue(true)
        expect(openLayerCount()).toBe(4)
    })

    test('(F) a probe that throws counts as closed and is recorded', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        registerBackHandler(() => true, () => { throw new Error('probe') })
        registerBackHandler(() => true)
        expect(openLayerCount()).toBe(1)
        expect((window.__risuTaniumErrors ?? []).map((record) => record.site)).toContain('back.openCheck')
    })
})

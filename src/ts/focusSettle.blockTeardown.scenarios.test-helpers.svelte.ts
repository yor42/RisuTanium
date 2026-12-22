/**
 * The block-teardown focus scenarios, registered by `focusSettle.blockTeardown.svelte.test.ts`, which runs
 * under the async scheduler the app ships.
 *
 * Focus listeners write `$state` while a Svelte block removes the focused field. Chromium fires focusout
 * synchronously during that removal, on the stack of the block effect, where a state write throws. Two listener kinds
 * exist: a raw `addEventListener` listener runs on that stack and must defer its write (`createFocusSettle`); a
 * template handler (`onfocusout`, `onblur`) is run by Svelte outside the reactive context and may write at once.
 *
 * Two triggers remove the field. The effect trigger (`hide()`) writes the block's condition inside an effect; with
 * the async scheduler the removal is deferred to the batch commit, outside every block effect, as it is for the direct
 * trigger (`hideDirect()`), which writes from an event-handler position. The settle stays the guard for a runtime that
 * removes the field on the block effect's stack.
 *
 * (D1) Framework pin, a diagnostic: a raw listener writing at once records no error when the effect trigger removes
 * the field, and its write lands. The focus change is still dispatched during the removal, so the other cases are not
 * vacuous. It fails if a Svelte upgrade again removes the field on the block effect's stack.
 * (G2) A raw listener writing through the settle records nothing, and the state is the final focus.
 * (G3) Framework pin: both template handler forms write at once without error. It fails if a Svelte upgrade drops the
 * handler-context rule that the audit of the commit-on-blur handlers rests on.
 * G2 and G3 also run under the direct trigger as compatibility guards: no throw and the expected final focus, so a
 * teardown defect on the event-handler path is still caught.
 * Removal is emulated as Chromium orders it: the focused node is blurred (focusout) while still attached, then removed.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import FocusSettleTeardownHarness from './tests/FocusSettleTeardownHarness.svelte'

type Trigger = 'hide' | 'hideDirect'
type Host = { hide(): void, hideDirect(): void, values(): { rawSync: string, rawSettled: string, delegated: string, direct: string } }

export function registerFocusSettleTeardownSuite(): void {
    let app: ReturnType<typeof mount> | undefined
    let target: HTMLElement
    let errors: string[]

    const record = (event: ErrorEvent) => {
        event.preventDefault()
        errors.push(String((event.error as Error | undefined)?.message ?? event.message))
    }

    beforeEach(() => {
        errors = []
        window.addEventListener('error', record)
        target = document.createElement('div')
        document.body.append(target)
        app = mount(FocusSettleTeardownHarness, { target })
        flushSync()
    })

    afterEach(() => {
        if (app) unmount(app)
        app = undefined
        window.removeEventListener('error', record)
        vi.restoreAllMocks()
        document.body.replaceChildren()
    })

    function removeWhileFocused(part: string, trigger: Trigger): void {
        const field = target.querySelector<HTMLInputElement>(`[data-part="${part}"]`)!
        field.focus()
        expect(document.activeElement).toBe(field)
        const originalRemove = Element.prototype.remove
        vi.spyOn(Element.prototype, 'remove').mockImplementation(function (this: Element) {
            const active = this.ownerDocument.activeElement
            if (active && this.contains(active)) (active as HTMLElement).blur()
            originalRemove.call(this)
        })
        ;(app as unknown as Host)[trigger]()
        flushSync()
        vi.restoreAllMocks()
        expect(target.querySelector(`[data-part="${part}"]`)).toBeNull()
    }

    const values = () => (app as unknown as Host).values()

    describe('focus listeners during block teardown', () => {
        test('(D1) a raw listener writing state at once records no error and its write lands', async () => {
            removeWhileFocused('raw-sync', 'hide')
            await tick()
            expect(errors).toEqual([])
            expect(values().rawSync).toBe('outside')
        })

        for (const trigger of ['hide', 'hideDirect'] as const) {
            test(`(G2, ${trigger}) a raw listener writing through the focus settle throws nothing and ends on the final focus`, async () => {
                removeWhileFocused('raw-settled', trigger)
                expect(errors).toEqual([])
                expect(values().rawSettled).toBe('none')
                await Promise.resolve()
                flushSync()
                expect(errors).toEqual([])
                expect(values().rawSettled).toBe('outside')
            })

            test(`(G3, ${trigger}) delegated onfocusout and direct onblur write at once during the same teardown without error`, async () => {
                removeWhileFocused('delegated', trigger)
                expect(errors).toEqual([])
                expect(values().delegated).toBe('outside')

                unmount(app!)
                app = mount(FocusSettleTeardownHarness, { target })
                flushSync()
                removeWhileFocused('direct', trigger)
                expect(errors).toEqual([])
                expect(values().direct).toBe('outside')
            })
        }
    })
}

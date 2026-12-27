/**
 * The door the conversation engine reports a finished reply through: the remover, and a listener that throws.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { noteUtilityReplyEnd, onUtilityReplyEnd, type UtilityReplyEnd } from '../utilityReplyEnd'

const END: UtilityReplyEnd = { conversationId: 'c', mode: 'utility', assistantId: null, openConversationId: () => 'c' }

const removers: Array<() => void> = []
const listen = (listener: (end: UtilityReplyEnd) => void): () => void => {
    const remove = onUtilityReplyEnd(listener)
    removers.push(remove)
    return remove
}

afterEach(() => {
    for (const remove of removers.splice(0)) {
        remove()
    }
    vi.restoreAllMocks()
})

describe('the reply end door', () => {
    test('every listener hears an end, a second one does not replace the first, and a removed one hears nothing', () => {
        const first = vi.fn()
        const second = vi.fn()
        const removeFirst = listen(first)
        listen(second)

        noteUtilityReplyEnd(END)
        removeFirst()
        noteUtilityReplyEnd(END)

        expect(first).toHaveBeenCalledTimes(1)
        expect(second).toHaveBeenCalledTimes(2)
    })

    test('a throwing listener is logged and reaches neither the caller nor the next listener', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => { })
        const next = vi.fn()
        listen(() => { throw new Error('listener') })
        listen(next)

        expect(() => noteUtilityReplyEnd(END)).not.toThrow()
        expect(next).toHaveBeenCalledWith(END)
        expect(error).toHaveBeenCalledTimes(1)
    })
})

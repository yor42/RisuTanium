// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'
import { conversationHostOf, type ConversationHostModules } from 'src/ts/storage/store2/fastForward/conversationHost'

/**
 * The conversation seam of the real fast-forward host (#2571 S3): the members map to the page's own functions, and a
 * page module that fails to load leaves the host without the seam, so a peer change to a conversation parks.
 */

function modules(over: Partial<ConversationHostModules> = {}): ConversationHostModules {
    return {
        conversationBusyHere: vi.fn(() => false),
        conversationUnwindingHere: vi.fn(() => false),
        replyRunningHere: vi.fn(() => false),
        forgetConversationDeletedElsewhere: vi.fn(),
        reloadOpenConversation: vi.fn(() => true),
        isConversationTombstoned: vi.fn(() => false),
        untombstoneConversation: vi.fn(),
        copyForgetMarks: vi.fn(),
        ...over,
    }
}

describe('conversationHostOf', () => {
    test('H3 a rejected load gives no host, so the fast-forward parks conversation changes', async () => {
        const host = await conversationHostOf(async () => { throw new Error('the page module failed to load') })

        expect(host).toBeUndefined()
    })

    test('busy and tombstoned read the page, taken reloads the open view, dropped forgets the conversation', async () => {
        const seen = modules({
            conversationBusyHere: vi.fn((id: string) => id === 'busy'),
            isConversationTombstoned: vi.fn((id: string) => id === 'gone'),
        })

        const host = await conversationHostOf(async () => seen)

        expect(host?.busy('busy')).toBe(true)
        expect(host?.busy('idle')).toBe(false)
        expect(host?.tombstoned('gone')).toBe(true)
        expect(host?.tombstoned('here')).toBe(false)
        host?.taken('A')
        host?.dropped('B')
        expect(seen.reloadOpenConversation).toHaveBeenCalledExactlyOnceWith('A')
        expect(seen.forgetConversationDeletedElsewhere).toHaveBeenCalledExactlyOnceWith('B')
        expect(seen.reloadOpenConversation).not.toHaveBeenCalledWith('B')
        expect(seen.forgetConversationDeletedElsewhere).not.toHaveBeenCalledWith('A')
    })

    test('RW9 replying reads whether a reply runs or is prepared on the page, each time it is asked', async () => {
        let running = false
        const host = await conversationHostOf(async () => modules({ replyRunningHere: () => running }))

        expect(host?.replying()).toBe(false)
        running = true
        expect(host?.replying()).toBe(true)
    })

    test('C-M2 copied gives the copy the original\'s forget marks', async () => {
        const seen = modules()

        const host = await conversationHostOf(async () => seen)
        host?.copied('A', 'A-copy')

        expect(seen.copyForgetMarks).toHaveBeenCalledExactlyOnceWith('A', 'A-copy')
    })
})

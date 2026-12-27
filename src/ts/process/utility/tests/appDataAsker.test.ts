/**
 * The asker of an app-data run: the card text, the abort that withdraws the card and refuses a late yes, one card for
 * concurrent questions, and the wait the run owner hears of. The page's confirm dialog is the one injected double.
 */
import { describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { createAppDataAsker, type AppDataConfirm } from '../appDataAsker'

const question = { kind: 'character' as const, id: 'c1', name: 'Bob' }

describe('T-ASK5 the card follows the run', () => {
    test('the text names the character with the final wording of each kind', async () => {
        const texts: string[] = []
        const ask = createAppDataAsker({ signal: new AbortController().signal, confirm: async (text) => { texts.push(text); return true } })
        await ask(question)
        await ask({ kind: 'private-character', id: 'c2', name: 'Say "hi"\nnow' })
        expect(texts).toEqual([language.utility.appDataAskCharacter('Bob'), language.utility.appDataAskPrivate('Say \\"hi\\" now')])
    })

    test('the signal and the stillWanted check reach the dialog, and a yes after an abort counts as no', async () => {
        const controller = new AbortController()
        let seen: { signal: AbortSignal, stillWanted?: () => boolean } | undefined
        const stillWanted = () => true
        const confirm: AppDataConfirm = async (_text, options) => {
            seen = options
            controller.abort()
            return true
        }
        const ask = createAppDataAsker({ signal: controller.signal, stillWanted, confirm })
        expect(await ask(question)).toBe(false)
        expect(seen?.signal).toBe(controller.signal)
        expect(seen?.stillWanted).toBe(stillWanted)
    })

    test('an abort that withdraws the card answers false', async () => {
        const controller = new AbortController()
        const ask = createAppDataAsker({
            signal: controller.signal,
            confirm: (_text, options) => new Promise<boolean>((resolve) => options.signal.addEventListener('abort', () => resolve(false))),
        })
        const pending = ask(question)
        controller.abort()
        expect(await pending).toBe(false)
    })
})

describe('T-ASK7 one card for concurrent questions', () => {
    test('the same kind and character share a card; another character gets its own', async () => {
        let release: (answer: boolean) => void = () => {}
        const confirm = vi.fn(() => new Promise<boolean>((resolve) => { release = resolve }))
        const ask = createAppDataAsker({ signal: new AbortController().signal, confirm })
        const first = ask(question)
        const second = ask(question)
        expect(confirm).toHaveBeenCalledTimes(1)
        release(true)
        expect(await Promise.all([first, second])).toEqual([true, true])
        const again = ask(question)
        expect(confirm).toHaveBeenCalledTimes(2)
        release(false)
        expect(await again).toBe(false)
        void ask({ ...question, id: 'c9' })
        expect(confirm).toHaveBeenCalledTimes(3)
    })
})

describe('T-ASK8 the run owner hears of the wait', () => {
    test('start before the card and end after the answer, even when the card throws or the hook throws', async () => {
        const events: string[] = []
        const ask = createAppDataAsker({
            signal: new AbortController().signal,
            onUserWait: () => { events.push('start'); return () => { events.push('end') } },
            confirm: async () => { events.push('card'); return true },
        })
        await ask(question)
        expect(events).toEqual(['start', 'card', 'end'])
        const failing = createAppDataAsker({
            signal: new AbortController().signal,
            onUserWait: () => { throw new Error('hook') },
            confirm: async () => true,
        })
        expect(await failing(question)).toBe(true)
        const closing = createAppDataAsker({
            signal: new AbortController().signal,
            onUserWait: () => () => { throw new Error('end') },
            confirm: async () => { throw new Error('card') },
        })
        await expect(closing(question)).rejects.toThrow('card')
    })
})
describe('T-STOP7 the stop button of the card', () => {
    test('R: with onStop every card carries a stop labelled "Stop reply" that runs onStop; a stop answer is false', async () => {
        const onStop = vi.fn()
        let seen: Parameters<AppDataConfirm>[1] | undefined
        const ask = createAppDataAsker({
            signal: new AbortController().signal,
            onStop,
            confirm: async (_text, options) => { seen = options; options.stop?.onStop(); return false },
        })
        expect(await ask(question)).toBe(false)
        expect(await ask({ kind: 'private-character', id: 'c2', name: 'Bob' })).toBe(false)
        expect(seen?.stop?.label).toBe('Stop reply')
        expect(seen?.stop?.label).toBe(language.utility.appDataAskStop)
        expect(onStop).toHaveBeenCalledTimes(2)
    })

    test('C: without onStop the card carries no stop', async () => {
        let seen: Parameters<AppDataConfirm>[1] | undefined
        const ask = createAppDataAsker({ signal: new AbortController().signal, confirm: async (_text, options) => { seen = options; return true } })
        expect(await ask(question)).toBe(true)
        expect(seen).not.toHaveProperty('stop')
    })

    test('C: a stop that aborts the run does not turn a late yes into a grant', async () => {
        const controller = new AbortController()
        const ask = createAppDataAsker({
            signal: controller.signal,
            onStop: () => controller.abort(),
            confirm: async (_text, options) => { options.stop?.onStop(); return true },
        })
        expect(await ask(question)).toBe(false)
    })

    test('C: concurrent questions for one card share it, so a stop runs once', async () => {
        const onStop = vi.fn()
        let release: (answer: boolean) => void = () => {}
        const confirm = vi.fn((_text: string, options: Parameters<AppDataConfirm>[1]) => new Promise<boolean>((resolve) => { release = (answer) => { options.stop?.onStop(); resolve(answer) } }))
        const ask = createAppDataAsker({ signal: new AbortController().signal, onStop, confirm })
        const first = ask(question)
        const second = ask(question)
        release(false)
        expect(await Promise.all([first, second])).toEqual([false, false])
        expect(confirm).toHaveBeenCalledTimes(1)
        expect(onStop).toHaveBeenCalledTimes(1)
    })
})

describe('E9 the conversation choice of the card', () => {
    test('E9-T11 a wider answer on an offered character card is a conversation grant, and an abort then wider is false', async () => {
        let seen: Parameters<AppDataConfirm>[1] | undefined
        const ask = createAppDataAsker({ signal: new AbortController().signal, offerConversation: true, confirm: async (_text, options) => { seen = options; return 'wider' } })
        expect(await ask(question)).toBe('conversation')
        expect(seen?.wider?.label).toBe(language.utility.appDataAskConversation)
        const controller = new AbortController()
        const aborted = createAppDataAsker({ signal: controller.signal, offerConversation: true, confirm: async () => { controller.abort(); return 'wider' } })
        expect(await aborted(question)).toBe(false)
    })

    test('E9-T11 a yes on an offered card stays a run grant, and a no stays a no', async () => {
        const yes = createAppDataAsker({ signal: new AbortController().signal, offerConversation: true, confirm: async () => true })
        expect(await yes(question)).toBe(true)
        const no = createAppDataAsker({ signal: new AbortController().signal, offerConversation: true, confirm: async () => false })
        expect(await no(question)).toBe(false)
    })

    test('E9-T11 without offerConversation the card carries no wider choice and a wider answer is no', async () => {
        let seen: Parameters<AppDataConfirm>[1] | undefined
        const ask = createAppDataAsker({ signal: new AbortController().signal, confirm: async (_text, options) => { seen = options; return 'wider' } })
        expect(await ask(question)).toBe(false)
        expect(seen).not.toHaveProperty('wider')
    })

    test('E9-T6b a private question never carries the wider choice, even when offered, and a wider answer is no', async () => {
        let seen: Parameters<AppDataConfirm>[1] | undefined
        const ask = createAppDataAsker({ signal: new AbortController().signal, offerConversation: true, confirm: async (_text, options) => { seen = options; return 'wider' } })
        expect(await ask({ kind: 'private-character', id: 'c2', name: 'Bob' })).toBe(false)
        expect(seen).not.toHaveProperty('wider')
    })
})

describe('Q1 (NR) Always allow is offered only for a rememberable character question', () => {
    const rememberable = { ...question, rememberable: true }

    test('offered beside the conversation choice on a rememberable question, and its answer is always', async () => {
        let seen: Parameters<AppDataConfirm>[1] | undefined
        const ask = createAppDataAsker({ signal: new AbortController().signal, offerConversation: true, confirm: async (_text, options) => { seen = options; return 'always' } })
        expect(await ask(rememberable)).toBe('always')
        expect(seen?.always?.label).toBe(language.utility.appDataAskAlways)
        expect(seen?.wider?.label).toBe(language.utility.appDataAskConversation)
    })

    test.each([
        ['a private question, rememberable or not', { kind: 'private-character' as const, id: 'c2', name: 'Bob', rememberable: true }, true],
        ['a character question that is not rememberable', question, true],
        ['a run that offers no conversation choice', rememberable, false],
    ])('%s carries no always, and an always answer is a no', async (_name, asked, offerConversation) => {
        let seen: Parameters<AppDataConfirm>[1] | undefined
        const ask = createAppDataAsker({ signal: new AbortController().signal, offerConversation, confirm: async (_text, options) => { seen = options; return 'always' } })
        expect(await ask(asked)).toBe(false)
        expect(seen).not.toHaveProperty('always')
    })

    test('an always answer after an abort is a no', async () => {
        const controller = new AbortController()
        const ask = createAppDataAsker({ signal: controller.signal, offerConversation: true, confirm: async () => { controller.abort(); return 'always' } })
        expect(await ask(rememberable)).toBe(false)
    })
})

describe('the auto-approve choice', () => {
    test('everything answers without a card, Ask and a choice that cannot be read show the card, a stopped run gets no', async () => {
        const confirm = vi.fn(async () => true)
        const controller = new AbortController()
        const asker = (autoApproved: () => Promise<boolean>) => createAppDataAsker({ signal: controller.signal, confirm, autoApproved })
        expect(await asker(async () => true)(question)).toBe('auto')
        expect(confirm).not.toHaveBeenCalled()
        expect(await asker(async () => false)(question)).toBe(true)
        expect(await asker(async () => { throw new Error('unreadable') })(question)).toBe(true)
        expect(confirm).toHaveBeenCalledTimes(2)
        controller.abort()
        expect(await asker(async () => true)(question)).toBe(false)
    })
})

import { describe, expect, it } from 'vitest'
import type { Chat } from '../storage/database.svelte'
import { storySnippet } from '../../lib/UI/Home/storySnippet'
import { previewLine, previewText } from './chatListModel'
import { displayText } from './inChatSearch'
import { bookmarkEntries } from './jumpTarget'
import { peekText } from './swipeGesture'

const call = (name: string) => `<tool_call>call_18_1\uf100${name}</tool_call>\n\n`
const thoughts = (inner: string) => `<Thoughts>\n${inner}\n</Thoughts>\n\n`
const chatOf = (data: string) => ({ message: [{ role: 'char', data }] }) as unknown as Chat

// Home and the chat list show the same reply, so every case runs on both.
function both(data: string): string {
    const line = previewLine(chatOf(data))
    expect(storySnippet(chatOf(data))).toBe(line)
    return line
}

describe('previews skip tool calls and thoughts', () => {
    it('drops a tool call with its content', () => {
        expect(both(`${call('rollDice')}You rolled a 4.`)).toBe('You rolled a 4.')
    })
    it('drops thoughts with their content', () => {
        expect(both(`${thoughts('secret plan')}Hello.`)).toBe('Hello.')
    })
    it('drops several rounds of both', () => {
        expect(both(`${thoughts('one')}Let me roll.\n\n${call('rollDice')}${thoughts('two')}${call('rollDice')}Done.`)).toBe('Let me roll. Done.')
    })
    it('drops nested thoughts', () => {
        expect(both('<Thoughts>\nouter <Thoughts>inner</Thoughts> still\n</Thoughts>\nHi')).toBe('Hi')
    })
    it('shows nothing for a reply that has nothing else', () => {
        expect(both(`${thoughts('hm')}${call('rollDice')}`)).toBe('')
    })
    it('finds the reply behind a long thought', () => {
        expect(both(`${thoughts('word '.repeat(20000))}The answer.`)).toBe('The answer.')
    })
    it('does not leak a thought that is still open', () => {
        expect(both('<Thoughts>\nhalf a thought')).toBe('')
        expect(both(`Before. <Thoughts>\n${'x '.repeat(5000)}`)).toBe('Before.')
    })
    it('does not leak a block cut off at the scan limit', () => {
        expect(previewText(`<Thoughts>${'x '.repeat(600000)}</Thoughts>after`)).toBe('')
        expect(previewText(`Hi <tool_call>${'x'.repeat(1100000)}</tool_call>after`)).toBe('Hi')
    })
    it('keeps text that only looks similar', () => {
        expect(both('I use <Thoughts> as a heading')).toBe('I use as a heading')
        expect(both('<thoughts>\nlower case\n</thoughts>')).toBe('lower case')
        expect(both('<tool_calls>list</tool_calls> and tool_call')).toBe('list and tool_call')
        expect(both('An <b>unclosed <tool_call> mention')).toBe('An unclosed mention')
        expect(both('<status>HP 3</status> Onward.')).toBe('HP 3 Onward.')
    })
    it('reads the swipe peek the same way', () => {
        expect(peekText(`${thoughts('word '.repeat(2000))}${call('rollDice')}Reply`)).toBe('Reply')
    })
    it('labels an unnamed bookmark in the jump sheet the same way', () => {
        const chat = { bookmarks: ['m1'], message: [{ chatId: 'm1', role: 'char', data: `${thoughts('secret')}${call('rollDice')}Reply` }] }
        expect(bookmarkEntries(chat as unknown as Chat, 5).shown[0].label).toBe('Reply')
    })
    it('keeps the tool name, and drops the call id, in find results', () => {
        expect(displayText(`${call('rollDice')}You rolled.`, { thinking: false })).toBe('rollDice You rolled.')
    })
})

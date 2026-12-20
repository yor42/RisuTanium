// @vitest-environment node
/**
 * Calling the propose tool loads the proposal side only: neither the review state, the apply module nor the script
 * apply module is evaluated, so a suggestion can never reach a confirmation or a write from the tool path. The three
 * modules are replaced by factories that count their own evaluation.
 */
import { describe, expect, test, vi } from 'vitest'

const loads = vi.hoisted(() => ({ review: 0, apply: 0, scriptApply: 0 }))

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [], modules: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})
vi.mock('../irisScriptReview.svelte', () => { loads.review++; return {} })
vi.mock('../irisApply', () => { loads.apply++; return {} })
vi.mock('../irisScriptApply', () => { loads.scriptApply++; return {} })

import type { RunSubject } from 'src/ts/process/chatOrigin'
import { newToolLoop } from 'src/ts/process/request/toolLoop'
import type { character } from 'src/ts/storage/database.svelte'
import { LUA_ROW, V1 } from 'src/ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { registerIrisProposalSink } from '../irisProposalSink'
import { irisTargetFromSubject, registerIrisTarget } from '../irisTarget'
import { proposeScript } from '../irisScriptTools'

describe('the propose path loads', () => {
    test('T26 a delivered script proposal loads neither irisScriptReview, irisApply nor irisScriptApply', async () => {
        const who = { type: 'character', chaId: 'cha-a', name: 'Alice', desc: 'd', chats: [], chatPage: 0, triggerscript: [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code: 'print(1)' }] }, V1('R1')] } as unknown as character
        const subject = { origin: { chaId: 'cha-a', chatId: 'c' }, resolve: () => ({ owner: who }), status: () => 'ok', memberStatus: () => null, mark: () => {} } as unknown as RunSubject
        const toolLoop = newToolLoop(new AbortController().signal)
        const delivered: unknown[] = []
        registerIrisProposalSink(toolLoop, (proposal) => { delivered.push(proposal); return true })
        registerIrisTarget(toolLoop, irisTargetFromSubject(subject))
        const result = await proposeScript({ lua: 'print(2)' }, { subject, toolLoop })
        expect(JSON.stringify(result)).toContain('Shown to the user')
        expect(delivered).toHaveLength(1)
        expect(loads).toEqual({ review: 0, apply: 0, scriptApply: 0 })
    })
})

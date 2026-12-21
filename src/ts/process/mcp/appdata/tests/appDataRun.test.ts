/**
 * The per-run state: registration also registers the Iris target, scope is the initial target plus this run's grants plus
 * the current target, grants never cross runs, and a loop that was never registered has no scope.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))

import { newToolLoop } from 'src/ts/process/request/toolLoop'
import { irisTargetFromSubject, irisTargetOf, registerIrisTarget } from 'src/ts/iris/irisTarget'
import {
    APPDATA_NOTICE, askerOf, finishResult, grantOnce, initialTargetOf, isAppDataRun, registerAppDataRun, scopeOf, targetChaIdOf,
} from '../appDataRun'
import { makeCharacter } from './fixtures'
import { install, startRun, subjectOf, textOf } from './clientFixtures'

describe('registerAppDataRun', () => {
    test('it registers the run and its initial target as the Iris target of the loop', () => {
        const a = makeCharacter({ name: 'Alice' })
        install([a])
        const subject = subjectOf(a)
        const loop = newToolLoop(new AbortController().signal)
        expect(isAppDataRun(loop)).toBe(false)
        const asker = async () => true
        registerAppDataRun(loop, { target: irisTargetFromSubject(subject), asker })
        expect(isAppDataRun(loop)).toBe(true)
        expect(irisTargetOf({ toolLoop: loop })).toEqual({ kind: 'character', subject })
        expect(initialTargetOf(loop)).toBe(irisTargetOf({ toolLoop: loop }))
        expect(askerOf(loop)).toBe(asker)
        expect(isAppDataRun(undefined)).toBe(false)
    })

    test('an explicit target is the initial target', () => {
        const a = makeCharacter({ name: 'Alice' })
        install([a])
        const target = Object.freeze({ kind: 'character-id' as const, chaId: a.chaId })
        const loop = newToolLoop(null)
        registerAppDataRun(loop, { target })
        expect(irisTargetOf({ toolLoop: loop })).toBe(target)
        expect(scopeOf(loop)).toEqual(new Set([a.chaId]))
    })

    test('T-REG2 a run registered with no target has an empty scope, whatever else the input carries', () => {
        const a = makeCharacter({ name: 'Alice' })
        install([a])
        // Not a literal: the extra `subject` must not stand in for the missing target.
        const input = { subject: subjectOf(a), target: null }
        const loop = newToolLoop(null)
        registerAppDataRun(loop, input)
        expect(irisTargetOf({ toolLoop: loop })).toBeNull()
        expect(initialTargetOf(loop)).toBeNull()
        expect(scopeOf(loop).size).toBe(0)
    })
})

describe('scope', () => {
    test('a loop with no registration has an empty scope, and a grant to it is dropped', () => {
        const loop = newToolLoop(null)
        grantOnce(loop, 'x')
        expect(scopeOf(loop).size).toBe(0)
    })

    test('scope is the initial target, the grants of this run and the current target', () => {
        const a = makeCharacter({ name: 'Alice' })
        const b = makeCharacter({ name: 'Bob' })
        const c = makeCharacter({ name: 'Cy' })
        install([a, b, c])
        const run = startRun(a)
        expect(scopeOf(run.toolLoop)).toEqual(new Set([a.chaId]))
        grantOnce(run.toolLoop, b.chaId)
        expect(scopeOf(run.toolLoop)).toEqual(new Set([a.chaId, b.chaId]))
        registerIrisTarget(run.toolLoop, Object.freeze({ kind: 'character-id' as const, chaId: c.chaId }))
        expect(scopeOf(run.toolLoop)).toEqual(new Set([a.chaId, b.chaId, c.chaId]))
        const other = startRun(a)
        expect(scopeOf(other.toolLoop)).toEqual(new Set([a.chaId]))
    })

    test('targetChaIdOf names no character for no target, a group or a subject that no longer resolves', () => {
        const a = makeCharacter({ name: 'Alice' })
        install([a])
        expect(targetChaIdOf(null)).toBeNull()
        const target = irisTargetFromSubject(subjectOf(a))
        expect(targetChaIdOf(target)).toBe(a.chaId)
        ;(a as unknown as { type: string }).type = 'group'
        expect(targetChaIdOf(target)).toBeNull()
        install([])
        expect(targetChaIdOf(target)).toBeNull()
    })
})

describe('finishResult', () => {
    test('the envelope has the notice and the result and nothing else', () => {
        expect(JSON.parse(textOf(finishResult({ a: 1 })))).toEqual({ notice: APPDATA_NOTICE, result: { a: 1 } })
    })
})

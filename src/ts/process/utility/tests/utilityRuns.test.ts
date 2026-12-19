import { describe, expect, test, vi } from 'vitest'
import { abortUtilityRun, onUtilityRunEnded, startUtilityRun, utilityRunLive } from '../utilityRuns.svelte'

describe('Utility runs', () => {
    test('a conversation holds one run at a time and ending it frees the conversation', () => {
        const first = startUtilityRun('conv-hold')
        expect(first).not.toBeNull()
        expect(startUtilityRun('conv-hold')).toBeNull()

        first?.end()
        first?.end()

        const second = startUtilityRun('conv-hold')
        expect(second).not.toBeNull()
        second?.end()
    })

    test('every run has its own id and signal, and aborting one leaves the other running', () => {
        const a = startUtilityRun('conv-a')
        const b = startUtilityRun('conv-b')
        expect(a?.id).not.toBe(b?.id)

        expect(abortUtilityRun(a?.id ?? '')).toBe(true)

        expect(a?.signal.aborted).toBe(true)
        expect(b?.signal.aborted).toBe(false)
        a?.end()
        b?.end()
    })

    test('an aborted run no longer holds its conversation, while its late end stays harmless', () => {
        const old = startUtilityRun('conv-late')
        abortUtilityRun(old?.id ?? '')
        expect(utilityRunLive('conv-late')).toBe(false)

        const next = startUtilityRun('conv-late')
        expect(next).not.toBeNull()
        old?.end()

        expect(utilityRunLive('conv-late')).toBe(true)
        next?.end()
    })

    test('the end listener fires once per run, after end() returns, never on abort alone and never on a second end()', async () => {
        const seen: number[] = []
        const off = onUtilityRunEnded(() => seen.push(seen.length))
        const run = startUtilityRun('conv-listen')
        abortUtilityRun(run?.id ?? '')
        await Promise.resolve()
        expect(seen).toEqual([])
        run?.end()
        expect(seen).toEqual([])
        await Promise.resolve()
        expect(seen).toEqual([0])
        run?.end()
        await Promise.resolve()
        expect(seen).toEqual([0])
        off()
        const next = startUtilityRun('conv-listen')
        next?.end()
        await Promise.resolve()
        expect(seen).toEqual([0])
    })

    test('a throwing end listener is logged and the others still run', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => { })
        const seen: string[] = []
        const offThrowing = onUtilityRunEnded(() => { throw new Error('boom') })
        const offOk = onUtilityRunEnded(() => seen.push('ok'))
        startUtilityRun('conv-throw')?.end()
        await Promise.resolve()
        expect(seen).toEqual(['ok'])
        expect(logged).toHaveBeenCalled()
        offThrowing()
        offOk()
        logged.mockRestore()
    })

    test('aborting an id that is not live reports false', () => {
        const run = startUtilityRun('conv-gone')
        run?.end()

        expect(abortUtilityRun(run?.id ?? '')).toBe(false)
        expect(abortUtilityRun('utility-run-never')).toBe(false)
    })
})

// D3 (diagnostic, binds MC-15705): the 107-character minimal case that exhausts the engine's allocation budget trips the
// same way under an explicit 64 MiB `alloc` as under the SDK default, so the explicit ceiling the engine passes changes
// nothing about the failure. A diagnostic: it establishes the mechanism and accepts no fix.
// REAL: the pinned wasm, driven directly with a plain host. Nothing is mocked.
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { dropPanpkaRcbs, initPanpkaRcbs, rcbsChatParser, type RCBSHost } from '@panpka/rapidcbs'
import { wasmBytes } from './realEngine.test-helpers'

// The minimal budget case, inlined as the literal template.
const MIN_CASE = '{{#each::keep ["","",""] 0}}{{#func f2}}{{#0}}{{/}}{{#each[1,2] 0}}a::1{{call::f2::}}/escape{{/}}{{/}}{{/}}'

const host: RCBSHost<object> = {
    getText: () => undefined,
    getBool: () => false,
    getListItem: () => undefined,
    getListLen: () => 0,
    setChatVar: () => undefined,
    getChatVar: () => undefined,
    getGlobalVar: () => undefined,
    getCurrIndex: () => 0,
    getLastMsg: () => undefined,
    getMsgTime: () => undefined,
    isModuleEnabled: () => false,
    getModuleAsset: () => undefined,
    getModuleAssetLen: () => 0,
    now: () => 0,
    utcOffset: () => 0,
    random: () => 0.5,
}

function failureOf(budget: { alloc?: number } | undefined): string {
    try {
        rcbsChatParser(MIN_CASE, { compat: 'compat', ...(budget ? { budget } : {}) })
    } catch (error) {
        return error instanceof Error ? error.message : String(error)
    }
    return 'NO FAILURE'
}

describe('D3 the explicit 64 MiB alloc trips the minimal case as the default does', () => {
    beforeAll(async () => {
        await initPanpkaRcbs(wasmBytes(), host)
    })

    afterAll(() => {
        expect(dropPanpkaRcbs()).toBe(true)
    })

    test('the template is the 107-character minimal case', () => {
        expect(MIN_CASE.length).toBe(107)
    })

    test('the default budget fails the render', () => {
        expect(failureOf(undefined)).not.toBe('NO FAILURE')
    })

    test('an explicit alloc of 64 MiB fails with the same error as the default', () => {
        const byDefault = failureOf(undefined)
        const explicit = failureOf({ alloc: 64 * 1024 * 1024 })
        expect(explicit).not.toBe('NO FAILURE')
        expect(explicit).toBe(byDefault)
    })

    test('the next render after the failure still works', () => {
        expect(rcbsChatParser('a{{user}}b', { compat: 'compat' })).toContain('a')
    })
})

/**
 * R-T4: the reminder arm hash with real objects. The mutants "the reminder hash passes a model", "the hash includes updatedAt"
 * and "the hash drops zone or a nested unknown member" turn these red.
 */
import { describe, expect, test } from 'vitest'
import { sha256Hex } from 'src/ts/assetHash'
import { toPlainJson } from 'src/ts/storage/store2/codec/normalize'
import { canonicalJson } from 'src/ts/storage/store2/format/canonicalJson'
import { remindArmHash, remindIsArmed } from '../remindArm'
import { buildRemindItem } from '../remindRule'
import { makeArm } from '../scheduleArmHash'

const base = () => buildRemindItem({ id: 'r', conversationId: 'c', date: '2026-12-19', h: 9, m: 0, zone: 'Asia/Seoul', text: 'Call', now: 5 })

async function hashOf(mutate: (raw: Record<string, unknown>) => void): Promise<string | null> {
    const raw = JSON.parse(JSON.stringify(base())) as Record<string, unknown>
    mutate(raw)
    return await remindArmHash(raw)
}

describe('remindArmHash', () => {
    test('equals the hand-computed digest of {hv:1,item} without paused and updatedAt, and passes no model', async () => {
        const raw = base()
        const { paused: _paused, updatedAt: _updatedAt, ...item } = toPlainJson(raw) as Record<string, unknown>
        const expected = await sha256Hex(new TextEncoder().encode(canonicalJson({ hv: 1, item })))
        expect(await remindArmHash(raw)).toBe(expected)
        expect(canonicalJson({ hv: 1, item })).not.toContain('model')
    })

    test.each<[string, (raw: Record<string, unknown>) => void]>([
        ['the text', (raw) => { raw.text = 'Other' }],
        ['the zone', (raw) => { raw.zone = 'Asia/Tokyo' }],
        ['the time', (raw) => { (raw.trigger as { time: { h: number } }).time.h = 10 }],
        ['the date', (raw) => { (raw.trigger as { repeat: { date: string } }).repeat.date = '2026-12-20' }],
        ['the target', (raw) => { (raw.target as { conversationId: string }).conversationId = 'd' }],
        ['a nested unknown member', (raw) => { (raw.target as Record<string, unknown>).deep = { x: [1] } }],
        ['the createdAt', (raw) => { raw.createdAt = 99 }],
    ])('a change of %s changes the hash', async (_name, mutate) => {
        expect(await hashOf(mutate)).not.toBe(await hashOf(() => { }))
    })

    test('paused and updatedAt do not change the hash', async () => {
        const before = await hashOf(() => { })
        expect(await hashOf((raw) => { raw.paused = true })).toBe(before)
        expect(await hashOf((raw) => { raw.updatedAt = 12345 })).toBe(before)
    })

    test('a definition that is not a plain object has no hash', async () => {
        expect(await remindArmHash(null)).toBeNull()
        expect(await remindArmHash([])).toBeNull()
    })
})

describe('remindIsArmed', () => {
    test('arms only a matching hv 1 arm; hv 2, another hash and a null hash read unarmed', async () => {
        const hash = await remindArmHash(base())
        expect(remindIsArmed(makeArm(hash ?? '', 3), hash)).toBe(true)
        expect(remindIsArmed({ hv: 2, hash, at: 3 }, hash)).toBe(false)
        expect(remindIsArmed(makeArm('other', 3), hash)).toBe(false)
        expect(remindIsArmed(makeArm('x', 3), null)).toBe(false)
        expect(remindIsArmed(undefined, hash)).toBe(false)
    })
})

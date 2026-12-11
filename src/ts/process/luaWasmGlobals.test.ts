// @vitest-environment node

import { describe, expect, test } from 'vitest'
import { captureAddedAccessors, restoreAccessors } from './luaWasmGlobals'

// The shape the wasmoon glue defines: an own, configurable accessor.
function defineAccessor(target: object, key: string, value: unknown = key): () => unknown {
  const get = () => value
  Object.defineProperty(target, key, { configurable: true, get })
  return get
}

function getterOf(target: object, key: string): unknown {
  return Object.getOwnPropertyDescriptor(target, key)?.get
}

const settled = async () => undefined

describe('captureAddedAccessors and restoreAccessors', () => {
  test('G3a records only the added or replaced configurable accessors', async () => {
    const target: Record<string, unknown> = { plain: 1 }
    const kept = defineAccessor(target, 'kept')
    const replacedBefore = defineAccessor(target, 'replaced')
    Object.defineProperty(target, 'fixed', { configurable: false, get: () => 1 })
    let added!: () => unknown
    let replaced!: () => unknown
    const { records } = await captureAddedAccessors(target, () => {
      added = defineAccessor(target, 'added')
      replaced = defineAccessor(target, 'replaced')
      Object.defineProperty(target, 'data', { configurable: true, value: 1 })
      return 0
    }, settled)
    expect(records.map((record) => record.key).sort()).toEqual(['added', 'replaced'])
    expect(records.find((record) => record.key === 'added')).toMatchObject({ getter: added, previous: undefined })
    expect(records.find((record) => record.key === 'replaced')?.getter).toBe(replaced)
    expect(records.find((record) => record.key === 'replaced')?.previous?.get).toBe(replacedBefore)
    expect(getterOf(target, 'kept')).toBe(kept)
  })

  test('G3b restore deletes an added key and redefines a replaced one', async () => {
    const target: Record<string, unknown> = {}
    const replacedBefore = defineAccessor(target, 'replaced')
    const { records } = await captureAddedAccessors(target, () => {
      defineAccessor(target, 'added')
      defineAccessor(target, 'replaced')
      return 0
    }, settled)
    restoreAccessors(target, records)
    expect(Object.getOwnPropertyDescriptor(target, 'added')).toBeUndefined()
    expect(getterOf(target, 'replaced')).toBe(replacedBefore)
  })

  test('G3c a key replaced after the build is left alone', async () => {
    const target: Record<string, unknown> = {}
    const { records } = await captureAddedAccessors(target, () => {
      defineAccessor(target, 'a')
      defineAccessor(target, 'b')
      return 0
    }, settled)
    const later = defineAccessor(target, 'a', 'later')
    Object.defineProperty(target, 'b', { configurable: true, value: 'data', writable: true })
    restoreAccessors(target, records)
    expect(getterOf(target, 'a')).toBe(later)
    expect(target.b).toBe('data')
  })

  test('G3d1 a build that defines synchronously records its own keys and not a foreign one defined while it settles', async () => {
    const target: Record<string, unknown> = {}
    const { records } = await captureAddedAccessors(target, () => {
      defineAccessor(target, 'K')
      return 0
    }, async () => {
      defineAccessor(target, 'F')
    })
    expect(records.map((record) => record.key)).toEqual(['K'])
  })

  test('G3d2 a build that defines nothing synchronously records what appears by the time it settles', async () => {
    const target: Record<string, unknown> = {}
    const { records } = await captureAddedAccessors(target, () => 0, async () => {
      defineAccessor(target, 'K')
    })
    expect(records.map((record) => record.key)).toEqual(['K'])
  })

  test('G3e a constructor that throws, or a settle that rejects, restores its own keys and rethrows', async () => {
    const target: Record<string, unknown> = {}
    await expect(captureAddedAccessors(target, () => {
      defineAccessor(target, 'K')
      throw new Error('construct failed')
    }, settled)).rejects.toThrow('construct failed')
    expect(Object.getOwnPropertyDescriptor(target, 'K')).toBeUndefined()

    await expect(captureAddedAccessors(target, () => {
      defineAccessor(target, 'S')
      return 0
    }, async () => {
      throw new Error('settle failed')
    })).rejects.toThrow('settle failed')
    expect(Object.getOwnPropertyDescriptor(target, 'S')).toBeUndefined()

    await expect(captureAddedAccessors(target, () => 0, async () => {
      defineAccessor(target, 'L')
      throw new Error('late settle failed')
    })).rejects.toThrow('late settle failed')
    expect(Object.getOwnPropertyDescriptor(target, 'L')).toBeUndefined()
  })
})

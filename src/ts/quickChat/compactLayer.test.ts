import { afterEach, expect, test } from 'vitest'
import { compactLayerShown, setCompactLayerShown } from './compactLayer'

afterEach(() => setCompactLayerShown(false))

test('the layer flag starts false and follows the controller', () => {
    expect(compactLayerShown()).toBe(false)
    setCompactLayerShown(true)
    expect(compactLayerShown()).toBe(true)
    setCompactLayerShown(false)
    expect(compactLayerShown()).toBe(false)
})

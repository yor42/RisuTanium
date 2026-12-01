import { describe, expect, test, vi } from 'vitest'
import { canvasToBase64, canvasToBytes } from './canvasEncode'

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47]
const b64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes))

describe('canvasEncode', () => {
    test('encodes through toDataURL and never calls the slow toBlob', () => {
        const canvas = {
            toDataURL: vi.fn(() => `data:image/png;base64,${b64(PNG_HEAD)}`),
            toBlob: vi.fn(),
        }
        expect(Array.from(canvasToBytes(canvas, 'image/png') ?? [])).toEqual(PNG_HEAD)
        expect(canvasToBase64(canvas, 'image/png')).toBe(b64(PNG_HEAD))
        expect(canvas.toDataURL).toHaveBeenCalledWith('image/png')
        expect(canvas.toBlob).not.toHaveBeenCalled()
    })

    test('keeps every byte value, including high and zero bytes', () => {
        const all = Array.from({ length: 256 }, (_, i) => i)
        const canvas = { toDataURL: () => `data:image/jpeg;base64,${b64(all)}` }
        expect(Array.from(canvasToBytes(canvas, 'image/jpeg') ?? [])).toEqual(all)
    })

    test('a format fallback or an empty canvas is null, not wrong bytes', () => {
        expect(canvasToBytes({ toDataURL: () => `data:image/png;base64,${b64(PNG_HEAD)}` }, 'image/jpeg')).toBeNull()
        expect(canvasToBytes({ toDataURL: () => 'data:,' }, 'image/png')).toBeNull()
        expect(canvasToBase64({ toDataURL: () => 'data:image/png;base64,' }, 'image/png')).toBeNull()
    })
})

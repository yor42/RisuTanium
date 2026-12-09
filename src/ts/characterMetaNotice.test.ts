import { beforeEach, describe, expect, test, vi } from 'vitest'

const alertNormal = vi.hoisted(() => vi.fn())
vi.mock('./alert', () => ({ alertNormal }))

import { language } from '../lang'
import { announceCharMetaUnreadable } from './characterMetaNotice'

describe('N1b: announceCharMetaUnreadable', () => {
    beforeEach(() => alertNormal.mockClear())

    test('posts exactly one alert with the charMetaUnreadable text', () => {
        announceCharMetaUnreadable()
        expect(alertNormal).toHaveBeenCalledTimes(1)
        expect(alertNormal).toHaveBeenCalledWith(language.charMetaUnreadable)
        expect(language.charMetaUnreadable).toBeTruthy()
    })
})

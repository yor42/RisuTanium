import { describe, expect, test } from 'vitest'
import { isServiceAccountEmail } from './vertexToken'

describe('isServiceAccountEmail', () => {
    test.each([
        'name@project.iam.gserviceaccount.com',
        '123-compute@developer.gserviceaccount.com',
        'x@gserviceaccount.com',
    ])('accepts %s', (email) => {
        expect(isServiceAccountEmail(email)).toBe(true)
    })

    test.each([
        '',
        'gserviceaccount.com',
        'evil.com/?gserviceaccount.com',
        'x@evil.com#gserviceaccount.com',
        'x@gserviceaccount.com.evil.com',
        'x@evilgserviceaccount.com',
        '@gserviceaccount.com',
    ])('rejects %j', (email) => {
        expect(isServiceAccountEmail(email)).toBe(false)
    })
})

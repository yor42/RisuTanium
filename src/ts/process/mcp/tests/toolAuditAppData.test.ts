/**
 * The approval log entry of an app-data decision names the character by kind and id only (T-AUD1): no name, no argument
 * and no content reaches the entry, and the server is the classified `internal:appdata`.
 */
import { describe, expect, test } from 'vitest'
import { auditServer, buildAuditEntry } from '../toolAudit'

describe('internal:appdata audit entries', () => {
    test('T-AUD1 the target is kind:id and no name or argument byte is written', async () => {
        const entry = buildAuditEntry({
            dec: 'once', src: 'dialog', cap: 'read', tool: 'app_read', url: 'internal:appdata',
            args: { id: 'CANARY-NAME', kind: 'character', part: 'info' },
            target: { kind: 'character', id: 'cha-123' },
        }, await auditServer('internal:appdata'))
        expect(entry).toMatchObject({ dec: 'once', src: 'dialog', cap: 'read', tool: 'app_read', srv: 'internal:appdata', tgt: 'character:cha-123', n: null })
        expect(JSON.stringify(entry)).not.toContain('CANARY')
    })

    test('an entry with no target has none, and another internal client keeps its own rule', () => {
        expect(buildAuditEntry({ dec: 'refused', src: 'run', tool: 'app_read', url: 'internal:appdata' }, 'internal:appdata').tgt).toBeNull()
        expect(buildAuditEntry({ dec: 'once', src: 'dialog', tool: 'x', url: 'internal:pure', target: { kind: 'character', id: 'cha-1' } }, 'internal:pure').tgt).toBeNull()
    })
})

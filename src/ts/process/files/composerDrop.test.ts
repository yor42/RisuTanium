import { beforeEach, describe, expect, it, vi } from 'vitest'

const posted = vi.hoisted(() => ({ calls: [] as Array<{ name: string, key: unknown, hint: unknown, queryText: string }> }))
const toasts = vi.hoisted(() => [] as string[])

vi.mock('../../toast/toastHost.svelte', () => ({ postToast: (init: { text: string }) => { toasts.push(init.text) } }))
vi.mock('./multisend', () => ({
    postChatFile: vi.fn(async (file: { name: string }, key: unknown, hint: unknown, _report: unknown, options: { queryText: string }) => {
        posted.calls.push({ name: file.name, key, hint, queryText: options.queryText })
        return [{ type: 'asset', data: `id-${file.name}` }]
    }),
}))
vi.mock('../composerDrafts.svelte', () => ({ peek: () => ({ messageInput: 'query' }) }))
vi.mock('../composerSurface.svelte', () => ({
    beginChatFileUpload: () => () => {},
    trackChatFileAttachment: async (_key: unknown, run: (report: () => void) => Promise<unknown>) => run(() => {}),
}))

import { attachComposerBatch, fileDragOver, fileDrop } from './composerDrop'
import { planFiles } from './attachFiles'

function dragEvent(type: string, files: File[], types: string[] = ['Files']): DragEvent {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: { types, files, dropEffect: 'none' } })
    return event as unknown as DragEvent
}

beforeEach(() => {
    posted.calls.length = 0
    toasts.length = 0
})

describe('fileDragOver', () => {
    it('claims a file drag with copy, or none when locked', () => {
        const open = dragEvent('dragover', [])
        fileDragOver(open, false)
        expect(open.defaultPrevented).toBe(true)
        expect(open.dataTransfer!.dropEffect).toBe('copy')
        const locked = dragEvent('dragover', [])
        fileDragOver(locked, true)
        expect(locked.defaultPrevented).toBe(true)
        expect(locked.dataTransfer!.dropEffect).toBe('none')
    })

    it('leaves an in-app and a text drag alone', () => {
        for (const types of [['Files', 'application/x-risu-app-internal-drag'], ['text/plain']]) {
            const event = dragEvent('dragover', [], types)
            fileDragOver(event, false)
            expect(event.defaultPrevented).toBe(false)
            expect(event.dataTransfer!.dropEffect).toBe('none')
        }
    })
})

describe('fileDrop', () => {
    it('hands the planned files to attach and stops the event', () => {
        const attach = vi.fn()
        const event = dragEvent('drop', [new File(['a'], 'a.png'), new File(['b'], 'b.pdf')])
        const stop = vi.spyOn(event, 'stopPropagation')
        fileDrop(event, false, attach)
        expect(event.defaultPrevented).toBe(true)
        expect(stop).toHaveBeenCalled()
        expect(attach).toHaveBeenCalledTimes(1)
        const [accepted, skipped] = attach.mock.calls[0]
        expect(accepted.map((item: { name: string }) => item.name)).toEqual(['a.png'])
        expect(skipped).toHaveLength(1)
    })

    it('swallows a locked drop without attaching', () => {
        const attach = vi.fn()
        const event = dragEvent('drop', [new File(['a'], 'a.png')])
        fileDrop(event, true, attach)
        expect(event.defaultPrevented).toBe(true)
        expect(attach).not.toHaveBeenCalled()
    })

    it('ignores an empty drop and a non-file drag', () => {
        const attach = vi.fn()
        fileDrop(dragEvent('drop', []), false, attach)
        const internal = dragEvent('drop', [new File(['a'], 'a.png')], ['Files', 'application/x-risu-app-internal-drag'])
        fileDrop(internal, false, attach)
        expect(attach).not.toHaveBeenCalled()
        expect(internal.defaultPrevented).toBe(false)
    })
})

describe('attachComposerBatch', () => {
    it('reads the key and hint once, before any upload settles, and appends each result at that key', async () => {
        const key = { chaId: 'c', chatId: 'one' }
        const hint = { owner: {}, chat: {} }
        const record = { messageInput: '', fileInput: [] as string[] }
        const surface = {
            resolveDraftKeyForWrite: vi.fn(() => key),
            writeDraftAt: vi.fn((_key: unknown, update: (draft: typeof record) => void) => { update(record) }),
        }
        const hintOf = vi.fn(() => hint as never)
        const { accepted, skipped } = planFiles([new File(['a'], 'a.png'), new File(['b'], 'b.png'), new File(['c'], 'c.pdf')])
        await attachComposerBatch(surface as never, hintOf, accepted, skipped)
        expect(surface.resolveDraftKeyForWrite).toHaveBeenCalledTimes(1)
        expect(hintOf).toHaveBeenCalledTimes(1)
        expect(posted.calls).toEqual([
            { name: 'a.png', key, hint, queryText: 'query' },
            { name: 'b.png', key, hint, queryText: 'query' },
        ])
        expect(surface.writeDraftAt.mock.calls.every((call) => call[0] === key)).toBe(true)
        expect(record.fileInput).toEqual(['id-a.png', 'id-b.png'])
        expect(toasts).toHaveLength(1)
        expect(toasts[0]).toContain('c.pdf')
    })
})

// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest'

const posted: Array<{ kind?: string, text: string }> = []
vi.mock('../../toast/toastHost.svelte', () => ({ postToast: (init: { kind?: string, text: string }) => { posted.push(init) } }))
vi.mock('src/lang', () => ({ language: {
    chatShellAttachReasonType: 'unsupported type',
    chatShellAttachReasonSize: (size: string) => `over ${size} MB`,
    chatShellAttachReasonFailed: 'could not be attached',
    chatShellAttachSkipped: (files: string) => `Not attached: ${files}.`,
    chatShellAttachSupported: (types: string) => `Supported types: ${types}.`,
} }))

import { RISU_APP_INTERNAL_DRAG_TYPE } from '../../dragTypes'
import { attachPlanned, chatFileExts, filesOfClipboard, filesOfTransfer, isFileDrag, planFiles, reportSkipped, skippedSummary } from './attachFiles'

const file = (name: string, type = '') => new File(['x'], name, { type })

describe('planFiles', () => {
    test('accepts every picker extension, case-insensitively, and names the rest as unsupported', () => {
        const names = chatFileExts.map((ext) => `a.${ext.toUpperCase()}`)
        const { accepted, skipped } = planFiles([...names.map((name) => file(name)), file('doc.pdf'), file('archive.zip'), file('clip.avi'), file('clip.mpeg')])
        expect(accepted.map((item) => item.name)).toEqual(names)
        expect(skipped).toEqual([
            { name: 'doc.pdf', reason: 'type' }, { name: 'archive.zip', reason: 'type' },
            { name: 'clip.avi', reason: 'type' }, { name: 'clip.mpeg', reason: 'type' },
        ])
    })

    test('a screenshot with no extension takes one from its image type; a non-image without one is refused', () => {
        const { accepted, skipped } = planFiles([file('', 'image/png'), file('shot', 'image/jpeg'), file('notes', 'application/pdf')])
        expect(accepted.map((item) => item.name)).toEqual(['pasted.png', 'shot.jpg'])
        expect(skipped).toEqual([{ name: 'notes', reason: 'type' }])
    })

    test('picker extensions never include formats the inlay store cannot write', () => {
        expect(chatFileExts).not.toContain('mpeg')
        expect(chatFileExts).not.toContain('avi')
    })
})

describe('isFileDrag and transfer readers', () => {
    test('only an external file drag counts', () => {
        expect(isFileDrag({ types: ['Files'] })).toBe(true)
        expect(isFileDrag({ types: ['text/plain'] })).toBe(false)
        expect(isFileDrag({ types: ['Files', RISU_APP_INTERNAL_DRAG_TYPE] })).toBe(false)
        expect(isFileDrag(null)).toBe(false)
    })

    test('a drop yields all its files in order', () => {
        const files = [file('a.png'), file('b.mp3'), file('c.txt')]
        expect(filesOfTransfer({ files } as unknown as DataTransfer).map((item) => item.name)).toEqual(['a.png', 'b.mp3', 'c.txt'])
    })

    test('a clipboard yields file items only', () => {
        const transfer = { items: [{ kind: 'string', getAsFile: () => null }, { kind: 'file', getAsFile: () => file('a.png') }, { kind: 'file', getAsFile: () => file('b.wav') }] } as unknown as DataTransfer
        expect(filesOfClipboard(transfer).map((item) => item.name)).toEqual(['a.png', 'b.wav'])
    })
})

describe('attachPlanned and the summary', () => {
    test('attaches what fits and lists every skipped file once, in one toast', async () => {
        const { accepted, skipped } = planFiles([file('a.png'), file('big.mp4'), file('bad.mp3'), file('x.zip')])
        const attached: string[] = []
        const all = await attachPlanned(accepted, skipped, async (item, onRefused) => {
            if (item.name === 'big.mp4') { onRefused('big.mp4', 1024 * 1024 * 1024); return }
            if (item.name === 'bad.mp3') throw new Error('Not enough space for bad.mp3.')
            attached.push(item.name)
        })
        expect(attached).toEqual(['a.png'])
        reportSkipped(all)
        expect(posted).toHaveLength(1)
        expect(posted[0].kind).toBe('warning')
        expect(posted[0].text).toBe('Not attached: x.zip (unsupported type), big.mp4 (over 1073 MB), bad.mp3 (Not enough space for bad.mp3.). Supported types: JPG, JPEG, PNG, WEBP, GIF, AVIF, WAV, MP3, OGG, FLAC, MP4, WEBM, MKV, PO, TXT.')
    })

    test('no toast when nothing was skipped; no type list unless a type was refused', () => {
        posted.length = 0
        reportSkipped([])
        expect(posted).toHaveLength(0)
        expect(skippedSummary([{ name: 'a.mp4', reason: 'size', limitBytes: 1048576 }])).toBe('Not attached: a.mp4 (over 1 MB).')
    })
})

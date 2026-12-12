// The send pipeline and the chat shell are reached only through their lazy chunks: the entry's static imports of the
// composer, slash commands, previews, the v3 host and the flip blocker must stay on leaf modules.
import { sep } from 'node:path'
import { describe, expect, test } from 'vitest'
import { SRC, eagerGraph } from '../../lib/Utility/eagerGraphKit'

describe('send pipeline and chat shell leave the eager module graph', () => {
    // Regression reproducer: fails on a base where an eager importer still reaches process/index.svelte.ts or ChatShell.svelte.
    test('no static path from the entry reaches the send module, hypav3 or the chat shell', () => {
        const { files } = eagerGraph()
        const reached = [...files].map((f) => f.slice(SRC.length + 1).split(sep).join('/'))
        // The trigger runner and the CBS registry stay eager: they carry synchronous callers.
        expect(reached).toContain('ts/process/triggers.ts')
        expect(reached).toContain('ts/cbs.ts')
        expect(reached).toContain('ts/process/activeUnits.ts')
        for (const heavy of [
            'ts/process/index.svelte.ts',
            'ts/process/memory/hypav3.ts',
            'ts/process/memory/hypav2.ts',
            'ts/process/memory/supaMemory.ts',
            'ts/process/memory/hypamemoryv2.ts',
            'ts/process/memory/hanuraiMemory.ts',
            'ts/process/group.ts',
            'ts/process/prereroll.ts',
            'ts/process/recheck.ts',
            'ts/process/exampleMessages.ts',
            'ts/process/depthPlacement.ts',
            'ts/process/latestSnapshot.ts',
            'ts/process/webllm.ts',
            'lib/ChatShell/ChatShell.svelte',
            'lib/ChatShell/LongChatHint.svelte',
            'ts/chatShell/findSession.ts',
            'ts/chatShell/scrubber.ts',
            'ts/chatShell/streamSpans.ts',
            'ts/process/request/request.ts',
            'ts/process/request/openAI/requests.ts',
            'ts/process/request/anthropic.ts',
            'ts/process/request/google.ts',
            'ts/process/templates/chatTemplate.ts',
            'ts/process/mcp/mcp.ts',
            'ts/process/mcp/toolAudit.ts',
            'ts/process/mcp/stdioSpec.ts',
            'ts/usage/usageCapture.ts',
            'ts/usage/usageMeter.ts',
            'ts/process/nativeReply/ownedStream.ts',
            'ts/process/prompt.ts',
            'ts/process/stringlize.ts',
        ]) expect(reached).not.toContain(heavy)
        // The request chunk's importers stay eager and reach it through the lazy seam only.
        for (const kept of [
            'ts/process/scriptings.ts',
            'ts/translator/translator.ts',
            'ts/process/stableDiff.ts',
            'ts/process/suggestionRequest.ts',
            'ts/plugins/apiV3/v3.svelte.ts',
        ]) expect(reached).toContain(kept)
        // The lazy-load seams themselves stay in the entry's graph, free of the send and request pipelines.
        expect(reached).toContain('ts/process/sendChunk.ts')
        expect(reached).toContain('ts/chunkLoader.ts')
    }, 60000)
})

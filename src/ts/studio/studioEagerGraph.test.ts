// Studio's history graph is reached only through the Studio screen chunk: the entry's static imports (the screen state,
// its Back bridge, the Home entry) must stay on leaf modules.
import { sep } from 'node:path'
import { describe, expect, test } from 'vitest'
import { SRC, eagerGraph } from '../../lib/Utility/eagerGraphKit'

describe('Studio history graph leaves the eager module graph', () => {
    // Regression reproducer: fails on a base where studioScreen.svelte.ts or the risky text import these modules.
    test('no static path from the entry reaches the history model, field registry, preset target or asset codecs', () => {
        const { files } = eagerGraph()
        const reached = [...files].map((f) => f.slice(SRC.length + 1).split(sep).join('/'))
        // The screen state stays eager: Home opens Studio synchronously and reads its result.
        expect(reached).toContain('ts/studio/studioScreen.svelte.ts')
        expect(reached).toContain('ts/studio/assets/assetOwnerKeys.ts')
        for (const heavy of [
            'ts/studio/history/historyModel.ts',
            'ts/studio/history/fieldRegistry.ts',
            'ts/studio/history/objectListOps.ts',
            'ts/studio/edit/presetTarget.ts',
            'ts/studio/edit/presetFields.ts',
            'ts/studio/edit/assetSetters.ts',
            'ts/studio/assets/referenceTargets.ts',
            'ts/studio/assets/referenceScan.ts',
            'ts/studio/assets/folderCodec.ts',
            'ts/studio/ownerModel.ts',
        ]) expect(reached).not.toContain(heavy)
    }, 60000)
})

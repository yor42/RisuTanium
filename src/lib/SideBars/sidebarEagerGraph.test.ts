// The Sidebar panels are lazy chunks: nothing the entry reaches through static imports may pull them in.
import { sep } from 'node:path'
import { describe, expect, test } from 'vitest'
import { SRC, eagerGraph } from '../Utility/eagerGraphKit'

describe('Sidebar panels leave the eager module graph', () => {
    // Regression reproducer: fails on a base where Sidebar.svelte statically imports these panels.
    test('no static path from the entry reaches QuickSettingsGUI, CharConfig, DevTool or ShellSidebar', () => {
        const { files } = eagerGraph()
        const reached = [...files].map((f) => f.slice(SRC.length + 1).split(sep).join('/'))
        expect(reached).toContain('lib/SideBars/Sidebar.svelte')
        for (const panel of [
            'lib/Others/QuickSettingsGUI.svelte',
            'lib/SideBars/CharConfig.svelte',
            'lib/SideBars/DevTool.svelte',
            'lib/ChatShell/sidebar/ShellSidebar.svelte',
        ]) expect(reached).not.toContain(panel)
    }, 60000)
})

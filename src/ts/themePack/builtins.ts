// The built-in packs: the shipped chat themes, bundled as `.risutheme` archives (src/ts/themePack/bundled). Each listing entry
// carries the metadata the picker shows without reading the archive, and the archive's URL with its size and SHA-256 pins. The
// apply path reads the archive through the installed-archive intake and refuses bytes that do not match the pins, so the bytes
// that run are the bytes the build-time test judged. The manifest values are those of the archive's own manifest.
import originNavyUrl from './bundled/origin-navy.risutheme?url'
import bananaCocoaUrl from './bundled/banana-cocoa.risutheme?url'
import scratchWhiteUrl from './bundled/scratch-white.risutheme?url'
import officeSheetUrl from './bundled/office-sheet.risutheme?url'
import terranEclipseUrl from './bundled/terran-eclipse.risutheme?url'
import aquaHaloUrl from './bundled/aqua-halo.risutheme?url'
import elementalIvoryUrl from './bundled/elemental-ivory.risutheme?url'

export interface BuiltinArchive {
    /** Where the bundled archive is fetched from. */
    url: string
    /** The exact byte length of the archive. */
    size: number
    /** The lower-case hex SHA-256 of the archive's bytes. */
    sha256: string
}

export interface BuiltinPack {
    id: `builtin:${string}`
    slug: string
    name: string
    version: string
    license: string
    attribution: string
    modes: readonly ('light' | 'dark')[]
    /** The tile colours, equal to what the install derives from the archive's chat sheet (or its manifest colours); pinned by the built-ins test. */
    mainColor: string
    secondaryColor: string
    archive: BuiltinArchive
}

export const BUILTIN_PACKS: readonly BuiltinPack[] = [
    {
        id: 'builtin:origin-navy', slug: 'origin-navy', name: 'Origin Navy', version: '1.0.0', license: 'GPL-3.0',
        attribution: 'RisuTanium contributors', modes: ['dark'], mainColor: '#8be9fd', secondaryColor: '#21222c',
        archive: { url: originNavyUrl, size: 8504, sha256: '74d7e87b292d649d04e82bf861fc905ce48a1ae05d2e8d54cf3e6583bc61d70b' },
    },
    {
        id: 'builtin:banana-cocoa', slug: 'banana-cocoa', name: 'Banana Cocoa', version: '1.0.0', license: 'GPL-3.0',
        attribution: 'RisuTanium contributors', modes: ['light'], mainColor: '#ffe14d', secondaryColor: '#bccedd',
        archive: { url: bananaCocoaUrl, size: 176371, sha256: 'd3e1b0b7602d3a2e74474ac1c153340383c28b9a6d75149dd553fde17e1f8b14' },
    },
    {
        id: 'builtin:scratch-white', slug: 'scratch-white', name: 'Scratch White', version: '1.0.0', license: 'GPL-3.0',
        attribution: 'RisuTanium contributors', modes: ['light'], mainColor: '#1f4aa8', secondaryColor: '#fdfdfa',
        archive: { url: scratchWhiteUrl, size: 1331317, sha256: '399bed33940bd932e19f0b3547ed12fc442b5e82942244395be9e4a6c7438ac2' },
    },
    {
        id: 'builtin:office-sheet', slug: 'office-sheet', name: 'Office Sheet', version: '1.0.0', license: 'GPL-3.0',
        attribution: 'RisuTanium contributors', modes: ['light'], mainColor: '#1a55ba', secondaryColor: '#f3f4f6',
        archive: { url: officeSheetUrl, size: 9461, sha256: 'a9f291fbcfebe2717949a4a36d28139d170d55bec0728deef4486596db5299e9' },
    },
    {
        id: 'builtin:terran-eclipse', slug: 'terran-eclipse', name: 'Terran Eclipse', version: '1.0.0', license: 'GPL-3.0',
        attribution: 'RisuTanium contributors', modes: ['dark'], mainColor: '#4da6ff', secondaryColor: '#1e2125',
        archive: { url: terranEclipseUrl, size: 132491, sha256: '5367245b1a13cc8b27c5d3a9d09374e6622de8eaa23b366fb42949b61add81e6' },
    },
    {
        id: 'builtin:aqua-halo', slug: 'aqua-halo', name: 'Aqua Halo', version: '1.0.0', license: 'GPL-3.0',
        attribution: 'RisuTanium contributors', modes: ['light'], mainColor: '#175699', secondaryColor: '#bce2f5',
        archive: { url: aquaHaloUrl, size: 348733, sha256: '72b637c276321e0b9bf3d350bdd21d2e5f955d7249b379bc2945153a0045b85a' },
    },
    {
        id: 'builtin:elemental-ivory', slug: 'elemental-ivory', name: 'Elemental Ivory', version: '1.0.0', license: 'GPL-3.0',
        attribution: 'RisuTanium contributors', modes: ['dark'], mainColor: '#dcb866', secondaryColor: '#12152a',
        archive: { url: elementalIvoryUrl, size: 124502, sha256: '075ef04443ae50d756cb13324873db758d30dbdd3f84dd163bd8c8348583eeae' },
    },
]

/** An exact match on the id; an id of a newer build's built-in is not found. */
export function builtinPackById(id: string): BuiltinPack | null {
    return BUILTIN_PACKS.find((pack) => pack.id === id) ?? null
}

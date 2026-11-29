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
        archive: { url: originNavyUrl, size: 1619, sha256: 'f9b1d61adf8423ae034e875451ef4b9ff932e645458c7bcfc4522d718dc8305c' },
    },
    {
        id: 'builtin:banana-cocoa', slug: 'banana-cocoa', name: 'Banana Cocoa', version: '1.0.0', license: 'GPL-3.0',
        attribution: 'RisuTanium contributors', modes: ['light'], mainColor: '#ffe14d', secondaryColor: '#bccedd',
        archive: { url: bananaCocoaUrl, size: 175437, sha256: '59b9429f9e9ccb802fadc00c66a32ff7f54f9383120dc8c906ce8cb2671f0691' },
    },
    {
        id: 'builtin:scratch-white', slug: 'scratch-white', name: 'Scratch White', version: '1.0.0', license: 'GPL-3.0',
        attribution: 'RisuTanium contributors', modes: ['light'], mainColor: '#1f4aa8', secondaryColor: '#fdfdfa',
        archive: { url: scratchWhiteUrl, size: 1331317, sha256: '399bed33940bd932e19f0b3547ed12fc442b5e82942244395be9e4a6c7438ac2' },
    },
    {
        id: 'builtin:office-sheet', slug: 'office-sheet', name: 'Office Sheet', version: '1.0.0', license: 'GPL-3.0',
        attribution: 'RisuTanium contributors', modes: ['light'], mainColor: '#1a55ba', secondaryColor: '#f3f4f6',
        archive: { url: officeSheetUrl, size: 2869, sha256: '1d4076392f31f9d89b2a80e8521f73dbf5725915ae13c881b57b508ef4f27573' },
    },
    {
        id: 'builtin:terran-eclipse', slug: 'terran-eclipse', name: 'Terran Eclipse', version: '1.0.0', license: 'GPL-3.0',
        attribution: 'RisuTanium contributors', modes: ['dark'], mainColor: '#4da6ff', secondaryColor: '#1e2125',
        archive: { url: terranEclipseUrl, size: 132122, sha256: 'da6273d4eaab749d359fdbcfd53a2e9f4266fc871d3f78a336f3039f0a890a4f' },
    },
    {
        id: 'builtin:aqua-halo', slug: 'aqua-halo', name: 'Aqua Halo', version: '1.0.0', license: 'GPL-3.0',
        attribution: 'RisuTanium contributors', modes: ['light'], mainColor: '#175699', secondaryColor: '#bce2f5',
        archive: { url: aquaHaloUrl, size: 349245, sha256: 'd6b72b5d758a19e026ccdf617a874b2f55cbd2d49c19fecf582a8ed061a5f0d4' },
    },
    {
        id: 'builtin:elemental-ivory', slug: 'elemental-ivory', name: 'Elemental Ivory', version: '1.0.0', license: 'GPL-3.0',
        attribution: 'RisuTanium contributors', modes: ['dark'], mainColor: '#dcb866', secondaryColor: '#12152a',
        archive: { url: elementalIvoryUrl, size: 124471, sha256: '2b68754114951454134f92f170d72ee23ae2c3a43ae153205bfc8243c2cd0ad8' },
    },
]

/** An exact match on the id; an id of a newer build's built-in is not found. */
export function builtinPackById(id: string): BuiltinPack | null {
    return BUILTIN_PACKS.find((pack) => pack.id === id) ?? null
}

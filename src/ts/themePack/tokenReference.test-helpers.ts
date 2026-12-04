// The one copy of the token stylesheets and Studio part registries the theme pack validator judges against, and the
// reference checks in docs/design read. Test helper, pure data: no node API (the validator modules are scanned for one).

/** The repository-relative directory of the reference files; its sub-paths are the keys of TOKEN_FILES and STUDIO_PARTS. */
export const TOKEN_REFERENCE_REL = 'src/ts/themePack/reference'

/** sha256 of each reference file with line endings normalised to LF: the files are the validator's inputs and change only on purpose. */
export const TOKEN_REFERENCE_SHA256: Readonly<Record<string, string>> = {
    'chat/theme-tokens.css': '2899ee64423ef6534ae68e67568492353ec55720c5be7636c6e3c3cd4cf77c3b',
    'theme/nexus-tokens.css': '64431b39c79af027dcb007725120febe22fc1ea2e50dd48abec13382f17f51f6',
    'studio/studio-tokens.css': '188ff5ef335f3d1ead0d2e9549ae226467c41548fb636681ff6c82b66d74c9ca',
    'studio/st4.css': 'f10dad6ac88a9a3adff6b9e2bc5ddf6c71a32f171d2872f3f1809db1f1cc9713',
    'settings/theme-tokens.css': '6eafa047f713521f32c3e46d8ad7a6027659649ecd55119edf02a846e539cf21',
    'home/home-tokens.css': '8c0264db1d97ce4019ddd4afe55b487976bb6b7bcc9aa51b41d99f8b6d0b21cc',
    'theme/pattern-tokens.css': 'd8d1e416cf23307e4d6f50df039cf9a52dc19978ea518bbbb86d46fd7009ab85',
    'popups/overlay-tokens.css': '32e58e5840bc1e5a0be6c7ed9ff554632df59315d1ee5abeea776398ed1cb6a4',
    'studio/parts-shell.json': '955f3a6bb71963e1ab4321f22391034e8e8d0661dfd3bab9b0bcd314e3aa1501',
    'studio/parts-tgb.json': '395e8140ba7dd5f514e384f5b99aec5a8f6019448367c21c87ab60df69f92326',
    'studio/parts-lte.json': '427d53b6d58093f598c8a2484f28d00331c27529c2262575ba07d7a41bc3423d',
}

/** True for a file inside the reference directory: the exact `src/ts/themePack/reference/` segment, either separator. */
export function isTokenReference(file: string): boolean {
    return `/${file.replace(/\\/g, '/')}`.includes(`/${TOKEN_REFERENCE_REL}/`)
}

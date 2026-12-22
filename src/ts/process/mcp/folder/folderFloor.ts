import { denyPathKey } from '../../utility/workspace/workspacePolicy'

/**
 * The floor of the external folder (#1269): names no folder tool touches, whatever the user approved. Pure functions over
 * normalized path segments. The constants and the branch order mirror the native floor (`folder_fs/floor.rs`); the table
 * `src-tauri/tests/fixtures/folder-floor-cases.json` pins every verdict on both sides. The model text a floor refusal
 * carries is the deny-list text, so a refusal does not say which of the two refused.
 */

export type FolderFloorOp = 'read' | 'list' | 'walk' | 'write' | 'delete' | 'move'

/** Directories whose whole content is floor. */
const FLOOR_TREES: readonly string[] = [
    '.ssh',
    '.gnupg',
    '.aws',
    '.kube',
    '.azure',
    '.password-store',
    '.mozilla',
    'bravesoftware',
    'google-chrome',
    'microsoft-edge',
    'microsoft edge',
    'org.chromium.chromium',
    'com.vivaldi.vivaldi',
    'opera software',
    'com.operasoftware.opera',
    'com.operasoftware.operagx',
    'com.opera.opera',
    'google-chrome-beta',
    'google-chrome-unstable',
    'google-chrome-canary',
    'microsoft edge beta',
    'microsoft edge dev',
    'microsoft edge canary',
    'microsoft-edge-beta',
    'microsoft-edge-dev',
    '.thunderbird',
    'legacy_credentials',
    'org.mozilla.firefox',
]
/** Floor subtrees named by a contiguous run of segments (vendor layouts whose first segment alone is no floor). */
const FLOOR_SHAPES: readonly (readonly string[])[] = [
    ['google', 'chrome'],
    ['microsoft', 'edge'],
    ['firefox', 'profiles'],
    ['.config', 'gcloud'],
    ['roaming', 'gcloud'],
    ['.config', 'mozilla'],
    ['chromium', 'user data'],
    ['application support', 'chromium'],
    ['.config', 'chromium'],
    ['vivaldi', 'user data'],
    ['application support', 'vivaldi'],
    ['.config', 'vivaldi'],
    ['.config', 'opera'],
    ['google', 'chrome beta'],
    ['google', 'chrome dev'],
    ['google', 'chrome sxs'],
    ['google', 'chrome canary'],
    ['microsoft', 'edge beta'],
    ['microsoft', 'edge dev'],
    ['microsoft', 'edge sxs'],
    ['thunderbird', 'profiles'],
]
const FLOOR_EXTENSIONS: readonly string[] = ['.pem', '.key', '.p12', '.pfx', '.jks', '.keystore', '.kdb', '.kdbx', '.ppk']
const FLOOR_PREFIXES: readonly string[] = ['id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519']
const FLOOR_NAMES: readonly string[] = [
    'keystore.properties',
    '.netrc',
    '_netrc',
    '.npmrc',
    '.pypirc',
    '.git-credentials',
    'credentials.json',
    '.pgpass',
    'pgpass.conf',
    'application_default_credentials.json',
    'credentials.db',
    'access_tokens.db',
]
const ENV_TEMPLATES: readonly string[] = ['.env.example', '.env.sample', '.env.template']

function hasShape(keys: readonly string[], shape: readonly string[]): boolean {
    for (let start = 0; start + shape.length <= keys.length; start++) {
        if (shape.every((part, offset) => keys[start + offset] === part)) {
            return true
        }
    }
    return false
}

/** Whether reading `segments` (a file, or a directory being listed or walked) is refused. No segments is the root and is never floor. */
export function readFloor(segments: readonly string[]): boolean {
    const keys = segments.map(denyPathKey)
    if (keys.some((key) => FLOOR_TREES.includes(key))) {
        return true
    }
    if (FLOOR_SHAPES.some((shape) => hasShape(keys, shape))) {
        return true
    }
    const leaf = keys[keys.length - 1]
    if (leaf === undefined) {
        return false
    }
    if (leaf === '.env') {
        return true
    }
    if (leaf.startsWith('.env.')) {
        return !ENV_TEMPLATES.includes(leaf)
    }
    if (FLOOR_EXTENSIONS.some((extension) => leaf.endsWith(extension))) {
        return true
    }
    if (FLOOR_PREFIXES.some((prefix) => leaf.startsWith(prefix))) {
        return true
    }
    if (FLOOR_NAMES.includes(leaf)) {
        return true
    }
    if (keys.length >= 2) {
        const parent = keys[keys.length - 2]
        if ((parent === '.docker' && leaf === 'config.json') || (parent === '.git' && leaf === 'config')) {
            return true
        }
    }
    return false
}

/** A write, edit, delete or move source or destination: any `.git` segment, or whatever a read refuses. */
export function writeFloor(segments: readonly string[]): boolean {
    return segments.some((segment) => denyPathKey(segment) === '.git') || readFloor(segments)
}

function segmentsOf(rel: string): string[] {
    return rel === '' ? [] : rel.split('/')
}

/**
 * Whether `op` on the normalized relative path `rel` (`''` is the root) is refused. `list` and `walk` judge the directory
 * like a read; `move` judges `rel` as the source and `to` as the destination.
 */
export function floorRefuses(op: FolderFloorOp, rel: string, to?: string): boolean {
    switch (op) {
        case 'read':
        case 'list':
        case 'walk':
            return readFloor(segmentsOf(rel))
        case 'write':
        case 'delete':
            return writeFloor(segmentsOf(rel))
        case 'move':
            return writeFloor(segmentsOf(rel)) || (to !== undefined && writeFloor(segmentsOf(to)))
    }
}

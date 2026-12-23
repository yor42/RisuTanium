// Emits the repository's THIRD_PARTY_NOTICES.md to the root of the build output.
// A missing source file fails the build: the read is not guarded.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export function thirdPartyNoticesPlugin(sourcePath) {
    let root = process.cwd()
    return {
        name: 'third-party-notices',
        apply: 'build',
        configResolved(config) {
            root = config.root
        },
        generateBundle() {
            const source = readFileSync(sourcePath ?? join(root, 'THIRD_PARTY_NOTICES.md'))
            this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_NOTICES.md', source })
        },
    }
}

// Emits two files to the root of the build output: the repository's THIRD_PARTY_NOTICES.md, and RAPIDCBS-LICENSE.txt,
// the GPL text published in the installed @panpka/rapidcbs package beside the wasm that ships.
// A missing source file fails the build: the reads are not guarded.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export function thirdPartyNoticesPlugin(sourcePath, licensePath) {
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
            const license = readFileSync(licensePath ?? join(root, 'node_modules', '@panpka', 'rapidcbs', 'LICENSE.txt'))
            this.emitFile({ type: 'asset', fileName: 'RAPIDCBS-LICENSE.txt', source: license })
        },
    }
}

import { Sha256 } from '../assetHash'
import { normalizeSkillText, splitSkillText } from './frontmatter'
import cbsBasics from './bundled/cbs-basics/SKILL.md?raw'
import cbsCommon from './bundled/cbs-common/SKILL.md?raw'
import cbsFunctions from './bundled/cbs-functions/SKILL.md?raw'
import triggersAndScripts from './bundled/triggers-and-scripts/SKILL.md?raw'
import regexScripts from './bundled/regex-scripts/SKILL.md?raw'
import lorebook from './bundled/lorebook/SKILL.md?raw'
import luaApi from './bundled/lua-api/SKILL.md?raw'
import botPatterns from './bundled/bot-patterns/SKILL.md?raw'
import modules from './bundled/modules/SKILL.md?raw'
import appHowto from './bundled/app-howto/SKILL.md?raw'

export type SkillAudience = 'iris' | 'workspace'

/** A skill shipped inside the app. The audience is decided here and never read from the skill's own text. */
export interface BundledSkill {
    name: string
    description: string
    version?: string
    body: string
    audience: readonly SkillAudience[]
    /** Content hash of the skill's file set; see `skillContentHash`. */
    hash: string
}

/**
 * The content hash of a skill's files: SHA-256 over the files sorted by path in UTF-16 code-unit order, each
 * contributing `path`, a NUL, its LF-normalized text and a NUL. The result is the same on a CRLF and an LF checkout.
 */
export function skillContentHash(files: readonly { path: string, text: string }[]): string {
    const encoder = new TextEncoder()
    const sorted = files.slice().sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    const hasher = new Sha256()
    for (const file of sorted) {
        hasher.update(encoder.encode(`${file.path}\0${normalizeSkillText(file.text)}\0`))
    }
    return hasher.digestHex()
}

const IRIS_ONLY: readonly SkillAudience[] = Object.freeze(['iris'] as const)

function bundle(file: string, text: string, audience: readonly SkillAudience[]): BundledSkill {
    const split = splitSkillText(text)
    if ('reason' in split) {
        throw new Error(`Bundled skill file ${file} cannot be parsed: ${split.reason}`)
    }
    const skill: BundledSkill = {
        name: split.name,
        description: split.description,
        body: split.body,
        audience,
        hash: skillContentHash([{ path: 'SKILL.md', text }]),
    }
    if (split.version !== undefined) {
        skill.version = split.version
    }
    return skill
}

// The order is the order the Iris prompt lists its skills in. Built on the first `bundledFor` call, not at import,
// so the ten YAML parses and SHA-256 runs stay out of cold start.
let bundled: readonly BundledSkill[] | undefined

function bundledSkills(): readonly BundledSkill[] {
    return bundled ??= [
        bundle('bundled/cbs-basics/SKILL.md', cbsBasics, IRIS_ONLY),
        bundle('bundled/cbs-common/SKILL.md', cbsCommon, IRIS_ONLY),
        bundle('bundled/cbs-functions/SKILL.md', cbsFunctions, IRIS_ONLY),
        bundle('bundled/triggers-and-scripts/SKILL.md', triggersAndScripts, IRIS_ONLY),
        bundle('bundled/regex-scripts/SKILL.md', regexScripts, IRIS_ONLY),
        bundle('bundled/lorebook/SKILL.md', lorebook, IRIS_ONLY),
        bundle('bundled/lua-api/SKILL.md', luaApi, IRIS_ONLY),
        bundle('bundled/bot-patterns/SKILL.md', botPatterns, IRIS_ONLY),
        bundle('bundled/modules/SKILL.md', modules, IRIS_ONLY),
        bundle('bundled/app-howto/SKILL.md', appHowto, IRIS_ONLY),
    ]
}

export function bundledFor(audience: SkillAudience): readonly BundledSkill[] {
    return bundledSkills().filter((skill) => skill.audience.includes(audience))
}

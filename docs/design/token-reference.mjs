// The one place the reference checks find the token stylesheets and Studio part registries. They live in
// src/ts/themePack/reference (one copy shared with the app's theme pack validator); every check reads them through
// readTokenReference, which throws when a file is missing, so a missed repoint can never become an empty token map.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const TOKEN_REFERENCE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/ts/themePack/reference')

/** The absolute path of a reference file given its path under the reference directory; throws when it does not exist. */
export function tokenReferenceFile(rel) {
  const abs = path.join(TOKEN_REFERENCE_DIR, rel)
  if (!fs.existsSync(abs)) throw new Error(`token reference file is missing: ${rel} (looked in ${TOKEN_REFERENCE_DIR})`)
  return abs
}

/** The text of a reference file; no try/catch, so a missing or unreadable file throws. */
export function readTokenReference(rel) {
  return fs.readFileSync(tokenReferenceFile(rel), 'utf8')
}

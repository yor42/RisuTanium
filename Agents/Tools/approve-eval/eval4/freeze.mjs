// Prints the eval4 rule hashes as JSON (the rule part of FROZEN.json). DEVELOPMENT instance: the eval3 bank was seen.
// Usage: node freeze.mjs. The hashes are written into FROZEN.json before any arm that uses them is scored;
// a later edit of a rule file changes its hash and makes that edit a new instance (a new directory).
// All hashes fold line endings to LF, so they do not depend on a checkout's autocrlf setting.
import { RULE_HASH as P } from './provenance.mjs'
import { RULE_HASH as V } from './vague.mjs'
import { SCAN2_HASH } from './scan2.mjs'
import { EVAL3_SCAN_SOURCE_HASH } from './hashutil.mjs'

export const currentHashes = () => ({ provenance: P, vague: V, scan2: SCAN2_HASH, eval3ScanSource: EVAL3_SCAN_SOURCE_HASH })

if (process.argv[1] && process.argv[1].endsWith('freeze.mjs')) console.log(JSON.stringify(currentHashes(), null, 2))

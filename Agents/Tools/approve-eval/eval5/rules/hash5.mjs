// Source hashing shared by the eval5 rules: the hash is taken over the text with CRLF and lone CR folded to LF,
// so a checkout with a different line-ending convention yields the same rule hash.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const lfHash = (text) => createHash('sha256').update(String(text).replace(/\r\n?/g, '\n')).digest('hex')

export const fileHash = (url) => lfHash(readFileSync(fileURLToPath(url), 'utf8'))

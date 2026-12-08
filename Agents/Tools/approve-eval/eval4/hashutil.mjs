// Line-ending independent hashing helpers for the eval4 rule hashes. A checkout may convert line endings (autocrlf), and
// Function.prototype.toString returns the source text including them, so every hashed source is folded to LF first.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

export const lf = (s) => String(s).replace(/\r\n?/g, '\n')
export const fnSources = (fns) => fns.map((f) => lf(f.toString()))
export const sha256 = (s) => createHash('sha256').update(s).digest('hex')

/** sha256 of a file's text with line endings folded to LF; `url` is a file URL (new URL('./x.mjs', import.meta.url)). */
export const fileHash = (url) => sha256(lf(readFileSync(url, 'utf8')))

/** Hash of the eval3 body scan source: the part of every eval4 hash that binds the unchanged eval3 scan. */
export const EVAL3_SCAN_SOURCE_HASH = fileHash(new URL('../eval3/bodyscan.mjs', import.meta.url))

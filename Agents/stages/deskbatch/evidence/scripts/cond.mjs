import fs from 'node:fs'
const [src, dst] = process.argv.slice(2)
const j = JSON.parse(fs.readFileSync(src, 'utf8'))
const kinds = {}
for (const [k, v] of Object.entries(j.kinds || {})) kinds[k] = { expected: v.expected, found: v.found, matched: v.matched, missing: v.missing, extra: v.extra, changed: v.changed, addedKeys: v.addedKeys }
const diffs = (j.tree && j.tree.sample) || (j.tree && j.tree.differences) || j.tree
fs.writeFileSync(dst, JSON.stringify({ ok: j.ok, differences: j.differences, problems: j.problems, addedRootKeyCount: Array.isArray(j.addedRootKeys) ? j.addedRootKeys.length : j.addedRootKeys, file: j.file, resolution: j.resolution, kinds, tree: diffs }, null, 1))

# MC entries from pickconfirm (#2723, guard `pick --confirm folder` on Note 9 phone 2)

Block MC-15320..MC-15329 (lane A). Lane A folds this file into Maintainer-Context.

### MC-15320 — The guard matches the save-bar button in the single-quote attribute form phone 2 writes, 2026-12-22

Kind: product ruling

- Tag: maintainer ruling of 2026-12-22 (the guard is an honest-agent guard for the empty-playground Note 9s; fix the parse/match bug only, do not harden or tighten, PICK-LOCK and protected-node checks stay as they are). Related: #2723, #2683, MC-14172, MC-14177, MC-14179.
- Decision: `pick --confirm folder` accepts the English button as the dump of phone 2 writes it, `text='ALLOW ACCESS TO "NAME"'` (raw double quotes, attribute delimited by single quotes), as a third needle beside the Korean `'NAME'...` wording and the `&quot;` form. The host still demands exactly one of the three. Nothing else in the confirm path changed.

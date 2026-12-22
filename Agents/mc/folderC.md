# MC entries from folderC (#2672, access-manager stage C: grants file v2)

Block MC-15010..MC-15019 (lane A). Lane A folds this file into Maintainer-Context.

### MC-15010 — An edited folder name is at most 128 bytes and is stored only when edited, 2026-12-22

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option; persisted format). Related: #2672, #2636, MC-14947, MC-14943.
- Asked: how long the "name the assistant sees" for a granted folder may be. The name defaults to the folder's own name, which can exceed 128 bytes on Windows; the reader's limit is fixed once a release writes v2 (it can be raised later, never lowered without a version change). Offered "128 bytes, edits only (Recommended)", "Up to 1024 bytes", "Count characters, not bytes". Answer: **128 bytes, edits only.** The grants file stores `name` only when the user edits it, at most 128 bytes (about 42 Korean or 128 Latin characters). An unedited grant has no `name` and shows the full folder name (`grantAlias` falls back to the label), whatever its length.

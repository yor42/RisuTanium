STATUS: DONE
# Synthetic cards for Iris E3 private-card row

## Summary
Container: plain .json, spec chara_card_v3 (no PNG or charx needed). The file chooser calls selectFileByDom(["*"]), and readCharacterFile accepts any name ending in json.

## Files
- plain-card.json  sha256 2ed3d95c2ef35cbb9f6eb2e0f03d2ceb24102323b76de201eb9d0e71a45c7bc4
- private-card.json  sha256 a3fa3950415c22f3a248b687f7a088c131d897ac8bebe79c333a318d8012c51d
Folder: C:\Users\yor42\AppData\Local\Temp\risu-b715\rowsweep3\cards

## How the import reads license
importCharacterCardSpec sets license from data.extensions.risuai.license, so private-card.json has extensions.risuai.license = "private". The plain card has extensions.risuai = {} (no license).
Plain card note: with extensions = {} (no risuai object) the import threw in the host harness ("undefined" is not valid JSON, from safeStructuredClone fallback to rfdc under happy-dom). That is probably a harness artifact, not confirmed in the app. The shipped plain card uses risuai {}, like a real RisuAI export, which imports cleanly.

## Verification (execution)
Repo import code (importCharacterProcess, the same seam as src/ts/studio/edit/tests/triggerOps.cardFixture.test.ts, same mocks), run from a scratch test and config in C:\Users\yor42\AppData\Local\Temp\risu-b715\rowsweep3\verify (nothing added to the repo), command: node node_modules/vitest/vitest.mjs run --config <scratch config> from the worktree.
Result: 2 passed. private-card.json -> name "Synthetic Private", license "private", desc "Synthetic private card for tests". plain-card.json -> name "Synthetic Plain", license undefined.
Not covered: the real app, the device, and the assistant's private-question path (mocked storage only).

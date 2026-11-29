# group-eval

Offline, free measurement of the app's own group-chat speaker order (#993, candidate rank 2). It imports the shipped `groupOrder` (`src/ts/process/group.ts`) under vitest and runs it against synthetic scenes. No model, no network, no key; nothing in `src/` imports it and `pnpm test` never collects `*.harness.ts`. Synthetic names, roles and lines only.

## What it measures

`groupOrder` takes the active members and the last message and returns the members who reply, in order: members whose name has a word equal to a space-separated word of the message first, then each other member with probability `talkness` (default 4/6), and one random member if nobody joined. The harness gives each scene a gold member (the member the user's last message is for) and runs many seeded trials per scene (default 400), reporting how often the gold member replies first, how often at all, the mean number of replies per send, and, for reference, a name-rule-only pick and a uniform random pick.

Scene kinds (`dataset.mjs`, English and Korean, 3-4 members each, seed 993, 30 scenes per kind and language by default): `explicit-bare` (name as its own word), `explicit-punct` (name with a comma, question mark or full stop touching it), `role` (addressed as "doctor", no name), `reply-chain` (the user answers a question that member just asked), `mention-trap` (another member's name appears, the target is addressed by role).

## Running it

```powershell
$env:GROUP_OUT = "$env:TEMP\group-eval-out"   # must be outside the repository
node node_modules/vitest/vitest.mjs run --config Agents/Tools/group-eval/vitest.group.config.ts Agents/Tools/group-eval/group.harness.ts
```

A worktree needs a `node_modules` junction to the main checkout first. Options: `GROUP_PER_KIND`, `GROUP_TRIALS`. It writes `group.json` and `group.md` to `GROUP_OUT`. `Math.random` is replaced by a seeded generator before `group.ts` loads (lodash captures it at load), so a rerun gives identical numbers.

## Limits

- The scenes are templates; absolute rates describe these templates, not real chats. The kind rows say which cases the name rule can and cannot see.
- Gold is "who the message is for". Many real turns have no single right speaker; those are not scored here, so nothing here says how often a decision model would be better or worse than chance on open turns.
- The last message is the user's, so the app's "skip the previous speaker" filter never applies.
- There is no decision-model leg yet: it is only worth building if the baseline leaves a gap on the kinds that matter (see the findings file).

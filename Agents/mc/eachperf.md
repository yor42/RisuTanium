# #2764 linear `#each` maintainer rulings

Block MC-15580..15589. Raised in #2725 (a proposal to adopt RapidCBS, or to fix `#each` only).

### MC-15580 — Fix the `#each` prefix copy and rewrite `#each` to be linear
Kind: product ruling
Recorded 2026-12-23. The maintainer answered lane A's question on #2725: fix the `#each` prefix copy now AND do a full linear `#each` rewrite, so sequential and nested `#each` blocks cost work proportional to the input plus the expanded text. Parser output stays byte-identical for every input (MC-175): output text, variable writes, random draw order, `#func`/`call::` and the call stack limit, comments, pure/escape blocks, legacy blocks, early return and the reassembly of unclosed tags. The maintainer confirmed this session's start through AskUserQuestion ("Yes, start #2764").

### MC-15581 — RapidCBS adoption is parked
Kind: scope cut
Recorded 2026-12-23. The maintainer parked adopting RapidCBS (opt-in or as a replacement parser), so #2764 is the CBS parser only. Deferred: RapidCBS adoption, tracked in #2725, which stays open for lane A to answer its author. A later ticket may take it up; this entry does not rule it out. The two behaviour differences listed in the #2725 evidence (`{{// comment}}` output and `{{date}}`/`{{time}}` seconds) are unsettled: neither is recorded as a settled divergence from upstream.

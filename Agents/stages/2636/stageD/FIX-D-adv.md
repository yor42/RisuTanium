STATUS: DONE (two rows added, both red on mutant, green after byte-exact revert)
Both are regression reproducers for surviving Gate 2 r1 mutants (tests only; no application code changed).
1. ManagerAssistantFolders.svelte.test.ts, D-T6b "(NR) (v)": subject Remove all ends both permissions of g1,g2 before revokeSubject, leaves other subject's g9. R-A (delete the endFolderGrantAllowances loop in removeAll): RED, received all true vs expected [false x4,true,true]. Original: file 40/40.
2. toolGateFolderGrant.test.ts, "D-T5d": switch epoch moved to EPOCH_2 inside folder_grant_always_set reply; asserts one set call, no delete allowance, audit has 'once' and not 'always'. R-B (if(false) in toolAuthorize grant branch): RED "expected ['always'] to include 'once'". Original: 78/78.
Limit: the hasAllowance(false) assertion is not what kills R-B (no allowance is held in the always path, so it passes under the mutant too); the audit assertion carries the kill.
Reverts: toolAuthorize.ts and the .svelte sha256 -c OK. Final run of both files: 2 files, 118/118 passed (Node 22). git diff --check clean. pnpm check not run.

# L48 on the server, checklist: wins over PLAN-summary-server.md

From Gate 1 round 1 (`g1-summary-server.md`, [EDITORIAL]). Path keys as in the plan.

1. **An unanswered last message is never covered on the server (E1).** The runner cannot see that a page is still answering. Where `nodeRunner` is set, a last user turn without a reply stays out of the source, as the Continue pair does, and counts in `kept` of `planRunSummary`. The page keeps today's rule. The comment of `continueCapped` stays true.
   - Test R13 (R, base: skipped): the chat ends with a user turn without a reply: `through` is the turn before it and the reply request holds it. Then store the summary, add a capped reply, Continue: the summary is still usable. Mutant: the last turn is covered.
2. **A removal that did not succeed counts as "stays" (E2).** Any answer of `outboxConsume` other than `removed` or `absent` stops the later summaries of that chat in this pass. I5 gets this case, with the tokens counted once after the next pass.
3. **No false restore argument (E3).** The server itself refuses to remove a dropped record as `deliver`; that is the reason a restore is safe, not the generation the page sends. No comment says otherwise.
4. **One start for both delivery windows (E4).** The summary's record and the reply's record measure "what is left of the run's minutes" from the same start of the run. On a run without a summary nothing changes.
5. **Runner row R14:** a page stores the summary between its post and the reply request, and in a second case drops it. The reply request is right for the chat as it is then, and the summary is not in it twice.
6. **Mixed states end quietly:** an import error of one summary never stops the replies or the other chats' summaries.

Known limitations added for the PR body:
- Another page's save can stop the runner from saving while it makes a summary: the run then ends as missed, and the summary is kept and used later.
- Without an answer from the server, a chat that is too long reads as missed after 15 minutes instead of skipped at once.
- If the server's clock was set back between two waiting summaries of one chat, the later one is refused and made again.

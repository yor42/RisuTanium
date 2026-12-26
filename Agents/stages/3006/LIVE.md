# #3006: live check

2026-12-26, on an export of `89e82f87d`. Real Node server, Vite dev server, one Chrome with two pages P and Q on that server, and a scripted local model that holds its reply open. Synthetic data only. P edits; Q runs the reply. "Line" is the waiting line of this change.

## Results

| Row | What was done | Result |
|---|---|---|
| LV1 | Both pages change the same character during a Utility reply in Q; keep mine, then keep theirs | Pass, both. Line at once, no question during the reply, reply finishes, then the question, then the line is gone |
| LV2a | Both change the same setting (`translatorPrompt`) | Pass |
| LV2b | Both change a conversation other than the replying one; keep both | Pass |
| LV3 | A tool question of the reply is open while a conflict question waits, 1100 px and 360 px | Pass. The line is above the dialog, a real mouse click on Allow works, all buttons and the path can be read, and at 360 px the line is unchanged after 31.5 s |
| LV4 | P changes something Q did not change, during the reply | Pass. Merged after 613 ms, no line |
| LV5 | Q hidden while a question waits | Pass. 0 requests in 30 s; the control before it saw 9 reads and 1 write |
| LV6 | The reply runs in the chat screen, not in Utility | Pass. The question opens at once and the reply finishes |
| LV7 | Utility at 360 px, English and German | Pass. Taps reach Sidebar and Back under the note |
| LV8 | Side chat at 360 px and 1100 px, chat and novel layout, English and German | Pass, all four |
| LV9 | Full-screen editor of Studio is open | Pass. The note is above the editor |

## Substitutions and limits

- LV5: the hidden state was simulated by overriding `document.visibilityState`, not by a real background tab. It was watched for 30 s; the plan asked for over a minute.
- LV8: the dialog over a side chat was a synthetic ordinary dialog. The test assistant offers no tools in side chats, so a real tool question was not possible there.
- LV3 at 360 px was run in English only. The note covers the dialog's title and touches the top of "Show all"; the button still works.
- No device run and no built bundle: the dev server served the page.

## Discarded runs

- LV3 at 1100 px, first runs: the script clicked before the buttons were there, then the Utility screen did not mount (`effect_orphan`) because the dev server rebuilt Svelte under an open page. Gone after a reload.
- LV3 at 360 px, first run: same dev-server fault; and the check for "Show all" asked for the whole button instead of its centre.
- LV4 and later, one run: a synthetic dialog left open by an earlier row blocked Q.
- LV9, first run: it reported a pass although Studio had not opened (its device switch is off by default). The row now fails unless the full-screen editor is open; the result above is from that version.

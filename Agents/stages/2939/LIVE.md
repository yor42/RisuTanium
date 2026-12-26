# Live check of #2939: two and three pages on one Node server (2026-12-26)

Code: an export of `d7f346e98`. Later commits up to `0e7664f82` change tests, one comment and what `origin/main` brought in. Synthetic data only. LV9 failed on that code and led to amendment A1; the rows A1 touches were run again on `6457e9142`, see "After amendment A1".

## Setup
- `server/node/server.cjs` (port 6540, own `save/`) behind the Vite dev server (6541), a scripted mock model (9541), and one Chrome (9542) with a separate browser context per page (P, Q, R). No production build.
- The server has no paired schedule runner, so the script changed the `/api/caps` answer to `scheduleRunner: true`, which opens Utility on a Node page.
- Changes are calls to the app's own store functions, made on both pages about 80 ms apart. In LV1, LV9, LV13 and LV16 a real reply on Q changed the file through `write_file` or `move_file`, after its "Allow this tool call" dialog was answered. The conflict dialog was answered by clicking its buttons.
- The loopback proxy refused only Chrome's own background hosts (Google). No request to RisuAI, Realm or another community service.

## Results

| Row | Seen | Verdict |
|---|---|---|
| LV1 | Both replies wrote their file; all three pages list both; no question | PASS |
| LV2 | The new and the renamed workspace on all pages; no question | PASS |
| LV3 | One row "Workspace ...: notes.md" on Q, keep both selected; nothing on P; the server's commit did not change for 3 s while the dialog was open | PASS |
| LV4 | `notes.md` with P's text and `notes (Copy).md` with Q's; same on P and Q after a reload | PASS |
| LV5 | Keep mine and keep theirs: the chosen text on all pages, one file | PASS |
| LV6 | "settings that differ: Denied paths, Hooks"; keep both left Q's settings on all pages and P's save in the restore points | PASS |
| LV7 | Keep mine: the script is not approved. Keep theirs: approved only because P had approved exactly that version | PASS |
| LV8 | The workspace stayed on all pages with the edit, in both directions, no question | PASS |
| LV9 | The question appeared on Q during its reply. **The reply was then stopped at its next tool step: "This tab can no longer save, so the reply was stopped."** | **FAIL** on this code, led to the extension of MC-16541 and amendment A1; passed after it, see below |
| LV10 | Q asked, then R; `notes.md`, `notes (Copy).md`, `notes (Copy 2).md`, no text lost, all equal | PASS |
| LV11 | Asked once; R's other file and the chosen text on all pages | PASS |
| LV12 | Not run: it needs a 0.1.4 web build beside this one | NOT RUN |
| LV13 | `final.md` with P's text, no question | PASS |
| LV14 | `spec.md` gone on all pages, no question | PASS |
| LV15 | The note names the temporary restore point; no second file; P's save (or Q's) in the restore points | PASS |
| LV16 | One row with both paths, keep both selected, the restore note. Asked on Q, keep both: `config/keys.txt` with the old text, the other save in the restore points, the rule still holds. Asked on P (Q's move was saved first): keep both and keep theirs each gave the version they name | PASS; keep theirs asked on Q was reached in the rerun below |

No page error or exception was logged in any row.

## Discarded runs
- LV6 and LV7, first runs: the script copied a reactive object as `{}`, so its comparison could not fail; the next one compared key order. Both were rerun with a comparison by content.
- LV7, one run: P approved its script just before Q edited the same script. An edit takes back the approval of that script (existing behaviour), so nothing was approved. In the reported run P approved while the dialog was open.
- LV9 and LV16, first runs: Q's reply was saved first, so P asked. The reported LV9 run allowed the tool call just after P's change.

## After amendment A1
Code: an export of `6457e9142` (A1 and a merge of `origin/main`), same setup.

| Row | Seen | Verdict |
|---|---|---|
| LV9, the reply writes `log.md` next | No question and no stop on Q in 44 samples while the reply ran; the reply ended normally; then one question on Q; keep mine gave both written files on all pages | PASS |
| LV9, the reply writes `notes.md` again | The same; keep mine gave the reply's last text on all pages; not asked a second time | PASS |
| LV9b, an "Allow this tool call" question stays open on Q | No question about the workspace while it was open. "Another tab changed what this tab shows. It will appear when the reply that is being sent has finished." appeared after 31 s. After Stop the question came in 1.3 s; keep both gave `notes.md` and `notes (Copy).md` on all pages | PASS |
| LV1 | As before | PASS |
| LV13 | As before | PASS |
| LV16, asked on P | One row with both paths; each answer gave the version it names | PASS |
| LV16 with a move by hand, asked on Q | Keep theirs: `keys.txt` with P's text. Keep both: `config/keys.txt` with the old text and P's save in the restore points. The rule still holds | PASS |

- In the reported LV9b run Q's reply had not written yet, as the first click on Allow came too early; the conflicting text on Q was written by the script. In a second run the reply had written its file first. That run kept Q offline while P saved, and the lost connection raised "Approval log can't be saved" on Q. The workspace question came once that notice was closed, and keep both then gave both files on all pages.
- LV16 on Q used the same short offline period, with no reply running.
- The only errors logged were the failed requests of those offline periods.

### Discarded runs
- LV9b, five runs: three times Q's save came first, so P asked, correctly, and the script waited for Q. Once the script typed a text back that a merge had just replaced; Q stopped with "This tab is about to undo a change another tab or device saved", which is R10. One is the offline run described above, whose script gave up behind the notice.
- LV16: the script's check of the answer assumed that Q asks; it reported a failure in the runs in which P asked. The results above were read from the files.

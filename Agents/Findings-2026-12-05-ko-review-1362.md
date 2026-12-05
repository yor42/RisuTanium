# Korean wording review of the #1362 tool approval log keys (2026-12-05)

Scope: the 41 provisional Korean keys that #1362 (#1265 S4, merge 2acaa9f2c) added to `src/lang/ko.ts`: `alerts.toolAuditUnwritable` and the `utility.toolAudit` block. List confirmed against `git diff 2acaa9f2c^1 2acaa9f2c -- src/lang/ko.ts` and `Agents/mc/1265-s4.md`. The PR recorded no per-key doubts (the keys were marked provisional only). Maintainer ruling 2026-12-05: agents write and review Korean; the maintainer corrects afterwards.

Method: each key compared with its en.ts source, with the vocabulary and register already in `ko.ts` and with the review of #1337 (`Findings-2026-12-05-ko-followup-1337.md`). Neighbour keys used as the reference:
- `utility.step.via` and `utility.allowance`: 저장된 승인, 이 답변에서 허용됨, 서버 허용됨 (state forms ending in 됨), the same en strings as `decision.run` and `decision.server`.
- `utility.toolGrants`: 승인, 허용, 해제, 만료, 워크스페이스 (as in the en source).
- Elsewhere: 복원 (restore, never 설치), "-하지 못했습니다" for "could not" failures, 답변 for reply, "이 기기에만" for device-only, 지우기 for clear.
Register is 합니다 for sentences and a bare noun or state phrase for labels, as in the neighbours. All keys are plain strings without placeholders, so tokens are unaffected. `ko.ts` is CRLF throughout and stays so.

A fresh Sonnet reader (dispatch ko-review-1362-read) made an independent second read of every changed key (see the Verdict section).

| Key | Before | After | Reason | Confidence |
|---|---|---|---|---|
| alerts.toolAuditUnwritable | 승인 기록을 저장할 수 없습니다. | unchanged | Faithful to en; matches `workspaceToolGrantNotSaved` register | high |
| toolAudit.heading | 도구 승인 | unchanged | Matches 워크스페이스 도구 승인 | high |
| toolAudit.help | (long sentence) | unchanged | Meaning faithful; "이 기기에만 ... 백업에는 포함되지 않습니다" mirrors `presetKeepLocalNote` | high |
| toolAudit.empty | 기록된 승인이 없습니다. | unchanged | Faithful (en has "yet", dropped, not meaningful) | high |
| toolAudit.filterLabel / filterAll / deletedWorkspace | 워크스페이스 / 모든 워크스페이스 / 삭제된 워크스페이스 | unchanged | `deletedWorkspace` is identical to `toolGrants.deletedWorkspace` | high |
| toolAudit.clear | 기록 지우기 | unchanged | 지우기 is the file's clear verb (필터 지우기, 캐시 지우기) | high |
| toolAudit.clearConfirm | 이 기기의 도구 승인 기록을 지울까요? | unchanged | Same -ㄹ까요 form as `revokeAllConfirm` | high |
| toolAudit.clearFailed | 기록을 지울 수 없습니다. | 기록을 지우지 못했습니다. | en is past tense ("could not be cleared"); neighbours use "-하지 못했습니다" (`revokeFailed`, `presetRestoreFailed`) | high |
| toolAudit.clearBlocked | 저장된 기록을 이 버전에서 읽을 수 없어 그대로 두며, 여기서 지울 수 없습니다. | unchanged | Faithful; long but wraps | high |
| toolAudit.unnamedTool | (도구 없음) | unchanged | Faithful to "(no tool)" | medium |
| decision.once | 한 번 허용 | 한 번 허용됨 | State label of a past decision; reads as a command without 됨. Neighbours `서버 허용됨`, `허용됨` | high |
| decision.always | 항상 허용 | 항상 허용됨 | Same | high |
| decision.run | 이번 답변 허용 | 이 답변에서 허용됨 | Identical en string to `step.via.run`, which already reads 이 답변에서 허용됨 | high |
| decision.server | 서버 허용 | 서버 허용됨 | Identical en string to `step.via.server` (서버 허용됨) | high |
| decision.deny / refused / stopped | 거부됨 / 거절됨 / 중단됨 | unchanged | State forms; 거부 vs 거절 mirrors Denied vs Refused | medium |
| decision.covered | 묻지 않고 허용 | 묻지 않고 허용됨 | Same state-form defect | high |
| decision.expired / revoked | 저장된 승인 만료 / 승인 종료 | unchanged | Noun phrases for events; fit 360 px | high |
| decision.auto | 자동 허용 | 자동 허용됨 | Same state-form defect | high |
| decision.restore | 복원 설치됨 | 복원 적용됨 | 설치 means installing an app or update in this file; a restore is applied (적용) | medium |
| decision.restoreStopped | 복원 중단됨 | unchanged | Matches `nativeImportReattachDone` 복원이 중단되었습니다 | high |
| source.dialog | 사용자 | unchanged | Neutral for "by you"; the log is a record, not a dialog line | medium |
| source.grant | 저장된 승인 | unchanged | Identical to `step.via.grant` | high |
| source.run | 이번 답변 | 이 답변 | Same en string as `allowance.chip`/`via.run`, which use 이 답변 | medium |
| source.server | 서버 승인 | unchanged | Fine as a source tag | high |
| source.restore / settings / slot | 복원 / 설정 / 자동 | unchanged | Short, faithful | high |
| why.noServer | 서버 없음 | unchanged | Faithful | high |
| why.unadvertised | 제공되지 않은 도구 | unchanged | Faithful to "tool not offered" | high |
| why.noWorkspace / noFolder | 워크스페이스 없음 / 폴더 없음 | unchanged | Faithful | high |
| why.denyList | 워크스페이스 규칙 | unchanged | Faithful; consistent with `blockedByRule` | high |
| why.floor | 허용 안 됨 | unchanged | Matches 허용 안 함 (`dontAllow`) | high |
| why.auditUnwritable | 기록 저장 안 됨 | unchanged | Faithful | high |

## Not changed, for the maintainer
- 거부됨 (deny) and 거절됨 (refused) are two near-synonyms for two en terms (Denied, Refused). Korean readers may not see the difference; if you want one word, say which.
- source.dialog 사용자 ("by you") is neutral; "내가" would be more personal but breaks the noun-label pattern.
- The en source says "restore installed"; 적용됨 is chosen as the closest Korean for a restore that landed. Say if 복원 완료 reads better.

## Verdict
Independent read (dispatch ko-review-1362-read, fresh Sonnet): APPROVE for all 9 changed keys. Editorial note only: decision.expired and decision.revoked (저장된 승인 만료, 승인 종료) lack a 됨 ending; kept as noun phrases for events (they name an event, not a decision state), listed for the maintainer. Report: not stored in the repo (temp dir). Tests: src/lang 13 files, 275 tests pass (localeParity included).

# Korean follow-up review of the #1337 compaction keys (2026-12-05)

Scope: the 7 provisional Korean keys that #1337 (#1266 S4, merge 4f1d1da0b) added to the compaction group of `src/lang/ko.ts`. List confirmed against `git log -p -1 4f1d1da0b^2 -- src/lang/ko.ts` and `Agents/mc/1266-s4.md`. Maintainer ruling 2026-12-05: agents write and review Korean; the maintainer corrects afterwards.

Method: each key compared with its en.ts source, with existing ko.ts vocabulary (턴 in `turnUnreadable`, 작업 프리셋 in `settingsShellDataKindTaskPresets` and `homeLinkUtilityDescription`, 컨텍스트 크기 in `maxContextSize`, 요약 in the HypaV3 keys, progress form "…하는 중" in `keepAlive*`) and with the register of neighbouring keys (합니다/하세요). A fresh Sonnet reader (dispatch ko-followup-1337-read) made an independent second read. Result: no key changed; `ko.ts` is untouched.

| Key | Before | After | Reason | Confidence |
|---|---|---|---|---|
| compactionBoundary | 이 위쪽 턴은 모델에 보낼 때 요약됩니다. 전체 내용은 여기에 그대로 남습니다. | unchanged | Faithful to en; "위쪽 턴" is plain, not wrong | high |
| compactionFailed | 이전 턴을 요약하지 못해 요약 없이 보냈습니다. | unchanged | Meaning and register match | high |
| compactionTooLong | 이 대화는 이 모델에 비해 너무 길 수 있습니다. | unchanged | Slightly stiff ("이 모델에 비해"), grammatical and faithful | medium |
| compacting | 이전 턴을 요약하는 중… | unchanged | Matches `keepAlive*` progress form | high |
| compactNow | 지금 압축 | unchanged | Button term follows en "Compact"; short for 360 px | high |
| compactNeedsPreset | 압축하려면 작업 프리셋을 선택하세요. | unchanged | Uses the file's 작업 프리셋 term | high |
| compactNoAuto | 이 모델의 컨텍스트 크기를 알 수 없어 이전 턴을 자동으로 요약하지 않습니다. | unchanged | Uses the file's 컨텍스트 크기 term; long but wraps | high |

## For the maintainer
- Terminology split: buttons and hint say 압축, messages say 요약. This mirrors en (Compact vs summarize). Say if you want one word (e.g. 지금 요약).
- compactionTooLong is the only medium item; a looser option is "이 모델에 쓰기엔 대화가 너무 길 수 있습니다."

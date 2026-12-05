# Korean wording review, 2026-12-05

Scope: the 302 provisional ko.ts keys introduced by tickets #1253, #1264, #1265 S2a/S2b, #1266 S1-S3, #1267 S3a/S5, #199, #1172, #1185/#1145, #1197, #1245, #1250, #707, #745, #746 (commits listed in the PR). Nine keys changed; every other key is unchanged. Independent second read (fresh reviewer): 8 PASS, 1 EDITORIAL (replacePrompt, optional).

## Owed to the maintainer

- #1266 S4 (PR 1337, 7 Korean keys) is still open and not on main; not reviewed here.
- Deny rules term (거부 규칙 / 거부된 도구) left unchanged, low confidence.
- ko.ts mixes -습니다 (Utility, backup, skills) and -어요 (Studio, list ops); left as is.
- Same particle defect outside scope: skill delete confirm `스킬 "${name}"을 라이브러리에서 삭제할까요?` (suggest 을(를)).
- Multi-line function keys (rtbExport*, restore/delete confirms, store2ImportCountWarning) were judged from their first line; medium confidence.
- 백업 conversations confirm "이들 없이" is awkward but correct; unchanged, medium.

## Keys

| key | before | after | reason | confidence |
|---|---|---|---|---|
| listOpAddFolder | `"폴더 만들기",` | unchanged | meaning, tokens and terms match en | high |
| listOpRenameFolder | `"폴더 이름 변경",` | unchanged | meaning, tokens and terms match en | high |
| listOpMoveFolder | `"폴더 이동",` | unchanged | meaning, tokens and terms match en | high |
| listOpDeleteFolder | `"폴더 삭제",` | unchanged | meaning, tokens and terms match en | high |
| listDeleteFolderNote | `"적용하면 이 빈 폴더가 삭제돼요. 스튜디오 > 기록에서 실행 취소할 수 있어요.",` | unchanged | meaning, tokens and terms match en | high |
| listFrom | `"이전: {place}",` | 원래 위치: {place} | 이전/이후 reads as before/after in time; this is a move From/To; avoids clash with 이전: rows | medium |
| listTo | `"이후: {place}",` | 새 위치: {place} | same | medium |
| listTopLevel | `"최상위",` | unchanged | meaning, tokens and terms match en | high |
| listPlaceAt | `"{folder}, {nth}",` | unchanged | meaning, tokens and terms match en | high |
| listPlaceBefore | `"{folder}, \"{name}\" 앞",` | unchanged | meaning, tokens and terms match en | high |
| listPlaceLast | `"{folder}, 맨 끝",` | unchanged | meaning, tokens and terms match en | high |
| listOrdinal | `(n: number) => `${n}번째`,` | unchanged | meaning, tokens and terms match en | high |
| toolApprovalDetails | `"도구 호출 상세 정보",` | unchanged | meaning, tokens and terms match en | high |
| continue | `"계속",` | unchanged | meaning, tokens and terms match en | high |
| errorCapped | `"모델의 도구 호출이 {errors}번 연속 실패하여 응답을 중단했습니다.",` | unchanged | meaning, tokens and terms match en | high |
| working | `"응답 진행 중",` | unchanged | meaning, tokens and terms match en | high |
| finished | `"응답 완료",` | unchanged | meaning, tokens and terms match en | high |
| blockedByRule | `"워크스페이스 규칙으로 차단됨",` | unchanged | meaning, tokens and terms match en | high |
| workspaceToolGrantNotSaved | `"이 승인은 저장되지 않아 다음에 다시 묻습니다.",` | unchanged | meaning, tokens and terms match en | high |
| classWorkspaceWrite | `"파일 쓰기",` | unchanged | meaning, tokens and terms match en | high |
| classWorkspaceDelete | `"파일 삭제",` | unchanged | meaning, tokens and terms match en | high |
| stale | `"다시 승인 필요",` | unchanged | meaning, tokens and terms match en | high |
| expiresOn | `(date: string) => `${date}에 만료`,` | unchanged | meaning, tokens and terms match en | high |
| revokeAll | `"모두 해제",` | unchanged | meaning, tokens and terms match en | high |
| revokeAllConfirm | `"저장된 워크스페이스 도구 승인을 모두 해제할까요? 유틸리티가 각 도구마다 다시 묻습니다.",` | unchanged | meaning, tokens and terms match en | high |
| settingsShellDataScopeFullRtbHint | `"전체 백업에는 저장된 유틸리티 대화가 포함되며, 대화에 인용된 파일 텍스트도 함께 포함됩니다.",` | unchanged | meaning, tokens and terms match en | high |
| settingsShellDataLeaveOutConversations | `(count: number, unreadable: number, limits: boolean) => [` | unchanged | meaning, tokens and terms match en; multi-line body judged from first line only, low-confidence for body | medium |
| settingsShellDataKindConversations | `"저장된 유틸리티 대화와 그 한도",` | unchanged | meaning, tokens and terms match en | high |
| backupConversationsConfirm | `(what: string) => `.bin 백업에는 저장된 유틸리티 대화나 그 한도를 담을 자리가 없어서, 이 백업에서는 다음이 빠져요: ${what}. 이 기기` | unchanged | meaning, tokens and terms match en | high |
| rtbExportConversationsLeftOut | `(count: number) =>` | unchanged | meaning, tokens and terms match en; multi-line body judged from first line only, low-confidence for body | medium |
| rtbExportConversationsConfirm | `(count: number, names: string[]) =>` | unchanged | meaning, tokens and terms match en; multi-line body judged from first line only, low-confidence for body | medium |
| rtbExportConversationUntitled | `"제목 없는 대화",` | unchanged | meaning, tokens and terms match en | high |
| saveItemConversationLabel | `(name: string) => `저장된 유틸리티 대화 "${name}"`,` | unchanged | meaning, tokens and terms match en | high |
| newConversationConfirm | `"새 대화를 시작하시겠습니까? 진행 중인 응답이 중단되며, 저장되지 않은 대화는 사라집니다.",` | unchanged | meaning, tokens and terms match en | high |
| refusalTurnTooLong | `"이 메시지가 너무 길어 저장할 수 없습니다. 줄여 주세요.",` | unchanged | meaning, tokens and terms match en | high |
| refusalTurnOverLimit | `"이 메시지가 저장 가능한 턴 한도보다 깁니다. 줄이거나 한도를 높이거나 끄세요.",` | unchanged | meaning, tokens and terms match en | high |
| refusalConversationFull | `"이 대화가 가득 찼습니다. 새 대화를 시작하거나 한도를 높이거나 끄세요.",` | unchanged | meaning, tokens and terms match en | high |
| refusalEntryFull | `"이 대화가 앱이 저장할 수 있는 최대 크기에 도달했습니다. 새 대화를 시작하세요.",` | unchanged | meaning, tokens and terms match en | high |
| refusalStorageFull | `"저장된 대화를 위한 저장 공간이 가득 찼습니다. 기록에서 하나를 삭제하거나 한도를 높이세요.",` | unchanged | meaning, tokens and terms match en | high |
| refusalReadOnly | `"이 대화는 읽기 전용이라 이어갈 수 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| deleteOldestConfirm | `(title: string, date: string) => `가장 오래된 저장된 대화(${title}, ${date})를 삭제하시겠습니까?`,` | unchanged | meaning, tokens and terms match en | high |
| deleteOldestConfirmMany | `(count: number, title: string, date: string) => `가장 오래된 저장된 대화 ${count}개(${title}, ${date}` | unchanged | meaning, tokens and terms match en | high |
| turnUnreadable | `"(이 턴은 표시할 수 없습니다)",` | unchanged | meaning, tokens and terms match en | high |
| savedCopyShortened | `"복사본이 줄어들었습니다",` | unchanged | meaning, tokens and terms match en | high |
| interruptedMarker | `"이 응답은 중단되어 끝나지 않았습니다. 메시지를 보내 다시 시도하세요.",` | unchanged | meaning, tokens and terms match en | high |
| readOnlyNewer | `"이 대화는 더 새로운 버전의 앱에서 저장되어 여기서는 읽기 전용입니다. 복사와 .md로 저장은 계속 사용할 수 있습니다.",` | unchanged | meaning, tokens and terms match en | high |
| readOnlyWorkspaceGone | `"이 대화의 워크스페이스가 더 이상 없어 읽기 전용입니다. 복사와 .md로 저장은 계속 사용할 수 있습니다.",` | unchanged | meaning, tokens and terms match en | high |
| declined | `"가장 오래된 저장된 대화를 삭제하지 않기로 하셨으므로 이 대화는 저장되지 않습니다. 다음 메시지에서 다시 묻습니다.",` | unchanged | meaning, tokens and terms match en | high |
| tooManyPages | `"저장 목록에 대화를 더 넣을 공간이 없어 이 대화는 저장되지 않습니다.",` | unchanged | meaning, tokens and terms match en | high |
| entryFull | `"이 대화는 너무 커서 저장할 수 없으므로 저장되지 않습니다.",` | unchanged | meaning, tokens and terms match en | high |
| storageFull | `"저장된 대화를 위한 저장 공간이 가득 차서 이 대화는 저장되지 않습니다.",` | unchanged | meaning, tokens and terms match en | high |
| toggle | `"기록",` | unchanged | meaning, tokens and terms match en | high |
| toggleClose | `"기록 숨기기",` | unchanged | meaning, tokens and terms match en | high |
| heading | `"저장된 대화",` | unchanged | meaning, tokens and terms match en | high |
| total | `(count: number) => count === 1 ? "저장된 대화 1개" : `저장된 대화 ${count}개`,` | unchanged | meaning, tokens and terms match en | high |
| none | `"저장된 대화가 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| filterLabel | `"워크스페이스",` | unchanged | meaning, tokens and terms match en | high |
| filterAll | `"모든 워크스페이스",` | unchanged | meaning, tokens and terms match en | high |
| filterNone | `"워크스페이스 없음",` | unchanged | meaning, tokens and terms match en | high |
| modeUtility | `"유틸리티",` | unchanged | meaning, tokens and terms match en | high |
| modeOther | `"기타",` | unchanged | meaning, tokens and terms match en | high |
| untitled | `"제목 없는 대화",` | unchanged | meaning, tokens and terms match en | high |
| updated | `(when: string) => `${when}에 업데이트됨`,` | unchanged | meaning, tokens and terms match en | high |
| resume | `"이어하기",` | unchanged | meaning, tokens and terms match en | high |
| openReadOnly | `"열기(읽기 전용)",` | unchanged | meaning, tokens and terms match en | high |
| leaveConfirm | `"이 대화에서 나가시겠습니까? 진행 중인 응답이 중단되며, 저장되지 않은 대화는 사라집니다.",` | unchanged | meaning, tokens and terms match en | high |
| needsNewer | `"더 새로운 버전의 앱이 필요합니다",` | unchanged | meaning, tokens and terms match en | high |
| delete | `"삭제",` | unchanged | meaning, tokens and terms match en | high |
| deleteConfirm | `(title: string) => `"${title}"을(를) 삭제하시겠습니까? 이 기기의 기록에서는 제거되지만, 이전 백업 파일에는 사본이 남아 있습니다.`,` | unchanged | meaning, tokens and terms match en | high |
| deleteAll | `"모두 삭제",` | unchanged | meaning, tokens and terms match en | high |
| deleteAllConfirm | `(count: number) => `저장된 대화 ${count}개를 모두 삭제하시겠습니까? 이 기기의 기록에서는 제거되지만, 이전 백업 파일에는 사본이 남아 있습` | unchanged | meaning, tokens and terms match en | high |
| deleteAllLeavesUnreadable | `" 읽을 수 없는 저장된 대화는 그대로 남겨 둡니다.",` | unchanged | meaning, tokens and terms match en | high |
| stopsReply | `" 진행 중인 응답이 중단됩니다.",` | unchanged | meaning, tokens and terms match en | high |
| unreadableFooter | `(count: number) => count === 1 ? "읽을 수 없는 저장된 대화 1개가 유지됩니다" : `읽을 수 없는 저장된 대화 ${count}개가 유` | unchanged | meaning, tokens and terms match en | high |
| heading | `"기록 한도",` | unchanged | meaning, tokens and terms match en | high |
| note | `"한도를 낮춰도 저장된 대화는 삭제되지 않습니다.",` | unchanged | meaning, tokens and terms match en | high |
| off | `"끔",` | unchanged | meaning, tokens and terms match en | high |
| count | `"저장 대화 최대 개수",` | unchanged | meaning, tokens and terms match en | high |
| turnBytes | `"저장 메시지·응답 최대 크기 (KiB)",` | unchanged | meaning, tokens and terms match en | high |
| summaryBytes | `"요약 최대 크기 (KiB)",` | unchanged | meaning, tokens and terms match en | high |
| conversationBytes | `"저장 대화 하나의 최대 크기 (KiB)",` | unchanged | meaning, tokens and terms match en | high |
| totalBytes | `"저장된 대화 전체 합계 (KiB)",` | unchanged | meaning, tokens and terms match en | high |
| outOfRange | `(min: number, max: number) => `${min}부터 ${max}까지의 정수를 입력하거나 한도를 끄세요.`,` | unchanged | meaning, tokens and terms match en | high |
| outOfRangeMin | `(min: number) => `${min} 이상의 정수를 입력하거나 한도를 끄세요.`,` | unchanged | meaning, tokens and terms match en | high |
| deviceOnlyNote | `"작업 프리셋은 이 기기와 전체 .rtb 백업에 저장됩니다. .bin 백업에는 포함되지 않습니다.",` | unchanged | meaning, tokens and terms match en | high |
| intro | `"워크스페이스는 대화에 선택하면 어시스턴트가 읽고 바꿀 수 있는 텍스트 파일 묶음입니다. 워크스페이스는 이 기기와 전체 .rtb 백업에 저장되며, .bin 백업에` | (workspace intro) 대화용으로 | wrong particle: 대화에 선택 -> 대화용으로 선택 | medium |
| capReachedPreSend | `(used: string, limit: string) => `이 대화는 토큰 ${used}개를 사용하여 한도 ${limit}개에 도달했습니다. 예를 누르면 계속하` | unchanged | meaning, tokens and terms match en | high |
| capReachedInRun | `(used: string, limit: string) => `이 대화는 토큰 ${used}개를 사용하여 한도 ${limit}개에 도달했습니다. 예를 누르면 답변을` | unchanged | meaning, tokens and terms match en | high |
| usageLine | `(used: string, cap: string) => `토큰 ${used} / ${cap}개`,` | unchanged | meaning, tokens and terms match en | high |
| usageLineOff | `(used: string) => `토큰 ${used}개 (한도 없음)`,` | unchanged | meaning, tokens and terms match en | high |
| usageAtLeast | `(usd: string) => `최소 ${usd}`,` | unchanged | meaning, tokens and terms match en | high |
| usagePriceUnknown | `"가격 알 수 없음",` | unchanged | meaning, tokens and terms match en | high |
| capLabel | `"토큰 한도",` | unchanged | meaning, tokens and terms match en | high |
| capHelp | `"이 대화가 확인을 요청하기 전까지 사용할 수 있는 토큰 수입니다. 0이면 한도를 끕니다.",` | unchanged | meaning, tokens and terms match en | high |
| settingsShellDataLeaveOutSkillLibrary | `(count: number, limits: boolean) => [` | unchanged | meaning, tokens and terms match en; multi-line body judged from first line only, low-confidence for body | medium |
| settingsShellDataLeaveOutWorkspacesConfigured | `(count: number, names: string[], more: number) => `이 중 ${count}개에 스킬, 거부 규칙 또는 프리셋이 있어요: $` | unchanged | meaning, tokens and terms match en | high |
| settingsShellDataKindSkillLibrary | `"스킬 라이브러리와 그 한도",` | unchanged | meaning, tokens and terms match en | high |
| backupSkillLibraryConfirm | `(what: string, names: string[], more: number) => `.bin 백업에는 스킬 라이브러리나 그 한도를 담을 자리가 없어서, 이 ` | unchanged | meaning, tokens and terms match en | high |
| needWorkspace | `"라이브러리 스킬과 서버를 쓰려면 워크스페이스가 필요합니다.",` | unchanged | meaning, tokens and terms match en | high |
| newWorkspace | `"새 워크스페이스",` | unchanged | meaning, tokens and terms match en | high |
| presetMissing | `"이 워크스페이스에 기억된 작업 프리셋이 더 이상 없습니다. 현재 프리셋은 그대로 유지했습니다.",` | unchanged | meaning, tokens and terms match en | high |
| openLibrary | `"스킬 라이브러리",` | unchanged | meaning, tokens and terms match en | high |
| closeLibrary | `"스킬 라이브러리 닫기",` | unchanged | meaning, tokens and terms match en | high |
| heading | `"스킬",` | unchanged | meaning, tokens and terms match en | high |
| intro | `"여기서 켠 스킬은 이 워크스페이스를 사용하는 대화에서 어시스턴트에게 제공됩니다.",` | unchanged | meaning, tokens and terms match en | high |
| none | `"이 워크스페이스에 켜진 스킬이 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| sourceBundled | `"기본 제공",` | unchanged | meaning, tokens and terms match en | high |
| sourceLibrary | `"라이브러리",` | unchanged | meaning, tokens and terms match en | high |
| unnamed | `"(이름 없음)",` | unchanged | meaning, tokens and terms match en | high |
| ok | `"켜짐",` | unchanged | meaning, tokens and terms match en | high |
| updated | `"업데이트됨",` | unchanged | meaning, tokens and terms match en | high |
| missing | `"없음",` | unchanged | meaning, tokens and terms match en | high |
| unreadable | `"읽을 수 없음",` | unchanged | meaning, tokens and terms match en | high |
| updatedNote | `"이 스킬은 켠 뒤에 바뀌었습니다. 업데이트를 수락하기 전까지는 현재 버전이 사용됩니다.",` | unchanged | meaning, tokens and terms match en | high |
| missingNote | `"이 스킬은 더 이상 사용할 수 없습니다. 제거하거나 라이브러리에서 다시 추가하세요.",` | unchanged | meaning, tokens and terms match en | high |
| unreadableNote | `"이 라이브러리 항목을 읽으려면 더 새로운 버전의 앱이 필요합니다.",` | unchanged | meaning, tokens and terms match en | high |
| shadowed | `"앞에 있는 항목과 중복되어 사용되지 않습니다.",` | unchanged | meaning, tokens and terms match en | high |
| remove | `"제거",` | unchanged | meaning, tokens and terms match en | high |
| acceptUpdate | `"업데이트 수락",` | unchanged | meaning, tokens and terms match en | high |
| copy | `"워크스페이스로 복사",` | unchanged | meaning, tokens and terms match en | high |
| addFromLibrary | `"라이브러리에서 추가",` | unchanged | meaning, tokens and terms match en | high |
| configUnreadable | `(name: string) => `워크스페이스 "${name}"의 설정이 더 새로운 버전의 앱에서 저장되었습니다. 스킬, 거부 규칙, 프리셋은 여기서 읽기 전용이` | unchanged | meaning, tokens and terms match en | high |
| copied | `(name: string, files: number) => `스킬 "${name}"(파일 ${files}개)을 워크스페이스로 복사했습니다.`,` | (파일 ${files}개)를 | 개 ends in a vowel so 를 | high |
| copyKept | `(name: string) => `스킬 "${name}"을 복사하지 않았습니다. 기존 파일을 그대로 두었습니다.`,` | "${name}"을(를) | dynamic name, file convention 을(를) | high |
| copyFailed | `(cause: string) => `스킬을 복사하지 못했습니다. ${cause}`,` | unchanged | meaning, tokens and terms match en | high |
| missing | `"이 스킬의 파일이 이 기기에 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| damaged | `"이 스킬의 파일이 손상되었습니다.",` | unchanged | meaning, tokens and terms match en | high |
| readFailed | `"이 스킬의 파일을 읽을 수 없었습니다.",` | unchanged | meaning, tokens and terms match en | high |
| copyChanged | `"질문이 열려 있는 동안 워크스페이스가 바뀌었습니다. 아무것도 복사하지 않았습니다. 다시 시도하세요.",` | unchanged | meaning, tokens and terms match en | high |
| heading | `"기억된 작업 프리셋",` | unchanged | meaning, tokens and terms match en | high |
| label | `"이 워크스페이스의 작업 프리셋",` | unchanged | meaning, tokens and terms match en | high |
| none | `"없음",` | unchanged | meaning, tokens and terms match en | high |
| missing | `"기억된 작업 프리셋이 더 이상 없습니다. 다른 프리셋을 고르거나 없음을 선택하세요.",` | unchanged | meaning, tokens and terms match en | high |
| intro | `"새 대화에서 이 워크스페이스를 고르면 이 프리셋이 선택됩니다.",` | unchanged | meaning, tokens and terms match en | high |
| heading | `"거부 규칙",` | unchanged | meaning, tokens and terms match en | high |
| intro | `"어시스턴트는 이 워크스페이스에서 이 규칙에 적힌 것을 절대 사용할 수 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| hint | `"패턴은 워크스페이스 루트에서 시작합니다. 모든 폴더를 가리키려면 **/를 쓰세요.",` | unchanged | meaning, tokens and terms match en | high |
| advisory | `"거부 경로는 워크스페이스 파일에 적용됩니다. 도구 목록에 read_skill 또는 read를 넣으면 라이브러리 스킬이 차단됩니다.",` | unchanged | meaning, tokens and terms match en | high |
| toolsHeading | `"거부된 도구",` | unchanged | meaning, tokens and terms match en | high |
| pathsHeading | `"거부된 경로",` | unchanged | meaning, tokens and terms match en | high |
| toolsLabel | `"도구 이름 또는 종류",` | unchanged | meaning, tokens and terms match en | high |
| pathsLabel | `"경로 패턴",` | unchanged | meaning, tokens and terms match en | high |
| toolsPlaceholder | `"예: write_file",` | unchanged | meaning, tokens and terms match en | high |
| pathsPlaceholder | `"예: secrets/**",` | unchanged | meaning, tokens and terms match en | high |
| add | `"추가",` | unchanged | meaning, tokens and terms match en | high |
| none | `"여기서 거부된 것이 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| unparsable | `"이 항목을 읽을 수 없어서 목록 전체가 모든 것을 거부합니다. 이 항목을 제거하세요.",` | unchanged | meaning, tokens and terms match en | high |
| denyAll | `"이 목록이 손상되어 모든 것을 거부합니다.",` | unchanged | meaning, tokens and terms match en | high |
| heading | `"라이브러리에서 스킬 추가",` | unchanged | meaning, tokens and terms match en | high |
| intro | `"기본 제공되거나 라이브러리로 임포트한 스킬입니다.",` | unchanged | meaning, tokens and terms match en | high |
| empty | `"라이브러리에 워크스페이스용 스킬이 아직 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| added | `"추가됨",` | unchanged | meaning, tokens and terms match en | high |
| listUnreadable | `"스킬 라이브러리를 읽을 수 없어서 여기서 아무것도 추가할 수 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| bundledTag | `"기본 제공",` | unchanged | meaning, tokens and terms match en | high |
| libraryTag | `"임포트됨",` | unchanged | meaning, tokens and terms match en | high |
| version | `(version: string) => `버전 ${version}`,` | unchanged | meaning, tokens and terms match en | high |
| heading | `"스킬 라이브러리",` | unchanged | meaning, tokens and terms match en | high |
| intro | `"임포트한 스킬은 이 기기와 전체 .rtb 백업에 보관되며, .bin 백업에는 포함되지 않습니다. 스킬은 SKILL.md 파일이 들어 있는 폴더이며 .zip으로 ` | unchanged | meaning, tokens and terms match en | high |
| importZip | `".zip 임포트",` | unchanged | meaning, tokens and terms match en | high |
| entries | `"임포트한 스킬",` | unchanged | meaning, tokens and terms match en | high |
| none | `"아직 임포트한 스킬이 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| entryMeta | `(files: number, size: string, source: string) => `파일 ${files}개, ${size}, 출처 ${source}`,` | unchanged | meaning, tokens and terms match en | high |
| unreadable | `"더 새로운 버전의 앱이 필요합니다",` | unchanged | meaning, tokens and terms match en | high |
| listUnreadable | `"이 버전의 앱은 스킬 라이브러리를 읽을 수 없습니다. 라이브러리는 그대로 유지됩니다.",` | unchanged | meaning, tokens and terms match en | high |
| replacePrompt | `(name: string) => `"${name}"이라는 스킬이 이미 라이브러리에 있습니다. 어떻게 할까요?`,` | "${name}"(이)라는 | dynamic name; independent read: EDITORIAL, only (이)라는 in file, still better than fixed 이라는 | high |
| replace | `"교체",` | unchanged | meaning, tokens and terms match en | high |
| keep | `"기존 스킬 유지",` | unchanged | meaning, tokens and terms match en | high |
| cancel | `"임포트 취소",` | unchanged | meaning, tokens and terms match en | high |
| importDone | `(name: string) => `스킬 "${name}"을 임포트했습니다.`,` | "${name}"을(를) 임포트 | dynamic name; 임포트 kept | high |
| importReplaced | `(name: string) => `스킬 "${name}"을 교체했습니다.`,` | "${name}"을(를) 교체 | dynamic name | high |
| busy | `"다른 작업이 실행 중입니다. 끝난 뒤에 다시 시도하세요.",` | unchanged | meaning, tokens and terms match en | high |
| restoring | `"복원이 진행 중입니다. 끝난 뒤에 다시 시도하세요.",` | unchanged | meaning, tokens and terms match en | high |
| readOnly | `"이 페이지는 지금 변경 사항을 저장할 수 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| listUnreadable | `"스킬 라이브러리를 읽을 수 없어서 아무것도 임포트하지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| listChanged | `"질문이 열려 있는 동안 라이브러리가 바뀌었습니다. 아무것도 임포트하지 않았습니다. 다시 시도하세요.",` | unchanged | meaning, tokens and terms match en | high |
| filesDamaged | `"스킬의 파일을 온전하게 저장하지 못했습니다. 아무것도 임포트하지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| keptExisting | `"아무것도 임포트하지 않았습니다. 기존 스킬을 그대로 두었습니다.",` | unchanged | meaning, tokens and terms match en | high |
| writeFailed | `"스킬을 저장하지 못했습니다. 아무것도 임포트하지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| entries | `"라이브러리가 한도가 허용하는 최대 스킬 수에 이미 도달했습니다. 아무것도 임포트하지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| totalBytes | `"라이브러리가 크기 한도를 넘게 됩니다. 아무것도 임포트하지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| deleteConfirm | `(name: string, referencing: string) => referencing === ''` | unchanged | meaning, tokens and terms match en; multi-line body judged from first line only, low-confidence for body | medium |
| listUnreadable | `"스킬 라이브러리를 읽을 수 없어서 아무것도 삭제하지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| changed | `"질문이 열려 있는 동안 라이브러리가 바뀌었습니다. 아무것도 삭제하지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| deleted | `"스킬을 삭제했습니다.",` | unchanged | meaning, tokens and terms match en | high |
| limitsHeading | `"저장 한도",` | unchanged | meaning, tokens and terms match en | high |
| limitsIntro | `"한도는 라이브러리를 이 기기에 맞는 크기로 유지합니다. 값이 0이면 해당 한도가 꺼지며, 고정 상한이 있는 항목에는 그 상한이 계속 적용됩니다.",` | unchanged | meaning, tokens and terms match en | high |
| limitsUnreadable | `"저장된 한도가 더 새로운 버전의 앱에서 저장되었습니다. 기본값이 적용되며 아무것도 바뀌지 않습니다.",` | unchanged | meaning, tokens and terms match en | high |
| limitsLoosened | `"한도가 완화되었습니다. 꺼졌거나 기본값보다 높습니다. 라이브러리가 평소보다 커질 수 있습니다.",` | unchanged | meaning, tokens and terms match en | high |
| limitsOver | `"라이브러리가 한도를 넘었습니다. 기존 스킬은 유지되며, 더 추가하는 임포트는 거부됩니다.",` | unchanged | meaning, tokens and terms match en | high |
| fileBytes | `"가장 큰 파일(바이트)",` | unchanged | meaning, tokens and terms match en | high |
| entryFiles | `"스킬 하나의 파일 수",` | unchanged | meaning, tokens and terms match en | high |
| entryBytes | `"스킬 하나의 크기(바이트)",` | unchanged | meaning, tokens and terms match en | high |
| entries | `"스킬 수",` | unchanged | meaning, tokens and terms match en | high |
| totalBytes | `"라이브러리 전체(바이트)",` | unchanged | meaning, tokens and terms match en | high |
| limitValue | `(effective: string, standard: string) => `현재 ${effective}, 기본값 ${standard}`,` | unchanged | meaning, tokens and terms match en | high |
| limitOff | `"꺼짐",` | unchanged | meaning, tokens and terms match en | high |
| limitSet | `"설정",` | unchanged | meaning, tokens and terms match en | high |
| limitInvalid | `"정수를 입력하세요.",` | unchanged | meaning, tokens and terms match en | high |
| limitSaved | `"한도를 저장했습니다.",` | unchanged | meaning, tokens and terms match en | high |
| loosenConfirm | `(key: string, value: string, ceilings: string) => `한도 "${key}"(현재 ${value})을 높이거나 끌까요?\n라이` | (현재 ${value})를 | object is 한도, vowel end, so 를 | high |
| ceilings | `(list: string) => `계속 적용되는 고정 상한:\n${list}`,` | unchanged | meaning, tokens and terms match en | high |
| ceilingsNone | `"이 한도에는 고정 상한이 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| menuUpdate | `"파일로 업데이트",` | unchanged | meaning, tokens and terms match en | high |
| taskTitle | `"카드 파일 읽는 중",` | unchanged | meaning, tokens and terms match en | high |
| gone | `"이 캐릭터는 더 이상 라이브러리에 없습니다. 아무것도 업데이트되지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| stub | `"이 캐릭터는 보관 처리되어 있습니다. 먼저 복원하세요. 아무것도 업데이트되지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| group | `"그룹은 카드 파일로 업데이트할 수 없습니다. 아무것도 업데이트되지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| trashed | `"이 캐릭터는 휴지통에 있습니다. 아무것도 업데이트되지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| work | `"이 캐릭터가 응답하는 중입니다. 끝날 때까지 기다리세요. 아무것도 업데이트되지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| groupWork | `"이 캐릭터가 포함된 그룹이 응답하는 중입니다. 끝날 때까지 기다리세요. 아무것도 업데이트되지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| restore | `"백업 복원이 진행 중입니다. 아무것도 업데이트되지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| nothingSelected | `"선택된 섹션이 없습니다. 아무것도 업데이트되지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| noChange | `"선택한 섹션에 카드 파일의 새로운 내용이 없습니다. 아무것도 업데이트되지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| unreadable | `"이 카드 파일은 업데이트용으로 읽을 수 없습니다. 아무것도 업데이트되지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| updated | `(name: string, count: number) => `${name} 업데이트 완료: ${count}개 섹션. 이전 버전은 휴지통에도 있습니다.`,` | unchanged | meaning, tokens and terms match en | high |
| undoFailed | `"업데이트를 되돌리지 못했습니다.",` | unchanged | meaning, tokens and terms match en | high |
| restored | `"업데이트를 되돌렸습니다. 이전 버전은 휴지통에도 그대로 있습니다.",` | unchanged | meaning, tokens and terms match en | high |
| editedSince | `"되돌릴 수 없습니다. 업데이트 후 카드가 변경되었습니다. 이전 버전은 휴지통에 있습니다.",` | unchanged | meaning, tokens and terms match en | high |
| snapshotGone | `"되돌릴 수 없습니다. 이전 버전이 더 이상 휴지통에 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| gone | `"되돌릴 수 없습니다. 이 캐릭터는 더 이상 라이브러리에 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| stub | `"되돌릴 수 없습니다. 이 캐릭터는 보관 처리되어 있습니다.",` | unchanged | meaning, tokens and terms match en | high |
| group | `"되돌릴 수 없습니다. 이 슬롯은 이제 그룹입니다.",` | unchanged | meaning, tokens and terms match en | high |
| trashed | `"되돌릴 수 없습니다. 이 캐릭터는 휴지통에 있습니다.",` | unchanged | meaning, tokens and terms match en | high |
| work | `"되돌릴 수 없습니다. 이 캐릭터가 응답하는 중입니다.",` | unchanged | meaning, tokens and terms match en | high |
| groupWork | `"되돌릴 수 없습니다. 이 캐릭터가 포함된 그룹이 응답하는 중입니다.",` | unchanged | meaning, tokens and terms match en | high |
| restore | `"되돌릴 수 없습니다. 백업 복원이 진행 중입니다.",` | unchanged | meaning, tokens and terms match en | high |
| unreadable | `"되돌릴 수 없습니다. 이 캐릭터를 읽을 수 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| sheetTitle | `"카드 파일로 업데이트",` | unchanged | meaning, tokens and terms match en | high |
| sheetIntro | `"파일에서 가져올 항목을 선택하세요. 현재 버전은 먼저 휴지통으로 이동합니다.",` | unchanged | meaning, tokens and terms match en | high |
| currentLabel | `"현재",` | unchanged | meaning, tokens and terms match en | high |
| fileLabel | `"파일",` | unchanged | meaning, tokens and terms match en | high |
| nameMismatch | `"파일의 이름이 다릅니다. 올바른 카드인지 확인하세요.",` | unchanged | meaning, tokens and terms match en | high |
| versionLine | `"버전: {old} → {new}",` | unchanged | meaning, tokens and terms match en | high |
| noVersion | `"버전 없음",` | unchanged | meaning, tokens and terms match en | high |
| currentPicture | `"현재 이미지",` | unchanged | meaning, tokens and terms match en | high |
| newPicture | `"새 이미지",` | unchanged | meaning, tokens and terms match en | high |
| greetingsWarning | `"첫 메시지가 변경됩니다. 기존 채팅의 메시지는 유지되지만, 파일의 첫 메시지가 표시됩니다.",` | unchanged | meaning, tokens and terms match en | high |
| flagNote | `"직접 추가한 내용이 포함되어 있을 수 있습니다.",` | unchanged | meaning, tokens and terms match en | high |
| unchanged | `"변경 없음",` | unchanged | meaning, tokens and terms match en | high |
| changedCount | `(count: number) => `${count}개 변경`,` | unchanged | meaning, tokens and terms match en | high |
| willRemove | `(count: number) => `${count}개 항목이 제거됩니다`,` | unchanged | meaning, tokens and terms match en | high |
| disabledFormat | `"이 카드 형식에는 포함되어 있지 않습니다.",` | unchanged | meaning, tokens and terms match en | high |
| disabledNoRisuSettings | `"이 카드에는 앱 전용 설정이 없습니다.",` | unchanged | meaning, tokens and terms match en | high |
| moduleNote | `"이 카드에는 모듈이 포함되어 있습니다. 로어북, 스크립트, 트리거는 해당 섹션을 통해 적용되며, 모듈 자체는 설치되지 않습니다.",` | unchanged | meaning, tokens and terms match en | high |
| postHistoryNote | `"이 구형식 카드의 기록 이후 지시문은 적용되지 않습니다.",` | unchanged | meaning, tokens and terms match en | high |
| sectionName | `"이름",` | unchanged | meaning, tokens and terms match en | high |
| sectionCore | `"설명, 성격, 시나리오",` | unchanged | meaning, tokens and terms match en | high |
| sectionPrompts | `"프롬프트",` | unchanged | meaning, tokens and terms match en | high |
| sectionGreetings | `"첫 메시지",` | unchanged | meaning, tokens and terms match en | high |
| sectionExamples | `"예시 메시지",` | unchanged | meaning, tokens and terms match en | high |
| sectionCreator | `"제작자, 메모, 태그",` | unchanged | meaning, tokens and terms match en | high |
| sectionLore | `"로어북",` | unchanged | meaning, tokens and terms match en | high |
| sectionRegex | `"정규식 스크립트",` | unchanged | meaning, tokens and terms match en | high |
| sectionTriggers | `"트리거",` | unchanged | meaning, tokens and terms match en | high |
| sectionLook | `"이미지와 외형",` | unchanged | meaning, tokens and terms match en | high |
| sectionAdvanced | `"고급 설정",` | unchanged | meaning, tokens and terms match en | high |
| update | `"업데이트",` | unchanged | meaning, tokens and terms match en | high |
| store2ImportCountWarning | `(entries: number, neededGigabytes: number, databaseMegabytes: number \| null, freeGigabyte` | unchanged | meaning, tokens and terms match en; multi-line body judged from first line only, low-confidence for body | medium |
| restoreInlaysDeviceFull | `(count: number, names: string[]) =>` | unchanged | meaning, tokens and terms match en; multi-line body judged from first line only, low-confidence for body | medium |
| saveDeviceStorageFull | `"기기 저장 공간이 가득 찼습니다. 이 기기에서 공간을 확보하세요(예: 오래된 채팅, 캐릭터 또는 백업이나 다른 파일 삭제). 가장 최근 편집 내용을 아직 저장하` | unchanged | meaning, tokens and terms match en | high |
| assetSaveDeviceStorageFull | `(fileName: string) => `기기 저장 공간이 가득 차서 "${fileName}" 파일을 저장하지 못했습니다. 아무것도 저장되지 않았으며 기존 데이터` | unchanged | meaning, tokens and terms match en | high |
| studioScriptsRowRestoreFailed | `"트리거를 복원하지 못했습니다.",` | unchanged | meaning, tokens and terms match en | high |
| studioScriptsEventRestoreFailed | `(n: number) => n === 1 ? "이벤트를 복원하지 못했습니다." : `이벤트 ${n}개를 복원하지 못했습니다.`,` | unchanged | meaning, tokens and terms match en | high |
| studioLoreToastRestoreFailed | `"로어를 복원하지 못했습니다.",` | unchanged | meaning, tokens and terms match en | high |
| studioRegexToastRestoreFailed | `"스크립트를 복원하지 못했습니다.",` | unchanged | meaning, tokens and terms match en | high |
| listOpAdd | `"추가",` | unchanged | meaning, tokens and terms match en | high |
| listOpChange | `"변경",` | unchanged | meaning, tokens and terms match en | high |
| listOpDelete | `"삭제",` | unchanged | meaning, tokens and terms match en | high |
| listOpMove | `"이동",` | unchanged | meaning, tokens and terms match en | high |
| listRow | `"{op}: {name}",` | unchanged | meaning, tokens and terms match en | high |
| listPosition | `"{total}개 중 {n}번째",` | unchanged | meaning, tokens and terms match en | high |
| listDeleteNote | `"적용하면 이 항목이 삭제돼요. 스튜디오 > 기록에서 실행 취소할 수 있어요.",` | unchanged | meaning, tokens and terms match en | high |
| listOn | `"켬",` | unchanged | meaning, tokens and terms match en | high |
| listOff | `"끔",` | unchanged | meaning, tokens and terms match en | high |
| proposalAppliedStudioOff | `"적용했어요. 실행 취소하려면 설정 > 접근성에서 스튜디오 (미리 보기)를 켜고 기록을 여세요.",` | unchanged | meaning, tokens and terms match en | high |
| proposalPartialStudioOff | `"일부만 적용했어요: {fields}. 실행 취소하려면 설정 > 접근성에서 스튜디오 (미리 보기)를 켜고 기록을 여세요.",` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateAddTitle | `"항목 추가",` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateItemFallback | `(n: number) => `항목 ${n}`,` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateTokensModel | `(model: string) => `${model} 기준으로 계산`,` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateWarnNoMain | `"메인 프롬프트 항목 없음",` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateWarnMultipleMain | `"메인 프롬프트 항목이 둘 이상",` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateWarnNoGlobalNote | `"글로벌 노트 항목 없음",` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateWarnMultipleGlobalNote | `"글로벌 노트 항목이 둘 이상",` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateWarnNoDescription | `"설명 항목 없음",` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateWarnNoLorebook | `"로어북 항목 없음",` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateWarnNoChatEnd | `"'채팅 끝까지'로 끝나는 채팅 항목 없음",` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateWarnUnconnected | `(list: string) => `채팅 범위가 이어지지 않음: [${list}]`,` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateMoved | `(n: number, total: number) => `${total}개 중 ${n}번째 위치로 이동함`,` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateMoveUpItem | `(item: string) => `${item} 위로 이동`,` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateMoveDownItem | `(item: string) => `${item} 아래로 이동`,` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateRemoveItem | `(item: string) => `${item} 삭제`,` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateExpandAll | `"모두 펼치기",` | unchanged | meaning, tokens and terms match en | high |
| studioPresetTemplateCollapseAll | `"모두 접기",` | unchanged | meaning, tokens and terms match en | high |
| studioScriptsUnreadableRemove | `"제거",` | unchanged | meaning, tokens and terms match en | high |
| studioScriptsUnreadableRemoveName | `(n: number) => `${n}번 항목 제거`,` | unchanged | meaning, tokens and terms match en | high |
| studioScriptsRowRemoved | `(name: string) => `"${name}" 제거함`,` | unchanged | meaning, tokens and terms match en | high |
| studioScriptsRowRestored | `"트리거 복원함",` | unchanged | meaning, tokens and terms match en | high |
| studioScriptsUnreadableReset | `"빈 목록으로 바꾸기",` | unchanged | meaning, tokens and terms match en | high |
| studioScriptsListReplaced | `"스크립트 목록을 빈 목록으로 바꿈",` | unchanged | meaning, tokens and terms match en | high |
| Reset | `() => "읽을 수 없는 스크립트 목록을 빈 목록으로 바꿈",` | unchanged | meaning, tokens and terms match en | high |
| studioHistoryNoRoom | `"기록에 이 변경을 보관할 공간이 없어 아무것도 바꾸지 않았습니다.",` | unchanged | meaning, tokens and terms match en | high |
| studioScriptsDragHandle | `(name: string) => `${name} 순서를 바꾸려면 드래그해요`,` | unchanged | meaning, tokens and terms match en | high |

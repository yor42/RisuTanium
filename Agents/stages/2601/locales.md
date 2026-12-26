# #2601 locale strings: DONE

## Summary
32 new scheduledRuns strings in each of ko, cn, zh-Hant, ja, vi, de, es (7 x 32 = 224 lines, additions only, CRLF kept, same positions as en.ts). The full strings are listed per locale below.

## Verification
- lightrun: vitest run src/lang --maxWorkers=2: exit 0, 18 files, 407 tests passed.
- After a one-word zh-Hant edit (pauseStepUnavailable, 任務), localeParity.test.ts alone was rerun: exit 0.
- pnpm check was not run (session rule: no pnpm).

## Pre-existing diffs and conflicts
No uncommitted locale edits before this work; no conflicts.

## Choices worth a second look
- All: cardFilesLimitsPause keeps the changes === 1 branch and the two interpolated variables, but the ternary's two arms are reshaped for each grammar (not the English expression verbatim).
- All: 'approval' uses each locale's existing approval term; 'deny' matches toolApprovalDeny.
- ko: 'Decide later' is 나중에 결정; pauseStepBecause is 변경하지 않음: {reason} (nominal form, as the reason words are).
- cn/zh-Hant: schedule (pauseStepSchedule) is 计划/排程; 'run' is 定时运行/排程執行.
- ja: lastPaused is 'stopped for confirmation' (確認のため停止) rather than a literal 'to ask you'.
- vi: pauseFolderOff names the settings as the assistant's ('phần cài đặt của trợ lý').
- de: preset is Voreinstellung, as in scheduledRuns; lastPaused is 'für Rückfrage angehalten'; 'time limit' is Frist.
- es: 'Not changed' is 'Sin cambios'.

## EN source notes (not blocking)
- pauseStepUnavailable says 'Run the task again' while the neighbouring strings say 'run'/'scheduled run'; translated faithfully.

## Low-confidence strings
None.

## ko
```ts
"pauseDroppedRestore": "복원이 시작되어 예약 실행의 질문이 삭제되었습니다",
"pauseNotice": (count: number) => count === 1 ? '예약 실행이 답변을 기다리고 있습니다' : `예약 실행 ${count}건이 답변을 기다리고 있습니다`,
"pauseAnswer": "답변",
"pauseWaitingUntil": (when: string) => `${when}까지 답변을 기다립니다`,
"pauseAllowed": "허용됨. 서버가 변경하기를 기다리고 있습니다.",
"pauseDenied": "거부됨. 변경하지 않습니다.",
"pauseExpired": "제한 시간이 지났습니다. 변경하지 않습니다.",
"pauseOver": "이 질문은 더 이상 열려 있지 않습니다.",
"pauseLater": "나중에 결정",
"pauseAskAgain": "마지막으로 확인하거나 답변한 뒤에 변경된 사항이 있습니다. 확인하고 다시 답변하세요.",
"pauseSendFailed": "답변을 보내지 못했습니다. 다시 시도하세요.",
"pauseReadFailed": "질문을 불러오지 못했습니다. 다시 시도하세요.",
"pauseFolderOff": (assistant: string) => `허용하려면 먼저 ${assistant}의 설정에서 워크스페이스를 켜세요.`,
"pauseStepRan": "허용한 후 변경했습니다.",
"pauseStepDenied": "변경하지 않았습니다. 거부했습니다.",
"pauseStepLate": "변경하지 않았습니다. 제한 시간이 먼저 지났습니다.",
"pauseStepMismatch": "변경하지 않았습니다. 파일 또는 변경을 실행 취소하는 방법이 질문을 받았을 때와 달라졌습니다.",
"pauseStepRevoked": "변경하지 않았습니다. 허용한 후 권한이 변경되었습니다.",
"pauseStepUnavailable": "변경하지 않았습니다. 서버가 변경하지 못했습니다. 작업을 다시 실행하세요.",
"pauseStepSchedule": "변경하지 않았습니다. 예약 일정이 일시중지, 편집 또는 삭제되었거나 어시스턴트, 프리셋, 모델 또는 대화가 변경되었습니다.",
"pauseStepFolder": "변경하지 않았습니다. 어시스턴트의 워크스페이스가 꺼져 있거나 사용할 수 없습니다.",
"pauseStepStopped": "변경하지 않았습니다. 실행이 중지되었습니다.",
"pauseStepUnclear": "이 변경은 실패했거나 도중에 끊겼으며, 파일이 변경되었을 수 있습니다. 파일을 확인하세요.",
"pauseStepBecause": (reason: string) => `변경하지 않음: ${reason}.`,
"lastPaused": (when: string) => `지난 실행: ${when} 확인 요청 후 멈춤`,
"cardExceptionPause": "일시중지하고 묻기",
"cardPauseNote": "실행은 승인이 필요한 첫 번째 파일 변경에서 멈추며 답장을 보내지 않습니다. 허용하면 그 변경만 이루어집니다. 허용되지 않는 다른 단계는 건너뛰고 보고합니다.",
"cardPauseFilesOff": "이 옵션을 사용하려면 파일 작업을 켜세요.",
"cardPauseHours": "답변 시간",
"cardPauseHoursOption": (hours: number) => hours === 1 ? '1시간' : hours === 24 ? '1일' : hours === 72 ? '3일' : hours === 168 ? '7일' : `${hours}시간`,
"cardPauseInAppOnly": "여기에서는 알림이 꺼져 있어 대기 중인 질문은 앱 안에서만 볼 수 있습니다.",
"cardFilesLimitsPause": (changes: number, megabytes: number) => `다음은 항상 승인이 필요합니다: 한 실행에서 ${changes === 1 ? '첫 번째' : `처음 ${changes}건`} 이후의 모든 변경, 프로그램·스크립트 파일, ${megabytes}MB를 넘는 파일의 이동. 이보다 큰 파일은 편집할 수 없습니다. 파일은 삭제되지 않습니다.`,
```

## cn
```ts
"pauseDroppedRestore": "因已开始还原，定时运行的一个问题已被移除",
"pauseNotice": (count: number) => count === 1 ? '有一个定时运行正在等待你的回答' : `有 ${count} 个定时运行正在等待你的回答`,
"pauseAnswer": "回答",
"pauseWaitingUntil": (when: string) => `等待你回答，截止到 ${when}`,
"pauseAllowed": "已允许。正在等待服务器进行更改。",
"pauseDenied": "已拒绝。不会进行此更改。",
"pauseExpired": "已超过时限。不会进行此更改。",
"pauseOver": "此问题已关闭。",
"pauseLater": "稍后决定",
"pauseAskAgain": "自你上次查看或回答后，有内容发生了变化。请检查后重新回答。",
"pauseSendFailed": "无法发送你的回答。请重试。",
"pauseReadFailed": "无法加载该问题。请重试。",
"pauseFolderOff": (assistant: string) => `若要允许，请先在 ${assistant} 的设置中开启其工作区。`,
"pauseStepRan": "经你允许后已进行更改。",
"pauseStepDenied": "未更改。你已拒绝。",
"pauseStepLate": "未更改。已先超过时限。",
"pauseStepMismatch": "未更改。文件或撤销此更改的方式已与询问你时不同。",
"pauseStepRevoked": "未更改。在你允许之后权限发生了变化。",
"pauseStepUnavailable": "未更改。服务器无法进行此更改。请重新运行任务。",
"pauseStepSchedule": "未更改。该计划已暂停、编辑或删除，或者其助手、预设、模型或对话已更改。",
"pauseStepFolder": "未更改。助手的工作区已关闭或不可用。",
"pauseStepStopped": "未更改。运行已停止。",
"pauseStepUnclear": "此更改失败或被中断，文件可能已被更改。请检查该文件。",
"pauseStepBecause": (reason: string) => `未更改：${reason}。`,
"lastPaused": (when: string) => `上次：${when} 停下来询问你`,
"cardExceptionPause": "暂停并询问我",
"cardPauseNote": "运行会在第一项需要你批准的文件更改处停止，且不给出回复。如果你允许，只进行该更改。其他不被允许的步骤会被跳过并报告。",
"cardPauseFilesOff": "开启文件操作后才能使用。",
"cardPauseHours": "回答时限",
"cardPauseHoursOption": (hours: number) => hours === 1 ? '1 小时' : hours === 24 ? '1 天' : hours === 72 ? '3 天' : hours === 168 ? '7 天' : `${hours} 小时`,
"cardPauseInAppOnly": "此处通知已关闭，因此你只能在应用内看到等待中的问题。",
"cardFilesLimitsPause": (changes: number, megabytes: number) => `以下操作始终需要你批准：一次运行中${changes === 1 ? '第 1 项' : `前 ${changes} 项`}之后的任何更改、程序或脚本文件，以及移动超过 ${megabytes} MB 的文件。这么大的文件无法编辑。文件绝不会被删除。`,
```

## zh-Hant
```ts
"pauseDroppedRestore": "因已開始還原，排程執行的一個問題已被移除",
"pauseNotice": (count: number) => count === 1 ? '有一個排程執行正在等待你回答' : `有 ${count} 個排程執行正在等待你回答`,
"pauseAnswer": "回答",
"pauseWaitingUntil": (when: string) => `等待你回答，期限為 ${when}`,
"pauseAllowed": "已允許。正在等待伺服器進行變更。",
"pauseDenied": "已拒絕。不會進行此變更。",
"pauseExpired": "已超過時限。不會進行此變更。",
"pauseOver": "此問題已關閉。",
"pauseLater": "稍後決定",
"pauseAskAgain": "自你上次查看或回答後，有內容發生了變化。請檢查後重新回答。",
"pauseSendFailed": "無法傳送你的回答。請重試。",
"pauseReadFailed": "無法載入該問題。請重試。",
"pauseFolderOff": (assistant: string) => `若要允許，請先在 ${assistant} 的設定中開啟其工作區。`,
"pauseStepRan": "經你允許後已進行變更。",
"pauseStepDenied": "未變更。你已拒絕。",
"pauseStepLate": "未變更。已先超過時限。",
"pauseStepMismatch": "未變更。檔案或復原此變更的方式已與詢問你時不同。",
"pauseStepRevoked": "未變更。在你允許之後權限發生了變化。",
"pauseStepUnavailable": "未變更。伺服器無法進行此變更。請重新執行任務。",
"pauseStepSchedule": "未變更。該排程已暫停、編輯或刪除，或者其助理、預設集、模型或對話已變更。",
"pauseStepFolder": "未變更。助理的工作區已關閉或無法使用。",
"pauseStepStopped": "未變更。執行已停止。",
"pauseStepUnclear": "此變更失敗或中斷，檔案可能已被變更。請檢查該檔案。",
"pauseStepBecause": (reason: string) => `未變更：${reason}。`,
"lastPaused": (when: string) => `上次：${when} 停下來詢問你`,
"cardExceptionPause": "暫停並詢問我",
"cardPauseNote": "執行會在第一項需要你核准的檔案變更處停止，且不給出回覆。如果你允許，只進行該變更。其他不被允許的步驟會被略過並回報。",
"cardPauseFilesOff": "開啟檔案操作後才能使用。",
"cardPauseHours": "回答時限",
"cardPauseHoursOption": (hours: number) => hours === 1 ? '1 小時' : hours === 24 ? '1 天' : hours === 72 ? '3 天' : hours === 168 ? '7 天' : `${hours} 小時`,
"cardPauseInAppOnly": "此處通知已關閉，因此你只能在應用程式內看到等待中的問題。",
"cardFilesLimitsPause": (changes: number, megabytes: number) => `以下操作一律需要你核准：一次執行中${changes === 1 ? '第 1 項' : `前 ${changes} 項`}之後的任何變更、程式或指令碼檔案，以及移動超過 ${megabytes} MB 的檔案。這麼大的檔案無法編輯。檔案絕不會被刪除。`,
```

## ja
```ts
pauseDroppedRestore: "復元が開始されたため、スケジュール実行からの質問が削除されました",
pauseNotice: (count: number) => count === 1 ? 'スケジュール実行が回答を待っています' : `${count} 件のスケジュール実行が回答を待っています`,
pauseAnswer: "回答",
pauseWaitingUntil: (when: string) => `${when} まで回答を待っています`,
pauseAllowed: "許可しました。サーバーが変更を行うのを待っています。",
pauseDenied: "拒否しました。変更は行われません。",
pauseExpired: "制限時間が過ぎました。変更は行われません。",
pauseOver: "この質問はすでに終了しています。",
pauseLater: "後で決める",
pauseAskAgain: "前回確認または回答した後に変更がありました。確認して、もう一度回答してください。",
pauseSendFailed: "回答を送信できませんでした。もう一度お試しください。",
pauseReadFailed: "質問を読み込めませんでした。もう一度お試しください。",
pauseFolderOff: (assistant: string) => `許可するには、先に ${assistant} の設定でワークスペースをオンにしてください。`,
pauseStepRan: "許可後に変更しました。",
pauseStepDenied: "変更されていません。拒否しました。",
pauseStepLate: "変更されていません。先に制限時間が過ぎました。",
pauseStepMismatch: "変更されていません。ファイル、または変更を元に戻す方法が、確認を求めた時点と異なっています。",
pauseStepRevoked: "変更されていません。許可した後に権限が変更されました。",
pauseStepUnavailable: "変更されていません。サーバーが変更できませんでした。タスクをもう一度実行してください。",
pauseStepSchedule: "変更されていません。スケジュールが一時停止、編集、削除されたか、アシスタント、プリセット、モデル、会話のいずれかが変更されました。",
pauseStepFolder: "変更されていません。アシスタントのワークスペースがオフか、利用できません。",
pauseStepStopped: "変更されていません。実行が停止されました。",
pauseStepUnclear: "この変更は失敗または中断しました。ファイルは変更されている可能性があります。ファイルを確認してください。",
pauseStepBecause: (reason: string) => `変更されていません: ${reason}。`,
lastPaused: (when: string) => `前回: ${when} に確認のため停止`,
cardExceptionPause: "一時停止して確認",
cardPauseNote: "実行は、承認が必要な最初のファイル変更で停止し、返信はありません。許可すると、その変更だけが行われます。許可されていないその他のステップは、スキップして報告されます。",
cardPauseFilesOff: "使用するにはファイル操作をオンにしてください。",
cardPauseHours: "回答期限",
cardPauseHoursOption: (hours: number) => hours === 1 ? '1 時間' : hours === 24 ? '1 日' : hours === 72 ? '3 日' : hours === 168 ? '7 日' : `${hours} 時間`,
cardPauseInAppOnly: "ここでは通知がオフのため、回答待ちの質問はアプリ内でのみ確認できます。",
cardFilesLimitsPause: (changes: number, megabytes: number) => `次の操作には常に承認が必要です: 1回の実行で${changes === 1 ? '最初の 1 件' : `最初の ${changes} 件`}より後の変更、プログラムまたはスクリプトのファイル、${megabytes} MB を超えるファイルの移動。このサイズのファイルは編集できません。ファイルが削除されることはありません。`,
```

## vi
```ts
"pauseDroppedRestore": "Một câu hỏi từ lượt chạy theo lịch đã bị xóa vì quá trình khôi phục đã bắt đầu",
"pauseNotice": (count: number) => count === 1 ? 'Một lượt chạy theo lịch đang chờ bạn trả lời' : `${count} lượt chạy theo lịch đang chờ bạn trả lời`,
"pauseAnswer": "Trả lời",
"pauseWaitingUntil": (when: string) => `Chờ bạn trả lời đến ${when}`,
"pauseAllowed": "Đã cho phép. Đang chờ máy chủ thực hiện thay đổi.",
"pauseDenied": "Đã từ chối. Thay đổi sẽ không được thực hiện.",
"pauseExpired": "Đã hết thời hạn. Thay đổi sẽ không được thực hiện.",
"pauseOver": "Câu hỏi này không còn mở.",
"pauseLater": "Quyết định sau",
"pauseAskAgain": "Đã có thay đổi kể từ lần cuối bạn xem hoặc trả lời. Hãy kiểm tra và trả lời lại.",
"pauseSendFailed": "Không thể gửi câu trả lời của bạn. Hãy thử lại.",
"pauseReadFailed": "Không thể tải câu hỏi. Hãy thử lại.",
"pauseFolderOff": (assistant: string) => `Để cho phép, trước tiên hãy bật không gian làm việc của ${assistant} trong phần cài đặt của trợ lý.`,
"pauseStepRan": "Đã thay đổi sau khi bạn cho phép.",
"pauseStepDenied": "Không thay đổi. Bạn đã từ chối.",
"pauseStepLate": "Không thay đổi. Thời hạn đã hết trước.",
"pauseStepMismatch": "Không thay đổi. Tệp, hoặc cách hoàn tác thay đổi, không còn như lúc bạn được hỏi.",
"pauseStepRevoked": "Không thay đổi. Quyền đã thay đổi sau khi bạn cho phép.",
"pauseStepUnavailable": "Không thay đổi. Máy chủ không thể thực hiện thay đổi. Hãy chạy lại tác vụ.",
"pauseStepSchedule": "Không thay đổi. Lịch đã bị tạm dừng, chỉnh sửa hoặc xóa, hoặc trợ lý, cài đặt trước, mô hình hay cuộc trò chuyện của lịch đã thay đổi.",
"pauseStepFolder": "Không thay đổi. Không gian làm việc của trợ lý đang tắt hoặc không khả dụng.",
"pauseStepStopped": "Không thay đổi. Lượt chạy đã bị dừng.",
"pauseStepUnclear": "Thay đổi này thất bại hoặc bị gián đoạn, và tệp có thể đã bị thay đổi. Hãy kiểm tra tệp.",
"pauseStepBecause": (reason: string) => `Không thay đổi: ${reason}.`,
"lastPaused": (when: string) => `Lần trước: dừng để hỏi bạn ${when}`,
"cardExceptionPause": "Tạm dừng và hỏi tôi",
"cardPauseNote": "Lượt chạy dừng ở thay đổi tệp đầu tiên cần bạn phê duyệt và không đưa ra phản hồi. Nếu bạn cho phép, chỉ thay đổi đó được thực hiện. Các bước không được phép khác bị bỏ qua và báo cáo.",
"cardPauseFilesOff": "Bật Thao tác tệp để dùng tùy chọn này.",
"cardPauseHours": "Thời gian trả lời",
"cardPauseHoursOption": (hours: number) => hours === 1 ? '1 giờ' : hours === 24 ? '1 ngày' : hours === 72 ? '3 ngày' : hours === 168 ? '7 ngày' : `${hours} giờ`,
"cardPauseInAppOnly": "Thông báo đang tắt ở đây, nên bạn chỉ thấy các câu hỏi đang chờ trong ứng dụng.",
"cardFilesLimitsPause": (changes: number, megabytes: number) => `Những việc sau luôn cần bạn phê duyệt: mọi thay đổi sau ${changes === 1 ? 'thay đổi đầu tiên' : `${changes} thay đổi đầu tiên`} trong một lượt chạy, tệp chương trình hoặc tập lệnh, và việc di chuyển tệp trên ${megabytes} MB. Tệp lớn như vậy không thể chỉnh sửa. Tệp không bao giờ bị xóa.`,
```

## de
```ts
"pauseDroppedRestore": "Eine Frage aus einer geplanten Ausführung wurde entfernt, da eine Wiederherstellung gestartet wurde",
"pauseNotice": (count: number) => count === 1 ? 'Eine geplante Ausführung wartet auf Ihre Antwort' : `${count} geplante Ausführungen warten auf Ihre Antwort`,
"pauseAnswer": "Antworten",
"pauseWaitingUntil": (when: string) => `Wartet auf Ihre Antwort bis ${when}`,
"pauseAllowed": "Zugelassen. Es wird darauf gewartet, dass der Server die Änderung vornimmt.",
"pauseDenied": "Abgelehnt. Die Änderung wird nicht vorgenommen.",
"pauseExpired": "Die Frist ist abgelaufen. Die Änderung wird nicht vorgenommen.",
"pauseOver": "Diese Frage ist nicht mehr offen.",
"pauseLater": "Später entscheiden",
"pauseAskAgain": "Seit Sie dies zuletzt gesehen oder beantwortet haben, hat sich etwas geändert. Prüfen Sie es und antworten Sie erneut.",
"pauseSendFailed": "Ihre Antwort konnte nicht gesendet werden. Versuchen Sie es erneut.",
"pauseReadFailed": "Die Frage konnte nicht geladen werden. Versuchen Sie es erneut.",
"pauseFolderOff": (assistant: string) => `Um dies zuzulassen, aktivieren Sie zuerst den Arbeitsbereich von ${assistant} in dessen Einstellungen.`,
"pauseStepRan": "Änderung vorgenommen, nachdem Sie sie zugelassen haben.",
"pauseStepDenied": "Nicht geändert. Sie haben abgelehnt.",
"pauseStepLate": "Nicht geändert. Die Frist ist vorher abgelaufen.",
"pauseStepMismatch": "Nicht geändert. Die Datei oder die Möglichkeit, die Änderung rückgängig zu machen, ist nicht mehr so wie zum Zeitpunkt der Frage.",
"pauseStepRevoked": "Nicht geändert. Die Berechtigungen haben sich geändert, nachdem Sie zugelassen haben.",
"pauseStepUnavailable": "Nicht geändert. Der Server konnte die Änderung nicht vornehmen. Führen Sie die Aufgabe erneut aus.",
"pauseStepSchedule": "Nicht geändert. Der Zeitplan wurde pausiert, bearbeitet oder gelöscht, oder sein Assistent, seine Voreinstellung, sein Modell oder seine Unterhaltung wurde geändert.",
"pauseStepFolder": "Nicht geändert. Der Arbeitsbereich des Assistenten ist deaktiviert oder nicht verfügbar.",
"pauseStepStopped": "Nicht geändert. Die Ausführung wurde angehalten.",
"pauseStepUnclear": "Diese Änderung ist fehlgeschlagen oder wurde abgebrochen, und die Datei wurde möglicherweise geändert. Prüfen Sie die Datei.",
"pauseStepBecause": (reason: string) => `Nicht geändert: ${reason}.`,
"lastPaused": (when: string) => `Letzte: für Rückfrage angehalten ${when}`,
"cardExceptionPause": "Pausieren und mich fragen",
"cardPauseNote": "Die Ausführung hält bei der ersten Dateiänderung an, die Ihre Freigabe braucht, und gibt keine Antwort. Wenn Sie sie zulassen, wird nur diese Änderung vorgenommen. Andere nicht erlaubte Schritte werden übersprungen und gemeldet.",
"cardPauseFilesOff": "Aktivieren Sie Dateioperationen, um dies zu verwenden.",
"cardPauseHours": "Antwortfrist",
"cardPauseHoursOption": (hours: number) => hours === 1 ? '1 Stunde' : hours === 24 ? '1 Tag' : hours === 72 ? '3 Tage' : hours === 168 ? '7 Tage' : `${hours} Stunden`,
"cardPauseInAppOnly": "Benachrichtigungen sind hier deaktiviert. Wartende Fragen sehen Sie daher nur in der App.",
"cardFilesLimitsPause": (changes: number, megabytes: number) => `Folgendes braucht immer Ihre Freigabe: jede Änderung nach ${changes === 1 ? 'der ersten' : `den ersten ${changes}`} in einer Ausführung, Programm- oder Skriptdateien und das Verschieben von Dateien über ${megabytes} MB. So große Dateien können nicht bearbeitet werden. Dateien werden nie gelöscht.`,
```

## es
```ts
"pauseDroppedRestore": "Se eliminó una pregunta de una ejecución programada porque se inició una restauración",
"pauseNotice": (count: number) => count === 1 ? 'Una ejecución programada espera tu respuesta' : `${count} ejecuciones programadas esperan tu respuesta`,
"pauseAnswer": "Responder",
"pauseWaitingUntil": (when: string) => `Esperando tu respuesta hasta ${when}`,
"pauseAllowed": "Permitido. Esperando a que el servidor haga el cambio.",
"pauseDenied": "Denegado. El cambio no se hará.",
"pauseExpired": "Se agotó el plazo. El cambio no se hará.",
"pauseOver": "Esta pregunta ya no está abierta.",
"pauseLater": "Decidir más tarde",
"pauseAskAgain": "Algo cambió desde la última vez que viste o respondiste esto. Revísalo y responde de nuevo.",
"pauseSendFailed": "No se pudo enviar tu respuesta. Inténtalo de nuevo.",
"pauseReadFailed": "No se pudo cargar la pregunta. Inténtalo de nuevo.",
"pauseFolderOff": (assistant: string) => `Para permitirlo, primero activa el espacio de trabajo de ${assistant} en sus ajustes.`,
"pauseStepRan": "Cambio hecho después de que lo permitieras.",
"pauseStepDenied": "Sin cambios. Lo denegaste.",
"pauseStepLate": "Sin cambios. El plazo se agotó antes.",
"pauseStepMismatch": "Sin cambios. El archivo, o la forma de deshacer el cambio, ya no es como cuando se te preguntó.",
"pauseStepRevoked": "Sin cambios. Los permisos cambiaron después de que lo permitieras.",
"pauseStepUnavailable": "Sin cambios. El servidor no pudo hacer el cambio. Vuelve a ejecutar la tarea.",
"pauseStepSchedule": "Sin cambios. La programación se pausó, editó o eliminó, o cambió su asistente, preset, modelo o conversación.",
"pauseStepFolder": "Sin cambios. El espacio de trabajo del asistente está desactivado o no disponible.",
"pauseStepStopped": "Sin cambios. La ejecución se detuvo.",
"pauseStepUnclear": "Este cambio falló o se interrumpió, y es posible que el archivo haya cambiado. Revisa el archivo.",
"pauseStepBecause": (reason: string) => `Sin cambios: ${reason}.`,
"lastPaused": (when: string) => `Última: se detuvo para preguntarte ${when}`,
"cardExceptionPause": "Pausar y preguntarme",
"cardPauseNote": "La ejecución se detiene en el primer cambio de archivo que necesite tu aprobación y no da respuesta. Si lo permites, solo se hace ese cambio. Los demás pasos no permitidos se omiten y se informan.",
"cardPauseFilesOff": "Activa Operaciones con archivos para usar esto.",
"cardPauseHours": "Plazo para responder",
"cardPauseHoursOption": (hours: number) => hours === 1 ? '1 hora' : hours === 24 ? '1 día' : hours === 72 ? '3 días' : hours === 168 ? '7 días' : `${hours} horas`,
"cardPauseInAppOnly": "Las notificaciones están desactivadas aquí, así que verás las preguntas pendientes solo dentro de la app.",
"cardFilesLimitsPause": (changes: number, megabytes: number) => `Esto siempre necesita tu aprobación: cualquier cambio después ${changes === 1 ? 'del primero' : `de los primeros ${changes}`} en una ejecución, los archivos de programa o de script y mover archivos de más de ${megabytes} MB. Los archivos tan grandes no se pueden editar. Los archivos nunca se eliminan.`,
```


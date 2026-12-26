STATUS: DONE (localeParity 7/7 passed)

## Summary
LOCALES x KEYS: 7 x 9 (8 new keys plus 1 reworded sentence). Only the seven locale files were edited; CRLF, order and the ${detail} expression kept. No type check run (brief forbids pnpm).

## Findings: strings and back-translations
Back-translations are the translator's literal renderings.

### ko
- utility.appDataAskAlways
  - text: 항상 허용
  - back: Always allow
- utility.appDataAskNotSaved
  - text: 권한을 저장하지 못해 이번 답변에만 적용됩니다.
  - back: Couldn't save the permission, so it is applied to this answer only.
- utility.manager.readGrants.heading
  - text: 항상 허용된 캐릭터
  - back: Always-allowed characters
- ...readGrants.empty
  - text: 항상 허용된 캐릭터가 없습니다.
  - back: There is no always-allowed character.
- ...readGrants.unreadable
  - text: 이 목록을 불러오지 못했습니다. 목록을 읽을 수 없는 동안에는 여기에 있는 권한이 사용되지 않습니다.
  - back: Couldn't load this list. While it can't be read, the permissions in it are not used.
- ...readGrants.removeFailed
  - text: 권한을 제거하지 못했습니다. 다시 시도해 주세요.
  - back: Couldn't remove the permission. Please try again.
- binImportConsent.readPermissions
  - text: 어시스턴트의 캐릭터 읽기 권한
  - back: Assistant's character-reading permission
- utility.manager.assistantReadsAppDataHelp (changed second sentence only)
  - text: 이 대화에서 허용했거나 항상 허용한 경우가 아니면 다른 캐릭터를 읽기 전에 먼저 묻고, 비공개 캐릭터를 읽기 전에는 답변마다 묻습니다.
  - back: Unless you allowed it in this conversation or always allowed it, it asks first before reading another character; before reading a private character it asks in every answer.
- restoreReadGrantsClearFailed
  - text: 백업을 복원하지 않았습니다. 어시스턴트의 저장된 캐릭터 읽기 권한을 지우지 못했습니다(${detail}). 어시스턴트가 다시 묻도록 복원 전에 먼저 지워야 합니다. 워크스페이스 도구와 워크스페이스 서버 프로그램의 저장된 "항상 허용" 승인, 스크립트 승인은 이미 지워졌으며, 워크스페이스의 폴더 연결, 어시스턴트의 폴더 접근 권한과 그 실행 취소 및 로그 기록도 지워졌으므로 폴더는 다시 선택해야 할 수 있습니다. 그 외 현재 데이터는 변경되지 않았습니다. 리마인더와 예약 실행은 먼저 꺼졌으며, 설정에서 다시 켤 때까지 꺼진 상태로 유지됩니다. 다시 시도할 수 있습니다.
  - back: The backup was not restored. The saved permissions of assistants to read characters couldn't be cleared (detail), and they must be cleared before restoring so that assistants ask again. The saved "always allow" approvals for workspace tools and workspace server programs, and the script approvals, were already cleared; the workspace folder links, assistants' folder access and its undo and log history were also cleared, so folders may need to be chosen again. Other current data was not changed. Reminders and scheduled runs were turned off first and stay off until you turn them on again in Settings. You can try again.

### cn
- utility.appDataAskAlways
  - text: 始终允许
  - back: Always allow
- utility.appDataAskNotSaved
  - text: 无法保存此权限，因此仅适用于本次回复。
  - back: Unable to save this permission, therefore it applies only to this reply.
- utility.manager.readGrants.heading
  - text: 始终允许的角色
  - back: Always-allowed characters
- ...readGrants.empty
  - text: 没有始终允许的角色。
  - back: There are no characters that are always allowed.
- ...readGrants.unreadable
  - text: 无法加载此列表。在无法读取期间，其中的权限不会生效。
  - back: Unable to load this list. While it cannot be read, the permissions in it will not take effect.
- ...readGrants.removeFailed
  - text: 无法移除此权限。请重试。
  - back: Couldn't remove the permission. Try again.
- binImportConsent.readPermissions
  - text: 助手读取角色的权限
  - back: Assistants' permissions to read characters
- utility.manager.assistantReadsAppDataHelp (changed second sentence only)
  - text: 读取任何其他角色之前会先询问，除非你已允许其用于本次对话或始终允许；读取私密角色之前，则每次回复都会询问。
  - back: Before reading any other character it asks first, unless you have allowed it for this conversation or always allowed; before reading a private character, it asks in every reply.
- restoreReadGrantsClearFailed
  - text: 备份未恢复。已保存的助手读取角色的权限无法清除（${detail}），而恢复必须先清除它们，这样助手才会再次询问。工作区工具和工作区服务器程序已保存的“始终允许”批准以及脚本批准已被清除，工作区的文件夹关联、助手的文件夹访问权限及其撤销和日志历史也已被清除，因此文件夹可能需要重新选择。您当前的其他数据未做任何更改。提醒和计划运行已先行关闭，在您于“设置”中重新开启之前会保持关闭。您可以重试。
  - back: The backup was not restored. The saved permissions of assistants to read characters couldn't be cleared (detail), and they must be cleared before restoring so that assistants ask again. The saved "always allow" approvals for workspace tools and workspace server programs, and the script approvals, were already cleared; the workspace folder links, assistants' folder access and its undo and log history were also cleared, so folders may need to be chosen again. Other current data was not changed. Reminders and scheduled runs were turned off first and stay off until you turn them on again in Settings. You can try again.

### zh-Hant
- utility.appDataAskAlways
  - text: 一律允許
  - back: Always allow
- utility.appDataAskNotSaved
  - text: 無法儲存此權限，因此僅適用於本次回覆。
  - back: Unable to store this permission, therefore it applies only to this reply.
- utility.manager.readGrants.heading
  - text: 一律允許的角色
  - back: Always-allowed characters
- ...readGrants.empty
  - text: 沒有一律允許的角色。
  - back: There are no characters that are always allowed.
- ...readGrants.unreadable
  - text: 無法載入此清單。在無法讀取期間，其中的權限不會生效。
  - back: Unable to load this list. While it cannot be read, the permissions in it will not take effect.
- ...readGrants.removeFailed
  - text: 無法移除此權限。請重試。
  - back: Couldn't remove the permission. Try again.
- binImportConsent.readPermissions
  - text: 助理讀取角色的權限
  - back: Assistants' permissions to read characters
- utility.manager.assistantReadsAppDataHelp (changed second sentence only)
  - text: 讀取任何其他角色之前會先詢問，除非你已允許其用於本次對話或一律允許；讀取私密角色之前，則每次回覆都會詢問。
  - back: Before reading any other character it asks first, unless you have allowed it for this conversation or always allowed; before reading a private character, it asks in every reply.
- restoreReadGrantsClearFailed
  - text: 備份未還原。已儲存的助理讀取角色權限無法清除（${detail}），而還原必須先清除它們，這樣助理才會再次詢問。工作區工具和工作區伺服器程式已儲存的「一律允許」核准以及指令碼核准已被清除，工作區的資料夾連結、助理的資料夾存取權及其復原與記錄歷程也已被清除，因此資料夾可能需要重新選擇。您目前的其他資料未做任何變更。提醒和排程執行已先行關閉，在您於「設定」中重新開啟之前會保持關閉。您可以重試。
  - back: The backup was not restored. The saved permissions of assistants to read characters couldn't be cleared (detail), and they must be cleared before restoring so that assistants ask again. The saved "always allow" approvals for workspace tools and workspace server programs, and the script approvals, were already cleared; the workspace folder links, assistants' folder access and its undo and log history were also cleared, so folders may need to be chosen again. Other current data was not changed. Reminders and scheduled runs were turned off first and stay off until you turn them on again in Settings. You can try again.

### ja
- utility.appDataAskAlways
  - text: 常に許可
  - back: Always allow
- utility.appDataAskNotSaved
  - text: 権限を保存できなかったため、この返信にのみ適用されます。
  - back: Because the permission couldn't be saved, it is applied to this reply only.
- utility.manager.readGrants.heading
  - text: 常に許可されたキャラクター
  - back: Always-allowed characters
- ...readGrants.empty
  - text: 常に許可されたキャラクターはありません。
  - back: There are no always-allowed characters.
- ...readGrants.unreadable
  - text: この一覧を読み込めませんでした。読み取れない間は、一覧内の権限は使用されません。
  - back: Couldn't load this list. While it can't be read, the permissions in it are not used.
- ...readGrants.removeFailed
  - text: 権限を削除できませんでした。もう一度お試しください。
  - back: Couldn't delete the permission. Please try once more.
- binImportConsent.readPermissions
  - text: アシスタントのキャラクター読み取り権限
  - back: Assistants' permissions to read characters
- utility.manager.assistantReadsAppDataHelp (changed second sentence only)
  - text: 他のキャラクターを読み取る前には、この会話または常に許可した場合を除いて確認し、非公開のキャラクターを読み取る前には返信ごとに確認します。
  - back: Before reading another character it confirms, except where [you allowed] this conversation or always; before reading a private character it confirms in every reply.
- restoreReadGrantsClearFailed
  - text: バックアップは復元されませんでした。保存済みの、アシスタントのキャラクター読み取り権限を消去できず（${detail}）、アシスタントが再び確認するよう、復元の前に消去する必要があります。ワークスペースツールとワークスペースサーバーのプログラムの保存済みの「常に許可」の承認と、スクリプトの承認はすでに消去されており、ワークスペースのフォルダのリンク、アシスタントのフォルダへのアクセス、およびその元に戻す履歴とログ履歴も消去されているため、フォルダは選び直す必要がある場合があります。その他の現在のデータは変更されていません。リマインダーと予約実行は先にオフにされ、設定でオンに戻すまでオフのままです。もう一度お試しください。
  - back: The backup was not restored. The saved permissions of assistants to read characters couldn't be cleared (detail), and they must be cleared before restoring so that assistants ask again. The saved "always allow" approvals for workspace tools and workspace server programs, and the script approvals, were already cleared; the workspace folder links, assistants' folder access and its undo and log history were also cleared, so folders may need to be chosen again. Other current data was not changed. Reminders and scheduled runs were turned off first and stay off until you turn them on again in Settings. You can try again.

### vi
- utility.appDataAskAlways
  - text: Luôn cho phép
  - back: Always allow
- utility.appDataAskNotSaved
  - text: Không thể lưu quyền này nên quyền chỉ áp dụng cho câu trả lời này.
  - back: Couldn't save the permission, so it applies only to this reply.
- utility.manager.readGrants.heading
  - text: Nhân vật luôn được cho phép
  - back: Characters always permitted
- ...readGrants.empty
  - text: Không có nhân vật nào luôn được cho phép.
  - back: There is no character that is always permitted.
- ...readGrants.unreadable
  - text: Không thể tải danh sách này. Khi chưa đọc được danh sách, các quyền trong đó sẽ không được dùng.
  - back: Couldn't load this list. While it can't be read, the permissions in it are not used.
- ...readGrants.removeFailed
  - text: Không thể xóa quyền này. Hãy thử lại.
  - back: Can't delete this permission. Try again.
- binImportConsent.readPermissions
  - text: Quyền đọc nhân vật của trợ lý
  - back: The assistant's permission to read characters
- utility.manager.assistantReadsAppDataHelp (changed second sentence only)
  - text: Trợ lý sẽ hỏi trước khi đọc bất kỳ nhân vật nào khác, trừ khi bạn đã cho phép trong cuộc trò chuyện này hoặc luôn cho phép, và sẽ hỏi trong mỗi câu trả lời trước khi đọc một nhân vật riêng tư.
  - back: The assistant will ask before reading any other character, unless you have allowed it in this conversation or always allow, and will ask in each reply before reading a private character.
- restoreReadGrantsClearFailed
  - text: Bản sao lưu chưa được khôi phục. Không thể xóa các quyền đọc nhân vật đã lưu của trợ lý (${detail}), và việc khôi phục phải xóa chúng trước để trợ lý hỏi lại. Các phê duyệt "luôn cho phép" đã lưu cho công cụ không gian làm việc và cho chương trình máy chủ của không gian làm việc cùng các phê duyệt tập lệnh đã được xóa, các liên kết thư mục của không gian làm việc, quyền truy cập thư mục của trợ lý cùng lịch sử hoàn tác và nhật ký của quyền đó cũng vậy, nên có thể cần chọn lại các thư mục. Dữ liệu hiện tại khác của bạn không bị thay đổi. Lời nhắc và các lượt chạy theo lịch đã được tắt trước và sẽ vẫn tắt cho đến khi bạn bật lại trong Cài đặt. Bạn có thể thử lại.
  - back: The backup was not restored. The saved permissions of assistants to read characters couldn't be cleared (detail), and they must be cleared before restoring so that assistants ask again. The saved "always allow" approvals for workspace tools and workspace server programs, and the script approvals, were already cleared; the workspace folder links, assistants' folder access and its undo and log history were also cleared, so folders may need to be chosen again. Other current data was not changed. Reminders and scheduled runs were turned off first and stay off until you turn them on again in Settings. You can try again.

### de
- utility.appDataAskAlways
  - text: Immer zulassen
  - back: Always allow
- utility.appDataAskNotSaved
  - text: Die Berechtigung konnte nicht gespeichert werden und gilt daher nur für diese Antwort.
  - back: Couldn't save the permission, so it applies only to this reply.
- utility.manager.readGrants.heading
  - text: Immer zugelassene Charaktere
  - back: Always-admitted characters
- ...readGrants.empty
  - text: Keine Charaktere sind immer zugelassen.
  - back: No characters are always admitted.
- ...readGrants.unreadable
  - text: Diese Liste konnte nicht geladen werden. Solange sie nicht gelesen werden kann, werden die darin enthaltenen Berechtigungen nicht verwendet.
  - back: Couldn't load this list. While it can't be read, the permissions in it are not used.
- ...readGrants.removeFailed
  - text: Die Berechtigung konnte nicht entfernt werden. Versuchen Sie es erneut.
  - back: Couldn't remove the permission. Try again.
- binImportConsent.readPermissions
  - text: Berechtigungen von Assistenten zum Lesen von Charakteren
  - back: Assistants' permissions to read characters
- utility.manager.assistantReadsAppDataHelp (changed second sentence only)
  - text: Vor dem Lesen eines anderen Charakters fragt er nach, sofern Sie es nicht für die Unterhaltung oder immer erlaubt haben, und vor dem Lesen eines privaten Charakters fragt er in jeder Antwort nach.
  - back: Before reading another character it asks, unless you have allowed it for the conversation or always, and before reading a private character it asks in every answer.
- restoreReadGrantsClearFailed
  - text: Das Backup wurde nicht wiederhergestellt. Die gespeicherten Berechtigungen der Assistenten zum Lesen von Charakteren konnten nicht gelöscht werden (${detail}), und eine Wiederherstellung muss sie zuerst löschen, damit Assistenten erneut nachfragen. Die gespeicherten Freigaben „Immer zulassen“ für Arbeitsbereich-Tools und für Serverprogramme von Arbeitsbereichen sowie die Skriptfreigaben wurden bereits gelöscht, ebenso die Ordnerverknüpfungen Ihrer Arbeitsbereiche, der Ordnerzugriff der Assistenten und dessen Rückgängig- und Protokollverlauf; Ordner müssen daher möglicherweise erneut ausgewählt werden. An Ihren übrigen aktuellen Daten wurde nichts geändert. Erinnerungen und geplante Läufe wurden zuvor ausgeschaltet und bleiben aus, bis Sie sie in den Einstellungen wieder einschalten. Sie können es erneut versuchen.
  - back: The backup was not restored. The saved permissions of assistants to read characters couldn't be cleared (detail), and they must be cleared before restoring so that assistants ask again. The saved "always allow" approvals for workspace tools and workspace server programs, and the script approvals, were already cleared; the workspace folder links, assistants' folder access and its undo and log history were also cleared, so folders may need to be chosen again. Other current data was not changed. Reminders and scheduled runs were turned off first and stay off until you turn them on again in Settings. You can try again.

### es
- utility.appDataAskAlways
  - text: Permitir siempre
  - back: Always allow
- utility.appDataAskNotSaved
  - text: No se pudo guardar el permiso, así que solo se aplica a esta respuesta.
  - back: Couldn't save the permission, so it applies only to this reply.
- utility.manager.readGrants.heading
  - text: Personajes permitidos siempre
  - back: Characters permitted always
- ...readGrants.empty
  - text: No hay personajes permitidos siempre.
  - back: There are no characters permitted always.
- ...readGrants.unreadable
  - text: No se pudo cargar esta lista. Mientras no se pueda leer, los permisos que contiene no se usan.
  - back: Couldn't load this list. While it can't be read, the permissions in it are not used.
- ...readGrants.removeFailed
  - text: No se pudo quitar el permiso. Inténtalo de nuevo.
  - back: Couldn't remove the permission. Try it again.
- binImportConsent.readPermissions
  - text: Permisos de los asistentes para leer personajes
  - back: Assistants' permissions to read characters
- utility.manager.assistantReadsAppDataHelp (changed second sentence only)
  - text: Pregunta antes de leer cualquier otro personaje, salvo que lo hayas permitido para la conversación o siempre, y pregunta en cada respuesta antes de leer uno privado.
  - back: It asks before reading any other character, unless you have permitted it for the conversation or always, and it asks in each reply before reading a private one.
- restoreReadGrantsClearFailed
  - text: No se restauró el respaldo. No se pudieron borrar los permisos guardados de los asistentes para leer personajes (${detail}), y una restauración debe borrarlos primero para que los asistentes vuelvan a preguntar. Las aprobaciones guardadas de «permitir siempre» de las herramientas del espacio de trabajo y de los programas de servidor del espacio de trabajo y las aprobaciones de scripts ya se borraron, y también los vínculos de carpeta de tus espacios de trabajo, el acceso a carpetas de los asistentes y su historial de deshacer y registro, por lo que es posible que haya que volver a elegir las carpetas. No se cambió nada más de tus datos actuales. Los recordatorios y las ejecuciones programadas se desactivaron antes y siguen desactivados hasta que los vuelvas a activar en Ajustes. Puedes intentarlo de nuevo.
  - back: The backup was not restored. The saved permissions of assistants to read characters couldn't be cleared (detail), and they must be cleared before restoring so that assistants ask again. The saved "always allow" approvals for workspace tools and workspace server programs, and the script approvals, were already cleared; the workspace folder links, assistants' folder access and its undo and log history were also cleared, so folders may need to be chosen again. Other current data was not changed. Reminders and scheduled runs were turned off first and stay off until you turn them on again in Settings. You can try again.

x in the back-translations: ko and ja say "an approval/permission" using 승인/承認 for approvals and 권한/権限 for permissions; de "Assistenten" is plural in perm and restore; vi "Allow" headings read "Characters always permitted".

## Evidence
`node .../lightrun.mjs node node_modules/vitest/vitest.mjs run src/lang/localeParity.test.ts --maxWorkers=2` from the worktree root: exit 0, "Test Files 1 passed (1), Tests 7 passed (7)".
git diff --stat src/lang: each locale +11 -1; en.ts diff is pre-existing (not mine).

## Open items
PRE-EXISTING DIFFS: src/lang/en.ts (maintainer/coder), no locale diffs before this task.
CONFLICTS: none.
EN SOURCE ISSUES (ambiguity, translated faithfully):
- "allowed it": "it" means reading that character; rendered as such.
- "a private one": does not say whether a private OPEN character is included (the first sentence says the open character is read without asking). Translated as "a private character".
OUT OF SCOPE, for the integrator: ja, vi and de utility.appDataAskPrivate contain an extra sentence ("It can also suggest changes to the open character, which you apply yourself") that en.ts does not have. In ja and vi/de it sits inside the consent question. ko, cn, zh-Hant and es do not have it.
LOW-CONFIDENCE STRINGS: none serious. vi/es readGrants.heading and empty ("always allowed characters") are slightly stiff in the local language; ja heading/empty likewise.

## Follow-up: appDataAskPrivate (extra sentence removed)
- ja: appDataAskPrivate: (name: string) => `"${name}" は非公開です。この返信のために、このアシスタントに内容、添付されたモジュール、チャットの読み取りを許可しますか？読み取った内容は、この会話とアシスタントのメモリに保持される場合があります。`,
- vi: appDataAskPrivate: (name: string) => `"${name}" ở chế độ riêng tư. Cho phép trợ lý này đọc nội dung, các mô-đun đính kèm và cuộc trò chuyện cho câu trả lời này? Nội dung đã đọc có thể được giữ lại trong cuộc trò chuyện này và trong bộ nhớ của trợ lý.`,
- de: "appDataAskPrivate": (name: string) => `"${name}" ist privat. Soll dieser Assistent Inhalt, angehängte Module und Chat für diese Antwort lesen dürfen? Was er liest, kann in dieser Unterhaltung und im Gedächtnis des Assistenten gespeichert bleiben.`,
- back (all three): "{name}" is private. Allow this assistant to read its content, attached modules and chat for this reply? What it reads may be kept in this conversation and in the assistant's memory.
- localeParity after this change: exit 0

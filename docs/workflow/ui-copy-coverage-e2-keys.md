# UI copy key report, E2 (error and refusal text) · 2026-12-13

One row per path and locale for class E2 (3107 pairs). Codes: A edited, K kept, R needs review, D no call site. The reason is the reviewer's, shortened; an edited row shows the old and the new text (shortened to 110 characters; the diff has the full text). Companion to [the slice summary](ui-copy-coverage-e2.md). Not native-reviewed; Korean awaits the maintainer.

| Key | Locale | Code | Reason | Old / new |
|---|---|---|---|---|
| `alerts.mcpStdioApprovalsUnreadable` | ko | A | New English says each program is asked about once until restart; ko still says asked again per program. | (location) => '저장된 MCP 프로그램 승인 내역을 읽을 수 없어 그대로 두었으며, 앱을 다시 시작할 때까지 승인이 저장되지 않습니다. 프로그램마다 다시 확인을 요청합니다. 위치: ${... -> (location: string) => '저장된 MCP 프로그램 승인 내역을 읽을 수 없어 그대로 두었으며, 앱을 다시 시작할 때까지 승인이 저장되지 않습니다. 그때까지 프로그램마다 한 번씩 확인... |
| `alerts.mcpStdioApprovalsUnreadable` | ja | A | New English: each program asked once until restart; current ja says asked again each time. Rewritten to match. | (location) => '保存されたMCPプログラムの承認情報を読み取れなかったため、変更せずそのまま保持されました。アプリを再起動するまで承認は保存されません。プログラムごとに再度確認が行われます。場所：${lo... -> (location: string) =>             '保存されたMCPプログラムの承認情報を読み取れなかったため、変更せずそのまま保持されました。アプリを再起動するまで承認は保存されません。それまでは、... |
| `alerts.mcpStdioApprovalsUnreadable` | cn | A | English changed: each program is now asked about once until restart, not asked again; cn must say so. | (location) => '无法读取已保存的 MCP 程序批准记录，因此未做改动，且在应用重新启动之前不会保存任何批准。每个程序都会再次询问您。位置：${location}' -> (location: string) => '无法读取已保存的 MCP 程序批准记录，因此未做改动，且在应用重新启动之前不会保存任何批准。在此之前，每个程序只会询问一次。位置：${location}' |
| `alerts.mcpStdioApprovalsUnreadable` | zh-Hant | A | English changed: saved approvals are lost, but each program is asked once until restart; current says asked again every time. | (location) => '無法讀取已儲存的 MCP 程式核准記錄，因此未做變動，且在應用程式重新啟動之前不會儲存任何核准。每個程式都會再次詢問您。位置：${location}' -> (location: string) => '無法讀取已儲存的 MCP 程式核准記錄，因此未做變動，且在應用程式重新啟動之前不會儲存任何核准。在此之前，每個程式只會詢問一次。位置：${location}' |
| `alerts.mcpStdioApprovalsUnreadable` | de | A | New English says each program is asked about once until restart; old de 'erneut gefragt' is the loose wording. | (location) => 'Die gespeicherten Freigaben für MCP-Programme konnten nicht gelesen werden. Sie wurden daher u... -> (location: string) => 'Die gespeicherten Freigaben für MCP-Programme konnten nicht gelesen werden. Sie wurden... |
| `alerts.mcpStdioApprovalsUnreadable` | es | A | English now says each program is asked once until restart; locale still says asked again for each program. | (location) => 'No se pudieron leer las aprobaciones guardadas de los programas MCP, así que se dejaron sin mo... -> (location: string) => 'No se pudieron leer las aprobaciones guardadas de los programas MCP, así que se dejaro... |
| `alerts.mcpStdioApprovalsUnreadable` | vi | A | English changed: 'asked again for each program' became 'asked about once until then'; vi must say the same. | (location) => 'Không thể đọc các phê duyệt đã lưu cho chương trình MCP, nên chúng được giữ nguyên và sẽ không... -> (location: string) => 'Không thể đọc các phê duyệt đã lưu cho chương trình MCP, nên chúng được giữ nguyên và ... |
| `alerts.workspaceToolGrantsUnreadable` | ko | K | Faithful to English, keeps in-memory-only and not-saved distinction; interpolation intact. |  |
| `alerts.workspaceToolGrantsUnreadable` | ja | K | Faithful to English, interpolation intact, consistent register. |  |
| `alerts.workspaceToolGrantsUnreadable` | cn | K | Matches English, keeps untouched-file, memory-only and not-saved distinctions; register 您 consistent. |  |
| `alerts.workspaceToolGrantsUnreadable` | zh-Hant | K | Faithful to English; memory-only and not-saved distinction preserved; 「一律允許」 consistent. |  |
| `alerts.workspaceToolGrantsUnreadable` | de | K | Matches English; keeps file-untouched and memory-only distinctions; Sie register. |  |
| `alerts.workspaceToolGrantsUnreadable` | es | K | Matches English, keeps in-memory-only and not-saved consequence and ${location}. |  |
| `alerts.workspaceToolGrantsUnreadable` | vi | K | vi matches English, keeps persistence distinction and interpolation. |  |
| `backupFailedFileDeleted` | ko | K | Matches English, keeps asset branch and deleted outcome with remedy; interpolations exact. |  |
| `backupFailedFileDeleted` | ja | K | Matches English, asset interpolation and branches intact, remedy kept. |  |
| `backupFailedFileDeleted` | cn | K | Matches English, states deleted file and remedy; asset interpolation intact. |  |
| `backupFailedFileDeleted` | zh-Hant | K | Matches English, keeps deleted/incomplete outcome and remedy; 備份/刪除/重新執行 terms consistent. |  |
| `backupFailedFileDeleted` | de | K | Matches English, interpolation intact, deleted outcome stated, Sie imperative. |  |
| `backupFailedFileDeleted` | es | K | Matches English, both branches and ${asset} preserved, remedy kept. |  |
| `backupFailedFileDeleted` | vi | K | Matches English, asset branching intact, consistent sao lưu terms. |  |
| `backupFailedFileKept` | ko | A | New English: app did not delete the file; delete it yourself if it exists. ko still says app could not delete. | (asset) => '${asset === null ? '백업에 실패했습니다.' : '${asset}이(가) 저장되는 동안 변경되었거나 읽을 수 없어 백업이 중단되었습니다.'} 백업 파일이 불완전... -> (asset: string \| null) =>         '${asset === null ? '백업에 실패했습니다.' : '${asset}이(가) 저장되는 동안 변경되었거나 읽을 수 없어 백... |
| `backupFailedFileKept` | ja | A | New English: app did not delete the file; delete it yourself if it exists. Current ja says deletion failed, lacks the conditional. | (asset) => '${asset === null ? 'バックアップに失敗しました。' : '保存中に${asset}が変更されたか、読み取ることができなかったため、バックアップを中止しました。'} バックアッ... -> (asset: string \| null) =>         '${asset === null ? 'バックアップに失敗しました。' : '保存中に${asset}が変更されたか、読み取ることができなかったた... |
| `backupFailedFileKept` | cn | A | English changed: app did not delete the file; delete it yourself if it exists. cn still says the app could not delete it. | (asset) => '${asset === null ? '备份失败。' : '备份已停止，因为 ${asset} 在保存过程中发生了变化或无法读取。'}备份文件不完整，且应用无法将其删除。请勿使用该文件：请自行删... -> (asset: string \| null) =>         '${asset === null ? '备份失败。' : '备份已停止，因为 ${asset} 在保存过程中发生了变化或无法读取。'}备份文件不完... |
| `backupFailedFileKept` | zh-Hant | A | English changed: app did not delete the file, and user deletes it only if it exists; current claims it could not delete. | (asset) => '${asset === null ? '備份失敗。' : '備份已停止，因為 ${asset} 在儲存過程中發生了變更或無法讀取。'}備份檔案不完整，且應用程式無法將其刪除。請勿使用該檔案：請自... -> (asset: string \| null) =>         '${asset === null ? '備份失敗。' : '備份已停止，因為 ${asset} 在儲存過程中發生了變更或無法讀取。'}備份檔案不完... |
| `backupFailedFileKept` | de | A | New English: app did not delete the file, and delete it only if it exists; old de says 'could not delete'. | (asset) => '${asset === null ? 'Das Backup ist fehlgeschlagen.' : 'Das Backup wurde abgebrochen, weil sich ${... -> (asset: string \| null) =>         '${asset === null ? 'Das Backup ist fehlgeschlagen.' : 'Das Backup wurde a... |
| `backupFailedFileKept` | es | A | New English: app did not delete the file, and user deletes it only if it exists. | (asset) => '${asset === null ? 'La copia de seguridad falló.' : 'La copia de seguridad se detuvo porque ${ass... -> (asset: string \| null) =>         '${asset === null ? 'La copia de seguridad falló.' : 'La copia de segurida... |
| `backupFailedFileKept` | vi | A | English changed: app 'did not delete' (not 'could not') and 'delete yourself if it exists'; current vi states the old certainty. | (asset) => '${asset === null ? 'Sao lưu không thành công.' : 'Quá trình sao lưu đã dừng vì ${asset} đã thay đ... -> (asset: string \| null) =>         '${asset === null ? 'Sao lưu không thành công.' : 'Quá trình sao lưu đã dừ... |
| `backupLoadRefusedLine` | ko | A | New English says 'The file was not loaded'; ko still says 'another backup'. | 다른 백업을 불러오지 않았습니다: 다른 작업이 아직 실행 중입니다. -> 파일을 불러오지 않았습니다: 다른 작업이 아직 실행 중입니다. |
| `backupLoadRefusedLine` | ja | A | New English says 'The file was not loaded'; current ja says another backup. | 別のバックアップは読み込まれませんでした：他の処理がまだ実行中です。 -> ファイルは読み込まれませんでした：他の処理がまだ実行中です。 |
| `backupLoadRefusedLine` | cn | A | English changed from 'Another backup' to 'The file'; any opened or dropped file can be refused. | 未读取另一个备份：仍有其他操作正在运行。 -> 未读取该文件：仍有其他操作正在运行。 |
| `backupLoadRefusedLine` | zh-Hant | A | English changed to 'The file was not loaded'; current says another backup. | 未載入另一個備份：仍有其他作業正在執行。 -> 未載入此檔案：仍有其他作業正在執行。 |
| `backupLoadRefusedLine` | de | A | New English says 'The file was not loaded'; de still says another backup. | Ein anderes Backup wurde nicht geladen: Es läuft noch andere Arbeit. -> Die Datei wurde nicht geladen: Es läuft noch andere Arbeit. |
| `backupLoadRefusedLine` | es | A | New English says 'The file was not loaded'; locale says 'otro respaldo'. | No se cargó otro respaldo: todavía hay otro trabajo en ejecución. -> No se cargó el archivo: todavía hay otro trabajo en ejecución. |
| `backupLoadRefusedLine` | vi | A | English changed from 'Another backup' to 'The file'; vi must match the new English. | Một bản sao lưu khác chưa được tải: vẫn còn tác vụ khác đang chạy. -> Tệp chưa được tải: vẫn còn tác vụ khác đang chạy. |
| `backupRestoreFailed` | ko | A | New English is 'Restore failed.'; ko omits the object and asks a guessed-cause question. Matches ko restore term 복원. | 실패했습니다. 파일이 손상되었나요? -> 복원하지 못했습니다. |
| `backupRestoreFailed` | ja | A | New English drops the corruption guess; current ja still names a possible corrupted file. | 復元に失敗しました。ファイルが破損している可能性があります。 -> 復元に失敗しました。 |
| `backupRestoreFailed` | cn | A | English is now 'Restore failed.'; cn omits the object ('失败。') and still guesses corruption as a question. | 失败。文件是否已损坏？ -> 恢复失败。 |
| `backupRestoreFailed` | zh-Hant | A | English changed to 'Restore failed.'; current lacks the object and asks a guessed cause as a question. | 失敗。檔案是否已損毀？ -> 還原失敗。 |
| `backupRestoreFailed` | de | A | New English is 'Restore failed.'; de lacks the object and drops the cause question. | Fehlgeschlagen. Ist die Datei beschädigt? -> Wiederherstellung fehlgeschlagen. |
| `backupRestoreFailed` | es | A | New English is just 'Restore failed.'; the hedged corruption cause must go. | No se pudo restaurar. Es posible que el archivo esté dañado. -> No se pudo restaurar. |
| `backupRestoreFailed` | vi | A | English now 'Restore failed.' with no guessed cause; current vi lacks the object and asks a question. Uses vi 'khôi phục'. | Thất bại. Tệp có bị hỏng không? -> Khôi phục không thành công. |
| `backupTaskFailed` | ko | K | Matches English headline; natural and consistent with adjacent backup strings. |  |
| `backupTaskFailed` | ja | K | Matches English headline, concise and consistent. |  |
| `backupTaskFailed` | cn | K | Matches English headline; short and effective. |  |
| `backupTaskFailed` | zh-Hant | K | Short card headline, matches English and 備份/儲存 terminology. |  |
| `backupTaskFailed` | de | K | Matches English headline; fits card. |  |
| `backupTaskFailed` | es | K | Matches English and 'respaldo' term used by neighbouring headline strings; short headline is effective. |  |
| `backupTaskFailed` | vi | K | Short headline matches English; consistent with sao lưu terms. |  |
| `blockedRealmCreators` | ko | K | Short title matching English; established term for blocked creators. |  |
| `blockedRealmCreators` | ja | K | Accurate modal title; terms match locale. |  |
| `blockedRealmCreators` | cn | K | Matches English title; established terms. |  |
| `blockedRealmCreators` | zh-Hant | K | Modal title matches English; 已封鎖 consistent usage. |  |
| `blockedRealmCreators` | de | K | Accurate title; 'Ersteller' consistent term. |  |
| `blockedRealmCreators` | es | K | Accurate modal title, matches English, brand name preserved. |  |
| `blockedRealmCreators` | vi | K | Modal title matches English; term and register effective. |  |
| `bootstrap.reportErrorQuestion` | ko | A | Keep maintainer's first two lines (already say copy info in next popup); third line must drop the 'no other info' claim per new English. | 다음 팝업 창에서 오류 정보를 복사한 후 개발자에게 보고하시겠습니까? 같은 오류가 다시 발생하는 것을 막는 것에 큰 도움이 됩니다. (오류가 난 모듈 정보만 포함되며 다른 정보는 포함되지 않습니다) -> 다음 팝업 창에서 오류 정보를 복사한 후 개발자에게 보고하시겠습니까? 같은 오류가 다시 발생하는 것을 막는 것에 큰 도움이 됩니다. (오류가 난 모듈 정보만 포함됩니다) |
| `bootstrap.reportErrorQuestion` | ja | A | New English offers diagnostic info to copy, nothing sent, no personal-data claim; current ja says report and claims no personal data. | このエラーを開発者に報告しますか？ 報告することで同様のエラーの再発防止に役立ちます。 （破損したモジュール情報のみが含まれ、個人データは含まれません） -> 開発者に報告するための診断情報を表示してコピーしますか？ 報告することで同様のエラーの再発防止に役立ちます。 （破損したモジュール情報のみが含まれます） |
| `bootstrap.reportErrorQuestion` | cn | A | English changed: asks to show diagnostic information to copy and report, nothing is sent; 'no personal data' claim removed. | 是否要将此错误报告给开发者？ 这有助于防止同样的错误再次发生。 （仅包含损坏的模块信息，不含个人数据） -> 是否显示诊断信息，以便复制并报告给开发者？ 这有助于防止同样的错误再次发生。 （仅包含损坏的模块信息） |
| `bootstrap.reportErrorQuestion` | zh-Hant | A | English changed: asks to show diagnostic info to copy, nothing is sent, no 'no personal data' claim. | 要將此錯誤回報給開發者嗎？ 這有助於避免相同錯誤再次發生。 （只包含已損毀模組的資訊，不包含個人資料） -> 要顯示診斷資訊，以便複製並回報給開發者嗎？ 這有助於避免相同錯誤再次發生。 （只包含已損毀模組的資訊） |
| `bootstrap.reportErrorQuestion` | de | A | New English asks to show diagnostic info to copy and report; drops 'no personal data'. Sie register kept. | Möchten Sie diesen Fehler an den Entwickler melden? Dies hilft, das erneute Auftreten desselben Fehlers zu ve... -> Möchten Sie Diagnoseinformationen anzeigen, um sie zu kopieren und dem Entwickler zu melden? Dies hilft, das ... |
| `bootstrap.reportErrorQuestion` | es | A | New English asks to show diagnostic information to copy and report; drops 'no personal data'. | ¿Quieres reportar este error al desarrollador? Esto ayuda a evitar que el mismo error vuelva a ocurrir. (Solo... -> ¿Quieres mostrar la información de diagnóstico para copiarla y reportarla al desarrollador? Esto ayuda a evit... |
| `bootstrap.reportErrorQuestion` | vi | A | English changed to showing diagnostics to copy, no personal-data claim. Adopted verifier's form: sibling resetLorebookQuestion confirm uses... | Bạn có muốn báo cáo lỗi này cho nhà phát triển không? Điều này giúp ngăn lỗi tương tự xảy ra lần nữa. (Chỉ ba... -> Bạn có muốn hiển thị thông tin chẩn đoán để sao chép và báo cáo cho nhà phát triển không? Điều này giúp ngăn ... |
| `cardUpdate.readFailed` | ko | K | Matches English, interpolation intact, natural. |  |
| `cardUpdate.readFailed` | ja | K | Matches English; interpolation intact. |  |
| `cardUpdate.readFailed` | cn | K | Matches English, interpolation intact. |  |
| `cardUpdate.readFailed` | zh-Hant | K | Matches English, interpolation intact, concise failure headline. |  |
| `cardUpdate.readFailed` | de | K | Matches English; interpolation intact. |  |
| `cardUpdate.readFailed` | es | K | Matches English, ${name} intact, concise headline. |  |
| `cardUpdate.readFailed` | vi | K | Matches English with name interpolation intact. |  |
| `cardUpdate.undoFailed` | ko | K | Matches English; undo outcome uncertainty is an English-side matter. |  |
| `cardUpdate.undoFailed` | ja | K | Matches English; outcome uncertainty is an en matter and ja is no stronger than English. |  |
| `cardUpdate.undoFailed` | cn | K | Matches English; plain failure statement is effective as fallback. |  |
| `cardUpdate.undoFailed` | zh-Hant | K | Matches English; 復原 and 無法 consistent with sibling refusal texts. |  |
| `cardUpdate.undoFailed` | de | K | Matches English; consistent with restored sibling. |  |
| `cardUpdate.undoFailed` | es | K | Matches English; es 'No se pudo deshacer' is standard and adds no claim. |  |
| `cardUpdate.undoFailed` | vi | K | Matches English, no unguaranteed claim. |  |
| `cardUpdate.undoRefusal.editedSince` | ko | K | Matches English, keeps Trash remedy info. |  |
| `cardUpdate.undoRefusal.editedSince` | ja | K | Matches English, keeps Trash consequence; ゴミ箱 consistent with locale. |  |
| `cardUpdate.undoRefusal.editedSince` | cn | A | Full-width colon, as the other undoRefusal strings of this block. 回收站 stays: the rest of the flow (refusal.trashed, updated, restored, shee... | 无法撤销:更新后卡片已被修改。旧版本在回收站中。 -> 无法撤销：更新后卡片已被修改。旧版本在回收站中。 |
| `cardUpdate.undoRefusal.editedSince` | zh-Hant | A | Inconsistent punctuation: ASCII colon where the file uses full-width ：; same fix as accepted cn edits. | 無法復原:更新後卡片已被修改。舊版本在垃圾桶中。 -> 無法復原：更新後卡片已被修改。舊版本在垃圾桶中。 |
| `cardUpdate.undoRefusal.editedSince` | de | K | Matches English, keeps Trash remedy. |  |
| `cardUpdate.undoRefusal.editedSince` | es | K | Matches English, keeps Trash consequence; terminology 'papelera' consistent. |  |
| `cardUpdate.undoRefusal.editedSince` | vi | K | Matches English, keeps Trash remedy. |  |
| `cardUpdate.undoRefusal.gone` | ko | K | Matches English; accurate for the call site. |  |
| `cardUpdate.undoRefusal.gone` | ja | K | Matches English meaning and register. |  |
| `cardUpdate.undoRefusal.gone` | cn | A | Full-width colon, as the other undoRefusal strings of this block. The 你 to 您 change was dropped: no other string of this flow fixes a regis... | 无法撤销:此角色已不在你的资料库中。 -> 无法撤销：此角色已不在你的资料库中。 |
| `cardUpdate.undoRefusal.gone` | zh-Hant | A | ASCII colon vs file's full-width pattern. Pronoun 你 left: the file mixes 你 and 您 in clusters, so not clearly wrong. | 無法復原:此角色已不在你的資料庫中。 -> 無法復原：此角色已不在你的資料庫中。 |
| `cardUpdate.undoRefusal.gone` | de | K | Matches English; du register matches the surrounding cardUpdate block (Stelle, Versuche, Wähle). |  |
| `cardUpdate.undoRefusal.gone` | es | K | Matches English and the call condition. |  |
| `cardUpdate.undoRefusal.gone` | vi | K | Matches English; library term consistent. |  |
| `cardUpdate.undoRefusal.group` | ko | K | Matches English; 슬롯 mirrors 'slot'. |  |
| `cardUpdate.undoRefusal.group` | ja | K | Matches English meaning. |  |
| `cardUpdate.undoRefusal.group` | cn | A | ASCII colon inconsistent with the file's full-width colon in the same pattern. | 无法撤销:此位置现在是一个群组。 -> 无法撤销：此位置现在是一个群组。 |
| `cardUpdate.undoRefusal.group` | zh-Hant | A | Inconsistent punctuation: ASCII colon vs the file's full-width ：. | 無法復原:此位置現在是一個群組。 -> 無法復原：此位置現在是一個群組。 |
| `cardUpdate.undoRefusal.group` | de | K | Matches English. |  |
| `cardUpdate.undoRefusal.group` | es | K | Matches English; 'posición' is an acceptable rendering of slot. |  |
| `cardUpdate.undoRefusal.group` | vi | K | Matches English. |  |
| `cardUpdate.undoRefusal.groupWork` | ko | A | New English says group is 'busy', not replying; ko says responding. Use 작업 진행 중, as sibling update refusal does. | 되돌릴 수 없습니다. 이 캐릭터가 포함된 그룹이 응답하는 중입니다. -> 되돌릴 수 없습니다. 이 캐릭터가 포함된 그룹에서 작업이 진행 중입니다. |
| `cardUpdate.undoRefusal.groupWork` | ja | A | New English says the group is busy, not replying; current ja says replying. | 元に戻せません: このキャラクターを含むグループが返信中です。 -> 元に戻せません: このキャラクターを含むグループが処理中です。 |
| `cardUpdate.undoRefusal.groupWork` | cn | A | English changed to 'busy' (any registered work); cn says replying. Full-width colon, as the other eight undoRefusal strings of this block. | 无法撤销:包含此角色的群组正在回复。 -> 无法撤销：包含此角色的群组正忙。 |
| `cardUpdate.undoRefusal.groupWork` | zh-Hant | A | English changed to 'busy' (any registered work), not replying; matches 更新 sibling wording 正在執行工作. Full-width colon, as the other undoRefusa... | 無法復原:包含此角色的群組正在回覆。 -> 無法復原：包含此角色的群組正在執行工作。 |
| `cardUpdate.undoRefusal.groupWork` | de | A | New English says the group is busy, not replying; any registered work blocks. | Rückgängig nicht möglich: Eine Gruppe, in der dieser Charakter aufgeführt ist, antwortet gerade. -> Rückgängig nicht möglich: In einer Gruppe, in der dieser Charakter aufgeführt ist, läuft gerade ein Vorgang. |
| `cardUpdate.undoRefusal.groupWork` | es | A | New English says the group is busy, not replying. | No se puede deshacer: un grupo que incluye a este personaje está respondiendo. -> No se puede deshacer: un grupo que incluye a este personaje está ocupado. |
| `cardUpdate.undoRefusal.groupWork` | vi | A | English changed from 'busy replying' to 'busy'; vi 'đang trả lời' is now narrower than the source. | Không thể hoàn tác: một nhóm có nhân vật này đang trả lời. -> Không thể hoàn tác: một nhóm có nhân vật này đang bận. |
| `cardUpdate.undoRefusal.restore` | ko | K | Matches English; 백업 복원 term is consistent. |  |
| `cardUpdate.undoRefusal.restore` | ja | K | Matches English; 復元 consistent with restore terms. |  |
| `cardUpdate.undoRefusal.restore` | cn | A | ASCII colon inconsistent with the file's full-width colon in the same pattern. | 无法撤销:正在进行备份恢复。 -> 无法撤销：正在进行备份恢复。 |
| `cardUpdate.undoRefusal.restore` | zh-Hant | A | Inconsistent punctuation: ASCII colon vs the file's full-width ：. | 無法復原:正在進行備份還原。 -> 無法復原：正在進行備份還原。 |
| `cardUpdate.undoRefusal.restore` | de | K | Matches English; 'Backup-Wiederherstellung' consistent with refusal.restore. |  |
| `cardUpdate.undoRefusal.restore` | es | K | Matches English and the restoreInProgress condition. |  |
| `cardUpdate.undoRefusal.restore` | vi | K | Matches English; restore term consistent. |  |
| `cardUpdate.undoRefusal.snapshotGone` | ko | K | Matches English; accurate for the call site. |  |
| `cardUpdate.undoRefusal.snapshotGone` | ja | K | Matches English meaning. |  |
| `cardUpdate.undoRefusal.snapshotGone` | cn | A | Full-width colon, as the other undoRefusal strings of this block. 回收站 stays, see editedSince (Gate 2). | 无法撤销:旧版本已不在回收站中。 -> 无法撤销：旧版本已不在回收站中。 |
| `cardUpdate.undoRefusal.snapshotGone` | zh-Hant | A | Inconsistent punctuation: ASCII colon vs the file's full-width ：. | 無法復原:舊版本已不在垃圾桶中。 -> 無法復原：舊版本已不在垃圾桶中。 |
| `cardUpdate.undoRefusal.snapshotGone` | de | K | Matches English. |  |
| `cardUpdate.undoRefusal.snapshotGone` | es | K | Matches English; asserts only absence from Trash, which the code checks. |  |
| `cardUpdate.undoRefusal.snapshotGone` | vi | K | Matches English. |  |
| `cardUpdate.undoRefusal.stub` | ko | K | Matches English; 보관 처리 conveys archived. |  |
| `cardUpdate.undoRefusal.stub` | ja | K | Matches English; アーカイブ is established. |  |
| `cardUpdate.undoRefusal.stub` | cn | A | ASCII colon inconsistent with the file's full-width colon in the same pattern. | 无法撤销:此角色已归档。 -> 无法撤销：此角色已归档。 |
| `cardUpdate.undoRefusal.stub` | zh-Hant | A | Inconsistent punctuation: ASCII colon vs the file's full-width ：. | 無法復原:此角色已封存。 -> 無法復原：此角色已封存。 |
| `cardUpdate.undoRefusal.stub` | de | K | Matches English. |  |
| `cardUpdate.undoRefusal.stub` | es | K | Matches English; 'archivado' consistent with archive term. |  |
| `cardUpdate.undoRefusal.stub` | vi | K | Matches English; archived term fits. |  |
| `cardUpdate.undoRefusal.trashed` | ko | K | Matches English; 휴지통 consistent with sibling keys. |  |
| `cardUpdate.undoRefusal.trashed` | ja | K | Matches English; ゴミ箱 matches locale term. |  |
| `cardUpdate.undoRefusal.trashed` | cn | A | Full-width colon, as the other undoRefusal strings of this block. 回收站 stays, see editedSince (Gate 2). | 无法撤销:此角色在回收站中。 -> 无法撤销：此角色在回收站中。 |
| `cardUpdate.undoRefusal.trashed` | zh-Hant | A | Inconsistent punctuation: ASCII colon vs the file's full-width ：. | 無法復原:此角色在垃圾桶中。 -> 無法復原：此角色在垃圾桶中。 |
| `cardUpdate.undoRefusal.trashed` | de | K | Matches English; Papierkorb consistent. |  |
| `cardUpdate.undoRefusal.trashed` | es | K | Matches English and the trashTime condition. |  |
| `cardUpdate.undoRefusal.trashed` | vi | K | Matches English. |  |
| `cardUpdate.undoRefusal.unreadable` | ko | K | Matches English; accurate for the caught read failure. |  |
| `cardUpdate.undoRefusal.unreadable` | ja | K | Matches English meaning. |  |
| `cardUpdate.undoRefusal.unreadable` | cn | A | ASCII colon inconsistent with the file's full-width colon in the same pattern. | 无法撤销:无法读取此角色。 -> 无法撤销：无法读取此角色。 |
| `cardUpdate.undoRefusal.unreadable` | zh-Hant | A | Inconsistent punctuation: ASCII colon vs the file's full-width ：. | 無法復原:無法讀取此角色。 -> 無法復原：無法讀取此角色。 |
| `cardUpdate.undoRefusal.unreadable` | de | K | Matches English. |  |
| `cardUpdate.undoRefusal.unreadable` | es | K | Matches English; states only that the card cannot be read, which is known. |  |
| `cardUpdate.undoRefusal.unreadable` | vi | K | Matches English. |  |
| `cardUpdate.undoRefusal.work` | ko | A | New English says character is 'busy', not replying; ko says responding. Align with sibling update refusal wording. | 되돌릴 수 없습니다. 이 캐릭터가 응답하는 중입니다. -> 되돌릴 수 없습니다. 이 캐릭터에서 작업이 진행 중입니다. |
| `cardUpdate.undoRefusal.work` | ja | A | New English says the character is busy, not replying; current ja says replying. | 元に戻せません: このキャラクターは返信中です。 -> 元に戻せません: このキャラクターは処理中です。 |
| `cardUpdate.undoRefusal.work` | cn | A | English changed to 'busy' (any registered work); cn says replying. Full-width colon, as the other eight undoRefusal strings of this block. | 无法撤销:此角色正在回复。 -> 无法撤销：此角色正忙。 |
| `cardUpdate.undoRefusal.work` | zh-Hant | A | English changed to 'busy' (any registered work), not replying. Full-width colon, as the other undoRefusal strings of this block. | 無法復原:此角色正在回覆。 -> 無法復原：此角色正在執行工作。 |
| `cardUpdate.undoRefusal.work` | de | A | New English says the character is busy, not replying; any registered work blocks. | Rückgängig nicht möglich: Dieser Charakter antwortet gerade. -> Rückgängig nicht möglich: Für diesen Charakter läuft gerade ein Vorgang. |
| `cardUpdate.undoRefusal.work` | es | A | New English says the character is busy, not replying. | No se puede deshacer: este personaje está respondiendo. -> No se puede deshacer: este personaje está ocupado. |
| `cardUpdate.undoRefusal.work` | vi | A | English changed from 'busy replying' to 'busy'; vi 'đang trả lời' overclaims against the new source. | Không thể hoàn tác: nhân vật này đang trả lời. -> Không thể hoàn tác: nhân vật này đang bận. |
| `charBulkSkipFailed` | ko | K | Short reason fragment matching English, with detail interpolation preserved. |  |
| `charBulkSkipFailed` | ja | K | Matches English both branches; interpolation intact. |  |
| `charBulkSkipFailed` | cn | K | Matches English; fragment after name, detail interpolation intact. |  |
| `charBulkSkipFailed` | zh-Hant | K | Short reason fragment matches English, interpolation and structure intact; fullwidth colon fits locale. |  |
| `charBulkSkipFailed` | de | K | Matches English; lowercase fragment after 'name: ', interpolation intact. |  |
| `charBulkSkipFailed` | es | K | Fragment after 'name: ' reads fine as 'error: detail'; matches English structure and interpolation. |  |
| `charBulkSkipFailed` | vi | K | Short reason fragment matches English; detail interpolation intact. |  |
| `chatReplyErrorDot` | ko | K | Matches English label; 답변 matches sibling chatNewReplyDot. |  |
| `chatReplyErrorDot` | ja | K | Accurate short aria label matching English. |  |
| `chatReplyErrorDot` | cn | K | Matches English aria label; makes no cause claim. |  |
| `chatReplyErrorDot` | zh-Hant | K | Accessible name matches English; 回覆 consistent. |  |
| `chatReplyErrorDot` | de | K | Matches English; concise aria label. |  |
| `chatReplyErrorDot` | es | K | Matches English, short accessible name, no unguaranteed cause. |  |
| `chatReplyErrorDot` | vi | K | Accessible label matches English, no unguaranteed claim. |  |
| `chatShellAttachReasonFailed` | ko | K | Short fragment fits the comma-list reason slot after a file name. |  |
| `chatShellAttachReasonFailed` | ja | K | Works as a fragment after the file name in the list; matches English. |  |
| `chatShellAttachReasonFailed` | cn | K | Short fragment matching English; 附加 consistent with sibling attachment strings. |  |
| `chatShellAttachReasonFailed` | zh-Hant | K | Lowercase-style fragment after file name, matches English. |  |
| `chatShellAttachReasonFailed` | de | K | Lowercase fragment fits the comma-list composition; matches English. |  |
| `chatShellAttachReasonFailed` | es | K | Lowercase fragment in a comma list, matches English. |  |
| `chatShellAttachReasonFailed` | vi | K | Lowercase fragment fits the comma list after file name; matches English. |  |
| `chatShellFailDetail` | ko | K | Matches English; interpolation intact. |  |
| `chatShellFailDetail` | ja | K | Matches English and interpolation; provider name shown after label. |  |
| `chatShellFailDetail` | cn | K | Matches English; interpolation intact. |  |
| `chatShellFailDetail` | zh-Hant | K | Matches English, interpolation intact; 詳細資料 is standard. |  |
| `chatShellFailDetail` | de | K | Matches English; interpolation intact. |  |
| `chatShellFailDetail` | es | K | Matches English, ${detail} intact; es 'Detalles:' acceptable. |  |
| `chatShellFailDetail` | vi | K | Matches English with detail interpolation intact. |  |
| `chatShellFailFix` | ko | K | Short button label matching English. |  |
| `chatShellFailFix` | ja | K | Short button label matching English; navigates to settings. |  |
| `chatShellFailFix` | cn | K | Short button label matching English. |  |
| `chatShellFailFix` | zh-Hant | K | Short button label matching English; opens settings to fix. |  |
| `chatShellFailFix` | de | K | Short button label matching English. |  |
| `chatShellFailFix` | es | K | Short button label, matches English; 'Corregir' is conventional. |  |
| `chatShellFailFix` | vi | K | Short button label, effective. |  |
| `chatShellFailReasonKey` | ko | A | New English drops 'or was rejected' (pre-send check never contacts provider); ko still claims rejection. | API 키가 없거나 거부되었습니다 -> API 키가 없습니다 |
| `chatShellFailReasonKey` | ja | A | New English says only the key is missing; current ja adds rejection. | APIキーがないか、拒否されました -> APIキーがありません |
| `chatShellFailReasonKey` | cn | A | English changed to 'The API key is missing'; the pre-send check never tests rejection, so drop '或被拒绝'. | API 密钥缺失或被拒绝 -> API 密钥缺失 |
| `chatShellFailReasonKey` | zh-Hant | A | English changed to 'The API key is missing'; drop the unverified 'rejected' claim. | API 金鑰缺失或被拒絕 -> API 金鑰缺失 |
| `chatShellFailReasonKey` | de | A | New English is 'The API key is missing'; drop the rejected claim. | Der API-Schlüssel fehlt oder wurde abgelehnt -> Der API-Schlüssel fehlt |
| `chatShellFailReasonKey` | es | A | New English only says the API key is missing; rejection claim removed. | Falta la clave de API o fue rechazada -> Falta la clave de API |
| `chatShellFailReasonKey` | vi | A | English changed to 'The API key is missing'; vi must drop the unguaranteed 'rejected' claim. | Khóa API bị thiếu hoặc bị từ chối -> Khóa API bị thiếu |
| `chatShellFailReasonModel` | ko | K | Matches English and the known cause (blank or removed model). |  |
| `chatShellFailReasonModel` | ja | K | Matches English; モデル is the right object. |  |
| `chatShellFailReasonModel` | cn | K | Matches English; 模型 is the correct term for an AI model. |  |
| `chatShellFailReasonModel` | zh-Hant | K | Matches English; 模型 is the locale's term. |  |
| `chatShellFailReasonModel` | de | K | Matches English; cause known. |  |
| `chatShellFailReasonModel` | es | K | Matches English and the known cause (no or removed model). |  |
| `chatShellFailReasonModel` | vi | K | Uses 'mô hình' correctly; matches English. |  |
| `chatShellFailRetry` | ko | K | Standard button label matching English. |  |
| `chatShellFailRetry` | ja | A | Inconsistent term: same English 'Try again' is 再試行 in chatShellRetry; align button wording. | もう一度試す -> 再試行 |
| `chatShellFailRetry` | cn | K | Standard short button label. |  |
| `chatShellFailRetry` | zh-Hant | K | Button matches English and shared 重試 term. |  |
| `chatShellFailRetry` | de | K | Standard button label matching English. |  |
| `chatShellFailRetry` | es | K | Matches chatShellRetry 'Reintentar'; consistent button label. |  |
| `chatShellFailRetry` | vi | K | Standard button label. |  |
| `chatShellFailedReply` | ko | K | Matches English; works as screen-reader prefix before the reason. |  |
| `chatShellFailedReply` | ja | K | Matches English; sr-only prefix followed by reason. |  |
| `chatShellFailedReply` | cn | K | Matches English screen-reader prefix. |  |
| `chatShellFailedReply` | zh-Hant | K | Screen-reader prefix matches English; works before colon and reason. |  |
| `chatShellFailedReply` | de | K | Matches English; screen-reader prefix before colon. |  |
| `chatShellFailedReply` | es | K | Screen-reader prefix matching English; component adds the colon. |  |
| `chatShellFailedReply` | vi | K | Screen-reader prefix matches English and reads correctly before the reason. |  |
| `chatShellFavouritesUnreadable` | ko | K | True while the note shows; bytes are set aside only after a star change, which clears the note. Hedge on new stars kept. |  |
| `chatShellFavouritesUnreadable` | ja | K | Faithful to English; true while the note is shown, and the new-stars hedge is preserved. |  |
| `chatShellFavouritesUnreadable` | cn | K | Matches English as it stands, interpolation-free and faithful; 'left as they are' looseness is an English source issue (set aside after fir... |  |
| `chatShellFavouritesUnreadable` | zh-Hant | K | Matches English incl. hedge on new stars; true while the note shows. |  |
| `chatShellFavouritesUnreadable` | de | K | Note shows only while stored bytes are unread; first star change sets them aside and clears it, so 'unverändert' is true. Matches English, ... |  |
| `chatShellFavouritesUnreadable` | es | K | Matches English as it stands; 'left as they are' looseness is an English source issue, flagged, not a translation defect. |  |
| `chatShellFavouritesUnreadable` | vi | K | English unchanged; vi matches it faithfully. English 'left as they are' holds only until the first star change; flag to integrator. |  |
| `chatShellFlipRefusedAttachment` | ko | K | Matches English, gives remedy, register consistent with sibling refusals. |  |
| `chatShellFlipRefusedAttachment` | ja | K | Matches English with remedy; polite register consistent. |  |
| `chatShellFlipRefusedAttachment` | cn | K | Matches English; 请 imperative standard; terms consistent. |  |
| `chatShellFlipRefusedAttachment` | zh-Hant | K | Matches English with request remedy; 請 is standard register. |  |
| `chatShellFlipRefusedAttachment` | de | K | Matches English; Sie consistent. |  |
| `chatShellFlipRefusedAttachment` | es | K | Matches English; tú register consistent with es file. |  |
| `chatShellFlipRefusedAttachment` | vi | K | Matches English with remedy; register consistent. |  |
| `chatShellFlipRefusedDraft` | ko | K | Matches English with remedy. |  |
| `chatShellFlipRefusedDraft` | ja | K | Matches English with remedy. |  |
| `chatShellFlipRefusedDraft` | cn | K | Matches English remedy. |  |
| `chatShellFlipRefusedDraft` | zh-Hant | K | Matches English and remedy. |  |
| `chatShellFlipRefusedDraft` | de | A | Register: du in a Sie flow; sibling FlipRefused strings use Sie. | Sende oder lösche die Nachricht, die du gerade schreibst, bevor du die Chatansicht wechselst. -> Senden oder löschen Sie die Nachricht, die Sie gerade schreiben, bevor Sie die Chatansicht wechseln. |
| `chatShellFlipRefusedDraft` | es | K | Matches English and condition. |  |
| `chatShellFlipRefusedDraft` | vi | K | Matches English with remedy. |  |
| `chatShellFlipRefusedEditing` | ko | K | Matches English with remedy; 취소 is acceptable for discard. |  |
| `chatShellFlipRefusedEditing` | ja | K | Matches English; minor en looseness for translation-edit case. |  |
| `chatShellFlipRefusedEditing` | cn | K | Matches English remedy. |  |
| `chatShellFlipRefusedEditing` | zh-Hant | K | Matches English; 捨棄 fits discard. |  |
| `chatShellFlipRefusedEditing` | de | K | Matches English; Sie consistent. |  |
| `chatShellFlipRefusedEditing` | es | K | Matches English; minor English gap for translation-edit loading is not worth a change. |  |
| `chatShellFlipRefusedEditing` | vi | K | Matches English; save/discard remedy kept. |  |
| `chatShellFlipRefusedGenerating` | ko | K | Matches English with remedy; 답변 consistent with the chat strings. |  |
| `chatShellFlipRefusedGenerating` | ja | K | Matches English with remedy. |  |
| `chatShellFlipRefusedGenerating` | cn | K | Matches English; 'reply' approximate in source but acceptable. |  |
| `chatShellFlipRefusedGenerating` | zh-Hant | K | Matches English; wait-or-stop remedy preserved. |  |
| `chatShellFlipRefusedGenerating` | de | K | Matches English; Sie consistent. |  |
| `chatShellFlipRefusedGenerating` | es | K | Matches English and remedy (wait or stop). |  |
| `chatShellFlipRefusedGenerating` | vi | K | Matches English with both remedies. |  |
| `chatShellFlipRefusedUploading` | ko | K | Matches English meaning and remedy. |  |
| `chatShellFlipRefusedUploading` | ja | K | Matches English with remedy. |  |
| `chatShellFlipRefusedUploading` | cn | K | Matches English. |  |
| `chatShellFlipRefusedUploading` | zh-Hant | K | Matches English with retry remedy. |  |
| `chatShellFlipRefusedUploading` | de | K | Matches English; Sie consistent. |  |
| `chatShellFlipRefusedUploading` | es | K | Matches English, keeps remedy. |  |
| `chatShellFlipRefusedUploading` | vi | K | Matches English. |  |
| `chatShellFlipRefusedWorking` | ko | A | New English says generic 'Work is still running'; ko still names only trigger or button action. | 이 채팅에서 트리거 또는 버튼 동작이 아직 실행 중입니다. 끝난 후 다시 시도하세요. -> 이 채팅에서 작업이 아직 실행 중입니다. 끝난 후 다시 시도하세요. |
| `chatShellFlipRefusedWorking` | ja | A | New English says generic work is running; current ja names only triggers or button actions. | このチャットでトリガーまたはボタンの動作がまだ実行中です。終了してからもう一度お試しください。 -> このチャットでは処理がまだ実行中です。終了してからもう一度お試しください。 |
| `chatShellFlipRefusedWorking` | cn | A | English changed to generic 'Work is still running'; cn still names only triggers and button actions. | 此聊天中仍有触发器或按钮操作正在运行。请在其完成后重试。 -> 此聊天中仍有任务正在运行。请在任务完成后重试。 |
| `chatShellFlipRefusedWorking` | zh-Hant | A | English changed to generic 'Work is still running'; current names only trigger or button action. | 此聊天中仍有觸發器或按鈕動作正在執行。請在其完成後再試一次。 -> 此聊天中仍有工作正在執行。請在其完成後再試一次。 |
| `chatShellFlipRefusedWorking` | de | A | New English says generic 'Work is still running'; de names only trigger or button action. | In diesem Chat läuft noch ein Trigger oder eine Schaltflächenaktion. Versuchen Sie es erneut, wenn sie beende... -> In diesem Chat läuft noch ein Vorgang. Versuchen Sie es erneut, wenn er beendet ist. |
| `chatShellFlipRefusedWorking` | es | A | New English says work is still running; locale names only trigger or button action. | Todavía se está ejecutando un disparador o una acción de botón en este chat. Inténtalo de nuevo cuando termin... -> Todavía hay trabajo en ejecución en este chat. Inténtalo de nuevo cuando termine. |
| `chatShellFlipRefusedWorking` | vi | A | English changed from 'trigger or button action' to generic 'Work is still running'; vi named only those two kinds. | Một trigger hoặc thao tác nút vẫn đang chạy trong cuộc trò chuyện này. Hãy thử lại khi nó hoàn tất. -> Vẫn còn tác vụ đang chạy trong cuộc trò chuyện này. Hãy thử lại khi hoàn tất. |
| `chatShellLoadFailed` | ko | R | Pair matches English, but shared key is wrong in the renderer-chunk confirm (SwitchFrame is correct); English or caller needs a separate ke... |  |
| `chatShellLoadFailed` | ja | R | ja matches English, but shared key is wrong in the renderer-chunk confirm, where the chat is fine; English needs a split key. |  |
| `chatShellLoadFailed` | cn | K | Faithful to unchanged English and correct for the chat switch failure; renderer-chunk confirm (rendererChunk.svelte.ts:89) misstates the ca... |  |
| `chatShellLoadFailed` | zh-Hant | R | No English change; shared key is wrong in renderer-chunk confirm where chat is fine. Locale matches English; fix needs English split first. |  |
| `chatShellLoadFailed` | de | R | English unchanged, but shared key is wrong in the renderer-chunk confirm, where the chat is fine; English needs split or neutral wording. |  |
| `chatShellLoadFailed` | es | R | Shared key: wrong in the renderer-chunk confirm (SwitchFrame vs rendererChunk) where the chat is fine; English needs a split key. |  |
| `chatShellLoadFailed` | vi | R | vi matches English, but the shared key is wrong in the renderer-chunk confirm (rendererChunk.svelte.ts:89), where the chat is fine. English... |  |
| `chatShellToggleScopeUndoRefused` | ko | K | Matches English; 실행 취소 agrees with the adjacent Undo button label chatShellToggleScopeUndo. |  |
| `chatShellToggleScopeUndoRefused` | ja | K | Matches English meaning, including changed-or-closed cause. |  |
| `chatShellToggleScopeUndoRefused` | cn | K | Matches English, full-width colon, covers both causes. |  |
| `chatShellToggleScopeUndoRefused` | zh-Hant | K | Matches English; fullwidth colon and 復原 consistent. |  |
| `chatShellToggleScopeUndoRefused` | de | K | Matches English; same refusal form as other undo refusals. |  |
| `chatShellToggleScopeUndoRefused` | es | K | Matches English; app does not distinguish changed from closed, and text covers both. |  |
| `chatShellToggleScopeUndoRefused` | vi | K | Matches English; covers changed or closed without over-distinguishing. |  |
| `chroMemoryDenseReasonError` | ko | K | Matches English and sibling Timeout/Auth reasons in the same 해요 register; fragment fits both prefixes. |  |
| `chroMemoryDenseReasonError` | ja | K | Matches English as a fragment after 一時停止中: and 意味による照合は一時停止中：; embedding term consistent. |  |
| `chroMemoryDenseReasonError` | cn | K | Matches English; 嵌入请求 matches sibling chroMemoryDenseReasonTimeout; reads correctly in 'Paused: {reason}' fragment. |  |
| `chroMemoryDenseReasonError` | zh-Hant | K | Matches English; works as a reason fragment after the pause prefix. |  |
| `chroMemoryDenseReasonError` | de | K | Matches English as a lowercase fragment after 'Pausiert:'; no unguaranteed claim; Embedding term consistent. |  |
| `chroMemoryDenseReasonError` | es | K | Matches English; sibling reason fragments use the same wording and terms. |  |
| `chroMemoryDenseReasonError` | vi | K | Matches English; fits 'Paused: {reason}' fragment; embedding is established term. |  |
| `chroMemoryLoreIndexFailed` | ko | K | Short tile value matching 'Build failed'; no unguaranteed claim. |  |
| `chroMemoryLoreIndexFailed` | ja | K | Matches 'Build failed'; consistent with sibling 作成中 and 未作成. |  |
| `chroMemoryLoreIndexFailed` | cn | K | Matches English; 构建 agrees with sibling chroMemoryLoreIndexBuilding (构建中). |  |
| `chroMemoryLoreIndexFailed` | zh-Hant | K | Short status value matching English; consistent terminology. |  |
| `chroMemoryLoreIndexFailed` | de | K | Matches English and sibling 'Wird erstellt' / 'Noch nicht erstellt' in the same tile. |  |
| `chroMemoryLoreIndexFailed` | es | K | Matches English; consistent with sibling 'Creando' and 'Aún no creado' in the same tile. |  |
| `chroMemoryLoreIndexFailed` | vi | K | Matches English; 'Tạo' agrees with sibling 'Đang tạo'. |  |
| `chroMemoryOutcomeError` | ko | K | Matches English; placeholder intact. |  |
| `chroMemoryOutcomeError` | ja | K | Matches English, placeholder intact, standard エラー: format. |  |
| `chroMemoryOutcomeError` | cn | K | Interpolation intact, full-width colon matches cn convention. |  |
| `chroMemoryOutcomeError` | zh-Hant | K | Matches English; placeholder intact, full-width colon is local style. |  |
| `chroMemoryOutcomeError` | de | K | Matches English, {error} intact. |  |
| `chroMemoryOutcomeError` | es | K | Matches English; placeholder intact. |  |
| `chroMemoryOutcomeError` | vi | K | Matches English, placeholder intact. |  |
| `classicChatUnavailable` | ko | K | Matches English meaning and remedy, no extra claim. |  |
| `classicChatUnavailable` | ja | K | Matches English meaning and remedy, polite register consistent. |  |
| `classicChatUnavailable` | cn | K | Matches English meaning and remedy; 请 before imperative is standard register. |  |
| `classicChatUnavailable` | zh-Hant | K | Faithful to English, same remedy, consistent register. |  |
| `classicChatUnavailable` | de | K | Matches English; du is consistent with the neighboring classicChat* keys (classicChatEmptyHint), so no register fix. |  |
| `classicChatUnavailable` | es | K | Matches English; tú register consistent with file. |  |
| `classicChatUnavailable` | vi | K | Faithful to English, consistent register. |  |
| `connectionsKeyWriteFailed` | ko | A | New English says 'update' (key also fails on Remove key); ko still says 저장 (save). | 키를 저장하지 못했어요. 다시 시도해 주세요. -> 키를 업데이트하지 못했어요. 다시 시도해 주세요. |
| `connectionsKeyWriteFailed` | ja | A | New English says 'update' (also covers Remove key); current ja says save. | キーを保存できませんでした。もう一度お試しください。 -> キーを更新できませんでした。もう一度お試しください。 |
| `connectionsKeyWriteFailed` | cn | A | English changed from 'save' to 'update' because Remove key also shows it; cn still says save. | 无法保存密钥。请重试。 -> 无法更新密钥。请重试。 |
| `connectionsKeyWriteFailed` | zh-Hant | A | English changed to 'Couldn't update the key' so it fits Remove key failure too. | 無法儲存金鑰。請再試一次。 -> 無法更新金鑰。請再試一次。 |
| `connectionsKeyWriteFailed` | de | A | English changed, so the string is rewritten in Sie, the file's majority register (Gate 2). | Der Schlüssel konnte nicht gespeichert werden. Versuche es erneut. -> Der Schlüssel konnte nicht aktualisiert werden. Versuchen Sie es erneut. |
| `connectionsKeyWriteFailed` | es | A | New English says 'update' since it also covers Remove key failure. | No se pudo guardar la clave. Inténtalo de nuevo. -> No se pudo actualizar la clave. Inténtalo de nuevo. |
| `connectionsKeyWriteFailed` | vi | A | English changed from 'save' to 'update' (also shown when Remove key fails); vi 'lưu' no longer matches. | Không thể lưu khóa. Hãy thử lại. -> Không thể cập nhật khóa. Hãy thử lại. |
| `connectionsUndoFailed` | ko | K | Matches English; 연결 is the established term for connection. |  |
| `connectionsUndoFailed` | ja | K | Matches English; states only the failure to restore. |  |
| `connectionsUndoFailed` | cn | K | Matches English; 还原 consistent with connectionsRestored. |  |
| `connectionsUndoFailed` | zh-Hant | K | Matches English; connection term consistent with connectionsRestored. |  |
| `connectionsUndoFailed` | de | K | Matches English; no unguaranteed claim. |  |
| `connectionsUndoFailed` | es | K | Matches English; no unguaranteed claim. |  |
| `connectionsUndoFailed` | vi | K | Matches English; states only the result. |  |
| `connectionsUndoRefused` | ko | K | Matches English; also covers provider-conflict case acceptably as 'another connection took the place'. |  |
| `connectionsUndoRefused` | ja | K | Matches English and covers both taken-id and provider-slot cases acceptably; format matches sibling undo-refused strings. |  |
| `connectionsUndoRefused` | cn | K | Matches English, including the 'taken' cause; 还原 term consistent. |  |
| `connectionsUndoRefused` | zh-Hant | K | Matches English; consistent 連線/還原 terms. |  |
| `connectionsUndoRefused` | de | K | Matches English; covers taken id and single-connection provider reasonably. |  |
| `connectionsUndoRefused` | es | K | Matches English; true for the taken-id case and acceptable for the provider case. |  |
| `connectionsUndoRefused` | vi | K | Matches English meaning for taken-id and provider cases. |  |
| `copyFailed` | ko | K | Short toast matching English 'Copy failed'. |  |
| `copyFailed` | ja | K | Short, matches English, effective for all six callers. |  |
| `copyFailed` | cn | K | Short label matching English; 复制 is the standard term. |  |
| `copyFailed` | zh-Hant | K | Short toast matching English across all callers. |  |
| `copyFailed` | de | K | Short label, matches English. |  |
| `copyFailed` | es | K | Short status label matching English. |  |
| `copyFailed` | vi | K | Short toast label matches English. |  |
| `emptyTrashCannotUndo` | ko | K | Accurate and preserves the irreversibility consequence. |  |
| `emptyTrashCannotUndo` | ja | K | Accurate for a confirmed permanent delete; 取り消せません is also used elsewhere in ja (taste-level variant of 元に戻せません). |  |
| `emptyTrashCannotUndo` | cn | K | Faithful, keeps full force of the irreversibility warning. |  |
| `emptyTrashCannotUndo` | zh-Hant | K | Matches English; keeps the permanence consequence. |  |
| `emptyTrashCannotUndo` | de | K | Matches English; consequence preserved. |  |
| `emptyTrashCannotUndo` | es | K | Matches English; the permanence warning is fully kept. |  |
| `emptyTrashCannotUndo` | vi | K | Matches English; irreversibility fully conveyed. |  |
| `error` | ko | K | 에러 is not wrong and matches adjacent ko chat-error strings (에러: ...); maintainer wording, so the 오류 swap is taste. Verifier register object... |  |
| `error` | ja | K | Standard label エラー, matches English and other ja strings. |  |
| `error` | cn | K | Standard generic label, matches English. |  |
| `error` | zh-Hant | K | Standard label, matches English and local usage. |  |
| `error` | de | K | Standard term 'Fehler', matches English. |  |
| `error` | es | K | Generic label matching English. |  |
| `error` | vi | K | Standard generic label 'Lỗi', consistent with other vi error strings. |  |
| `exportFailedFileIncomplete` | ko | K | Keeps hedge and the delete-and-do-not-use consequence from English. |  |
| `exportFailedFileIncomplete` | ja | K | Preserves the hedge, the incompleteness and the delete remedy; polite register. |  |
| `exportFailedFileIncomplete` | cn | K | Keeps the hedge, the incomplete-file consequence and the remedy; matches English. |  |
| `exportFailedFileIncomplete` | zh-Hant | K | Matches English including the incomplete-file consequence and remedy. |  |
| `exportFailedFileIncomplete` | de | K | Matches English and sibling exportCancelledFileIncomplete exactly (Sie); remedy preserved. |  |
| `exportFailedFileIncomplete` | es | K | Matches English meaning and keeps the incomplete-file warning; tú register consistent. |  |
| `exportFailedFileIncomplete` | vi | K | Matches English, keeps the incomplete-file consequence and remedy. |  |
| `exportTaskFailed` | ko | K | Matches English headline. |  |
| `exportTaskFailed` | ja | K | Matches English headline; エクスポート is the ja term used for export. |  |
| `exportTaskFailed` | cn | K | Matches English headline; 导出 is the established term. |  |
| `exportTaskFailed` | zh-Hant | K | Matches English; 匯出 term consistent. |  |
| `exportTaskFailed` | de | K | Matches English; effective headline. |  |
| `exportTaskFailed` | es | K | Matches English; effective headline. |  |
| `exportTaskFailed` | vi | K | Matches English; 'xuất' is the locale's export term. |  |
| `hideErrorDetails` | ko | K | Matches English; 오류 term used. 세부사항 is existing wording and effective. |  |
| `hideErrorDetails` | ja | K | Matches English toggle label, concise for a button. |  |
| `hideErrorDetails` | cn | K | Matches English toggle label; 详情 is fine. |  |
| `hideErrorDetails` | zh-Hant | K | Matches English and pairs with showErrorDetails (顯示錯誤詳細資訊). |  |
| `hideErrorDetails` | de | K | Matches English; effective toggle label. |  |
| `hideErrorDetails` | es | K | Matches English and sibling showErrorDetails; title case mirrors English, no mass-conversion (MC-5630). |  |
| `hideErrorDetails` | vi | K | Matches English; sentence case suits a button. |  |
| `hubBlockedCreatorsCount` | ko | K | Label with {count} preserved; matches English. |  |
| `hubBlockedCreatorsCount` | ja | K | Matches English, {count} intact, term 作者 consistent in the Realm area. |  |
| `hubBlockedCreatorsCount` | cn | K | Count interpolation intact; matches English button label. |  |
| `hubBlockedCreatorsCount` | zh-Hant | K | Matches English; placeholder kept, concise button label. |  |
| `hubBlockedCreatorsCount` | de | K | Matches English, {count} intact. |  |
| `hubBlockedCreatorsCount` | es | K | Matches English; {count} intact. |  |
| `hubBlockedCreatorsCount` | vi | K | Matches English, {count} intact, fits toolbar button. |  |
| `hubLoadFailed` | ko | A | English changed: connection-check clause removed; ko now matches new English. | RisuRealm을 불러오지 못했습니다. 연결 상태를 확인한 후 다시 시도해 주세요. -> RisuRealm을 불러오지 못했습니다. 다시 시도해 주세요. |
| `hubLoadFailed` | ja | A | New English drops the connection cause; ja must match the new English meaning. | RisuRealmの読み込みに失敗しました。接続を確認して再試行してください。 -> RisuRealmの読み込みに失敗しました。再試行してください。 |
| `hubLoadFailed` | cn | A | English changed: drops the presumed connection cause; new text mirrors the new English. | 加载 RisuRealm 失败，请检查网络连接后重试。 -> 加载 RisuRealm 失败，请重试。 |
| `hubLoadFailed` | zh-Hant | A | New English drops the connection cause; locale must match it. | 載入 RisuRealm 失敗，請檢查您的網路連線後重試。 -> 載入 RisuRealm 失敗，請重試。 |
| `hubLoadFailed` | de | A | English changed: connection cause removed; German must match new English, Sie register kept. | RisuRealm konnte nicht geladen werden. Bitte überprüfen Sie Ihre Verbindung und versuchen Sie es erneut. -> RisuRealm konnte nicht geladen werden. Bitte versuchen Sie es erneut. |
| `hubLoadFailed` | es | A | English changed; locale must match new English and drop the presumed connection cause. | No se pudo cargar RisuRealm. Comprueba tu conexión e inténtalo de nuevo. -> No se pudo cargar RisuRealm. Inténtalo de nuevo. |
| `hubLoadFailed` | vi | A | English changed: connection cause removed; Hãy matches adjacent hubOffline register. | Không thể tải RisuRealm. Vui lòng kiểm tra kết nối của bạn và thử lại. -> Không thể tải RisuRealm. Hãy thử lại. |
| `hypaV3Modal.connectedMessageLoadingError` | ko | K | Matches English; {0} preserved. |  |
| `hypaV3Modal.connectedMessageLoadingError` | ja | K | Matches English, {0} intact, concise noun-phrase error format. |  |
| `hypaV3Modal.connectedMessageLoadingError` | cn | K | Matches English; {0} intact; 关联消息 is clear. |  |
| `hypaV3Modal.connectedMessageLoadingError` | zh-Hant | K | Matches English, {0} intact. |  |
| `hypaV3Modal.connectedMessageLoadingError` | de | K | Matches English, {0} intact. |  |
| `hypaV3Modal.connectedMessageLoadingError` | es | K | Matches English; {0} intact. |  |
| `hypaV3Modal.connectedMessageLoadingError` | vi | K | Matches English, {0} intact. |  |
| `hypaV3Modal.convertErrorChunkEmpty` | ko | K | Matches English and keeps {index}. Zero-based index shown unadjusted is a caller/English issue (HypaV3Modal.svelte:863), flagged for integr... |  |
| `hypaV3Modal.convertErrorChunkEmpty` | ja | K | Matches English, {index} and chatMemos identifier intact; zero-based index is an English-side issue. |  |
| `hypaV3Modal.convertErrorChunkEmpty` | cn | K | Matches English and keeps {index}; zero-based index shown is a caller/English issue, not a cn fault. |  |
| `hypaV3Modal.convertErrorChunkEmpty` | zh-Hant | K | Matches English; placeholder and chatMemos token intact. |  |
| `hypaV3Modal.convertErrorChunkEmpty` | de | K | Matches English; {index} intact; code identifier chatMemos preserved. |  |
| `hypaV3Modal.convertErrorChunkEmpty` | es | K | Matches English; {index} is zero-based at the caller (HypaV3Modal.svelte:863), so shown chunk number is off by one. Flag for integrator. |  |
| `hypaV3Modal.convertErrorChunkEmpty` | vi | K | Matches English; zero-based {index} is a caller/English issue (flagged), not a vi defect. |  |
| `hypaV3Modal.convertErrorChunkNotArray` | ko | K | Matches English; zero-based index issue belongs to the caller. |  |
| `hypaV3Modal.convertErrorChunkNotArray` | ja | K | Matches English, identifiers intact; same zero-based index note as convertErrorChunkEmpty. |  |
| `hypaV3Modal.convertErrorChunkNotArray` | cn | K | Matches English and keeps {index}; zero-based index shown is a caller issue (HypaV3Modal.svelte:856), flag to integrator. |  |
| `hypaV3Modal.convertErrorChunkNotArray` | zh-Hant | K | Matches English; placeholder and chatMemos token intact. |  |
| `hypaV3Modal.convertErrorChunkNotArray` | de | K | Matches English; {index} and chatMemos preserved. |  |
| `hypaV3Modal.convertErrorChunkNotArray` | es | K | Matches English; zero-based {index} shown unadjusted at the caller (HypaV3Modal.svelte:856). Flag for integrator. |  |
| `hypaV3Modal.convertErrorChunkNotArray` | vi | K | Matches English; zero-based {index} is a caller issue (flagged), not a vi defect. |  |
| `hypaV3Modal.convertErrorMessage` | ko | A | Spelling: dependent noun 데 must be spaced from 하는 (변환하는데 is the connective form); meaning and {0} unchanged. | HypaV2 데이터를 V3로 변환하는데 실패했습니다: {0} -> HypaV2 데이터를 V3로 변환하는 데 실패했습니다: {0} |
| `hypaV3Modal.convertErrorMessage` | ja | K | Matches English, {0} intact, 変換に失敗しました is fluent and polite. |  |
| `hypaV3Modal.convertErrorMessage` | cn | K | Matches English; {0} intact; terms HypaV2/V3 preserved. |  |
| `hypaV3Modal.convertErrorMessage` | zh-Hant | K | Matches English; 無法 phrasing and {0} fine, no data claim added. |  |
| `hypaV3Modal.convertErrorMessage` | de | K | Matches English, {0} intact. |  |
| `hypaV3Modal.convertErrorMessage` | es | K | Matches English; {0} intact and the reason follows the colon. |  |
| `hypaV3Modal.convertErrorMessage` | vi | K | Matches English, {0} intact. |  |
| `hypaV3Modal.convertErrorNoMainChunks` | ko | K | Matches English. |  |
| `hypaV3Modal.convertErrorNoMainChunks` | ja | K | Matches English reason sentence nested after the wrapper colon. |  |
| `hypaV3Modal.convertErrorNoMainChunks` | cn | K | Matches English; 分块 consistent with sibling chunk strings. |  |
| `hypaV3Modal.convertErrorNoMainChunks` | zh-Hant | K | Matches English; 區塊 term consistent with sibling keys. |  |
| `hypaV3Modal.convertErrorNoMainChunks` | de | K | Matches English; 'Haupt-Chunks' consistent with chunk term used nearby. |  |
| `hypaV3Modal.convertErrorNoMainChunks` | es | K | Matches English; 'chunk' used consistently with sibling keys. |  |
| `hypaV3Modal.convertErrorNoMainChunks` | vi | K | Matches English; chunk kept consistent with sibling keys. |  |
| `hypaV3Modal.convertErrorUnexpected` | ko | K | Matches English; 'Unexpected' rendered as 오류가 발생했습니다, message placeholder kept, avoids doubled wording acceptably. |  |
| `hypaV3Modal.convertErrorUnexpected` | ja | K | Matches English closely enough; {message} intact; 'Unexpected' nuance is minor and not a rule violation. |  |
| `hypaV3Modal.convertErrorUnexpected` | cn | K | Conveys the error with {message} intact; dropping 'unexpected' is minor and avoids doubled wording in the wrapper. |  |
| `hypaV3Modal.convertErrorUnexpected` | zh-Hant | K | Matches English; {message} intact. |  |
| `hypaV3Modal.convertErrorUnexpected` | de | K | Conveys unexpected error with {message} intact; wording difference from English is minor, not a listed rule. |  |
| `hypaV3Modal.convertErrorUnexpected` | vi | K | Matches English closely enough; effective, {message} intact. |  |
| `hypaV3Modal.convertErrorV2Missing` | ko | K | Matches English. |  |
| `hypaV3Modal.convertErrorV2Missing` | ja | K | Matches English reason sentence, term HypaV2データ consistent. |  |
| `hypaV3Modal.convertErrorV2Missing` | cn | K | Matches English, no unguaranteed claim. |  |
| `hypaV3Modal.convertErrorV2Missing` | zh-Hant | K | Matches English; HypaV2 token intact. |  |
| `hypaV3Modal.convertErrorV2Missing` | de | K | Matches English. |  |
| `hypaV3Modal.convertErrorV2Missing` | es | K | Matches English; accurate pre-check message. |  |
| `hypaV3Modal.convertErrorV2Missing` | vi | K | Matches English. |  |
| `hypaV3Modal.convertErrorV3Exists` | ko | K | Matches English. |  |
| `hypaV3Modal.convertErrorV3Exists` | ja | K | Matches English reason sentence, term consistent. |  |
| `hypaV3Modal.convertErrorV3Exists` | cn | K | Matches English, no unguaranteed claim. |  |
| `hypaV3Modal.convertErrorV3Exists` | zh-Hant | K | Matches English; HypaV3 token intact. |  |
| `hypaV3Modal.convertErrorV3Exists` | de | K | Matches English. |  |
| `hypaV3Modal.convertErrorV3Exists` | es | K | Matches English; accurate pre-check message. |  |
| `hypaV3Modal.convertErrorV3Exists` | vi | K | Matches English. |  |
| `hypaV3Modal.keepNewestUndoRefused` | ko | K | Matches English and sibling keepNewestDone term 요약본 is consistent. |  |
| `hypaV3Modal.keepNewestUndoRefused` | ja | K | Matches English and the ja 元に戻せません undo-refused pattern used elsewhere. |  |
| `hypaV3Modal.keepNewestUndoRefused` | cn | K | Matches English; 总结 consistent with keepNewestDone and sibling cn strings. |  |
| `hypaV3Modal.keepNewestUndoRefused` | zh-Hant | K | Matches English; refusal and cause preserved. |  |
| `hypaV3Modal.keepNewestUndoRefused` | de | K | Matches English; refusal and cause preserved. |  |
| `hypaV3Modal.keepNewestUndoRefused` | es | K | Matches English; refusal and cause preserved, English imprecision is minor. |  |
| `hypaV3Modal.keepNewestUndoRefused` | vi | K | Matches English; accurate for the refusal cause. |  |
| `hypaV3Modal.nextSummarizationLoadingError` | ko | K | Matches English; {0} preserved. |  |
| `hypaV3Modal.nextSummarizationLoadingError` | ja | K | Matches English, {0} intact, same format as sibling loading error. |  |
| `hypaV3Modal.nextSummarizationLoadingError` | cn | K | Matches English; {0} intact; 总结 term consistent. |  |
| `hypaV3Modal.nextSummarizationLoadingError` | zh-Hant | K | Matches English, {0} intact, 摘要 term consistent. |  |
| `hypaV3Modal.nextSummarizationLoadingError` | de | K | Matches English, {0} intact. |  |
| `hypaV3Modal.nextSummarizationLoadingError` | es | K | Matches English; {0} intact. |  |
| `hypaV3Modal.nextSummarizationLoadingError` | vi | K | Matches English, {0} intact. |  |
| `hypaV3Modal.reSummarizeFailed` | ko | K | Matches English; {reason} preserved. |  |
| `hypaV3Modal.reSummarizeFailed` | ja | K | Matches English, {reason} intact, term 再要約 consistent. |  |
| `hypaV3Modal.reSummarizeFailed` | cn | K | Matches English; {reason} intact; term consistent with reSummarizeSelectionGoneMessage. |  |
| `hypaV3Modal.reSummarizeFailed` | zh-Hant | K | Matches English; {reason} intact. |  |
| `hypaV3Modal.reSummarizeFailed` | de | K | Matches English, {reason} intact. |  |
| `hypaV3Modal.reSummarizeFailed` | es | K | Matches English; {reason} intact. |  |
| `hypaV3Modal.reSummarizeFailed` | vi | K | Matches English, {reason} intact. |  |
| `hypaV3Modal.reSummarizeRetryFailed` | ko | K | Matches English; {reason} preserved. |  |
| `hypaV3Modal.reSummarizeRetryFailed` | ja | K | Matches English, {reason} intact; slightly heavy but accurate. |  |
| `hypaV3Modal.reSummarizeRetryFailed` | cn | K | Matches English; {reason} intact; wording consistent with sibling. |  |
| `hypaV3Modal.reSummarizeRetryFailed` | zh-Hant | K | Matches English; {reason} intact. |  |
| `hypaV3Modal.reSummarizeRetryFailed` | de | K | Matches English, {reason} intact; accurate though clumsy. |  |
| `hypaV3Modal.reSummarizeRetryFailed` | es | K | Matches English accurately; {reason} intact. |  |
| `hypaV3Modal.reSummarizeRetryFailed` | vi | K | Matches English; understandable in the alert. |  |
| `hypaV3Modal.rerollFailed` | ko | K | Uses 다시 생성, consistent with sibling hypaV3Modal.reroll. |  |
| `hypaV3Modal.rerollFailed` | ja | K | Short status for an edit box, matches English. |  |
| `hypaV3Modal.rerollFailed` | cn | K | Matches English status text for the edit box. |  |
| `hypaV3Modal.rerollFailed` | zh-Hant | K | Short status text matching English in the edit box. |  |
| `hypaV3Modal.rerollFailed` | de | K | Matches 'Neu generieren' used for the reroll button in the same modal. |  |
| `hypaV3Modal.rerollFailed` | es | K | Matches English; short status in the edit box. |  |
| `hypaV3Modal.rerollFailed` | vi | K | Matches English; short status in edit area. |  |
| `hypaV3Modal.translationFailed` | ko | K | Matches English; {error} preserved. |  |
| `hypaV3Modal.translationFailed` | ja | K | Matches English, {error} intact. |  |
| `hypaV3Modal.translationFailed` | cn | K | Matches English; {error} intact. |  |
| `hypaV3Modal.translationFailed` | zh-Hant | K | Matches English; {error} intact. |  |
| `hypaV3Modal.translationFailed` | de | K | Matches English, {error} intact. |  |
| `hypaV3Modal.translationFailed` | es | K | Matches English; {error} intact. |  |
| `hypaV3Modal.translationFailed` | vi | K | Matches English, {error} intact. |  |
| `hypaV3Settings.blankPresetNameError` | ko | K | Matches English; duplicate-with-missing-source mismatch is a caller edge case, not a locale issue. |  |
| `hypaV3Settings.blankPresetNameError` | ja | K | Matches English; wrong-cause case for a missing duplicate source is a caller matter shared across locales. |  |
| `hypaV3Settings.blankPresetNameError` | cn | K | Matches English; 预设 is the established term. |  |
| `hypaV3Settings.blankPresetNameError` | zh-Hant | K | Matches English; 預設集 term consistent. |  |
| `hypaV3Settings.blankPresetNameError` | de | K | Matches English; 'Voreinstellung' is the established preset term here. |  |
| `hypaV3Settings.blankPresetNameError` | es | K | Matches English; 'preset' used consistently in es. |  |
| `hypaV3Settings.blankPresetNameError` | vi | K | Matches English; 'cài đặt trước' is the locale's preset term (newPresetNamePrompt). |  |
| `hypaV3Settings.maxMemoryTokensRatioError` | ko | K | Matches English. |  |
| `hypaV3Settings.maxMemoryTokensRatioError` | ja | K | Matches English; term 最大メモリトークン比率 matches the label maxMemoryTokensRatioLabel. |  |
| `hypaV3Settings.maxMemoryTokensRatioError` | cn | K | Matches English; 令牌 and 比率 agree with sibling maxMemoryTokensRatioLabel. |  |
| `hypaV3Settings.maxMemoryTokensRatioError` | zh-Hant | K | Matches English; claims no cause. |  |
| `hypaV3Settings.maxMemoryTokensRatioError` | de | K | Matches English; understandable inline text. |  |
| `hypaV3Settings.maxMemoryTokensRatioError` | es | K | Matches English; no unguaranteed claim. |  |
| `hypaV3Settings.maxMemoryTokensRatioError` | vi | K | Matches English and the vi label's capitalization (maxMemoryTokensRatioLabel). |  |
| `hypaV3Settings.presetImportBrokenError` | ko | K | Matches English, keeps the hedged cause. |  |
| `hypaV3Settings.presetImportBrokenError` | ja | K | Matches English including the hedge 'may'; JSON intact. |  |
| `hypaV3Settings.presetImportBrokenError` | cn | K | Matches English, keeps hedged 'may' cause; 预设 term consistent with presetImportForeignError. |  |
| `hypaV3Settings.presetImportBrokenError` | zh-Hant | K | Matches English including hedged cause. |  |
| `hypaV3Settings.presetImportBrokenError` | de | K | Matches English including hedged 'möglicherweise'; no unguaranteed claim. |  |
| `hypaV3Settings.presetImportBrokenError` | es | K | Matches English, hedged cause preserved. |  |
| `hypaV3Settings.presetImportBrokenError` | vi | K | Matches English, hedged cause preserved; term matches presetImportForeignError. |  |
| `importTaskFailedOne` | ko | K | Matches English; name interpolation intact; 가져오다 is the term used across neighboring import strings. |  |
| `importTaskFailedOne` | ja | K | Matches English, name interpolation intact, インポート term consistent. |  |
| `importTaskFailedOne` | cn | K | Matches English; ${name} intact; 导入 is the cn term. |  |
| `importTaskFailedOne` | zh-Hant | K | Matches English; ${name} intact, 匯入 term consistent. |  |
| `importTaskFailedOne` | de | K | Matches English, ${name} intact. |  |
| `importTaskFailedOne` | es | K | Matches English; ${name} intact. |  |
| `importTaskFailedOne` | vi | K | Matches English; ${name} intact; 'nhập' is the import term. |  |
| `importTaskRetryFailed` | ko | K | Korean has no singular/plural split, so a single form is correct for 1, 2 and 12345. |  |
| `importTaskRetryFailed` | ja | K | Matches English; Japanese has no singular/plural distinction so 件 works for 1, 2 and 12345. |  |
| `importTaskRetryFailed` | cn | K | Count interpolation intact; cn has no singular/plural distinction so no branch needed. |  |
| `importTaskRetryFailed` | zh-Hant | K | Chinese has no singular/plural distinction; ${count} intact and correct for 0, 1, 2, 12345. |  |
| `importTaskRetryFailed` | de | K | Plural logic and ${count} preserved; singular and plural correct for 0, 1, 2, 12345. |  |
| `importTaskRetryFailed` | es | K | Singular and plural branches preserved as in English; count form correct for 1 and 2. |  |
| `importTaskRetryFailed` | vi | K | Vietnamese has no singular/plural distinction; ${count} intact. |  |
| `importTranslationCacheFailed` | ko | A | English changed: guessed cause 'Storage may be full' removed; placeholders kept. | {0}개의 항목을 가져왔지만, {1}개의 항목 저장에 실패했습니다. 저장 공간이 부족할 수 있습니다. -> {0}개의 항목을 가져왔지만, {1}개의 항목 저장에 실패했습니다. |
| `importTranslationCacheFailed` | ja | A | New English removes the guessed 'storage may be full' cause; placeholders kept. | {0}件のエントリをインポートしましたが、{1}件のエントリの保存に失敗しました。ストレージの空き容量が不足している可能性があります。 -> {0}件のエントリをインポートしましたが、{1}件のエントリの保存に失敗しました。 |
| `importTranslationCacheFailed` | cn | A | English changed: removes the guessed 'storage may be full' cause; placeholders kept. | 已导入{0}个条目，但{1}个条目保存失败。存储空间可能已满。 -> 已导入{0}个条目，但{1}个条目保存失败。 |
| `importTranslationCacheFailed` | zh-Hant | A | New English removes the guessed 'storage may be full' cause. | 已匯入 {0} 筆條目，但有 {1} 筆條目儲存失敗。儲存空間可能已滿。 -> 已匯入 {0} 筆條目，但有 {1} 筆條目儲存失敗。 |
| `importTranslationCacheFailed` | de | A | English changed: guessed 'storage full' cause removed; placeholders {0},{1} kept. | {0} Einträge importiert, aber {1} Einträge konnten nicht gespeichert werden. Der Speicher ist möglicherweise ... -> {0} Einträge importiert, aber {1} Einträge konnten nicht gespeichert werden. |
| `importTranslationCacheFailed` | es | A | English changed; remove the guessed full-storage cause to match new English. | Se importaron {0} entradas, pero {1} entradas no se pudieron guardar. El almacenamiento puede estar lleno. -> Se importaron {0} entradas, pero {1} entradas no se pudieron guardar. |
| `importTranslationCacheFailed` | vi | A | English changed: guessed 'storage may be full' sentence removed. | Đã nhập {0} mục, nhưng {1} mục không lưu được. Bộ nhớ có thể đã đầy. -> Đã nhập {0} mục, nhưng {1} mục không lưu được. |
| `importUndoRefused` | ko | K | Matches English, keeps the remedy. |  |
| `importUndoRefused` | ja | K | Matches English remedy and the ja undo-refused wording. |  |
| `importUndoRefused` | cn | K | Matches English including the remedy; 请改为 is standard register. |  |
| `importUndoRefused` | zh-Hant | K | Matches English; 資料庫 is the file's term for library; remedy kept. |  |
| `importUndoRefused` | de | K | Matches English; remedy preserved; Sie consistent. |  |
| `importUndoRefused` | es | K | Matches English; remedy preserved, tú register consistent. |  |
| `importUndoRefused` | vi | K | Matches English including the remedy. |  |
| `inlayErrorResponse` | ko | K | 인레이 is the established ko term for inlay across settings; matches English. |  |
| `inlayErrorResponse` | ja | K | インレイ is the established ja term for inlay elsewhere (inlayExplorer, backupNounInlays); matches English label. |  |
| `inlayErrorResponse` | cn | R | Settings label (class E6, not part of this round); it entered the class only through a letter sequence in its key. The proposed text is rec... | proposed (not applied): 内嵌错误响应 |
| `inlayErrorResponse` | zh-Hant | K | Matches English label; opacity of 'Inlay' is an English issue, not a locale error. |  |
| `inlayErrorResponse` | de | K | Current text describes the behavior (error inserted into chat); proposed 'Inlay-Fehlerantwort' repeats opaque jargon. Terminology change is... |  |
| `inlayErrorResponse` | es | K | Matches English term; opaque 'inlay' is an English-source issue, not a locale defect. |  |
| `inlayErrorResponse` | vi | K | Matches English; 'Inlay' kept as the product term, consistent with other vi inlay strings. |  |
| `internalBackupLeftOutUnreadable` | ko | K | Matches English meaning; caller prepends '${n} ' so Korean shows '3 개의' with a space, a composition limit to flag at the caller, not fixabl... |  |
| `internalBackupLeftOutUnreadable` | ja | A | Caller prepends a count ('${n} text'); ja has no counter so it reads '3 このバージョン...'. Add 件の to match ko and legacyPartialUnreadable. | このバージョンでは読み取れないバックアップデータ -> 件のバックアップ部分（このバージョンでは読み取れません） |
| `internalBackupLeftOutUnreadable` | cn | K | Matches English; count prefix reads correctly ('N 个...部分') in the left-out list. |  |
| `internalBackupLeftOutUnreadable` | zh-Hant | K | Matches English; count prefix grammar works with 個 and states only what the app knows. |  |
| `internalBackupLeftOutUnreadable` | de | K | Matches English; count prepended by caller, no unguaranteed claim. |  |
| `internalBackupLeftOutUnreadable` | es | K | Fragment after prepended count n; matches English '(s)' form, and the call site gives no singular/plural branch to rewrite. |  |
| `internalBackupLeftOutUnreadable` | vi | K | Matches English; count prepended, no unguaranteed claim. |  |
| `internalBackupUnreadable` | ko | A | English changed from 'damaged or incomplete' to 'could not be read'; unchanged-data sentence kept. | 이 백업이 손상되었거나 불완전하여 불러오지 않았습니다. 현재 데이터는 변경되지 않았습니다. -> 이 백업을 읽을 수 없어 불러오지 않았습니다. 현재 데이터는 변경되지 않았습니다. |
| `internalBackupUnreadable` | ja | A | New English says 'could not be read' instead of damaged or incomplete; unchanged-data statement kept. | このバックアップは破損しているか不完全なため、読み込まれませんでした。現在のデータは変更されていません。 -> このバックアップを読み取れなかったため、読み込まれませんでした。現在のデータは変更されていません。 |
| `internalBackupUnreadable` | cn | A | English changed: 'damaged or incomplete' replaced by 'could not be read'; unchanged-data claim kept. | 此备份已损坏或不完整，因此未被读取。当前数据未被更改。 -> 无法读取此备份，因此未加载。当前数据未被更改。 |
| `internalBackupUnreadable` | zh-Hant | A | New English says 'could not be read', not 'damaged or incomplete'. | 此備份已損毀或不完整，因此未載入。目前的資料未被變更。 -> 無法讀取此備份，因此未載入。目前的資料未被變更。 |
| `internalBackupUnreadable` | de | A | English changed from 'damaged or incomplete' to 'could not be read'; unchanged-data sentence kept. | Dieses Backup ist beschädigt oder unvollständig und wurde daher nicht geladen. Ihre aktuellen Daten wurden ni... -> Dieses Backup konnte nicht gelesen werden und wurde daher nicht geladen. Ihre aktuellen Daten wurden nicht ve... |
| `internalBackupUnreadable` | es | A | English changed; drop the unknown cause 'dañada o incompleta', keep unchanged-data statement. | Esta copia de seguridad está dañada o incompleta, por lo que no se cargó. Tus datos actuales no se modificaro... -> No se pudo leer esta copia de seguridad, por lo que no se cargó. Tus datos actuales no se modificaron. |
| `internalBackupUnreadable` | vi | A | English changed: 'could not be read' replaces damaged-or-incomplete cause claim. | Bản sao lưu này bị hỏng hoặc không đầy đủ nên không được tải. Dữ liệu hiện tại của bạn không bị thay đổi. -> Không thể đọc bản sao lưu này nên không được tải. Dữ liệu hiện tại của bạn không bị thay đổi. |
| `internalBackupWriteFailed` | ko | K | Matches English; failed commit leaves the commit key unchanged, so 'current data not changed' is as guaranteed as the English. |  |
| `internalBackupWriteFailed` | ja | K | Matches English; 'current data not changed' holds for the failed-commit status (commit key unchanged). |  |
| `internalBackupWriteFailed` | cn | K | Matches English; failed commit leaves the commit key unchanged, so current data claim follows English (assets may be written, noted for int... |  |
| `internalBackupWriteFailed` | zh-Hant | K | Faithful to English; failed commit leaves the commit key unchanged, no extra claim in locale. |  |
| `internalBackupWriteFailed` | de | K | Matches English; formal Sie consistent with neighbours. |  |
| `internalBackupWriteFailed` | es | K | Matches English; tú register consistent; the unchanged-data claim is English's and holds for the commit key. |  |
| `internalBackupWriteFailed` | vi | K | Matches English; vi wording is faithful. |  |
| `keepAliveFailed` | ko | K | Short notification title matching English; no unguaranteed claim. |  |
| `keepAliveFailed` | ja | K | Short notification title matching English; natural Japanese. |  |
| `keepAliveFailed` | cn | K | Short notification title matching English; 回复生成失败 is clear. |  |
| `keepAliveFailed` | zh-Hant | K | Short notification title matching English; cause not claimed. |  |
| `keepAliveFailed` | de | K | Short notification title matches English. |  |
| `keepAliveFailed` | es | K | Matches English; short notification title, natural Spanish. |  |
| `keepAliveFailed` | vi | K | Matches English; short notification title, no unguaranteed claim. |  |
| `keepAliveFailedHint` | ko | K | Matches English remedy; polite 하세요 register consistent with neighbouring Korean strings. |  |
| `keepAliveFailedHint` | ja | K | Matches English remedy; polite register consistent. |  |
| `keepAliveFailedHint` | cn | K | Matches English; 请 before imperative is standard register. |  |
| `keepAliveFailedHint` | zh-Hant | K | Matches English; 請 before bare remedy is standard register. |  |
| `keepAliveFailedHint` | de | K | Matches English; Sie register consistent with the file. |  |
| `keepAliveFailedHint` | es | K | Matches English, tú register consistent with other es remedies. |  |
| `keepAliveFailedHint` | vi | K | Matches English; imperative remedy in consistent register. |  |
| `keepAliveRepliesFailed` | ko | K | {count} preserved, count is always 2 or more, so no singular needed; matches English. |  |
| `keepAliveRepliesFailed` | ja | K | {count} preserved, count always 2 or more, correct counter 件. |  |
| `keepAliveRepliesFailed` | cn | K | Matches English, {count} preserved; count is always 2 or more. |  |
| `keepAliveRepliesFailed` | zh-Hant | K | Placeholder intact; 則 matches the file's use for replies and count is always 2 or more. |  |
| `keepAliveRepliesFailed` | de | K | Count always 2 or more, plural form correct, interpolation intact. |  |
| `keepAliveRepliesFailed` | es | K | Count placeholder kept; count is always 2 or more so plural form is correct. |  |
| `keepAliveRepliesFailed` | vi | K | Placeholder intact; count always 2 or more so no plural needed. |  |
| `keiImageProviderUnavailable` | ko | K | Matches English; 제공자 consistent with ko sdProvider help text ('제공자 옵션'), remedy kept. |  |
| `keiImageProviderUnavailable` | ja | K | Matches English meaning and remedy; provider term consistent. |  |
| `keiImageProviderUnavailable` | cn | K | Matches English; 提供者 is the cn term used for provider elsewhere (sdProvider, provider). |  |
| `keiImageProviderUnavailable` | zh-Hant | A | Inconsistent term: zh-Hant uses 供應商 for provider and 圖片 for image (sdProvider label 圖片生成供應商), not 提供商/圖像. | 此應用程式不支援「Kei」圖像提供商。請在設定中選擇其他圖像提供商。 -> 此應用程式不支援「Kei」圖片供應商。請在設定中選擇其他圖片供應商。 |
| `keiImageProviderUnavailable` | de | K | Matches English, Sie imperative, Bildanbieter used consistently. |  |
| `keiImageProviderUnavailable` | es | K | Matches English meaning and remedy; straight quotes, tú register. |  |
| `keiImageProviderUnavailable` | vi | K | Matches English, keeps remedy and quotes. |  |
| `legacyPartialUnreadable` | ko | K | Singular/plural branches and count preserved; 개 counter matches sibling legacyPartialCharacters. |  |
| `legacyPartialUnreadable` | ja | K | Singular and plural both correct with 件; count expression preserved; matches English. |  |
| `legacyPartialUnreadable` | cn | K | Matches English; singular and plural branches both correct for 1, 2, 12345. |  |
| `legacyPartialUnreadable` | zh-Hant | K | Both count branches match English and keep the interpolation. |  |
| `legacyPartialUnreadable` | de | K | Singular and plural branches correct, matches English. |  |
| `legacyPartialUnreadable` | es | K | Singular/plural branches correct for 1, 2, 12345; expression unchanged and meaning matches English. |  |
| `legacyPartialUnreadable` | vi | K | Function intact; singular and plural branches both correct (Vietnamese has no inflection). |  |
| `ltSeverityError` | ko | K | Standard term, matches English. |  |
| `ltSeverityError` | ja | K | Standard term for a severity label. |  |
| `ltSeverityError` | cn | K | Conventional label, matches English. |  |
| `ltSeverityError` | zh-Hant | K | Standard severity word. |  |
| `ltSeverityError` | de | K | Standard term, matches English. |  |
| `ltSeverityError` | es | K | Conventional single-word severity label. |  |
| `ltSeverityError` | vi | K | Standard term 'Lỗi', matches English. |  |
| `ltTokEstError` | ko | K | Matches English, ${model} interpolation intact, tokenizer failure is what the app knows. |  |
| `ltTokEstError` | ja | K | Matches English; ${model} preserved; トークナイザー term consistent with sibling key. |  |
| `ltTokEstError` | cn | K | Matches English; ${model} preserved; 分词器 consistent with cn 分词 usage. |  |
| `ltTokEstError` | zh-Hant | K | Matches English; 分詞器 consistent with sibling ltTokEst keys. |  |
| `ltTokEstError` | de | K | Matches English, interpolation intact. |  |
| `ltTokEstError` | es | K | Matches English; interpolation intact; tokenizador term consistent with sibling key. |  |
| `ltTokEstError` | vi | K | Matches English; interpolation exact; 'Tokenizer' consistent with ltTokEstUnavailable. |  |
| `ltTokEstUnavailable` | ko | K | Matches English; ${model} intact and particle 에 works for any final sound. |  |
| `ltTokEstUnavailable` | ja | K | Matches English; ${model} preserved. |  |
| `ltTokEstUnavailable` | cn | K | Matches English; ${model} preserved. |  |
| `ltTokEstUnavailable` | zh-Hant | K | Matches English; term 分詞器 consistent with siblings. |  |
| `ltTokEstUnavailable` | de | K | Matches English, interpolation intact. |  |
| `ltTokEstUnavailable` | es | K | Matches English; interpolation intact. |  |
| `ltTokEstUnavailable` | vi | K | Matches English; interpolation exact. |  |
| `luaEngineLoadFailed` | ko | K | Matches English including the retry note; 트리거 스크립트 is the term used in luaTriggerStopped and elsewhere. |  |
| `luaEngineLoadFailed` | ja | K | Matches English incl. retry; トリガースクリプト matches neighbouring luaTriggerStopped. |  |
| `luaEngineLoadFailed` | cn | K | Matches English including retry; 触发器脚本 consistent with luaTriggerStopped. |  |
| `luaEngineLoadFailed` | zh-Hant | K | Matches English; 'Trigger 腳本' is the file's established term (luaTriggerStopped, triggerScript help). |  |
| `luaEngineLoadFailed` | de | K | Matches English; Auslösungsskript term matches luaTriggerStopped in the same file. |  |
| `luaEngineLoadFailed` | es | K | Matches English including the retry consequence; no unguaranteed claim. |  |
| `luaEngineLoadFailed` | vi | K | Matches English including retry consequence; terms consistent with vi.ts script strings. |  |
| `messageRenderFailed` | ko | A | English changed: 'original text is shown' claim removed (false in first-message boundary). | 이 메시지를 제대로 표시할 수 없어 원문을 표시합니다. -> 이 메시지를 제대로 표시할 수 없습니다. |
| `messageRenderFailed` | ja | A | New English drops the 'original text is shown' claim, untrue in the first-message boundary. | このメッセージは正常に表示できなかったため、元のテキストを表示しています。 -> このメッセージは正常に表示できませんでした。 |
| `messageRenderFailed` | cn | A | English changed: drops the untrue 'original text is shown' claim. | 此消息无法正常显示，因此显示的是原始文本。 -> 此消息无法正常显示。 |
| `messageRenderFailed` | zh-Hant | A | New English drops the 'original text is shown' claim. | 此訊息無法正常顯示，因此顯示的是原始文字。 -> 此訊息無法正常顯示。 |
| `messageRenderFailed` | de | A | English changed: 'original text is shown' claim removed (false in first-message boundary). | Diese Nachricht konnte nicht korrekt angezeigt werden, daher wird ihr Originaltext angezeigt. -> Diese Nachricht konnte nicht korrekt angezeigt werden. |
| `messageRenderFailed` | es | A | English changed; remove claim that original text is shown. | Este mensaje no se pudo mostrar correctamente, por lo que se muestra su texto original. -> Este mensaje no se pudo mostrar correctamente. |
| `messageRenderFailed` | vi | A | English changed: 'original text is shown' claim removed. | Không thể hiển thị tin nhắn này đúng cách nên văn bản gốc được hiển thị. -> Không thể hiển thị tin nhắn này đúng cách. |
| `modelDataStatusFailed` | ko | K | Matches English, ${time} intact; 새로고침 matches the dynamicModelRegistry help wording. |  |
| `modelDataStatusFailed` | ja | K | Matches English; ${time} preserved; 時点のデータ is accurate. |  |
| `modelDataStatusFailed` | cn | K | Matches English; ${time} preserved; 刷新 fits. |  |
| `modelDataStatusFailed` | zh-Hant | K | Matches English; 重新整理 consistent with the model data refresh button label. |  |
| `modelDataStatusFailed` | de | K | Matches English, time interpolation intact, term Modelldaten consistent. |  |
| `modelDataStatusFailed` | es | K | Matches English; time interpolation exact. |  |
| `modelDataStatusFailed` | vi | K | Matches English, uses 'dữ liệu', time interpolation exact. |  |
| `modelDataStatusFailedEmpty` | ko | K | Matches English; 내려받다 consistent with sibling modelDataStatusNever. |  |
| `modelDataStatusFailedEmpty` | ja | K | Matches English; no cause claimed. |  |
| `modelDataStatusFailedEmpty` | cn | K | Matches English; 模型 is the correct term for AI model. |  |
| `modelDataStatusFailedEmpty` | zh-Hant | K | Matches English and terms (模型資料). |  |
| `modelDataStatusFailedEmpty` | de | K | Matches English and neighbouring Modelldaten strings. |  |
| `modelDataStatusFailedEmpty` | es | K | Matches English; 'modelos' is the correct AI-model term. |  |
| `modelDataStatusFailedEmpty` | vi | K | Uses 'mô hình' correctly; matches English. |  |
| `moduleLoadFailed` | ko | K | Matches English; multi-name reads acceptably as '"A, B" 모듈'. Blank-name and plural wording are caller/English matters, not a ko fix. |  |
| `moduleLoadFailed` | ja | K | Faithful to English with name expression preserved; English quirks with several or blank names are source-side. |  |
| `moduleLoadFailed` | cn | K | cn matches English exactly; the multi-name and blank-name grammar flaw lies in the English and caller, not cn. |  |
| `moduleLoadFailed` | zh-Hant | K | Matches English with exact interpolation; 模組 term fine. Multi-name quoting issue is English-side. |  |
| `moduleLoadFailed` | de | K | Faithful to English, Sie-neutral. With joined or blank names it reads oddly; composition belongs at caller (moduleRefList.ts:73). |  |
| `moduleLoadFailed` | es | K | Faithful to English with interpolation intact; the multi-name and blank-name composition issue is in the caller/English. |  |
| `moduleLoadFailed` | vi | K | Faithful to English, 'mô-đun' consistent with vi.ts; English multi-name/blank-name wording flagged separately. |  |
| `nativePrivateNetworkBlocked` | ko | K | Quoted toggle label exactly matches ko allowPrivateNetworkNative; 로컬 네트워크 consistent with it; meaning matches English. |  |
| `nativePrivateNetworkBlocked` | ja | K | Quoted setting name exactly matches ja allowPrivateNetworkNative label; meaning and consequences preserved. |  |
| `nativePrivateNetworkBlocked` | cn | K | Quoted toggle label matches cn allowPrivateNetworkNative exactly; 私有网络 used consistently across the cn toggle strings. |  |
| `nativePrivateNetworkBlocked` | zh-Hant | K | Quoted toggle text equals the zh-Hant allowPrivateNetworkNative label exactly; 私有網路 consistent throughout that settings group. |  |
| `nativePrivateNetworkBlocked` | de | K | Matches English; quoted toggle label equals de allowPrivateNetworkNative and Erweitert matches the settings page label. |  |
| `nativePrivateNetworkBlocked` | es | K | Matches the es allowPrivateNetworkNative label and advancedSettings label exactly; meaning matches English. |  |
| `nativePrivateNetworkBlocked` | vi | K | Toggle label matches vi allowPrivateNetworkNative exactly; 'mạng riêng tư' used consistently; host interpolation exact. |  |
| `nativeReplyUnreadable` | ko | K | Matches English, {key} and {problem} intact, keeps the 'kept on device' distinction. |  |
| `nativeReplyUnreadable` | ja | K | Matches English incl. kept-on-device statement; {key} and {problem} preserved. |  |
| `nativeReplyUnreadable` | cn | K | Matches English; {key} and {problem} preserved; kept-on-device consequence retained. |  |
| `nativeReplyUnreadable` | zh-Hant | K | Matches English; placeholders {key} and {problem} intact and retention stated. |  |
| `nativeReplyUnreadable` | de | K | Matches English; placeholders {key} and {problem} intact. |  |
| `nativeReplyUnreadable` | es | K | Matches English; {key} and {problem} placeholders intact. |  |
| `nativeReplyUnreadable` | vi | K | Matches English; {key} and {problem} intact; kept-on-device consequence retained. |  |
| `noBlockedRealmCreators` | ko | K | Matches English; short empty state. |  |
| `noBlockedRealmCreators` | ja | K | Matches English; simple empty state. |  |
| `noBlockedRealmCreators` | cn | K | Matches English; 已屏蔽 and 创作者 consistent with blockedRealmCreators. |  |
| `noBlockedRealmCreators` | zh-Hant | K | Matches English; 封鎖 is the standard block term. |  |
| `noBlockedRealmCreators` | de | K | Matches English, no unguaranteed claim. |  |
| `noBlockedRealmCreators` | es | K | Matches English; 'creadores' is the term used for creators. |  |
| `noBlockedRealmCreators` | vi | K | Matches English; empty-state wording is effective. |  |
| `othersUi.libraryUndoOrderFailed` | ko | K | Matches English; 실행 취소 consistent with sibling undo strings. |  |
| `othersUi.libraryUndoOrderFailed` | ja | K | Matches English; makes no cause or state claim. |  |
| `othersUi.libraryUndoOrderFailed` | cn | K | Matches English; 撤销 consistent with other cn undo strings. |  |
| `othersUi.libraryUndoOrderFailed` | zh-Hant | K | Matches English; 復原 is the file's undo term. |  |
| `othersUi.libraryUndoOrderFailed` | de | K | Matches English, makes no cause claim. |  |
| `othersUi.libraryUndoOrderFailed` | es | K | Matches English; states only failure, which is all the app knows. |  |
| `othersUi.libraryUndoOrderFailed` | vi | K | Matches English; no unguaranteed claim. |  |
| `othersUi.libraryUndoOrderRefused` | ko | K | Matches English; 라이브러리 is the term used in libraryUndoOrderRepaired and other library strings. |  |
| `othersUi.libraryUndoOrderRefused` | ja | K | Matches English; ライブラリ is the established term here. |  |
| `othersUi.libraryUndoOrderRefused` | cn | K | Matches English meaning; 角色列表 for library is the character list and certain nothing was written. |  |
| `othersUi.libraryUndoOrderRefused` | zh-Hant | K | Matches English; 角色列表 names the actual object and nothing is claimed beyond English. |  |
| `othersUi.libraryUndoOrderRefused` | de | K | Matches English; Bibliothek is used for the library elsewhere in de. |  |
| `othersUi.libraryUndoOrderRefused` | es | K | Matches English; 'biblioteca' is the same term as English 'library'. |  |
| `othersUi.libraryUndoOrderRefused` | vi | K | Matches English; refusal is certain. |  |
| `othersUi.libraryUndoTrashFailed` | ko | K | Matches English; no claim about partial restore added. |  |
| `othersUi.libraryUndoTrashFailed` | ja | K | Matches English; no unguaranteed claim. |  |
| `othersUi.libraryUndoTrashFailed` | cn | K | Matches English; 垃圾桶 consistent with other cn trash strings. |  |
| `othersUi.libraryUndoTrashFailed` | zh-Hant | K | Matches English; no unguaranteed claim. |  |
| `othersUi.libraryUndoTrashFailed` | de | K | Matches English; Papierkorb is the de term for trash. |  |
| `othersUi.libraryUndoTrashFailed` | es | K | Matches English; no unguaranteed claim about batch state. |  |
| `othersUi.libraryUndoTrashFailed` | vi | K | Matches English; no unguaranteed claim. |  |
| `othersUi.libraryUndoTrashRefused` | ko | R | Ko mirrors awkward English that also covers characters deleted for good; English is the problem, so the pair depends on an English fix. |  |
| `othersUi.libraryUndoTrashRefused` | ja | K | ja matches the English as it stands; English phrasing is awkward and omits the deleted-for-good case (enDefect, suggest 'Can't undo: these ... |  |
| `othersUi.libraryUndoTrashRefused` | cn | K | Faithful to English; awkwardness originates in the English source, which also covers deleted-for-good characters. |  |
| `othersUi.libraryUndoTrashRefused` | zh-Hant | K | Faithful to English; awkwardness is in the English source, not the locale. |  |
| `othersUi.libraryUndoTrashRefused` | de | R | German mirrors awkward English; it also hides the deleted-for-good case. English wording must be fixed first. |  |
| `othersUi.libraryUndoTrashRefused` | es | R | es mirrors awkward English that also hides the deleted-for-good case; English should be reworded first (suggest: Can't undo: these characte... |  |
| `othersUi.libraryUndoTrashRefused` | vi | K | Faithful to English; English awkwardness reported, not a vi defect. |  |
| `othersUi.sidebarItemUndoFailed` | ko | K | Matches English; consistent undo wording. |  |
| `othersUi.sidebarItemUndoFailed` | ja | K | Matches English; no state claim. |  |
| `othersUi.sidebarItemUndoFailed` | cn | K | Matches English; 移除 fits. |  |
| `othersUi.sidebarItemUndoFailed` | zh-Hant | K | Matches English; term consistent with other undo strings. |  |
| `othersUi.sidebarItemUndoFailed` | de | K | Matches English, no cause claim. |  |
| `othersUi.sidebarItemUndoFailed` | es | K | Matches English; 'eliminación' consistent. |  |
| `othersUi.sidebarItemUndoFailed` | vi | K | Matches English; no unguaranteed claim. |  |
| `othersUi.sidebarItemUndoRefused` | ko | K | Matches English, {name} intact. |  |
| `othersUi.sidebarItemUndoRefused` | ja | K | Matches English; {name} preserved in 「」. |  |
| `othersUi.sidebarItemUndoRefused` | cn | K | Matches English; {name} preserved; quote style matches cn file. |  |
| `othersUi.sidebarItemUndoRefused` | zh-Hant | K | Matches English; {name} intact, local 「」 quotes consistent. |  |
| `othersUi.sidebarItemUndoRefused` | de | K | Matches English; {name} intact and German quotes consistent with the file. |  |
| `othersUi.sidebarItemUndoRefused` | es | K | Sibling es strings sidebarItemRemoved/Restored use «{name}» (23 « uses in es.ts); current quoting is locally consistent and matches English... |  |
| `othersUi.sidebarItemUndoRefused` | vi | K | Matches English; {name} intact. |  |
| `partialEdit.matchFailedMessage` | ko | K | Matches English meaning and remedy; wording is effective and the spacing in '사용해주세요' is taste only. |  |
| `partialEdit.matchFailedMessage` | ja | K | Matches English, hedged reasons and remedy preserved. |  |
| `partialEdit.matchFailedMessage` | cn | K | Matches English including the remedy; 局部编辑 consistent with enableBlockPartialEdit. |  |
| `partialEdit.matchFailedMessage` | zh-Hant | A | Sentence lacks closing punctuation, inconsistent with the file's other full sentences; meaning unchanged. | 無法在原始訊息中精確找到這段內容。句子過長或內容重複時可能發生此情況，請改用完整訊息編輯 -> 無法在原始訊息中精確找到這段內容。句子過長或內容重複時可能發生此情況，請改用完整訊息編輯。 |
| `partialEdit.matchFailedMessage` | de | K | Matches English; Sie register consistent, hedged reasons preserved. |  |
| `partialEdit.matchFailedMessage` | es | A | Drops 'this text' from English, leaving no object (meaning drop). Restore only that; keep existing 'Por favor' and 'función' (used elsewher... | No se pudo localizar con precisión en el mensaje original. Esto puede ocurrir con oraciones muy largas o cont... -> No se pudo localizar este texto con precisión en el mensaje original. Esto puede ocurrir con oraciones muy la... |
| `partialEdit.matchFailedMessage` | vi | K | Matches English meaning and remedy; 'Vui lòng' register consistent with surrounding vi errors. |  |
| `partialEdit.matchFailedTitle` | ko | K | Matches English; short title. |  |
| `partialEdit.matchFailedTitle` | ja | K | Short title matching English. |  |
| `partialEdit.matchFailedTitle` | cn | K | Short title matching English; 局部编辑 consistent. |  |
| `partialEdit.matchFailedTitle` | zh-Hant | K | Matches English; 局部編輯 consistent with enableBlockPartialEdit terms. |  |
| `partialEdit.matchFailedTitle` | de | K | Matches English title. |  |
| `partialEdit.matchFailedTitle` | es | K | Matches English; short heading, natural Spanish. |  |
| `partialEdit.matchFailedTitle` | vi | K | Title-case 'Chỉnh sửa Từng phần' matches the term used in enableBlockPartialEdit labels; casing change is taste only. |  |
| `permissionDenied` | ko | K | Matches English meaning; states the known denial. English title case and lack of remedy are style only. |  |
| `permissionDenied` | ja | K | Matches English; states the denial and source accurately. |  |
| `permissionDenied` | cn | K | Conveys the known denial by browser or OS; clear in an alert. |  |
| `permissionDenied` | zh-Hant | K | Matches English meaning; effective as an alert. English title-case is style only. |  |
| `permissionDenied` | de | K | de is sentence case and states the denial correctly; English title case is style only. |  |
| `permissionDenied` | es | K | Matches English meaning; effective as alert, capitalization is a taste matter not being rewritten. |  |
| `permissionDenied` | vi | K | Faithful to English; states denial without extra claims. |  |
| `playground.canvasContextFailed` | ko | K | Matches English; 캔버스 컨텍스트 is the conventional term. Jargon is an English issue, no replacement invented. |  |
| `playground.canvasContextFailed` | ja | K | Faithful to English; short error, standard Canvas term. English jargon 'canvas context' noted for integrator, not a ja defect. |  |
| `playground.canvasContextFailed` | cn | K | Matches English; the jargon problem belongs to the English source, and cn already uses 画布 elsewhere. |  |
| `playground.canvasContextFailed` | zh-Hant | A | Wrong term: 'context' (canvas 2D context) rendered as 內容 (content); 上下文 is correct. English jargon itself unchanged. | 建立畫布內容失敗 -> 建立畫布上下文失敗 |
| `playground.canvasContextFailed` | de | R | German mirrors developer jargon 'canvas context' with no user outcome; English rewrite needed first. |  |
| `playground.canvasContextFailed` | es | R | es faithful, but English 'canvas context' is developer jargon with no user outcome; English rewrite needed first. |  |
| `playground.canvasContextFailed` | vi | K | Faithful to English; English jargon is the issue, not the vi text. |  |
| `pluginBatchTranspileFailed` | ko | K | Matches English, ${message} intact; 트랜스파일 is an established technical term. |  |
| `pluginBatchTranspileFailed` | ja | K | Matches English; ${message} preserved; established terms. |  |
| `pluginBatchTranspileFailed` | cn | K | Matches English; {message} preserved; 转译 is an accepted term. |  |
| `pluginBatchTranspileFailed` | zh-Hant | K | Matches English; {message} intact, 轉譯 and TypeScript kept. |  |
| `pluginBatchTranspileFailed` | de | K | Matches English; {message} intact and API term transpile retained. |  |
| `pluginBatchTranspileFailed` | es | K | Matches English; ${message} intact; 'transpilar' is the established term. |  |
| `pluginBatchTranspileFailed` | vi | K | Matches English; {message} intact; term explained inline. |  |
| `pluginImportModuleBlocked` | ko | K | Matches English including remedy; 임포트 preserved per maintainer term. |  |
| `pluginImportModuleBlocked` | ja | K | Matches English incl. remedy; インポート term consistent with sibling keys. |  |
| `pluginImportModuleBlocked` | cn | K | Matches English including cause, outcome and remedy; 请 before the remedy is standard register. |  |
| `pluginImportModuleBlocked` | zh-Hant | K | Matches English; 匯入 and 外掛 terms consistent; 請 before remedy is standard. |  |
| `pluginImportModuleBlocked` | de | R | Uses du (Behebe, führe), but the whole pluginImport* block (NotReached, SaveUnconfirmed, MemoryStop, TurnOff) uses du; register ruling need... |  |
| `pluginImportModuleBlocked` | es | K | Matches English including remedy; tú register consistent. |  |
| `pluginImportModuleBlocked` | vi | K | Matches English incl. remedy; 'nhập' and 'mô-đun' consistent. |  |
| `pluginImportReasonFolderUnreadable` | ko | K | Matches English; fragment form fits the 'Skipped: ' list. |  |
| `pluginImportReasonFolderUnreadable` | ja | K | Fragment matches English and works before the appended count. |  |
| `pluginImportReasonFolderUnreadable` | cn | K | Matches English; works as a fragment before the appended count. |  |
| `pluginImportReasonFolderUnreadable` | zh-Hant | K | Matches English; fragment works before the appended count. |  |
| `pluginImportReasonFolderUnreadable` | de | K | Matches English fragment; lowercase fits the Skipped list. |  |
| `pluginImportReasonFolderUnreadable` | es | K | Lowercase reason fragment matches English and fits the 'Skipped:' list. |  |
| `pluginImportReasonFolderUnreadable` | vi | K | Lowercase fragment fits 'Skipped: <reason>' composition; matches English. |  |
| `pluginImportReasonNameRefused` | ko | K | Matches English; fragment form fits the list. |  |
| `pluginImportReasonNameRefused` | ja | K | Fragment matches English. |  |
| `pluginImportReasonNameRefused` | cn | K | Matches English; works as an inline reason fragment. |  |
| `pluginImportReasonNameRefused` | zh-Hant | K | Matches English; fragment form suits the Skipped list. |  |
| `pluginImportReasonNameRefused` | de | K | Matches English fragment. |  |
| `pluginImportReasonNameRefused` | es | K | Matches English; lowercase fragment fits the list. |  |
| `pluginImportReasonNameRefused` | vi | K | Lowercase fragment fits composition; matches English. |  |
| `pluginImportReasonPluginUnreadable` | ko | K | Matches English; fragment form fits the list. |  |
| `pluginImportReasonPluginUnreadable` | ja | K | Fragment matches English. |  |
| `pluginImportReasonPluginUnreadable` | cn | K | Matches English; 插件 consistent. |  |
| `pluginImportReasonPluginUnreadable` | zh-Hant | K | Matches English; 外掛 consistent with file. |  |
| `pluginImportReasonPluginUnreadable` | de | K | Matches English fragment; Plugin-Daten term consistent. |  |
| `pluginImportReasonPluginUnreadable` | es | K | Matches English; lowercase fragment fits the list. |  |
| `pluginImportReasonPluginUnreadable` | vi | K | Lowercase fragment fits composition; matches English. |  |
| `pluginImportUndoFailed` | ko | K | Matches English and the 되돌리다 family; one text covering unchanged and partial undo is an English/caller issue, flagged. |  |
| `pluginImportUndoFailed` | ja | K | Matches English; one shared text covers unchanged and partial undo, an English-side limitation flagged for the integrator. |  |
| `pluginImportUndoFailed` | cn | K | Matches English; one text covers unchanged and partial undo states, an English ambiguity to report, not a cn defect. |  |
| `pluginImportUndoFailed` | zh-Hant | K | Matches English and 復原 terminology; shared-branch ambiguity (nothing undone vs partly reverted) is English-side, reported. |  |
| `pluginImportUndoFailed` | de | K | Matches English and makes no state claim; consistent with pluginImportUndone wording. |  |
| `pluginImportUndoFailed` | es | K | Matches English; shared by several states but states only failure. |  |
| `pluginImportUndoFailed` | vi | K | Matches English; generic text neutral across the three states; English limitation reported. |  |
| `pluginSettingsFile.exportFailed` | ko | K | Matches English, {error} intact. |  |
| `pluginSettingsFile.exportFailed` | ja | K | Matches English; {error} preserved; colon style matches neighbours. |  |
| `pluginSettingsFile.exportFailed` | cn | K | Matches English; {error} preserved. |  |
| `pluginSettingsFile.exportFailed` | zh-Hant | K | Matches English; {error} intact; 設定檔 term fine. |  |
| `pluginSettingsFile.exportFailed` | de | K | Matches English; {error} intact. |  |
| `pluginSettingsFile.exportFailed` | es | K | Matches English; {error} intact. |  |
| `pluginSettingsFile.exportFailed` | vi | K | Matches English; {error} intact. |  |
| `pluginSettingsFile.reloadFailed` | ko | A | English changed from 'saved' to 'applied'; {error} kept. | 설정은 저장했지만 플러그인을 다시 불러오지 못했습니다: {error} -> 설정은 적용했지만 플러그인을 다시 불러오지 못했습니다: {error} |
| `pluginSettingsFile.reloadFailed` | ja | A | New English says 'applied' not 'saved' (save unverified); {error} kept. | 設定は保存されましたが、プラグインの再読み込みに失敗しました：{error} -> 設定は適用されましたが、プラグインの再読み込みに失敗しました：{error} |
| `pluginSettingsFile.reloadFailed` | cn | A | English changed: 'saved' becomes 'applied'; {error} kept. | 设置已保存，但重新加载插件失败：{error} -> 设置已应用，但重新加载插件失败：{error} |
| `pluginSettingsFile.reloadFailed` | zh-Hant | A | New English says 'applied', not 'saved'; {error} kept. | 設定已儲存，但重新載入外掛失敗：{error} -> 設定已套用，但重新載入外掛失敗：{error} |
| `pluginSettingsFile.reloadFailed` | de | A | English changed from 'saved' to 'applied'; {error} kept. | Die Einstellungen wurden gespeichert, aber das Neuladen der Plugins ist fehlgeschlagen: {error} -> Die Einstellungen wurden übernommen, aber das Neuladen der Plugins ist fehlgeschlagen: {error} |
| `pluginSettingsFile.reloadFailed` | es | A | English changed from saved to applied; locale must match, {error} kept. | Los ajustes se guardaron, pero falló la recarga de los plugins: {error} -> Los ajustes se aplicaron, pero falló la recarga de los plugins: {error} |
| `pluginSettingsFile.reloadFailed` | vi | A | English changed from saved to applied; {error} kept. | Đã lưu cài đặt, nhưng tải lại các plugin thất bại: {error} -> Cài đặt đã được áp dụng, nhưng tải lại các plugin thất bại: {error} |
| `pluginsPage.resultFailed` | ko | K | Matches English; count is a number, Korean needs no plural form. |  |
| `pluginsPage.resultFailed` | ja | K | Matches English; count is 件 so no plural issue, no unguaranteed claim. |  |
| `pluginsPage.resultFailed` | cn | K | Matches English; count and names preserved, no unguaranteed claim. |  |
| `pluginsPage.resultFailed` | zh-Hant | K | Matches English; count and names placeholders intact, no unguaranteed claim. |  |
| `pluginsPage.resultFailed` | de | A | Plural hack 'konnte(n)' (MC-5631); count is a number of plugins, so use a verb-free form valid for any count. | {count} konnte(n) nicht geprüft werden: {names} -> Prüfung fehlgeschlagen ({count}): {names} |
| `pluginsPage.resultFailed` | es | A | Plural form: {count} is a bare number, so singular 'No se pudo comprobar 3' disregards plural; count-neutral wording avoids it. | No se pudo comprobar {count}: {names} -> Comprobación fallida ({count}): {names} |
| `pluginsPage.resultFailed` | vi | K | Matches English including its bare {count}; adding a noun would be a taste rewrite. |  |
| `pluginsPage.settingsUndoFailed` | ko | K | Matches English, claims no unknown outcome. |  |
| `pluginsPage.settingsUndoFailed` | ja | K | Matches English, states only the failure. |  |
| `pluginsPage.settingsUndoFailed` | cn | K | Matches English; states only the failure. |  |
| `pluginsPage.settingsUndoFailed` | zh-Hant | K | Matches English; 還原 consistent with plugin restored strings. |  |
| `pluginsPage.settingsUndoFailed` | de | K | Matches English, Sie-neutral, no unguaranteed claim. |  |
| `pluginsPage.settingsUndoFailed` | es | K | Matches English; makes no unguaranteed claim. |  |
| `pluginsPage.settingsUndoFailed` | vi | K | Matches English, claims no unknown cause. |  |
| `pluginsPage.starterFailed` | ko | K | Matches English; no cause claimed. |  |
| `pluginsPage.starterFailed` | ja | K | Matches English; no cause claimed. |  |
| `pluginsPage.starterFailed` | cn | K | Matches English; 入门模板 is an established term. |  |
| `pluginsPage.starterFailed` | zh-Hant | K | Matches English; no cause claimed. |  |
| `pluginsPage.starterFailed` | de | K | Matches English; Starter-Vorlage is a clear term. |  |
| `pluginsPage.starterFailed` | es | K | Matches English; cause not claimed; 'plantilla inicial' is understandable. |  |
| `pluginsPage.starterFailed` | vi | K | Matches English; 'mẫu khởi đầu' is an effective rendering of starter template. |  |
| `pluginsPage.undoFailed` | ko | K | Matches English, no unguaranteed claim. |  |
| `pluginsPage.undoFailed` | ja | K | Matches English; effective toast text. |  |
| `pluginsPage.undoFailed` | cn | K | Matches English; no unguaranteed claim. |  |
| `pluginsPage.undoFailed` | zh-Hant | K | Matches English; 還原/外掛 consistent with pluginsPage.restored. |  |
| `pluginsPage.undoFailed` | de | K | Matches English, effective. |  |
| `pluginsPage.undoFailed` | es | K | Matches English; no unguaranteed claim. |  |
| `pluginsPage.undoFailed` | vi | K | Matches English; no unguaranteed claim. |  |
| `pluginsPage.updateFailed` | ko | K | Matches English; {name} kept, quoting preserved. |  |
| `pluginsPage.updateFailed` | ja | K | Matches English; {name} preserved, 「」 quoting is local convention. |  |
| `pluginsPage.updateFailed` | cn | K | Matches English; placeholder and quotes intact. |  |
| `pluginsPage.updateFailed` | zh-Hant | K | Matches English; name placeholder preserved. |  |
| `pluginsPage.updateFailed` | de | K | Matches English, placeholder intact. |  |
| `pluginsPage.updateFailed` | es | K | Matches English, placeholder and quotes intact. |  |
| `pluginsPage.updateFailed` | vi | K | Matches English, {name} and quotes preserved. |  |
| `presetDeleteStoreFailed` | ko | K | Matches English; keeps the Recently deleted failure and the permanent-delete question. |  |
| `presetDeleteStoreFailed` | ja | K | Matches English and keeps permanent-delete decision; term 「最近削除した項目」 consistent with presetRecentlyDeleted. |  |
| `presetDeleteStoreFailed` | cn | K | Matches English, keeps the permanent-delete question and the Recently deleted distinction. |  |
| `presetDeleteStoreFailed` | zh-Hant | A | Term consistency: preset object is 預設集 in neighbouring preset-keep strings (presetTrashInList, presetRestored); 預設 is the slash-kind word. | 無法將此預設移至「最近刪除」。要永久刪除嗎？ -> 無法將此預設集移至「最近刪除」。要永久刪除嗎？ |
| `presetDeleteStoreFailed` | de | K | Matches English; question preserves the permanent-delete consequence and the 'Zuletzt gelöscht' name. |  |
| `presetDeleteStoreFailed` | es | K | Matches English; 'Eliminados recientemente' matches presetRecentlyDeleted; permanent loss question kept. |  |
| `presetDeleteStoreFailed` | vi | K | Matches English; 'Đã xóa gần đây' agrees with presetRecentlyDeleted and presetTrashGone; question keeps the permanent-delete consequence. |  |
| `presetImportPointsFailed` | ko | K | Matches English consequence and the apply-anyway question. |  |
| `presetImportPointsFailed` | ja | K | Matches English; states failure and the decision to proceed. |  |
| `presetImportPointsFailed` | cn | K | Matches English; consequence and choice preserved, 还原点 consistent. |  |
| `presetImportPointsFailed` | zh-Hant | K | Matches English, 預設集 and 還原點 consistent, consequence and choice preserved. |  |
| `presetImportPointsFailed` | de | K | Matches English, keeps the apply-anyway decision. |  |
| `presetImportPointsFailed` | es | K | Matches English and keeps the confirm consequence; terms consistent. |  |
| `presetImportPointsFailed` | vi | K | Matches English; consent question to apply anyway is preserved. |  |
| `presetKeepUnavailable` | ko | K | Matches English; ko mirrors 'right now' as the English does. |  |
| `presetKeepUnavailable` | ja | K | Matches English; English 'right now' is slightly off for a list read error but ja is faithful. |  |
| `presetKeepUnavailable` | cn | K | Matches English; wording is neutral enough for the mapped reasons. |  |
| `presetKeepUnavailable` | zh-Hant | K | Matches English; term consistent. English 'right now' also covers read failure, minor. |  |
| `presetKeepUnavailable` | de | K | Matches English; 'derzeit' mirrors 'right now'. English issue noted. |  |
| `presetKeepUnavailable` | es | K | Matches English; accurate enough for the shared reasons. |  |
| `presetKeepUnavailable` | vi | K | Matches English; 'Hiện' mirrors 'right now'. |  |
| `presetKeepUnreadable` | ko | A | New English states only that the format is unreadable; current ko asserts 'newer version' cause. | 이 기기의 복원 지점은 더 새로운 버전의 앱에서 저장되어 여기서 변경할 수 없습니다. -> 이 기기의 복원 지점은 이 버전에서 읽을 수 없는 형식이라 여기서 변경할 수 없습니다. |
| `presetKeepUnreadable` | ja | A | English changed: cause is now unreadable format, not 'newer version'; old ja asserted newer version. | この端末の復元ポイントは新しいバージョンのアプリで保存されたため、ここでは変更できません。 -> この端末の復元ポイントはこのバージョンでは読み取れない形式のため、ここでは変更できません。 |
| `presetKeepUnreadable` | cn | A | English changed: states unreadable format instead of unverified 'newer version' cause; cn must follow new English. | 此设备上的还原点由较新版本的应用保存，无法在此更改。 -> 此设备上的还原点所用格式在此版本中无法读取，因此无法在此更改。 |
| `presetKeepUnreadable` | zh-Hant | A | Locale asserts 'newer version'; new English says only that the format is unreadable. Must match new English. | 此裝置上的還原點由較新版本的應用程式儲存，無法在此變更。 -> 此裝置上的還原點採用此版本無法讀取的格式，因此無法在此變更。 |
| `presetKeepUnreadable` | de | A | New English drops the 'newer version' claim; German must say unreadable format. | Die Wiederherstellungspunkte auf diesem Gerät wurden von einer neueren App-Version gespeichert und können hie... -> Die Wiederherstellungspunkte auf diesem Gerät liegen in einem Format, das diese Version nicht lesen kann, dah... |
| `presetKeepUnreadable` | es | A | English changed: states unreadable format, not 'newer version'; current es asserts the old cause. | Los puntos de restauración de este dispositivo los guardó una versión más reciente de la app y no se pueden c... -> Los puntos de restauración de este dispositivo están en un formato que esta versión no puede leer, así que no... |
| `presetKeepUnreadable` | vi | A | English changed: states unreadable format, not 'newer version'; current vi asserts the dropped cause. | Các điểm khôi phục trên thiết bị này được lưu bởi phiên bản ứng dụng mới hơn và không thể thay đổi ở đây. -> Các điểm khôi phục trên thiết bị này ở định dạng mà phiên bản này không đọc được, nên không thể thay đổi ở đâ... |
| `presetRestorePointSaveFailed` | ko | K | Matches English, no cause claimed. |  |
| `presetRestorePointSaveFailed` | ja | K | Matches English; no cause claimed. |  |
| `presetRestorePointSaveFailed` | cn | K | Matches English; no extra claim. |  |
| `presetRestorePointSaveFailed` | zh-Hant | K | Matches English; 儲存還原點 consistent with presetRestorePointSave. |  |
| `presetRestorePointSaveFailed` | de | K | Matches English, effective. |  |
| `presetRestorePointSaveFailed` | es | K | Matches English; no unguaranteed claim. |  |
| `presetRestorePointSaveFailed` | vi | K | Matches English, no unguaranteed claim. |  |
| `providerPermissionDenied` | ko | K | Matches English; term 제공자 is consistent with the plugin-provider sense. |  |
| `providerPermissionDenied` | ja | K | Matches English; プロバイダ is the established ja term for provider. |  |
| `providerPermissionDenied` | cn | K | Matches English; 服务商 acceptable for plugin model provider. |  |
| `providerPermissionDenied` | zh-Hant | K | Matches English; 模型供應商 names the plugin model provider correctly. |  |
| `providerPermissionDenied` | de | K | Matches English; 'Anbieter' is the established term in the plugin context. |  |
| `providerPermissionDenied` | es | K | Faithful to English; natural wording consistent with plugin permission strings. |  |
| `providerPermissionDenied` | vi | K | Matches English; 'nhà cung cấp' of the plugin is accurate for the plugin model provider. |  |
| `realmCreatorBlocked` | ko | K | Matches English; known cause stated. |  |
| `realmCreatorBlocked` | ja | K | Matches English; known cause stated. |  |
| `realmCreatorBlocked` | cn | K | Matches English; 创作者 consistent with the success key. |  |
| `realmCreatorBlocked` | zh-Hant | K | Matches English; cause is known (local block list), nothing opened. |  |
| `realmCreatorBlocked` | de | K | Matches English, effective. |  |
| `realmCreatorBlocked` | es | K | Matches English; known cause stated correctly. |  |
| `realmCreatorBlocked` | vi | K | Matches English; states the known cause and outcome. |  |
| `realmCreatorBlockedSuccess` | ko | K | Matches English. |  |
| `realmCreatorBlockedSuccess` | ja | K | Matches English; short confirmation. |  |
| `realmCreatorBlockedSuccess` | cn | K | Matches English; short confirmation. |  |
| `realmCreatorBlockedSuccess` | zh-Hant | K | Matches English; 封鎖 consistent. |  |
| `realmCreatorBlockedSuccess` | de | K | Matches English, minimal. |  |
| `realmCreatorBlockedSuccess` | es | K | Matches English; short success confirmation. |  |
| `realmCreatorBlockedSuccess` | vi | K | Matches English; 'người sáng tạo' is the term used for creator elsewhere in vi. |  |
| `replyErrorChatLabel` | ko | K | Pure placeholder pattern identical to English. |  |
| `replyErrorChatLabel` | ja | K | Pure label with {name} and {chat} preserved; same pattern as English. |  |
| `replyErrorChatLabel` | cn | K | Label template with intact placeholders; names are often Latin so the half-width colon reads fine. |  |
| `replyErrorChatLabel` | zh-Hant | K | Label template with both placeholders; punctuation style matches other zh-Hant strings. |  |
| `replyErrorChatLabel` | de | K | Placeholder-only label identical in structure to English. |  |
| `replyErrorChatLabel` | es | K | Pure '{name}: {chat}' label; punctuation correct for es. |  |
| `replyErrorChatLabel` | vi | K | Placeholders only; separator matches the English. |  |
| `replyFailedElsewhere` | ko | K | Matches English; the reconcile 'done but unreadable' use is an English-side inference. |  |
| `replyFailedElsewhere` | ja | K | Matches English; 失敗しました is a plain outcome statement. |  |
| `replyFailedElsewhere` | cn | K | Matches English; placeholder intact. |  |
| `replyFailedElsewhere` | zh-Hant | K | Matches English; name placeholder preserved. Reconcile 'failed' inference is an English-side matter. |  |
| `replyFailedElsewhere` | de | K | Matches English and sibling replyStoppedElsewhere phrasing. |  |
| `replyFailedElsewhere` | es | K | Matches English, placeholder intact. |  |
| `replyFailedElsewhere` | vi | K | Matches English; {name} preserved. |  |
| `replyNotificationsBlocked` | ko | R | ko matches English, but English asserts an Android-settings cause the host does not report; English must change first. |  |
| `replyNotificationsBlocked` | ja | K | Matches unchanged English and the control; cause wording is an English-side matter (reported as enDefect), not a ja defect. |  |
| `replyNotificationsBlocked` | cn | K | Matches English as it stands; English cause claim (Android settings) is an English-side issue for the integrator. |  |
| `replyNotificationsBlocked` | zh-Hant | K | Matches unchanged English; cause wording is an English-side issue (host reports only enabled=false), flagged for the integrator. |  |
| `replyNotificationsBlocked` | de | K | Matches English; du matches adjacent replyNotificationsHelp on the same switch. English cause wording is an enDefect, not a locale fault. |  |
| `replyNotificationsBlocked` | es | K | Faithful to English as it stands; English asserts Android-settings cause the host does not verify (enDefect). |  |
| `replyNotificationsBlocked` | vi | K | Matches English as it stands. English asserts the Android-settings cause though the host reports only enabled=false; flag to integrator. |  |
| `restoreAssetRefusedTooLarge` | ko | K | Matches English, keeps partial-asset and database-unchanged distinctions; terms match ko file. |  |
| `restoreAssetRefusedTooLarge` | ja | K | Matches English including partial-completion and database-unchanged distinctions; ${name} preserved. |  |
| `restoreAssetRefusedTooLarge` | cn | K | Matches English incl. partial-completion and database-unchanged distinctions; ${name} intact. |  |
| `restoreAssetRefusedTooLarge` | zh-Hant | K | Matches English incl. partial-add and database-unchanged distinctions; 復原 matches sibling backup-restore strings. |  |
| `restoreAssetRefusedTooLarge` | de | K | Keeps all consequences (stopped, assets possibly added, database unchanged); Kaltlager and Sie consistent with restore strings. |  |
| `restoreAssetRefusedTooLarge` | es | K | Matches English incl. partial-completion and unchanged-database distinction; 'recurso' and 'almacenamiento frío' consistent with locale. |  |
| `restoreAssetRefusedTooLarge` | vi | K | Matches English, keeps partial-replacement and database-unchanged distinctions; ${name} preserved. |  |
| `returnCSSError` | ko | K | Short conventional label matching English; no rule applies. |  |
| `returnCSSError` | ja | K | Matches English label; settings label, no context-free better term without a taste rewrite. |  |
| `returnCSSError` | cn | K | Short settings label matching English; conventional term. |  |
| `returnCSSError` | zh-Hant | K | Short label matching English; effective. |  |
| `returnCSSError` | de | K | Matches English label; imperative checkbox label is conventional. |  |
| `returnCSSError` | es | K | Both forms mean the same for a checkbox label; imperative versus participle is taste only, no ui-copy rule applies. |  |
| `returnCSSError` | vi | K | Matches English label; short conventional term. |  |
| `rtbExportRefusedReadOnly` | ko | K | Matches English and keeps ${bin} interpolation and remedy. |  |
| `rtbExportRefusedReadOnly` | ja | K | Matches English; ${bin} preserved, outcome and remedy kept. |  |
| `rtbExportRefusedReadOnly` | cn | K | Matches English; ${bin} intact, remedy preserved, 请 is standard register. |  |
| `rtbExportRefusedReadOnly` | zh-Hant | K | Matches English; interpolation preserved, 請 before remedy is standard. |  |
| `rtbExportRefusedReadOnly` | de | K | Matches English, Sie register fits backup flow, interpolation intact. |  |
| `rtbExportRefusedReadOnly` | es | K | Matches English; 'respaldo' consistent with saveBackupLocal; interpolation intact. |  |
| `rtbExportRefusedReadOnly` | vi | K | Matches English; ${bin} and quotes preserved, remedy kept. |  |
| `rtbExportUnavailable` | ko | K | Matches English and keeps ${bin} interpolation and remedy. |  |
| `rtbExportUnavailable` | ja | K | Matches English; ${bin} preserved, remedy kept. |  |
| `rtbExportUnavailable` | cn | K | Matches English; ${bin} intact, remedy preserved. |  |
| `rtbExportUnavailable` | zh-Hant | K | Matches English; interpolation preserved. |  |
| `rtbExportUnavailable` | de | K | Matches English, interpolation intact. |  |
| `rtbExportUnavailable` | es | K | Matches English; interpolation and remedy intact. |  |
| `rtbExportUnavailable` | vi | K | Matches English; ${bin} and remedy preserved. |  |
| `rtbRestoreLineSideFailed` | ko | A | New English drops 'kept on this device'; current ko overclaims for cleared or partly emptied stores. | (names) => '- 이 기기에 보관 중이며 완전히 기록하지 못한 데이터: ${names.join(', ')}' -> (names: string[]) => '- 완전히 기록하지 못한 데이터: ${names.join(', ')}' |
| `rtbRestoreLineSideFailed` | ja | A | English changed: 'kept on this device' dropped; ja must not claim data was kept. | (names) => '- この端末に保持され、完全には書き込めなかったデータ：${names.join(', ')}' -> (names: string[]) => '- 完全には書き込めなかったデータ：${names.join(', ')}' |
| `rtbRestoreLineSideFailed` | cn | A | English changed: dropped 'kept on this device' claim; cn must drop 保留在此设备上. | (names) => '- 保留在此设备上、未能完整写入的数据：${names.join(', ')}' -> (names: string[]) => '- 未能完整写入的数据：${names.join(', ')}' |
| `rtbRestoreLineSideFailed` | zh-Hant | A | New English drops 'Data kept on this device', which overclaims after cleared stores; interpolation and signature unchanged. | (names) => '- 保留在此裝置上、未能完整寫入的資料：${names.join(', ')}' -> (names: string[]) => '- 未能完整寫入：${names.join(', ')}' |
| `rtbRestoreLineSideFailed` | de | A | New English drops the untrue 'kept on this device' claim; German must match the shorter text. | (names) => '- Auf diesem Gerät gespeicherte Daten, die nicht vollständig geschrieben werden konnten: ${names.... -> (names: string[]) => '- Nicht vollständig geschrieben: ${names.join(', ')}' |
| `rtbRestoreLineSideFailed` | es | A | English changed: drops 'kept on this device' claim; es must follow. | (names) => '- Datos guardados en este dispositivo que no se pudieron escribir por completo: ${names.join(', '... -> (names: string[]) => '- No se pudieron escribir por completo: ${names.join(', ')}' |
| `rtbRestoreLineSideFailed` | vi | A | English changed: 'kept on this device' dropped; vi must not claim data was kept. Interpolation unchanged. | (names) => '- Dữ liệu được giữ trên thiết bị này nhưng không thể ghi đầy đủ: ${names.join(', ')}' -> (names: string[]) => '- Không thể ghi đầy đủ: ${names.join(', ')}' |
| `sbError` | ko | A | New English drops 'from this text'; ko must stop blaming the text. | 이 텍스트로는 미리보기를 만들 수 없습니다 -> 미리보기를 만들 수 없습니다 |
| `sbError` | ja | A | English changed: 'from this text' removed; ja must no longer blame the text. | このテキストからプレビューを作成できませんでした -> プレビューを作成できませんでした |
| `sbError` | cn | A | English changed: 'from this text' removed; cn must not blame the text. | 无法用此文本生成预览 -> 无法生成预览 |
| `sbError` | zh-Hant | A | New English drops 'from this text'; locale still blames the text. | 無法用此文字產生預覽 -> 無法產生預覽 |
| `sbError` | de | A | New English no longer blames the text; German must drop 'Aus diesem Text'. | Aus diesem Text konnte keine Vorschau erstellt werden -> Die Vorschau konnte nicht erstellt werden |
| `sbError` | es | A | English changed: 'from this text' removed; es still blames the text. | No se pudo crear la vista previa a partir de este texto -> No se pudo crear la vista previa |
| `sbError` | vi | A | English changed: 'from this text' removed; vi must not blame the text. | Không thể tạo phần xem trước từ văn bản này -> Không thể tạo phần xem trước |
| `settingsShellHkUndoFailed` | ko | K | Matches English, no unknown outcome claimed. |  |
| `settingsShellHkUndoFailed` | ja | K | Matches English. |  |
| `settingsShellHkUndoFailed` | cn | K | Matches English; no unguaranteed claim. |  |
| `settingsShellHkUndoFailed` | zh-Hant | K | Matches English; 復原 consistent with settingsShellHkUndone. |  |
| `settingsShellHkUndoFailed` | de | K | Matches English, effective. |  |
| `settingsShellHkUndoFailed` | es | K | Matches English; 'atajo' term consistent. |  |
| `settingsShellHkUndoFailed` | vi | K | Matches English, no unguaranteed claim. |  |
| `settingsShellHkUndoRefused` | ko | A | New English is generic ('changed since'); ko no longer says the shortcut changed again. | 단축키가 다시 바뀌어서 되돌리지 않았어요 -> 그 사이 변경되어 되돌리지 않았어요 |
| `settingsShellHkUndoRefused` | ja | A | English changed to 'This has changed since'; ja 'shortcut changed again' no longer matches. | ショートカットが再度変更されたため、元に戻しませんでした -> その後に変更があったため、元に戻しませんでした |
| `settingsShellHkUndoRefused` | cn | A | English changed to 'This has changed since'; cn no longer says the shortcut changed again. | 快捷键已再次更改，因此未撤销 -> 此内容之后已有更改，因此未撤销 |
| `settingsShellHkUndoRefused` | zh-Hant | A | New English says 'This has changed since', not 'shortcut changed again'; must match for preset-slot refusals. | 快速鍵已再次變更，因此未復原 -> 此項目之後已變更，因此未復原 |
| `settingsShellHkUndoRefused` | de | A | New English generalizes beyond 'shortcut changed again' (deleted preset case); German must follow. | Das Tastenkürzel wurde erneut geändert, daher wurde nichts rückgängig gemacht -> Das hat sich seitdem geändert, daher wurde nichts rückgängig gemacht |
| `settingsShellHkUndoRefused` | es | A | English changed to 'This has changed since'; es still says the shortcut changed again. | El atajo volvió a cambiar, así que no se deshizo nada -> Esto cambió desde entonces, así que no se deshizo nada |
| `settingsShellHkUndoRefused` | vi | A | English changed: generic 'This has changed since' covers shortcut and preset-slot undo; nothing undone kept. | Phím tắt đã được đổi lại, nên không hoàn tác -> Mục này đã thay đổi kể từ đó, nên không có gì được hoàn tác |
| `settingsShellInputBlockEdit` | ko | K | Short label matching English. |  |
| `settingsShellInputBlockEdit` | ja | K | Matches English label. |  |
| `settingsShellInputBlockEdit` | cn | K | Matches English; short toggle label. |  |
| `settingsShellInputBlockEdit` | zh-Hant | K | Matches English; short label, terms consistent. |  |
| `settingsShellInputBlockEdit` | de | K | Matches English; infinitive label style matches neighbours. |  |
| `settingsShellInputBlockEdit` | es | K | Matches English label; short and effective. |  |
| `settingsShellInputBlockEdit` | vi | K | Matches English toggle label; 'Di chuột' is the standard term. |  |
| `settingsShellInputBlockEditHint` | ko | K | Matches English; register consistent with other 해요체 hints. |  |
| `settingsShellInputBlockEditHint` | ja | K | Matches English; polite descriptive register consistent. |  |
| `settingsShellInputBlockEditHint` | cn | K | Matches English; clear hint. |  |
| `settingsShellInputBlockEditHint` | zh-Hant | K | Matches English. |  |
| `settingsShellInputBlockEditHint` | de | K | Matches English; du register matches surrounding settingsShellInput hints. |  |
| `settingsShellInputBlockEditHint` | es | K | Matches English; tú register consistent with locale. |  |
| `settingsShellInputBlockEditHint` | vi | K | Matches English hint. |  |
| `settingsShellInputBlockEditTouch` | ko | K | Matches English; short note. |  |
| `settingsShellInputBlockEditTouch` | ja | K | Matches English; short note. |  |
| `settingsShellInputBlockEditTouch` | cn | K | Matches English; short note. |  |
| `settingsShellInputBlockEditTouch` | zh-Hant | K | Matches English; short note. |  |
| `settingsShellInputBlockEditTouch` | de | K | Matches English, short note. |  |
| `settingsShellInputBlockEditTouch` | es | K | Matches English; 'ratón' is standard. |  |
| `settingsShellInputBlockEditTouch` | vi | K | Matches English short note. |  |
| `settingsShellInputInlayError` | ko | K | Matches English label. |  |
| `settingsShellInputInlayError` | ja | K | Matches English label. |  |
| `settingsShellInputInlayError` | cn | K | Matches English; short label. |  |
| `settingsShellInputInlayError` | zh-Hant | K | Matches English label. |  |
| `settingsShellInputInlayError` | de | K | Matches English and existing term 'im Chat anzeigen'. |  |
| `settingsShellInputInlayError` | es | K | Matches English toggle label. |  |
| `settingsShellInputInlayError` | vi | K | Matches English label; 'cuộc trò chuyện' is the local term for chat. |  |
| `settingsShellInputInlayErrorHint` | ko | K | The added '켜면' is accurate for a toggle hint and adds no claim beyond the effect. |  |
| `settingsShellInputInlayErrorHint` | ja | K | Matches English; no added condition. |  |
| `settingsShellInputInlayErrorHint` | cn | K | Matches English; no state condition added. |  |
| `settingsShellInputInlayErrorHint` | zh-Hant | K | Matches English; no added condition. |  |
| `settingsShellInputInlayErrorHint` | de | K | Matches English, effective. |  |
| `settingsShellInputInlayErrorHint` | es | K | Matches English; no added condition (unlike ko). |  |
| `settingsShellInputInlayErrorHint` | vi | K | Matches English; no 'when on' condition added. |  |
| `settingsShellNotificationDenied` | ko | K | Matches English; the app only reports denied status. |  |
| `settingsShellNotificationDenied` | ja | K | Matches English; state and remedy kept. |  |
| `settingsShellNotificationDenied` | cn | K | Matches English; 请 before remedy is standard register. |  |
| `settingsShellNotificationDenied` | zh-Hant | K | Matches English; 請 before remedy is standard register. |  |
| `settingsShellNotificationDenied` | de | K | Sie matches the file's dominant register and the neighbouring settingsShell keys; matches English. du on reply-notification keys is a separ... |  |
| `settingsShellNotificationDenied` | es | K | Matches English; 'Bloqueadas' agrees with sibling 'Permitidas' status wording. |  |
| `settingsShellNotificationDenied` | vi | K | Matches English; imperative 'Hãy' is standard remedy register. |  |
| `settingsShellPersonaUndoFailed` | ko | K | Matches English, no unknown outcome claimed. |  |
| `settingsShellPersonaUndoFailed` | ja | K | Matches English; ペルソナ term not needed here. |  |
| `settingsShellPersonaUndoFailed` | cn | K | Matches English; no unguaranteed claim. |  |
| `settingsShellPersonaUndoFailed` | zh-Hant | K | Matches English; 復原 consistent with undo strings. |  |
| `settingsShellPersonaUndoFailed` | de | K | Matches English, effective. |  |
| `settingsShellPersonaUndoFailed` | es | K | Matches English; no unguaranteed claim. |  |
| `settingsShellPersonaUndoFailed` | vi | K | Matches English, no unguaranteed claim. |  |
| `settingsShellPersonaUndoRefused` | ko | K | Matches English; 페르소나 is the ko file's term. |  |
| `settingsShellPersonaUndoRefused` | ja | K | Matches English; ペルソナ is the established ja term for persona. |  |
| `settingsShellPersonaUndoRefused` | cn | K | Matches English; 人设 is the file's persona term. |  |
| `settingsShellPersonaUndoRefused` | zh-Hant | K | Matches English; 人設 consistent with persona strings. |  |
| `settingsShellPersonaUndoRefused` | de | K | Matches English; Persona term consistent. |  |
| `settingsShellPersonaUndoRefused` | es | K | Matches English; 'persona' matches the locale's persona term. |  |
| `settingsShellPersonaUndoRefused` | vi | K | Matches English; 'persona' is the vi UI term. |  |
| `showErrorDetails` | ko | K | Matches English and pairs consistently with hideErrorDetails (오류 세부사항 숨기기). |  |
| `showErrorDetails` | ja | K | Matches English button label; effective. |  |
| `showErrorDetails` | cn | K | Matches English; short button label. |  |
| `showErrorDetails` | zh-Hant | K | Matches English; effective button label. |  |
| `showErrorDetails` | de | K | Matches English; sentence case fits. |  |
| `showErrorDetails` | es | K | Casing is taste; sibling hideErrorDetails stays title case, so an edit breaks the pair. Skill forbids mass-converting casing. |  |
| `showErrorDetails` | vi | K | Matches English; sentence case suits the button. |  |
| `sidebarUi.modelsFetchError` | ko | R | no call site: {:catch} is unreachable because getFishSpeechModels never rejects; dead string. |  |
| `sidebarUi.modelsFetchError` | ja | K | Matches English; dead string (catch branch unreachable), no edit warranted. |  |
| `sidebarUi.modelsFetchError` | cn | R | no call site: {:catch} unreachable because getFishSpeechModels never rejects; dead string, text matches English. |  |
| `sidebarUi.modelsFetchError` | zh-Hant | R | no call site: {:catch} unreachable because getFishSpeechModels never rejects; dead string, text matches English. |  |
| `sidebarUi.modelsFetchError` | de | R | no call site: the {:catch} is unreachable because getFishSpeechModels never rejects; locale text matches English. |  |
| `sidebarUi.modelsFetchError` | es | R | no call site: {:catch} unreachable because getFishSpeechModels never rejects; dead string, text matches English. |  |
| `sidebarUi.modelsFetchError` | vi | K | Correct 'mô hình' term; dead string since the catch branch is unreachable, so no copy work. |  |
| `slashCustomBadgeUnreadable` | ko | K | Short badge matching English. |  |
| `slashCustomBadgeUnreadable` | ja | K | Matches English badge; short. |  |
| `slashCustomBadgeUnreadable` | cn | K | Matches English; short badge. |  |
| `slashCustomBadgeUnreadable` | zh-Hant | K | Matches English; short badge. |  |
| `slashCustomBadgeUnreadable` | de | K | Matches English, short badge. |  |
| `slashCustomBadgeUnreadable` | es | K | Matches English; short badge consistent with sibling badges. |  |
| `slashCustomBadgeUnreadable` | vi | K | Matches English short badge. |  |
| `slashCustomListUnreadable` | ko | K | Matches English, keeps kept-as-is and not-editable distinctions. |  |
| `slashCustomListUnreadable` | ja | K | Matches English including kept-unchanged and not-editable distinctions. |  |
| `slashCustomListUnreadable` | cn | K | Matches English incl. kept-unchanged and not-editable distinctions. |  |
| `slashCustomListUnreadable` | zh-Hant | K | Matches English incl. kept-as-is and not-editable distinction. |  |
| `slashCustomListUnreadable` | de | K | Matches English incl. kept-unchanged and not-editable outcome; du consistent with slashCustom block. |  |
| `slashCustomListUnreadable` | es | K | Matches English incl. kept-unchanged and not-editable distinction; 'comandos' consistent. |  |
| `slashCustomListUnreadable` | vi | K | Matches English; keeps the 'kept as is, not editable' distinction. |  |
| `slashFailAmbiguous` | ko | K | Matches English, interpolations intact. |  |
| `slashFailAmbiguous` | ja | K | Matches English; interpolations preserved, remedy kept. |  |
| `slashFailAmbiguous` | cn | A | Half-width colon in Chinese text; neighbouring slash strings use full-width punctuation (inconsistent punctuation). | (name, list) => '"${name}" 匹配多项:${list}。请多输入一些名称。' -> (name: string, list: string) => '"${name}" 匹配多项：${list}。请多输入一些名称。' |
| `slashFailAmbiguous` | zh-Hant | A | Punctuation: half-width colon after Chinese; zh-Hant is about 95% full-width, and sibling slashFailCustomLimit uses full-width. Interpolati... | (name, list) => '"${name}" 符合多個項目:${list}。請多輸入一些名稱。' -> (name: string, list: string) => '"${name}" 符合多個項目：${list}。請多輸入一些名稱。' |
| `slashFailAmbiguous` | de | K | Matches English, interpolations intact, du consistent with slash block. |  |
| `slashFailAmbiguous` | es | K | Matches English; interpolations intact; tú imperative consistent. |  |
| `slashFailAmbiguous` | vi | K | Matches English; interpolations and remedy preserved. |  |
| `slashFailArchived` | ko | K | Matches English; 보관 is consistent with ko archive wording. |  |
| `slashFailArchived` | ja | K | Matches English; アーカイブ term and remedy kept. |  |
| `slashFailArchived` | cn | A | Half-width comma in Chinese sentence; other slash strings use full-width punctuation. | 此角色已归档。请先恢复,再开始聊天。 -> 此角色已归档。请先恢复，再开始聊天。 |
| `slashFailArchived` | zh-Hant | A | Punctuation: half-width comma in Chinese sentence; locale is overwhelmingly full-width. Meaning unchanged. | 此角色已封存。請先還原,再開始聊天。 -> 此角色已封存。請先還原，再開始聊天。 |
| `slashFailArchived` | de | K | Matches English; term archiviert consistent; du consistent with slash block. |  |
| `slashFailArchived` | es | K | Matches English; remedy kept. |  |
| `slashFailArchived` | vi | K | Matches English and remedy. |  |
| `slashFailColdChat` | ko | K | Matches English, interpolation intact. |  |
| `slashFailColdChat` | ja | K | Matches English; remedy kept. |  |
| `slashFailColdChat` | cn | K | Matches English; remedy preserved. |  |
| `slashFailColdChat` | zh-Hant | K | Matches English; name placeholder preserved. |  |
| `slashFailColdChat` | de | A | Wrong term: 'im Speicher' reads as memory (slashFail memory strings); the app and de use 'archiviert' for archived chats. | (name) => '"${name}" liegt noch im Speicher. Öffne den Chat zuerst über die Chatliste.' -> (name: string) => '"${name}" ist noch archiviert. Öffne den Chat zuerst über die Chatliste.' |
| `slashFailColdChat` | es | K | Matches English; 'almacenamiento' consistent with cold-storage term. |  |
| `slashFailColdChat` | vi | K | Matches English; ${name} preserved. |  |
| `slashFailCustomLimit` | ko | K | Matches English limits (3 deep, 16 per line). |  |
| `slashFailCustomLimit` | ja | K | Matches English limits 3 and 16; ${name} preserved. |  |
| `slashFailCustomLimit` | cn | K | Matches English incl. limits 3 and 16. |  |
| `slashFailCustomLimit` | zh-Hant | K | Matches English incl. limits 3 and 16. |  |
| `slashFailCustomLimit` | de | K | Matches English limits (3 deep, 16 per line), interpolation intact. |  |
| `slashFailCustomLimit` | es | K | Matches English limits (3 levels, 16 times); interpolation intact. |  |
| `slashFailCustomLimit` | vi | K | Matches English limits 3 and 16; ${name} preserved. |  |
| `slashFailCustomUnknown` | ko | K | Matches English, interpolations intact. |  |
| `slashFailCustomUnknown` | ja | K | Matches English; スラッシュコマンド matches ja settings term. |  |
| `slashFailCustomUnknown` | cn | A | Half-width colon in Chinese text; other slash strings use full-width punctuation. | (custom, name) => '${custom} 已停止:它运行的 ${name} 不是命令。请在“设置 > 斜杠命令”中修正。' -> (custom: string, name: string) => '${custom} 已停止：它运行的 ${name} 不是命令。请在“设置 > 斜杠命令”中修正。' |
| `slashFailCustomUnknown` | zh-Hant | A | Punctuation: half-width colon after Chinese; sibling slashFailCustomLimit uses full-width. Interpolations unchanged. | (custom, name) => '${custom} 已停止:它執行的 ${name} 不是指令。請在「設定 > 斜線指令」中修正。' -> (custom: string, name: string) => '${custom} 已停止：它執行的 ${name} 不是指令。請在「設定 > 斜線指令」中修正。' |
| `slashFailCustomUnknown` | de | K | Matches English, interpolations and menu path intact. |  |
| `slashFailCustomUnknown` | es | K | Matches English; 'Ajustes > Comandos con barra' matches settingsShellViewSlashCommands. |  |
| `slashFailCustomUnknown` | vi | K | Matches English; 'Lệnh gạch chéo' agrees with settingsShellViewSlashCommands. |  |
| `slashFailMemoryArg` | ko | K | Matches English, command tokens intact. |  |
| `slashFailMemoryArg` | ja | K | Matches English; arg and command forms preserved. |  |
| `slashFailMemoryArg` | cn | K | Matches English; command tokens intact. |  |
| `slashFailMemoryArg` | zh-Hant | K | Matches English; command tokens and arg preserved. |  |
| `slashFailMemoryArg` | de | K | Matches English, command tokens intact. |  |
| `slashFailMemoryArg` | es | K | Matches English; command forms preserved. |  |
| `slashFailMemoryArg` | vi | K | Matches English; command literals preserved. |  |
| `slashFailNoMatch` | ko | K | Matches English; ${kind} is a localized word (채팅, 페르소나, 프리셋, 모델). |  |
| `slashFailNoMatch` | ja | K | Matches English; ${kind} placed grammatically. |  |
| `slashFailNoMatch` | cn | K | Matches English; kind interpolation reads correctly in Chinese. |  |
| `slashFailNoMatch` | zh-Hant | K | Matches English; kind and name placeholders preserved. |  |
| `slashFailNoMatch` | de | K | Matches English, kind and name placeholders intact. |  |
| `slashFailNoMatch` | es | K | Matches English; kind words (chat, persona, preajuste, modelo) fit the construction. |  |
| `slashFailNoMatch` | vi | K | Matches English; ${kind} placed grammatically. |  |
| `slashFailNoName` | ko | K | Matches English, interpolation intact. |  |
| `slashFailNoName` | ja | K | Matches English; ${kind}名 composes correctly. |  |
| `slashFailNoName` | cn | K | Matches English; kind placeholder intact. |  |
| `slashFailNoName` | zh-Hant | K | Matches English; kind placeholder preserved. |  |
| `slashFailNoName` | de | K | Matches English; hyphenated kind-name compound is grammatical. |  |
| `slashFailNoName` | es | K | Matches English; 'nombre de {kind}' works with the slashKind words. |  |
| `slashFailNoName` | vi | K | Matches English. |  |
| `slashFailNoPanel` | ko | K | Matches English and includes the remedy. |  |
| `slashFailNoPanel` | ja | K | Matches English with remedy. |  |
| `slashFailNoPanel` | cn | K | Matches English; 记忆引擎 term consistent. |  |
| `slashFailNoPanel` | zh-Hant | K | Matches English. |  |
| `slashFailNoPanel` | de | K | Matches English; 'Fenster' consistent with slashFailOffScreen. |  |
| `slashFailNoPanel` | es | K | Matches English; 'motor de memoria' and 'Ajustes' consistent in locale. |  |
| `slashFailNoPanel` | vi | K | Matches English and remedy. |  |
| `slashFailOffScreen` | ko | K | Matches English and includes the remedy. |  |
| `slashFailOffScreen` | ja | K | Matches English with remedy. |  |
| `slashFailOffScreen` | cn | K | Matches English; remedy preserved. |  |
| `slashFailOffScreen` | zh-Hant | K | Matches English. |  |
| `slashFailOffScreen` | de | K | Matches English, consistent terminology. |  |
| `slashFailOffScreen` | es | K | Matches English; 'panel de memoria' consistent with slashDescMemory. |  |
| `slashFailOffScreen` | vi | K | Matches English. |  |
| `slashNoticeAutoDenied` | ko | K | Matches English; states refusal, interpolation intact. |  |
| `slashNoticeAutoDenied` | ja | K | Matches English; refusal outcome stated, ${chat} preserved. |  |
| `slashNoticeAutoDenied` | cn | A | Half-width commas in Chinese sentence; other slash strings use full-width punctuation. | (chat) => '触发器请求运行命令,但 "${chat}" 不在屏幕上,已拒绝。' -> (chat: string) => '触发器请求运行命令，但 "${chat}" 不在屏幕上，已拒绝。' |
| `slashNoticeAutoDenied` | zh-Hant | A | Punctuation: half-width comma in Chinese sentence; locale is overwhelmingly full-width. Placeholder and quotes unchanged. | (chat) => '觸發器要求執行指令,但 "${chat}" 不在畫面上,已拒絕。' -> (chat: string) => '觸發器要求執行指令，但 "${chat}" 不在畫面上，已拒絕。' |
| `slashNoticeAutoDenied` | de | K | Matches English; refusal outcome kept, interpolation intact. |  |
| `slashNoticeAutoDenied` | es | K | Matches English; 'activador' consistent with slashDescTrigger; refusal stated. |  |
| `slashNoticeAutoDenied` | vi | K | Matches English; 'trình kích hoạt' consistent with slashDescTrigger; ${chat} preserved. |  |
| `stackTraceTranslationFailed` | ko | K | Matches English; no unguaranteed cause claimed. |  |
| `stackTraceTranslationFailed` | ja | K | Matches English, no unguaranteed claim; terms consistent. |  |
| `stackTraceTranslationFailed` | cn | K | Matches English; terminology 堆栈跟踪 consistent; no unguaranteed cause claimed. |  |
| `stackTraceTranslationFailed` | zh-Hant | A | Missing final full stop; every other sentence in this locale and the English ends with one. Meaning otherwise matches. | 無法翻譯堆疊追蹤。以下顯示原始的混淆版堆疊追蹤 -> 無法翻譯堆疊追蹤。以下顯示原始的混淆版堆疊追蹤。 |
| `stackTraceTranslationFailed` | de | K | Matches English; no unguaranteed claim. |  |
| `stackTraceTranslationFailed` | es | K | Matches English; no unguaranteed claim. |  |
| `stackTraceTranslationFailed` | vi | K | Matches English; technical terms consistent; no unguaranteed claim. |  |
| `store2Boot.blockedDetailsHeading` | ko | K | Short label matching English. |  |
| `store2Boot.blockedDetailsHeading` | ja | K | Short label, conventional term. |  |
| `store2Boot.blockedDetailsHeading` | cn | K | Short label matching English; 详情 is standard. |  |
| `store2Boot.blockedDetailsHeading` | zh-Hant | K | Standard label matching English, no unguaranteed claim. |  |
| `store2Boot.blockedDetailsHeading` | de | K | Conventional label, matches English. |  |
| `store2Boot.blockedDetailsHeading` | es | K | Short label, standard term, matches English. |  |
| `store2Boot.blockedDetailsHeading` | vi | K | Short label matches English. |  |
| `store2Boot.blockedExhausted` | ko | A | New English hedges the cause ('possibly because'); ko must say storage kept changing, cause only possible. | 다른 탭 또는 완료되지 않은 작업이 저장소를 계속 변경했습니다. -> 열리는 동안 저장소가 계속 변경되었습니다. 다른 탭이나 완료되지 않은 작업 때문일 수 있습니다. |
| `store2Boot.blockedExhausted` | ja | A | English changed: cause is now only possible; ja stated it as fact. | 別のタブまたは未完了の操作がストレージを変更し続けました。 -> ストレージを開いている間に変更が続きました。別のタブまたは未完了の操作が原因の可能性があります。 |
| `store2Boot.blockedExhausted` | cn | A | English changed: cause is now only possible, not asserted; cn must say 可能. | 另一个标签页或一项未完成的操作一直在更改您的存储。 -> 打开存储时，您的存储持续发生变化，可能是其他标签页或未完成的操作所致。 |
| `store2Boot.blockedExhausted` | zh-Hant | A | New English states cause as possible, not fact; locale must follow. Keeps 儲存空間 and register. | 另一個分頁或一項未完成的操作一直在更改您的儲存空間。 -> 開啟儲存空間時，儲存內容持續變更，可能是其他分頁或未完成的操作所致。 |
| `store2Boot.blockedExhausted` | de | A | New English hedges the cause as possible; German must say 'möglicherweise' instead of asserting it. | Ein anderer Tab oder ein unvollendeter Vorgang hat Ihren Speicher immer wieder verändert. -> Ihr Speicher hat sich während des Öffnens immer wieder verändert, möglicherweise durch einen anderen Tab oder... |
| `store2Boot.blockedExhausted` | es | A | English changed: cause is now hedged ('possibly'); es states it as fact. | Otra pestaña o una operación sin terminar siguió cambiando tu almacenamiento. -> Tu almacenamiento siguió cambiando mientras se abría, posiblemente por otra pestaña o una operación sin termi... |
| `store2Boot.blockedExhausted` | vi | A | English changed: cause is now hedged ('possibly'); vi must not state it as fact. | Một tab khác hoặc một thao tác chưa hoàn tất liên tục thay đổi bộ nhớ lưu trữ của bạn. -> Bộ nhớ lưu trữ của bạn liên tục thay đổi trong khi đang được mở, có thể do một tab khác hoặc một thao tác chư... |
| `store2Boot.blockedMarkerFailed` | ko | K | Matches English meaning; awkward but accurate, no extra claims. |  |
| `store2Boot.blockedMarkerFailed` | ja | K | Matches English, no added claim. |  |
| `store2Boot.blockedMarkerFailed` | cn | K | Matches English; no extra claim; 'Nothing was changed' is appended separately by the caller. |  |
| `store2Boot.blockedMarkerFailed` | zh-Hant | K | Matches English; 記錄 term consistent with other boot strings. |  |
| `store2Boot.blockedMarkerFailed` | de | K | Faithful to English; Sie register matches boot screen. |  |
| `store2Boot.blockedMarkerFailed` | es | K | Faithful to English, tú register consistent. |  |
| `store2Boot.blockedMarkerFailed` | vi | K | Faithful to English; no added claim. |  |
| `store2Boot.blockedRead` | ko | K | Matches English, register consistent with sibling boot keys. |  |
| `store2Boot.blockedRead` | ja | K | Matches English; generic outcome covers all read reasons. |  |
| `store2Boot.blockedRead` | cn | K | Matches English, cause not asserted, fits shared read-failure reasons. |  |
| `store2Boot.blockedRead` | zh-Hant | K | Matches English, no added claim. |  |
| `store2Boot.blockedRead` | de | K | Matches English, Sie register consistent. |  |
| `store2Boot.blockedRead` | es | K | Matches English, no extra claim. |  |
| `store2Boot.blockedRead` | vi | K | Faithful to English; matches shared blocked screen. |  |
| `store2Boot.blockedRefused` | ko | K | Matches English; states decision, no invented cause. |  |
| `store2Boot.blockedRefused` | ja | K | Matches English, decision-not-error meaning preserved. |  |
| `store2Boot.blockedRefused` | cn | K | Matches English; describes a deliberate refusal without inventing a cause. |  |
| `store2Boot.blockedRefused` | zh-Hant | K | Faithful to English; decision-not-error nuance preserved. |  |
| `store2Boot.blockedRefused` | de | K | Matches English; states a decision, not a cause. |  |
| `store2Boot.blockedRefused` | es | K | Matches English; conveys deliberate refusal. |  |
| `store2Boot.blockedRefused` | vi | K | Faithful to English; conveys a deliberate refusal. |  |
| `store2Boot.blockedStanding` | ko | R | ko matches English, but 'close other tabs' remedy is also shown for own-marker-not-cleared; English decision needed. |  |
| `store2Boot.blockedStanding` | ja | K | Matches unchanged English including remedy; 'close other tabs' assumption for own-marker case is an English-side issue, reported. |  |
| `store2Boot.blockedStanding` | cn | K | Matches English as it stands; shared 'close other tabs' remedy for own-marker case is an English-side concern. |  |
| `store2Boot.blockedStanding` | zh-Hant | K | Faithful to unchanged English incl. remedy; own-marker 'close other tabs' issue is English-side, flagged for the integrator. |  |
| `store2Boot.blockedStanding` | de | K | Matches English, Sie register, remedy preserved. 'Close other tabs' generality is an English-side issue. |  |
| `store2Boot.blockedStanding` | es | K | Matches English as it stands; 'close other tabs' remedy is wrong for own-marker case (enDefect). |  |
| `store2Boot.blockedStanding` | vi | K | Faithful to English as it stands. English 'close other tabs' remedy may not fit own-marker-not-cleared; flag to integrator. |  |
| `store2Boot.blockedTitle` | ko | K | Matches English title; consistent register. |  |
| `store2Boot.blockedTitle` | ja | K | Matches English title. |  |
| `store2Boot.blockedTitle` | cn | K | Matches English title; consistent with sibling blocked keys. |  |
| `store2Boot.blockedTitle` | zh-Hant | K | Matches English title. |  |
| `store2Boot.blockedTitle` | de | K | Matches English, Sie register. |  |
| `store2Boot.blockedTitle` | es | K | Matches English title. |  |
| `store2Boot.blockedTitle` | vi | K | Matches English and the blocked-screen terms. |  |
| `store2Boot.blockedUnwritable` | ko | K | Matches English; cause is a failed write check, accurately stated. |  |
| `store2Boot.blockedUnwritable` | ja | K | Matches English, distinction that data was not opened is kept. |  |
| `store2Boot.blockedUnwritable` | cn | K | Matches English; states only the capability failure and that data was not opened. |  |
| `store2Boot.blockedUnwritable` | zh-Hant | K | Matches English; states the app-known cause only. |  |
| `store2Boot.blockedUnwritable` | de | K | Matches English; outcome stated, no extra claim. |  |
| `store2Boot.blockedUnwritable` | es | K | Faithful; states cause and outcome as English does. |  |
| `store2Boot.blockedUnwritable` | vi | K | Faithful to English; outcome and cause preserved. |  |
| `store2Boot.flaggedDamaged` | ko | K | Short state word matching English; consistent with 손상 terms elsewhere. |  |
| `store2Boot.flaggedDamaged` | ja | K | State word 破損 matches English and flaggedTitle in ja. |  |
| `store2Boot.flaggedDamaged` | cn | K | Short state word matching English; 已损坏 consistent across damaged keys. |  |
| `store2Boot.flaggedDamaged` | zh-Hant | K | Short state word 已損毀 consistent with sibling damaged strings. |  |
| `store2Boot.flaggedDamaged` | de | K | Short state word, consistent with other 'beschädigt' uses. |  |
| `store2Boot.flaggedDamaged` | es | K | 'dañado' is the established term, matches English and sibling keys. |  |
| `store2Boot.flaggedDamaged` | vi | K | Short state word matches English and reasonDamaged. |  |
| `store2Boot.nameUnavailable` | ko | K | Matches English placeholder, cause not claimed. |  |
| `store2Boot.nameUnavailable` | ja | K | Matches English; full-width parentheses consistent with ja punctuation. |  |
| `store2Boot.nameUnavailable` | cn | K | Matches English placeholder; full-width parentheses follow cn convention. |  |
| `store2Boot.nameUnavailable` | zh-Hant | K | Matches English; full-width parentheses fit locale style. |  |
| `store2Boot.nameUnavailable` | de | K | Matches English placeholder. |  |
| `store2Boot.nameUnavailable` | es | K | Matches English placeholder. |  |
| `store2Boot.noticeCleanupBlocked` | ko | K | Matches English, keeps cleanup-skipped and data-unaffected consequences. |  |
| `store2Boot.noticeCleanupBlocked` | ja | K | Matches English, keeps cleanup-skipped and data-unaffected distinction. |  |
| `store2Boot.noticeCleanupBlocked` | cn | K | Matches English, keeps the consequence that data is unaffected and cleanup is skipped. |  |
| `store2Boot.noticeCleanupBlocked` | zh-Hant | K | Keeps all English claims including data not affected. |  |
| `store2Boot.noticeCleanupBlocked` | de | K | Keeps data-not-affected consequence; matches English. |  |
| `store2Boot.noticeCleanupBlocked` | es | K | Faithful, keeps 'data not affected' consequence. |  |
| `store2Boot.noticeCleanupBlocked` | vi | K | Matches English consequences including 'data not affected'. |  |
| `store2Boot.noticeReflushFailed` | ko | K | Preserves unconfirmed (not lost) distinction as in English. |  |
| `store2Boot.noticeReflushFailed` | ja | K | Matches English; unconfirmed-not-lost distinction preserved. |  |
| `store2Boot.noticeReflushFailed` | cn | K | Matches English; correctly says unconfirmed rather than lost. |  |
| `store2Boot.noticeReflushFailed` | zh-Hant | K | Preserves uncertainty (無法確認), no overclaim of loss. |  |
| `store2Boot.noticeReflushFailed` | de | K | Preserves 'could not confirm' uncertainty; matches English. |  |
| `store2Boot.noticeReflushFailed` | es | K | Keeps unconfirmed (not lost) distinction. |  |
| `store2Boot.noticeReflushFailed` | vi | K | Preserves 'could not confirm' uncertainty; matches English. |  |
| `store2Boot.peerNoSaveBlocked` | ko | K | Matches English; {names} kept; label 내 것 저장 equals peerSaveMine button, curly quotes match sibling peer keys. |  |
| `store2Boot.peerNoSaveBlocked` | ja | K | Button name 「自分の変更を保存」 matches peerSaveMine in ja; {names} intact. |  |
| `store2Boot.peerNoSaveBlocked` | cn | K | Matches English; 保存我的 matches the peerSaveMine button label; {names} preserved. |  |
| `store2Boot.peerNoSaveBlocked` | zh-Hant | K | Matches English, {names} kept; button label quoted with 「」 as locale style. |  |
| `store2Boot.peerNoSaveBlocked` | de | K | Button name 'Meine speichern' matches peerSaveMine; {names} kept. |  |
| `store2Boot.peerNoSaveBlocked` | es | K | Matches English, {names} kept, button name consistent with locale. |  |
| `store2Boot.peerNoSaveBlocked` | vi | K | Button name 'Lưu bản của tôi' matches peerSaveMine; {names} preserved. |  |
| `store2Boot.peerNoSaveBlockedCount` | ko | K | Matches English; {count} kept; button name consistent with peerSaveMine. |  |
| `store2Boot.peerNoSaveBlockedCount` | ja | K | Matches English and peerSaveMine; {count} intact. |  |
| `store2Boot.peerNoSaveBlockedCount` | cn | K | Matches English; {count} preserved; label consistent with button. Count-0 oddity is an English matter. |  |
| `store2Boot.peerNoSaveBlockedCount` | zh-Hant | K | Matches English, {count} kept. Zero count reads oddly in English only. |  |
| `store2Boot.peerNoSaveBlockedCount` | de | K | Matches English and button name; {count} kept. |  |
| `store2Boot.peerNoSaveBlockedCount` | es | K | Matches English and {count} kept; es reads acceptably. |  |
| `store2Boot.peerNoSaveBlockedCount` | vi | K | Matches English and button name; {count} preserved. English '(0)' edge case is unlikely. |  |
| `store2Boot.reasonDamaged` | ko | K | Short reason word matching English and flaggedDamaged. |  |
| `store2Boot.reasonDamaged` | ja | K | Same term as reasonDamaged neighbors and flaggedDamaged in ja. |  |
| `store2Boot.reasonDamaged` | cn | K | Short reason word matching English, consistent with other damaged keys. |  |
| `store2Boot.reasonDamaged` | zh-Hant | K | Short reason word consistent with flaggedDamaged. |  |
| `store2Boot.reasonDamaged` | de | K | Short reason word, matches English. |  |
| `store2Boot.reasonDamaged` | es | K | Short reason word, matches English. |  |
| `store2Boot.reasonDamaged` | vi | K | Matches English and flaggedDamaged. |  |
| `store2Boot.reasonUnreadable` | ko | K | Matches English phrase; fits incomplete-item line. |  |
| `store2Boot.reasonUnreadable` | ja | K | Adequate and matches English; 読み込み不可 vs 読み取り is taste only. |  |
| `store2Boot.reasonUnreadable` | cn | K | Matches English 'cannot be read'; fits incomplete-item row. |  |
| `store2Boot.reasonUnreadable` | zh-Hant | K | Matches English, standard term 無法讀取. |  |
| `store2Boot.reasonUnreadable` | de | K | Matches English and 'nicht lesbar' used elsewhere. |  |
| `store2Boot.reasonUnreadable` | es | K | Matches English. |  |
| `store2Boot.reasonUnreadable` | vi | K | Matches English. |  |
| `store2Boot.recoveryExitFailed` | ko | K | Matches English; failed-before-start outcome preserved. |  |
| `store2Boot.recoveryExitFailed` | ja | K | Matches English, not-started outcome kept. |  |
| `store2Boot.recoveryExitFailed` | cn | K | Matches English; keeps that the step did not start. |  |
| `store2Boot.recoveryExitFailed` | zh-Hant | K | Matches English including did-not-start outcome. |  |
| `store2Boot.recoveryExitFailed` | de | K | Matches English; step-did-not-start outcome preserved. |  |
| `store2Boot.recoveryExitFailed` | es | K | Matches English; step did not start preserved. |  |
| `store2Boot.recoveryExitFailed` | vi | K | Faithful: step not started, matches English. |  |
| `store2Boot.recoveryFenceFailed` | ko | K | Matches English; unconfirmed write and step-not-started both preserved. Redundant '기록이 기록' wording is acceptable. |  |
| `store2Boot.recoveryFenceFailed` | ja | K | Matches English; unconfirmed write and not-started preserved. |  |
| `store2Boot.recoveryFenceFailed` | cn | K | Matches English; keeps the unconfirmed distinction and that the step did not start. |  |
| `store2Boot.recoveryFenceFailed` | zh-Hant | K | Matches English; keeps uncertainty about the record and not-started outcome. |  |
| `store2Boot.recoveryFenceFailed` | de | K | Keeps unconfirmed-record distinction; matches English. |  |
| `store2Boot.recoveryFenceFailed` | es | K | Keeps unconfirmed-write distinction, matches English. |  |
| `store2Boot.recoveryFenceFailed` | vi | K | Keeps the 'could not confirm' distinction; matches English. |  |
| `store2Boot.recoveryInstallFailed` | ko | K | Matches English including other-versions and retry statements. |  |
| `store2Boot.recoveryInstallFailed` | ja | K | Matches English, keeps unchanged-versions and retry remedy. |  |
| `store2Boot.recoveryInstallFailed` | cn | K | Matches English including unchanged other versions and retry. |  |
| `store2Boot.recoveryInstallFailed` | zh-Hant | K | Matches English, keeps other-versions and retry statements. |  |
| `store2Boot.recoveryInstallFailed` | de | K | Matches English including unchanged-versions and retry. |  |
| `store2Boot.recoveryInstallFailed` | es | K | Matches English incl. other versions unchanged and retry. |  |
| `store2Boot.recoveryInstallFailed` | vi | K | All three sentences and consequences preserved. |  |
| `store2Boot.recoveryListFailed` | ko | K | Matches English; says read failed, not that none exist. |  |
| `store2Boot.recoveryListFailed` | ja | K | Matches English, no claim that no versions exist. |  |
| `store2Boot.recoveryListFailed` | cn | K | Matches English; says only that the list could not be read. |  |
| `store2Boot.recoveryListFailed` | zh-Hant | K | Matches English; does not claim no versions exist. |  |
| `store2Boot.recoveryListFailed` | de | K | Matches English; no claim that no versions exist. |  |
| `store2Boot.recoveryListFailed` | es | K | Matches English. |  |
| `store2Boot.recoveryListFailed` | vi | K | Matches English; does not claim no versions exist. |  |
| `store2Boot.recoveryProblemDamaged` | ko | K | Matches English; consistent 손상 term. |  |
| `store2Boot.recoveryProblemDamaged` | ja | K | Matches English. |  |
| `store2Boot.recoveryProblemDamaged` | cn | K | Matches English, consistent damaged term. |  |
| `store2Boot.recoveryProblemDamaged` | zh-Hant | K | Matches English. |  |
| `store2Boot.recoveryProblemDamaged` | de | K | Matches English. |  |
| `store2Boot.recoveryProblemDamaged` | es | K | Matches English. |  |
| `store2Boot.recoveryProblemDamaged` | vi | K | Matches English. |  |
| `store2Boot.recoveryProblemUnreadable` | ko | K | Matches English; no unguaranteed cause. |  |
| `store2Boot.recoveryProblemUnreadable` | ja | K | Matches English, no unguaranteed claim. |  |
| `store2Boot.recoveryProblemUnreadable` | cn | K | Matches English; no unguaranteed claim. |  |
| `store2Boot.recoveryProblemUnreadable` | zh-Hant | K | Matches English. |  |
| `store2Boot.recoveryProblemUnreadable` | de | K | Matches English, no unguaranteed claim. |  |
| `store2Boot.recoveryProblemUnreadable` | es | K | Matches English. |  |
| `store2Boot.recoveryProblemUnreadable` | vi | K | Matches English. |  |
| `store2RestoreRowDamaged` | ko | K | Function signature and ${when} intact; 손상됨 consistent with other damaged keys. |  |
| `store2RestoreRowDamaged` | ja | K | Interpolation intact; full-width parentheses and 破損 consistent. |  |
| `store2RestoreRowDamaged` | cn | K | Matches English; interpolation ${when} preserved; consistent damaged term. |  |
| `store2RestoreRowDamaged` | zh-Hant | K | Interpolation intact, full-width parentheses and 已損毀 consistent. |  |
| `store2RestoreRowDamaged` | de | K | Function signature and interpolation intact; matches English. |  |
| `store2RestoreRowDamaged` | es | K | 'dañada' agrees with feminine 'versión guardada' of the row; interpolation intact. |  |
| `store2RestoreRowDamaged` | vi | K | Interpolation intact; term consistent with other damaged strings. |  |
| `studioAssetDupUnreadable` | ko | K | Matches English; covers missing and unreadable. Style 해요 matches Studio siblings. |  |
| `studioAssetDupUnreadable` | ja | K | Matches English missing-or-unreadable label. |  |
| `studioAssetDupUnreadable` | cn | K | Matches English; keeps missing-or-unreadable ambiguity honestly. |  |
| `studioAssetDupUnreadable` | zh-Hant | K | Matches English; covers both missing and unreadable. |  |
| `studioAssetDupUnreadable` | de | K | Matches English; covers missing or unreadable. |  |
| `studioAssetDupUnreadable` | es | K | Matches English; covers missing and unreadable. |  |
| `studioAssetDupUnreadable` | vi | K | Matches English; 'tệp' consistent. |  |
| `studioAssetDupUnreadableCount` | ko | K | Korean has no singular/plural split; ${k}개 correct for 1 and many. |  |
| `studioAssetDupUnreadableCount` | ja | K | Matches English; Japanese has no singular/plural split, ${k} 件 spacing common in ja. |  |
| `studioAssetDupUnreadableCount` | cn | K | Matches English; Chinese needs no singular branch; ${k} preserved. |  |
| `studioAssetDupUnreadableCount` | zh-Hant | K | Chinese has no plural; ${k} kept and meaning matches. |  |
| `studioAssetDupUnreadableCount` | de | K | Singular/plural branches correct for 1 and N. |  |
| `studioAssetDupUnreadableCount` | es | K | Singular/plural branches correct for 1, 2, 12345. |  |
| `studioAssetDupUnreadableCount` | vi | K | Vietnamese has no plural; ${k} preserved and correct for 1 and many. |  |
| `studioAssetTagCopyFailed` | ko | K | Matches English; no cause claimed. |  |
| `studioAssetTagCopyFailed` | ja | K | Matches English, no unguaranteed cause. |  |
| `studioAssetTagCopyFailed` | cn | K | Matches English; no cause claimed. |  |
| `studioAssetTagCopyFailed` | zh-Hant | K | Matches English, no unguaranteed cause. |  |
| `studioAssetTagCopyFailed` | de | K | Matches English, no cause claimed. |  |
| `studioAssetTagCopyFailed` | es | K | Matches English, no unguaranteed cause. |  |
| `studioAssetTagCopyFailed` | vi | K | 'thẻ' matches studioAssetTagCopied. |  |
| `studioAssetUndoFailed` | ko | A | New English says the undo could not be confirmed; ko says it failed, which timeouts do not guarantee. | 실행 취소하지 못했어요. -> 실행 취소를 확인하지 못했어요. |
| `studioAssetUndoFailed` | ja | A | English changed to 'Couldn't confirm the undo'; ja asserted failure as fact. | 元に戻せませんでした。 -> 元に戻せたか確認できませんでした。 |
| `studioAssetUndoFailed` | cn | A | English changed to 'Couldn't confirm the undo'; cn asserted failure as fact. | 无法撤销此操作。 -> 无法确认撤销结果。 |
| `studioAssetUndoFailed` | zh-Hant | A | New English 'Couldn't confirm the undo' (result unknown on timeout); locale asserts failure. 復原 matches other undo strings. | 無法復原此操作。 -> 無法確認復原結果。 |
| `studioAssetUndoFailed` | de | A | New English says the undo could not be confirmed, not that it failed; German must match. | Das konnte nicht rückgängig gemacht werden. -> Das Rückgängigmachen konnte nicht bestätigt werden. |
| `studioAssetUndoFailed` | es | A | English changed to 'Couldn't confirm the undo'; es still asserts failure as fact. | No se pudo deshacer esto. -> No se pudo confirmar la acción de deshacer. |
| `studioAssetUndoFailed` | vi | A | English changed: result unknown on timeout; vi must say undo could not be confirmed, not that it failed. | Không thể hoàn tác việc này. -> Không thể xác nhận việc hoàn tác. |
| `studioAssetViewerFailed` | ko | K | Matches English; cause not claimed. |  |
| `studioAssetViewerFailed` | ja | K | Matches English, no unknown cause claimed. |  |
| `studioAssetViewerFailed` | cn | K | Matches English; no cause claimed. |  |
| `studioAssetViewerFailed` | zh-Hant | K | Matches English, cause-neutral. |  |
| `studioAssetViewerFailed` | de | K | Matches English, no cause claimed. |  |
| `studioAssetViewerFailed` | es | K | Matches English. |  |
| `studioAssetViewerFailed` | vi | K | Matches English; no cause claimed. |  |
| `studioBannerKeptUnreadable` | ko | K | Matches English; untouched record and memory-only distinction preserved. |  |
| `studioBannerKeptUnreadable` | ja | K | Matches English; untouched and memory-only distinctions preserved. |  |
| `studioBannerKeptUnreadable` | cn | K | Matches English; keeps untouched record and memory-only distinction. |  |
| `studioBannerKeptUnreadable` | zh-Hant | K | Matches English; 歷程記錄 consistent with sibling banners. |  |
| `studioBannerKeptUnreadable` | de | K | Matches English; untouched/memory-only distinction kept. |  |
| `studioBannerKeptUnreadable` | es | K | Matches English; keeps untouched and memory-only distinctions. |  |
| `studioBannerKeptUnreadable` | vi | K | Matches English: untouched record, memory-only new history. |  |
| `studioBannerUnavailable` | ko | K | Matches English; memory-only scope preserved. |  |
| `studioBannerUnavailable` | ja | K | Matches English, no unknown cause claimed. |  |
| `studioBannerUnavailable` | cn | K | Matches English; keeps memory-only-for-this-page consequence. |  |
| `studioBannerUnavailable` | zh-Hant | K | Matches English; term consistent with siblings. |  |
| `studioBannerUnavailable` | de | K | Matches English; memory-only scope kept. |  |
| `studioBannerUnavailable` | es | K | Matches English. |  |
| `studioBannerUnavailable` | vi | K | Matches English. |  |
| `studioBannerUnreadable` | ko | A | New English is present tense (copy and new history happen at next save); ko past tense overclaims. | 이 캐릭터의 저장된 기록을 읽을 수 없었습니다. 사본을 따로 보관하고 새 기록을 시작했습니다. -> 이 캐릭터의 저장된 기록을 읽을 수 없었습니다. 사본으로 따로 보관되고 새 기록이 시작됩니다. |
| `studioBannerUnreadable` | ja | A | English changed to present tense; ja past tense claimed copy already made at load. | このキャラクターの保存済み履歴を読み取れませんでした。コピーを別に保管し、新しい履歴を開始しました。 -> このキャラクターの保存済み履歴を読み取れませんでした。コピーとして別に保管され、新しい履歴が開始されます。 |
| `studioBannerUnreadable` | cn | A | English changed to present tense; cn past-tense claim of an existing copy is untrue at load. | 无法读取此角色已保存的历史记录。已另存一份副本，并开始了新的历史记录。 -> 无法读取此角色已保存的历史记录。该记录将另存为副本，并开始新的历史记录。 |
| `studioBannerUnreadable` | zh-Hant | A | New English is present tense (copy made at next save); locale claims it already happened. | 無法讀取此角色已儲存的歷程記錄。已另存一份副本，並開始了新的歷程記錄。 -> 無法讀取此角色已儲存的歷程記錄。會將其另存為副本，並開始新的歷程記錄。 |
| `studioBannerUnreadable` | de | A | New English uses present tense (copy made at next save); German must stop claiming it already happened. | Der gespeicherte Verlauf dieses Charakters konnte nicht gelesen werden. Eine Kopie wurde beiseitegelegt und e... -> Der gespeicherte Verlauf dieses Charakters konnte nicht gelesen werden. Er wird als Kopie beiseitegelegt und ... |
| `studioBannerUnreadable` | es | A | English changed to present tense; es past tense claims copy already set aside. | No se pudo leer el historial guardado de este personaje. Se apartó una copia y se inició un historial nuevo. -> No se pudo leer el historial guardado de este personaje. Se aparta una copia y se inicia un historial nuevo. |
| `studioBannerUnreadable` | vi | A | English changed: present tense, copy not yet made at load; vi past-tense claim is now wrong. | Không thể đọc lịch sử đã lưu của nhân vật này. Một bản sao đã được tách riêng và lịch sử mới đã được bắt đầu. -> Không thể đọc lịch sử đã lưu của nhân vật này. Lịch sử đó được tách riêng thành một bản sao và lịch sử mới sẽ... |
| `studioBiasUnreadable` | ko | R | ko matches English, but 'read-only here' conflicts with the adjacent Repair list button that rewrites the value. |  |
| `studioBiasUnreadable` | ja | K | Matches unchanged English; read-only applies to rows, Repair button adjacent is understood. 'read-only here' tension is English-side, repor... |  |
| `studioBiasUnreadable` | cn | K | Matches English as it stands; 'read-only here' versus Repair button is an English-side issue. |  |
| `studioBiasUnreadable` | zh-Hant | K | Matches unchanged English; 'read-only' vs adjacent Repair button is an English-side issue, flagged for the integrator. |  |
| `studioBiasUnreadable` | de | K | Faithful to unchanged English. 'Read-only here' beside the Repair list button is an English-side tension, reported as enDefect. |  |
| `studioBiasUnreadable` | es | K | Matches English as it stands; 'read-only here' next to Repair list button is an English-side tension (enDefect). |  |
| `studioBiasUnreadable` | vi | K | Matches English as it stands. English 'read-only here' sits beside a Repair list button; flag to integrator. |  |
| `studioImportRefused` | ko | K | Function intact; Korean singular/plural branch preserved, matches English. |  |
| `studioImportRefused` | ja | K | Matches English; {n}件 form correct for any count. |  |
| `studioImportRefused` | cn | K | Matches English; ${n} preserved; works for 1 and many with 个. |  |
| `studioImportRefused` | zh-Hant | K | Matches English count; ${n} kept, no plural needed. |  |
| `studioImportRefused` | de | K | Singular and plural forms correct; matches English. |  |
| `studioImportRefused` | es | K | Singular/plural correct; matches English. |  |
| `studioImportRefused` | vi | K | ${n} preserved; no plural needed in vi; correct for 1 and many. |  |
| `studioLoreProbabilityUnreadable` | ko | K | Matches English; @@probability token kept, remedy preserved. |  |
| `studioLoreProbabilityUnreadable` | ja | K | The old text already says the entry is not blocked, matching the English; the proposed rewrite only changed the subject to match a sibling ... |  |
| `studioLoreProbabilityUnreadable` | cn | K | Matches English including remedy; @@probability token preserved. |  |
| `studioLoreProbabilityUnreadable` | zh-Hant | K | Matches English, token @@probability intact, 請 imperative is standard. |  |
| `studioLoreProbabilityUnreadable` | de | K | Matches English; du imperative consistent with neighboring Studio strings. |  |
| `studioLoreProbabilityUnreadable` | es | K | Matches English; tú imperative consistent with sibling keys. |  |
| `studioLoreProbabilityUnreadable` | vi | K | Matches English; @@probability intact; imperative register matches neighbors. |  |
| `studioLoreTestError` | ko | K | Matches English; no cause claimed. |  |
| `studioLoreTestError` | ja | K | Matches English, no cause claimed. |  |
| `studioLoreTestError` | cn | K | Matches English; no cause claimed. |  |
| `studioLoreTestError` | zh-Hant | K | Matches English. |  |
| `studioLoreTestError` | de | K | Matches English, no cause claimed. |  |
| `studioLoreTestError` | es | K | Matches English. |  |
| `studioLoreTestError` | vi | K | Matches English; no cause claimed. |  |
| `studioLoreToastRestoreFailed` | ko | K | Matches English; 로어 used elsewhere in ko (loreName). |  |
| `studioLoreToastRestoreFailed` | ja | K | Matches English; ロア is the established ja term for lore. |  |
| `studioLoreToastRestoreFailed` | de | K | 'Lore' matches sibling studioLoreToastRestored. |  |
| `studioLoreToastRestoreFailed` | es | K | Matches English; 'lore' consistent with studioLoreToastRestored. |  |
| `studioLoreToastRestoreFailed` | vi | K | 'lore' consistent with studioLoreToastRestored. |  |
| `studioPresetUndoFailed` | ko | K | Matches English; no cause claimed. |  |
| `studioPresetUndoFailed` | ja | K | Matches English. |  |
| `studioPresetUndoFailed` | cn | K | Matches English; 撤销 term consistent with other undo keys in cn. |  |
| `studioPresetUndoFailed` | zh-Hant | K | Matches English, consistent undo term 復原. |  |
| `studioPresetUndoFailed` | de | K | Matches English. |  |
| `studioPresetUndoFailed` | es | K | Matches English. |  |
| `studioPresetUndoFailed` | vi | K | Matches English. |  |
| `studioPresetUndoRefused` | ko | K | Korean is a complete sentence and matches intended meaning; English fragment is the defect. |  |
| `studioPresetUndoRefused` | ja | K | Complete and faithful; ASCII colon plus space matches ja undo siblings (settingsShellPersonaUndoRefused, studioTgCarryUndoRefused, connecti... |  |
| `studioPresetUndoRefused` | cn | A | Punctuation inconsistent with cn undo siblings (settingsShellPersonaUndoRefused, studioTgCarryUndoRefused): ASCII colon inside Chinese text... | 未撤销:此后列表已变更 -> 未撤销：此后列表已变更 |
| `studioPresetUndoRefused` | zh-Hant | A | ASCII colon inside Chinese text is inconsistent with full-width colons used elsewhere in this locale; wording otherwise matches English. | 未復原:此後清單已變更 -> 未復原：此後清單已變更 |
| `studioPresetUndoRefused` | de | K | German 'seitdem' reads complete and matches intent; English fragment is the issue. |  |
| `studioPresetUndoRefused` | es | K | es already complete ('desde entonces') and accurate; English fragment is the only issue. |  |
| `studioPresetUndoRefused` | vi | K | vi reads complete ('kể từ đó') and matches English; English dangling 'since' reported. |  |
| `studioRefusalUnknown` | ko | A | New English drops 'anymore'; Korean must drop 더 이상 to match. | 더 이상 할 수 없는 작업입니다. -> 이 작업은 할 수 없습니다. |
| `studioRefusalUnknown` | ja | A | English changed (dropped 'anymore'); ja still says もう. Rewritten to match new English. | その操作はもう実行できません。 -> その操作は実行できません。 |
| `studioRefusalUnknown` | cn | A | New English drops 'anymore'; cn 已无法 still implies it once worked. Rewrite to match. | 已无法执行该操作。 -> 无法执行该操作。 |
| `studioRefusalUnknown` | zh-Hant | A | English changed to 'That can't be done.'; drop 已 (anymore) so it no longer implies it once worked. | 已無法執行該操作。 -> 無法執行該操作。 |
| `studioRefusalUnknown` | de | A | New English drops 'anymore'; German 'nicht mehr' must go to match meaning. | Das ist nicht mehr möglich. -> Das ist nicht möglich. |
| `studioRefusalUnknown` | es | A | New English drops 'anymore'; es 'ya no' must go to match it. | Eso ya no se puede hacer. -> Eso no se puede hacer. |
| `studioRefusalUnknown` | vi | A | English changed to "That can't be done."; drop "nữa" (anymore) so vi matches new English. | Không thể thực hiện việc đó nữa. -> Không thể thực hiện việc đó. |
| `studioRegexToastRestoreFailed` | ko | K | Matches English; script term consistent. |  |
| `studioRegexToastRestoreFailed` | ja | K | Matches English; スクリプト is the term used for regex scripts. |  |
| `studioRegexToastRestoreFailed` | cn | K | Matches English; 恢复 consistent with sibling restore keys. |  |
| `studioRegexToastRestoreFailed` | zh-Hant | K | Matches English; 還原 and 腳本 consistent. |  |
| `studioRegexToastRestoreFailed` | de | K | Matches English; 'Skript' consistent. |  |
| `studioRegexToastRestoreFailed` | es | K | Matches English; 'script' consistent. |  |
| `studioRegexToastRestoreFailed` | vi | K | 'tập lệnh' consistent with studioRegexToastRestored. |  |
| `studioRegexUnreadable` | ko | K | Function signature and ${reason} intact; matches English. |  |
| `studioRegexUnreadable` | ja | K | Interpolation intact, matches English. |  |
| `studioRegexUnreadable` | cn | K | Matches English; ${reason} preserved; full-width colon fits cn. |  |
| `studioRegexUnreadable` | zh-Hant | K | Interpolation intact, full-width colon, matches English. |  |
| `studioRegexUnreadable` | de | K | Interpolation ${reason} intact; matches English. |  |
| `studioRegexUnreadable` | es | K | Matches English; ${reason} intact. |  |
| `studioRegexUnreadable` | vi | K | Interpolation intact; matches English. |  |
| `studioRiskyUnreadable` | ko | K | Matches English incl. replace-on-press and undo-restores consequences. |  |
| `studioRiskyUnreadable` | ja | K | Matches English, keeps replace-on-press and undo consequences. |  |
| `studioRiskyUnreadable` | cn | K | Matches English, keeps the replace-on-press and undo consequences. |  |
| `studioRiskyUnreadable` | zh-Hant | K | Keeps replace and undo-restores consequences from English. |  |
| `studioRiskyUnreadable` | de | K | Matches English; press and undo behavior preserved. |  |
| `studioRiskyUnreadable` | es | K | Faithful, keeps undo consequence. |  |
| `studioRiskyUnreadable` | vi | K | Matches English incl. undo consequence. |  |
| `studioScriptsEventRestoreFailed` | ko | K | Signature intact; singular/plural branches match English. |  |
| `studioScriptsEventRestoreFailed` | ja | K | Matches English; ${n}件 handles singular and plural. |  |
| `studioScriptsEventRestoreFailed` | cn | K | Matches English; singular/plural branch and ${n} preserved. |  |
| `studioScriptsEventRestoreFailed` | zh-Hant | K | Singular/plural branches and ${n} preserved. |  |
| `studioScriptsEventRestoreFailed` | de | K | Singular and plural forms correct, ${n} intact. |  |
| `studioScriptsEventRestoreFailed` | es | K | Plural logic correct for 1, 2, 12345. |  |
| `studioScriptsEventRestoreFailed` | vi | K | Both branches preserved; ${n} intact; 'sự kiện' consistent. |  |
| `studioScriptsRowRestoreFailed` | ko | K | Matches English; 트리거 consistent across ko. |  |
| `studioScriptsRowRestoreFailed` | ja | K | Matches English; トリガー consistent in ja. |  |
| `studioScriptsRowRestoreFailed` | cn | K | Matches English; 触发器 consistent across scripts keys. |  |
| `studioScriptsRowRestoreFailed` | zh-Hant | K | Matches English; 觸發器 term consistent. |  |
| `studioScriptsRowRestoreFailed` | de | K | Matches English; 'Trigger' consistent with sibling keys. |  |
| `studioScriptsRowRestoreFailed` | es | K | 'activador' consistent with studioScriptsRowRestored. |  |
| `studioScriptsRowRestoreFailed` | vi | K | 'trigger' consistent with studioScriptsRowRestored. |  |
| `studioScriptsUnreadable` | ko | K | Matches English incl. kept-as-is outcome. |  |
| `studioScriptsUnreadable` | ja | K | Matches English, keeps unchanged-as-is outcome. |  |
| `studioScriptsUnreadable` | cn | K | Matches English and keeps the kept-unchanged consequence. |  |
| `studioScriptsUnreadable` | zh-Hant | K | Keeps cannot-edit and kept-as-is outcomes. |  |
| `studioScriptsUnreadable` | de | K | Matches English; kept-as-is consequence preserved. |  |
| `studioScriptsUnreadable` | es | K | Matches English; kept-as-is consequence preserved. |  |
| `studioScriptsUnreadable` | vi | K | Matches English incl. kept-as-is consequence. |  |
| `studioScriptsUnreadableBlocks` | ko | K | Matches English; unchanged-list outcome preserved. |  |
| `studioScriptsUnreadableBlocks` | ja | K | Matches English, keeps unchanged outcome. |  |
| `studioScriptsUnreadableBlocks` | cn | K | Matches English and keeps unchanged-list consequence. |  |
| `studioScriptsUnreadableBlocks` | zh-Hant | K | Keeps refused-change and unchanged-list distinction. |  |
| `studioScriptsUnreadableBlocks` | de | K | Matches English; unchanged-list consequence preserved. |  |
| `studioScriptsUnreadableBlocks` | es | K | Matches English; unchanged outcome preserved. |  |
| `studioScriptsUnreadableBlocks` | vi | K | Matches English incl. unchanged outcome. |  |
| `studioScriptsUnreadableRemove` | ko | K | Short button label, conventional term. |  |
| `studioScriptsUnreadableRemove` | ja | K | Short button label, conventional term. |  |
| `studioScriptsUnreadableRemove` | cn | K | Short button label matching English; 移除 consistent in cn. |  |
| `studioScriptsUnreadableRemove` | zh-Hant | K | Short button label, 移除 consistent. |  |
| `studioScriptsUnreadableRemove` | de | K | Short button label, consistent with 'entfernen' in aria name. |  |
| `studioScriptsUnreadableRemove` | es | K | Short button label, 'Quitar' consistent. |  |
| `studioScriptsUnreadableRemove` | vi | K | 'Xóa' is consistent with other remove actions in vi; short button. |  |
| `studioScriptsUnreadableRemoveName` | ko | K | Signature intact; label matches visible 제거 and positional number. |  |
| `studioScriptsUnreadableRemoveName` | ja | K | Matches English aria label, ${n} intact and consistent with Remove label. |  |
| `studioScriptsUnreadableRemoveName` | cn | K | Matches English aria label; ${n} preserved. |  |
| `studioScriptsUnreadableRemoveName` | zh-Hant | K | Interpolation intact; accessible name matches visible 移除 label. |  |
| `studioScriptsUnreadableRemoveName` | de | K | ${n} intact; matches English accessible name. |  |
| `studioScriptsUnreadableRemoveName` | es | K | Accessible name keeps ${n}; matches English. |  |
| `studioScriptsUnreadableRemoveName` | vi | K | ${n} intact; positional label matches English. |  |
| `studioScriptsUnreadableReset` | ko | K | Button label states the consequence (replace with empty list) as English. |  |
| `studioScriptsUnreadableReset` | ja | K | Matches English button label. |  |
| `studioScriptsUnreadableReset` | cn | K | Matches English button; says exactly what happens. |  |
| `studioScriptsUnreadableReset` | zh-Hant | K | Button label matches English action. |  |
| `studioScriptsUnreadableReset` | de | K | Matches English button label. |  |
| `studioScriptsUnreadableReset` | es | K | Matches English, states the consequence. |  |
| `studioScriptsUnreadableReset` | vi | K | Matches English. |  |
| `studioScriptsUnreadableRow` | ko | A | New English says Studio can't read it as a trigger; matches sibling studioScriptsUnreadable wording. | 이 항목은 트리거가 아닙니다. 그대로 유지됩니다. -> Studio에서 이 항목을 트리거로 읽을 수 없습니다. 그대로 유지됩니다. |
| `studioScriptsUnreadableRow` | ja | A | Follows new English ('can't read this item as a trigger'). Adjacent ja siblings (studioScriptsUnreadable, ...Blocks) write Studio unspaced ... | この項目はトリガーではありません。そのまま保持されます。 -> Studioではこの項目をトリガーとして読み取れません。そのまま保持されます。 |
| `studioScriptsUnreadableRow` | cn | A | New English says Studio can't read it as a trigger; cn asserts it is not one. Studio term matches line 2631. | 此项不是触发器。它将保持原样。 -> Studio 无法将此项作为触发器读取。它将保持原样。 |
| `studioScriptsUnreadableRow` | zh-Hant | A | English changed to 'Studio can't read this item as a trigger'; avoids the unverified 'is not a trigger' claim. Matches sibling Studio wordi... | 此項目不是觸發器。它將保持原樣。 -> Studio 無法將此項目讀取為觸發器。它將保持原樣。 |
| `studioScriptsUnreadableRow` | de | A | New English says Studio can't read the item as a trigger; the old 'is no trigger' claim is gone. | Dieser Eintrag ist kein Trigger. Er bleibt unverändert. -> Studio kann diesen Eintrag nicht als Trigger lesen. Er bleibt unverändert. |
| `studioScriptsUnreadableRow` | es | A | New English says Studio can't read it as a trigger; current text asserts it is not one. Matches 'Studio no puede' usage. | Este elemento no es un activador. Se deja como está. -> Studio no puede leer este elemento como activador. Se deja como está. |
| `studioScriptsUnreadableRow` | vi | A | English changed: Studio can't read this item as a trigger; vi must say reading failed, not that it isn't one. | Mục này không phải là trigger. Mục này được giữ nguyên. -> Studio không đọc được mục này như một trigger. Mục này được giữ nguyên. |
| `studioStoreFail` | ko | K | Matches English; retry/drop buttons adjacent. |  |
| `studioStoreFail` | ja | K | Matches English, no cause claimed. |  |
| `studioStoreFail` | cn | K | Matches English; no cause claimed; Retry/Drop sit beside it. |  |
| `studioStoreFail` | zh-Hant | K | Short status matches English. |  |
| `studioStoreFail` | de | K | Short status next to Retry/Drop; matches English. |  |
| `studioStoreFail` | es | K | Matches English. |  |
| `studioStoreFail` | vi | K | Matches English; Retry/Drop adjacent. |  |
| `studioTgUnreadable` | ko | R | Korean matches English, but the label also covers readable blank lines and stray group ends; English overclaims. |  |
| `studioTgUnreadable` | ja | R | ja matches English, but the English label also covers readable blank lines and stray group ends; English overclaims, enDefect. |  |
| `studioTgUnreadable` | cn | K | English unchanged; cn label faithful. Label breadth is an English-source matter (also names blank and stray group-end lines). |  |
| `studioTgUnreadable` | zh-Hant | K | Short label matches English; overclaim for blank or stray group-end lines is an English-side defect (suggest 'Raw line'). |  |
| `studioTgUnreadable` | de | K | Matches English label. English overclaims for blank and stray group-end lines (enDefect), not a de fault. |  |
| `studioTgUnreadable` | es | R | English 'Unreadable line' also labels readable blank lines and stray group ends; es mirrors it. English decision needed. |  |
| `studioTgUnreadable` | vi | R | English "Unreadable line" overclaims for readable blank lines and stray group ends; vi mirrors it, so the English decides. |  |
| `studioTgUnreadableCount` | ko | K | Signature intact; Korean has no plural split; matches English. |  |
| `studioTgUnreadableCount` | ja | K | Matches English; {n}件 correct for any count. |  |
| `studioTgUnreadableCount` | cn | K | Matches English; ${n} preserved; no plural needed in Chinese. 对话 vs 聊天 term: cn uses 聊天 consistently. |  |
| `studioTgUnreadableCount` | zh-Hant | K | Interpolation intact; 對話 matches sibling studioTgEmptyGroup on the same screen. |  |
| `studioTgUnreadableCount` | vi | K | No plural needed in vi; ${n} intact; 'cuộc trò chuyện' consistent. |  |
| `studioTgUsesKeyBlocked` | ko | K | Interpolation intact; 모두 업데이트 and 열기 match button labels studioTgUsesUpdateAll/Open. |  |
| `studioTgUsesKeyBlocked` | ja | K | Button names 「すべて更新」「開く」 match studioTgUsesUpdateAll and studioTgUsesOpen; ${keys} intact. |  |
| `studioTgUsesKeyBlocked` | cn | K | Matches English; ${keys} preserved; ‘’ quoting and 全部更新 label match neighbouring cn studioTg keys. |  |
| `studioTgUsesKeyBlocked` | zh-Hant | K | Interpolation intact; 「」 quoting and 鍵 consistent with siblings; keeps manual-remedy. |  |
| `studioTgUsesKeyBlocked` | de | K | ${keys} intact; du imperative consistent with neighboring Studio strings; matches English. |  |
| `studioTgUsesKeyBlocked` | es | K | Matches English; ${keys} intact; tú register consistent. |  |
| `studioTgUsesKeyBlocked` | vi | K | Button names 'Cập nhật tất cả' and 'Mở' match studioTgUsesUpdateAll/Open; ${keys} intact. |  |
| `themePackBrokenFiles_placeholder_removed` | de | K | placeholder |  |
| `themePackBrokenRefused` | ko | K | Matches English, fits the themePackBroken slot, consistent with sibling Broken keys. |  |
| `themePackBrokenRefused` | ja | K | Matches English and fits the themePackBroken slot; no unguaranteed claim. |  |
| `themePackBrokenRefused` | cn | K | Matches English, fills themePackBroken reason slot; consistent with cn sibling Broken keys and terms. |  |
| `themePackBrokenRefused` | zh-Hant | K | Matches English; fits the themePackBroken sentence slot and neighbouring zh-Hant register. |  |
| `themePackBrokenRefused` | de | K | Matches English; fits the {reason} slot of themePackBroken grammatically. |  |
| `themePackBrokenRefused` | es | K | Fits the themePackBroken slot, matches English, no unguaranteed claim. |  |
| `themePackBrokenRefused` | vi | K | Matches English as a reason slot of themePackBroken; terms consistent with sibling vi keys. |  |
| `themePackBrokenUnreadable` | ko | K | Matches English and the slot; same term 저장된 항목 as sibling keys. |  |
| `themePackBrokenUnreadable` | ja | K | Matches English; fits themePackBroken slot with 削除 term consistent. |  |
| `themePackBrokenUnreadable` | cn | K | Matches English; reads correctly after the colon in themePackBroken. |  |
| `themePackBrokenUnreadable` | zh-Hant | K | Matches English; reads naturally in the themePackBroken slot. |  |
| `themePackBrokenUnreadable` | de | K | Matches English and the reason slot; no unguaranteed claim. |  |
| `themePackBrokenUnreadable` | es | K | Fits the themePackBroken slot and matches English. |  |
| `themePackBrokenUnreadable` | vi | K | Matches English; fits themePackBroken reason slot. |  |
| `themePackInstallFailed` | ko | A | New English is cause-neutral and no longer claims not installed; keeps the -요 register of themePack strings. | 예상하지 못한 오류로 테마 팩을 설치할 수 없었어요. -> 테마 팩을 설치하는 중 문제가 발생했어요. |
| `themePackInstallFailed` | ja | A | English changed to 'Something went wrong while installing'; ja still claims not installed. Matches new English, term テーマパック kept. | 予期しないエラーのため、テーマパックをインストールできませんでした。 -> テーマパックのインストール中に問題が発生しました。 |
| `themePackInstallFailed` | cn | A | New English is a neutral 'something went wrong'; current cn still claims it could not be installed. | 由于发生意外错误，无法安装主题包。 -> 安装主题包时出错。 |
| `themePackInstallFailed` | zh-Hant | A | English changed to 'Something went wrong while installing'; current text flatly claims not installed. | 因發生未預期的錯誤，無法安裝主題包。 -> 安裝主題包時發生錯誤。 |
| `themePackInstallFailed` | de | A | New English no longer claims the pack was not installed; German must drop 'nicht installiert werden'. | Das Design-Paket konnte wegen eines unerwarteten Fehlers nicht installiert werden. -> Beim Installieren des Design-Pakets ist ein Fehler aufgetreten. |
| `themePackInstallFailed` | es | A | New English no longer claims the pack was not installed; es must follow. | No se pudo instalar el paquete de tema por un error inesperado. -> Algo salió mal al instalar el paquete de tema. |
| `themePackInstallFailed` | vi | A | English changed to "Something went wrong while installing the theme pack."; vi must drop the flat not-installed claim. | Không thể cài đặt gói chủ đề do một lỗi không mong muốn. -> Đã xảy ra sự cố khi cài đặt gói chủ đề. |
| `themePackInstallFailedFiles` | ko | K | Faithful to English, keeps 'not installed' and the retry remedy. |  |
| `themePackInstallFailedFiles` | ja | K | Matches English including outcome (not installed) and remedy. |  |
| `themePackInstallFailedFiles` | cn | K | Faithful to English; states not installed and remedy; no extra claims. |  |
| `themePackInstallFailedFiles` | zh-Hant | K | Matches English meaning, outcome and remedy. |  |
| `themePackInstallFailedFiles` | de | K | Matches English; states not installed (no record added) and remedy. |  |
| `themePackInstallFailedFiles` | es | K | Matches English and the not-installed guarantee; tuteo register consistent. |  |
| `themePackInstallFailedFiles` | vi | K | Matches English, including not-installed outcome and retry remedy. |  |
| `themePackInstallFlow_placeholder_unused` | es | K | placeholder removed below |  |
| `themePackRefuseCompression` | ko | K | Matches English with interpolation and remedy intact. |  |
| `themePackRefuseCompression` | ja | K | Matches English, interpolation intact, remedy kept. |  |
| `themePackRefuseCompression` | cn | K | Matches English, ${name} preserved, remedy kept. |  |
| `themePackRefuseCompression` | zh-Hant | K | Matches English, interpolation intact, remedy kept. |  |
| `themePackRefuseCompression` | de | K | Matches English, keeps ${name}, formal Sie imperative consistent. |  |
| `themePackRefuseCompression` | es | K | Matches English, interpolation intact, Deflate remedy kept. |  |
| `themePackRefuseCompression` | vi | K | Matches English; interpolation intact. |  |
| `themePackRefuseDamaged` | ko | K | Matches English meaning and register. |  |
| `themePackRefuseDamaged` | ja | K | Matches English; wording effective. |  |
| `themePackRefuseDamaged` | cn | K | Matches English; 损坏 consistent with themePackBrokenFiles. |  |
| `themePackRefuseDamaged` | zh-Hant | K | Matches English. |  |
| `themePackRefuseDamaged` | de | K | Matches English; consistent term Design-Paket. |  |
| `themePackRefuseDamaged` | es | K | Matches English; term 'paquete de tema' consistent. |  |
| `themePackRefuseDamaged` | vi | K | Matches English, no unguaranteed claim added. |  |
| `themePackRefuseDuplicateName` | ko | K | Matches English; interpolation and quotes preserved. |  |
| `themePackRefuseDuplicateName` | ja | K | Matches English; interpolation and case-insensitive note kept. |  |
| `themePackRefuseDuplicateName` | cn | K | Matches English; interpolation intact; curly quotes are the cn locale convention. |  |
| `themePackRefuseDuplicateName` | zh-Hant | K | Matches English; zh-Hant corner quotes are the locale's convention. |  |
| `themePackRefuseDuplicateName` | de | K | Matches English incl. case-insensitive note and ${name}. |  |
| `themePackRefuseDuplicateName` | es | K | Matches English, interpolation and quoting intact. |  |
| `themePackRefuseDuplicateName` | vi | K | Matches English; escaped quotes in the template literal render as straight quotes, so runtime is correct. |  |
| `themePackRefuseEncrypted` | ko | K | Matches English. |  |
| `themePackRefuseEncrypted` | ja | K | Matches English. |  |
| `themePackRefuseEncrypted` | cn | K | Matches English, simple and correct. |  |
| `themePackRefuseEncrypted` | zh-Hant | K | Matches English. |  |
| `themePackRefuseEncrypted` | de | K | Matches English; short and effective. |  |
| `themePackRefuseEncrypted` | es | K | Matches English, effective. |  |
| `themePackRefuseEncrypted` | vi | K | Matches English. |  |
| `themePackRefuseFileTooLarge` | ko | K | Matches English, limit and name interpolations intact. |  |
| `themePackRefuseFileTooLarge` | ja | K | Matches English; both interpolations kept. |  |
| `themePackRefuseFileTooLarge` | cn | K | Matches English; name and limit preserved; limit meaning kept. |  |
| `themePackRefuseFileTooLarge` | zh-Hant | K | Matches English, both interpolations kept. |  |
| `themePackRefuseFileTooLarge` | de | K | Matches English and interpolations; case of apposition slightly loose but understandable (taste only). |  |
| `themePackRefuseFileTooLarge` | es | K | Matches English, both interpolations kept. |  |
| `themePackRefuseFileTooLarge` | vi | K | Matches English; name and limit interpolations intact. |  |
| `themePackRefuseFontLicense` | ko | K | Matches English; 폰트 and 라이선스 consistent with locale. |  |
| `themePackRefuseFontLicense` | ja | K | Matches English; manifest.json and 'exactly one' preserved. |  |
| `themePackRefuseFontLicense` | cn | K | Matches English, 'exactly one' kept as 恰好一条; manifest.json literal intact. |  |
| `themePackRefuseFontLicense` | zh-Hant | K | Matches English; 字型 is the locale term for font. |  |
| `themePackRefuseFontLicense` | de | K | Matches English; 'genau einen' preserves exactly-one rule. |  |
| `themePackRefuseFontLicense` | es | K | Matches English; literal manifest.json kept. |  |
| `themePackRefuseFontLicense` | vi | K | Matches English; 'phông chữ' used consistently for font. |  |
| `themePackRefuseIconAnimated` | ko | K | Matches English. |  |
| `themePackRefuseIconAnimated` | ja | K | Matches English including remedy. |  |
| `themePackRefuseIconAnimated` | cn | K | Matches English meaning and requirement. |  |
| `themePackRefuseIconAnimated` | zh-Hant | K | Matches English. |  |
| `themePackRefuseIconAnimated` | de | K | Matches English; Symbol term consistent with other icon keys. |  |
| `themePackRefuseIconAnimated` | es | K | Matches English; icono/imagen estática consistent. |  |
| `themePackRefuseIconAnimated` | vi | K | Matches English. |  |
| `themePackRefuseIconDimensions` | ko | K | Matches English, pixel limit preserved. |  |
| `themePackRefuseIconDimensions` | ja | K | Matches English; limit interpolation kept. |  |
| `themePackRefuseIconDimensions` | cn | K | Matches English; wider-or-taller and limit kept. |  |
| `themePackRefuseIconDimensions` | zh-Hant | K | Matches English, limit interpolation kept. |  |
| `themePackRefuseIconDimensions` | de | K | Matches English and ${limit}. |  |
| `themePackRefuseIconDimensions` | es | K | Matches English, limit interpolation kept. |  |
| `themePackRefuseIconDimensions` | vi | K | Matches English; limit interpolation intact. |  |
| `themePackRefuseIconMissing` | ko | K | Matches English. |  |
| `themePackRefuseIconMissing` | ja | K | Matches English. |  |
| `themePackRefuseIconMissing` | cn | K | Matches English; literal manifest.json kept. |  |
| `themePackRefuseIconMissing` | zh-Hant | K | Matches English. |  |
| `themePackRefuseIconMissing` | de | K | Matches English; no extra claim. |  |
| `themePackRefuseIconMissing` | es | K | Matches English. |  |
| `themePackRefuseIconMissing` | vi | K | Matches English; manifest.json literal kept. |  |
| `themePackRefuseIconTooLarge` | ko | K | Matches English, limit preserved. |  |
| `themePackRefuseIconTooLarge` | ja | K | Matches English; limit interpolation kept. |  |
| `themePackRefuseIconTooLarge` | cn | K | Matches English; limit interpolation preserved. |  |
| `themePackRefuseIconTooLarge` | zh-Hant | K | Matches English, limit kept. |  |
| `themePackRefuseIconTooLarge` | de | K | Matches English and ${limit}. |  |
| `themePackRefuseIconTooLarge` | es | K | Matches English, interpolation kept. |  |
| `themePackRefuseIconTooLarge` | vi | K | Matches English; limit interpolation intact. |  |
| `themePackRefuseIconType` | ko | K | Matches English; literal images/ preserved. |  |
| `themePackRefuseIconType` | ja | K | Matches English; images/ literal preserved. |  |
| `themePackRefuseIconType` | cn | K | Matches English, images/ literal and formats preserved. |  |
| `themePackRefuseIconType` | zh-Hant | K | Matches English; images/ literal preserved. |  |
| `themePackRefuseIconType` | de | K | Matches English; keeps images/ literal. |  |
| `themePackRefuseIconType` | es | K | Matches English; images/ literal kept. |  |
| `themePackRefuseIconType` | vi | K | Matches English; images/ literal kept. |  |
| `themePackRefuseIconUnreadable` | ko | K | Matches English. |  |
| `themePackRefuseIconUnreadable` | ja | K | Matches English; no cause claimed. |  |
| `themePackRefuseIconUnreadable` | cn | K | Matches English; no cause claimed beyond English. |  |
| `themePackRefuseIconUnreadable` | zh-Hant | K | Matches English. |  |
| `themePackRefuseIconUnreadable` | de | K | Matches English; no cause claimed. |  |
| `themePackRefuseIconUnreadable` | es | K | Matches English and claims no unknown cause. |  |
| `themePackRefuseIconUnreadable` | vi | K | Matches English; no added cause claim. |  |
| `themePackRefuseLicenseWithoutFont` | ko | K | Matches English meaning with file interpolation intact. |  |
| `themePackRefuseLicenseWithoutFont` | ja | K | Matches English; interpolation kept. |  |
| `themePackRefuseLicenseWithoutFont` | cn | K | Matches English; file interpolation preserved. |  |
| `themePackRefuseLicenseWithoutFont` | zh-Hant | K | Matches English; interpolation intact. |  |
| `themePackRefuseLicenseWithoutFont` | de | K | Matches English and ${file}. |  |
| `themePackRefuseLicenseWithoutFont` | es | K | Matches English, file interpolation kept. |  |
| `themePackRefuseLicenseWithoutFont` | vi | K | Matches English. |  |
| `themePackRefuseManifestField` | ko | K | Matches English; field interpolation and quotes intact. |  |
| `themePackRefuseManifestField` | ja | K | Matches English; field interpolation and quotes kept. |  |
| `themePackRefuseManifestField` | cn | K | Matches English; field interpolation and 缺失或无效 correct. |  |
| `themePackRefuseManifestField` | zh-Hant | K | Matches English; full-width colon and quotes fit locale. |  |
| `themePackRefuseManifestField` | de | K | Matches English; field interpolation intact. |  |
| `themePackRefuseManifestField` | es | K | Matches English, missing-or-invalid distinction preserved. |  |
| `themePackRefuseManifestField` | vi | K | Matches English; escaped quotes render correctly in the template literal. |  |
| `themePackRefuseManifestMissing` | ko | K | Matches English. |  |
| `themePackRefuseManifestMissing` | ja | K | Matches English; top-level distinction kept. |  |
| `themePackRefuseManifestMissing` | cn | K | Matches English, top-level meaning kept. |  |
| `themePackRefuseManifestMissing` | zh-Hant | K | Matches English. |  |
| `themePackRefuseManifestMissing` | de | K | Matches English incl. top-level condition. |  |
| `themePackRefuseManifestMissing` | es | K | Matches English. |  |
| `themePackRefuseManifestMissing` | vi | K | Matches English. |  |
| `themePackRefuseManifestUnreadable` | ko | K | Matches English. |  |
| `themePackRefuseManifestUnreadable` | ja | K | Matches English. |  |
| `themePackRefuseManifestUnreadable` | cn | K | Matches English; no extra claims. |  |
| `themePackRefuseManifestUnreadable` | zh-Hant | K | Matches English. |  |
| `themePackRefuseManifestUnreadable` | de | K | Matches English; effective. |  |
| `themePackRefuseManifestUnreadable` | es | K | Matches English. |  |
| `themePackRefuseManifestUnreadable` | vi | K | Matches English. |  |
| `themePackRefuseNewerFormat` | ko | K | Matches English including the update remedy. |  |
| `themePackRefuseNewerFormat` | ja | K | Matches English including remedy. |  |
| `themePackRefuseNewerFormat` | cn | K | Matches English including update remedy; 请 before imperative is standard. |  |
| `themePackRefuseNewerFormat` | zh-Hant | K | Matches English including the update remedy. |  |
| `themePackRefuseNewerFormat` | de | K | Matches English incl. remedy; Sie imperative consistent. |  |
| `themePackRefuseNewerFormat` | es | K | Matches English, remedy kept, tuteo consistent. |  |
| `themePackRefuseNewerFormat` | vi | K | Matches English including update remedy. |  |
| `themePackRefuseNotAPack` | ko | K | Matches English; .risutheme literal preserved. |  |
| `themePackRefuseNotAPack` | ja | K | Matches English; .risutheme literal kept. |  |
| `themePackRefuseNotAPack` | cn | K | Matches English; .risutheme literal kept. |  |
| `themePackRefuseNotAPack` | zh-Hant | K | Matches English; .risutheme literal kept. |  |
| `themePackRefuseNotAPack` | de | K | Matches English. |  |
| `themePackRefuseNotAPack` | es | K | Matches English. |  |
| `themePackRefuseNotAPack` | vi | K | Matches English; .risutheme literal kept. |  |
| `themePackRefuseNotThisKind` | ko | K | Matches English; literal "kind": "risutheme" preserved. |  |
| `themePackRefuseNotThisKind` | ja | K | Matches English; literal "kind": "risutheme" preserved. |  |
| `themePackRefuseNotThisKind` | cn | K | Matches English; "kind": "risutheme" literal intact. |  |
| `themePackRefuseNotThisKind` | zh-Hant | K | Matches English; literal "kind": "risutheme" unchanged. |  |
| `themePackRefuseNotThisKind` | de | A | Current de.ts has capital 'Ihre', reading as the user's own manifest; the ZIP's is meant (English 'its'). Lowercase 'ihre' fixes meaning; l... | Diese ZIP-Datei ist kein Design-Paket: Ihre manifest.json enthält nicht "kind": "risutheme". -> Diese ZIP-Datei ist kein Design-Paket: ihre manifest.json enthält nicht "kind": "risutheme". |
| `themePackRefuseNotThisKind` | es | K | Matches English; literal "kind": "risutheme" kept. |  |
| `themePackRefuseNotThisKind` | vi | K | Matches English; literal "kind": "risutheme" preserved. |  |
| `themePackRefuseNotUtf8` | ko | K | Matches English. |  |
| `themePackRefuseNotUtf8` | ja | K | Matches English. |  |
| `themePackRefuseNotUtf8` | cn | K | Matches English; name preserved, UTF-8 literal. |  |
| `themePackRefuseNotUtf8` | zh-Hant | K | Matches English. |  |
| `themePackRefuseNotUtf8` | de | K | Matches English, names the file, no unguaranteed claim. |  |
| `themePackRefuseNotUtf8` | es | K | Matches English. |  |
| `themePackRefuseNotUtf8` | vi | K | Matches English. |  |
| `themePackRefusePackTooLarge` | ko | A | Adds unsupported claim (typical packs much smaller) and drops English's 'the most a theme pack may hold' limit statement; restore English m... | (limit) => '이 파일은 압축을 풀면 ${limit}를 넘어요. 일반적인 테마 팩보다 훨씬 커서 열지 않았어요.' -> 이 파일은 압축을 풀면 ${limit}를 넘어요. 테마 팩이 담을 수 있는 최대 크기를 넘어서 열지 않았어요. |
| `themePackRefusePackTooLarge` | ja | K | Matches English meaning, limit kept, not-opened outcome kept; phrasing awkward but understandable. |  |
| `themePackRefusePackTooLarge` | cn | K | Matches English as it stands; both paths still true in practice. |  |
| `themePackRefusePackTooLarge` | zh-Hant | K | Matches English, including 'not opened'; limit kept. |  |
| `themePackRefusePackTooLarge` | de | K | Matches English meaning, limit interpolation kept; formal Sie-neutral phrasing. |  |
| `themePackRefusePackTooLarge` | es | K | Matches English; 'al descomprimirse' mirrors the English unpacks wording. |  |
| `themePackRefusePackTooLarge` | vi | K | Matches English; limit intact. English minor overclaim on the file-size pre-check path is mirrored faithfully. |  |
| `themePackRefuseSvg` | ko | K | Matches English. |  |
| `themePackRefuseSvg` | ja | K | Matches English. |  |
| `themePackRefuseSvg` | cn | K | Matches English; name preserved. |  |
| `themePackRefuseSvg` | zh-Hant | K | Matches English. |  |
| `themePackRefuseSvg` | de | K | Matches English, names the file and cause. |  |
| `themePackRefuseSvg` | es | K | Matches English. |  |
| `themePackRefuseSvg` | vi | K | Matches English. |  |
| `themePackRefuseTarget` | ko | K | Matches English; example url("fonts/Name.woff2") literal preserved. |  |
| `themePackRefuseTarget` | ja | K | Matches English; url("fonts/Name.woff2") literal and both interpolations kept. |  |
| `themePackRefuseTarget` | cn | K | Matches English; url("fonts/Name.woff2") literal and remedy kept. |  |
| `themePackRefuseTarget` | zh-Hant | K | Matches English with remedy and url("fonts/Name.woff2") example intact. |  |
| `themePackRefuseTarget` | de | K | Matches English, url("fonts/Name.woff2") literal kept, Sie imperative consistent. |  |
| `themePackRefuseTarget` | es | K | Matches English; url("fonts/Name.woff2") literal and remedy kept. |  |
| `themePackRefuseTarget` | vi | K | Matches English; url("fonts/Name.woff2") literal preserved, escaped quotes render correctly. |  |
| `themePackRefuseTooManyFiles` | ko | K | Matches English; count limit preserved. |  |
| `themePackRefuseTooManyFiles` | ja | K | Matches English; count limit kept. |  |
| `themePackRefuseTooManyFiles` | cn | K | Matches English; limit count and classifier correct. |  |
| `themePackRefuseTooManyFiles` | zh-Hant | K | Matches English, limit kept. |  |
| `themePackRefuseTooManyFiles` | de | K | Matches English, limit interpolation kept, Design-Paket term consistent. |  |
| `themePackRefuseTooManyFiles` | es | K | Matches English. |  |
| `themePackRefuseTooManyFiles` | vi | K | Matches English; limit interpolation intact. |  |
| `themePackRefuseUnknownFile` | ko | K | Matches English; allowed-kinds list preserved. |  |
| `themePackRefuseUnknownFile` | ja | K | Matches English; allowed list preserved. |  |
| `themePackRefuseUnknownFile` | cn | K | Matches English; allowed-kinds list fully preserved. |  |
| `themePackRefuseUnknownFile` | zh-Hant | K | Matches English including the allowed-file list. |  |
| `themePackRefuseUnknownFile` | de | K | Matches English including full list of allowed kinds. |  |
| `themePackRefuseUnknownFile` | es | K | Matches English, full allowed list kept. |  |
| `themePackRefuseUnknownFile` | vi | K | Matches English including the full list of allowed kinds. |  |
| `themePackRefuseUnsafeName` | ko | K | Matches English; allowed characters and locations preserved. |  |
| `themePackRefuseUnsafeName` | ja | K | Matches English; allowed characters and locations preserved. |  |
| `themePackRefuseUnsafeName` | cn | K | Matches English; allowed characters and locations preserved. |  |
| `themePackRefuseUnsafeName` | zh-Hant | K | Matches English including allowed characters and locations. |  |
| `themePackRefuseUnsafeName` | de | K | Matches English, keeps allowed characters and locations remedy, Sie register. |  |
| `themePackRefuseUnsafeName` | es | K | Matches English, remedy and allowed characters kept. |  |
| `themePackRefuseUnsafeName` | vi | K | Matches English including remedy and allowed locations. |  |
| `themePackRefuseWrongContent` | ko | K | Matches English. |  |
| `themePackRefuseWrongContent` | ja | K | Matches English. |  |
| `themePackRefuseWrongContent` | cn | K | Matches English; name preserved. |  |
| `themePackRefuseWrongContent` | zh-Hant | K | Matches English. |  |
| `themePackRefuseWrongContent` | de | K | Matches English, no unguaranteed claim. |  |
| `themePackRefuseWrongContent` | es | K | Matches English. |  |
| `themePackRefuseWrongContent` | vi | K | Matches English. |  |
| `themePackRefuseWrongKind` | ko | K | Matches English. |  |
| `themePackRefuseWrongKind` | ja | K | Matches English; both interpolations kept. |  |
| `themePackRefuseWrongKind` | cn | K | Matches English; sheet and target preserved. |  |
| `themePackRefuseWrongKind` | zh-Hant | K | Matches English. |  |
| `themePackRefuseWrongKind` | de | K | Matches English, both interpolations kept. |  |
| `themePackRefuseWrongKind` | es | K | Matches English. |  |
| `themePackRefuseWrongKind` | vi | K | Matches English; escaped quotes render correctly. |  |
| `themePackRefuseZip64` | ko | K | Matches English including the remedy; slightly wordy but accurate. |  |
| `themePackRefuseZip64` | ja | K | Matches English including remedy. |  |
| `themePackRefuseZip64` | cn | K | Matches English including remedy. |  |
| `themePackRefuseZip64` | zh-Hant | K | Matches English including the remedy. |  |
| `themePackRefuseZip64` | de | K | Matches English including the remedy, Sie register. |  |
| `themePackRefuseZip64` | es | K | Matches English, remedy kept. |  |
| `themePackRefusedHeader` | ko | K | Matches English; trailing colon preserved. |  |
| `themePackRefusedHeader` | ja | K | Matches English; trailing colon kept, consistent with ja themePackBroken colon style. |  |
| `themePackRefusedHeader` | cn | K | Matches English; full-width colon kept as header lead-in. |  |
| `themePackRefusedHeader` | zh-Hant | K | Matches English; ends with full-width colon before refusal lines. |  |
| `themePackRefusedHeader` | de | K | Matches English, colon kept, ties to following refusal lines. |  |
| `themePackRefusedHeader` | es | K | Matches English; trailing colon kept. |  |
| `themePackRefusedHeader` | vi | K | Matches English; trailing colon kept and 'chưa được cài đặt' states the not-installed outcome. |  |
| `themePackRowLoadFailed` | ko | K | Matches English including the close-and-reopen remedy. |  |
| `themePackRowLoadFailed` | ja | K | Matches English including remedy. |  |
| `themePackRowLoadFailed` | cn | K | Matches English with remedy; terms consistent with cn settings. |  |
| `themePackRowLoadFailed` | zh-Hant | K | Matches English including reopen-Settings remedy. |  |
| `themePackRowLoadFailed` | de | K | Matches English including close-and-reopen remedy, Sie imperative. |  |
| `themePackRowLoadFailed` | es | K | Matches English; Ajustes consistent with locale; remedy kept. |  |
| `themePackRowLoadFailed` | vi | K | Matches English including close-and-reopen remedy. |  |
| `themePackSheetRefused` | ko | K | Matches English; trailing colon preserved. |  |
| `themePackSheetRefused` | ja | K | Matches English; trailing colon kept before lint lines. |  |
| `themePackSheetRefused` | cn | K | Matches English; trailing colon kept before lint lines. |  |
| `themePackSheetRefused` | zh-Hant | K | Matches English; trailing colon kept for following lint lines. |  |
| `themePackSheetRefused` | de | K | Matches English, trailing colon kept before lint lines. |  |
| `themePackSheetRefused` | es | K | Matches English; trailing colon and sheet interpolation kept. |  |
| `themePackSheetRefused` | vi | K | Matches English; colon kept before lint lines. |  |
| `themePackUnreadableDetail` | ko | K | Matches English; 삭제 matches the themePackRemove button label. |  |
| `themePackUnreadableDetail` | ja | K | Matches English; 削除 consistent with themePackRemove button. |  |
| `themePackUnreadableDetail` | cn | K | Matches English; 移除 consistent with themePackRemove; 你 register matches cn. |  |
| `themePackUnreadableDetail` | zh-Hant | K | Matches English; 移除 matches themePackRemove button. |  |
| `themePackUnreadableDetail` | de | K | Matches English, Sie register consistent. |  |
| `themePackUnreadableDetail` | es | K | Matches English; 'Quitar' consistent with themePackRemove. |  |
| `themePackUnreadableDetail` | vi | K | Matches English; 'xóa' consistent with themePackRemove 'Xóa'. |  |
| `themePackUnreadableName` | ko | K | Matches English; short label. |  |
| `themePackUnreadableName` | ja | K | Matches English; short label effective and consistent with themePackBroken name slot. |  |
| `themePackUnreadableName` | cn | K | Matches English; works as tile name and in confirm/notice. |  |
| `themePackUnreadableName` | zh-Hant | K | Matches English; short label, 主題包 term consistent. |  |
| `themePackUnreadableName` | de | K | Matches English, consistent Design-Paket term, works as name in broken notice. |  |
| `themePackUnreadableName` | es | K | Matches English; works as tile name and in themePackBroken sentence. |  |
| `themePackUnreadableName` | vi | K | Matches English; term 'gói chủ đề' consistent. |  |
| `themePackWriteFailed` | ko | K | Matches English, keeps the not-installed outcome. |  |
| `themePackWriteFailed` | ja | K | Matches English; not-installed outcome guaranteed by record-last write order. |  |
| `themePackWriteFailed` | cn | K | Matches English; not-installed claim guaranteed by write order. |  |
| `themePackWriteFailed` | zh-Hant | K | Matches English outcome (not installed). |  |
| `themePackWriteFailed` | de | K | Matches English, 'not installed' claim is guaranteed by write order. |  |
| `themePackWriteFailed` | es | K | Matches English; no-record-created guarantee holds. |  |
| `themePackWriteFailed` | vi | K | Matches English; not-installed outcome preserved. |  |
| `utility.compactionFailed` | ko | A | New English removes the false 'sent without a summary' claim for manual compaction. | 이전 턴을 요약하지 못해 요약 없이 보냈습니다. -> 이전 턴을 요약하지 못했습니다. |
| `utility.compactionFailed` | ja | A | English changed, dropping 'sent without a summary'; ja must drop the false sent claim. | 以前のターンを要約できなかったため、要約なしで送信しました。 -> 以前のターンを要約できませんでした。 |
| `utility.compactionFailed` | cn | A | New English drops 'sent without a summary'; cn must drop the false sent claim for manual compaction. | 无法摘要之前的轮次，已在没有摘要的情况下发送。 -> 无法摘要之前的轮次。 |
| `utility.compactionFailed` | zh-Hant | A | English changed to 'Could not summarize earlier turns.'; remove the 'sent without summary' clause. | 無法摘要之前的輪次，已在沒有摘要的情況下傳送。 -> 無法摘要之前的輪次。 |
| `utility.compactionFailed` | de | A | New English drops 'sent without a summary', false for manual compaction. | Frühere Beiträge konnten nicht zusammengefasst werden; es wurde ohne Zusammenfassung gesendet. -> Frühere Beiträge konnten nicht zusammengefasst werden. |
| `utility.compactionFailed` | es | A | New English drops 'sent without a summary'; es must drop 'se envió sin resumen'. | No se pudieron resumir los turnos anteriores; se envió sin resumen. -> No se pudieron resumir los turnos anteriores. |
| `utility.compactionFailed` | vi | A | English changed: removed "sent without a summary"; vi must match new English. | Không thể tóm tắt các lượt trước; đã gửi mà không có bản tóm tắt. -> Không thể tóm tắt các lượt trước. |
| `utility.copyFailed` | ko | K | Matches English, no unguaranteed claim. |  |
| `utility.copyFailed` | ja | K | Matches English, no unguaranteed claim. |  |
| `utility.copyFailed` | cn | K | Matches English, states only the known failure, no unguaranteed claim. |  |
| `utility.copyFailed` | zh-Hant | K | matches English, no unguaranteed claim; terms 剪貼簿 standard. |  |
| `utility.copyFailed` | de | K | Matches English, no unguaranteed claim. |  |
| `utility.copyFailed` | es | K | Matches English, no unguaranteed claim; consistent with 'Copiado al portapapeles.' |  |
| `utility.copyFailed` | vi | K | Matches English, no unguaranteed claim; 'bộ nhớ tạm' is the standard term for clipboard. |  |
| `utility.damagedOption` | ko | K | Short option label matches English; interpolation intact. |  |
| `utility.damagedOption` | ja | K | Matches English; placeholder intact; short option label. |  |
| `utility.damagedOption` | cn | K | Matches English, {name} intact, short option label in consistent punctuation. |  |
| `utility.damagedOption` | zh-Hant | K | matches English; {name} preserved; fullwidth parentheses consistent with Traditional Chinese file. |  |
| `utility.damagedOption` | de | K | Matches English; short option label, interpolation intact. |  |
| `utility.damagedOption` | es | K | Matches English; terse option label, consistent with damagedPreset wording. |  |
| `utility.damagedOption` | vi | K | Matches English label and keeps {name}; short and effective. |  |
| `utility.damagedPreset` | ko | K | Matches English; trailing colon fits the problem list that follows; 프리셋 matches neighbouring keys. |  |
| `utility.damagedPreset` | ja | K | Matches English, keeps the cannot-use consequence and trailing colon before the list. |  |
| `utility.damagedPreset` | cn | K | Matches English, keeps consequence and trailing colon before problem list; 任务预设 matches other cn keys. |  |
| `utility.damagedPreset` | zh-Hant | K | matches English including trailing colon; 任務預設集 is the term used elsewhere in file. |  |
| `utility.damagedPreset` | de | K | Matches English and keeps trailing colon; 'Aufgaben-Voreinstellung' is used elsewhere in de (Home keys). |  |
| `utility.damagedPreset` | es | K | Faithful to English, ends with colon before list; 'preset' used consistently in this screen. |  |
| `utility.damagedPreset` | vi | K | Matches English, keeps trailing colon before list, 'Cài đặt trước tác vụ' consistent with homeUtility strings. |  |
| `utility.editor.personaUnreadable` | ko | A | New English drops the unverified newer-version cause; Korean must say unreadable instead. | 이 페르소나는 더 최신 버전에서 저장되어 여기서 편집할 수 없습니다. -> 이 페르소나를 읽을 수 없어 여기서 편집할 수 없습니다. |
| `utility.editor.personaUnreadable` | ja | A | English changed to unreadable cause; ja asserted unverified newer-version cause. | このペルソナは新しいバージョンで保存されたため、ここでは編集できません。 -> このペルソナは読み取れないため、ここでは編集できません。 |
| `utility.editor.personaUnreadable` | cn | A | New English removes the unverified 'newer version' cause; cn must say it can't be read. | 此人设由较新版本保存，无法在此编辑。 -> 无法读取此人设，因此无法在此编辑。 |
| `utility.editor.personaUnreadable` | zh-Hant | A | English changed to 'can't be read, so it can't be edited'; removes unverified newer-version cause. 人設 kept per current term. | 此人設由較新版本儲存，無法在此編輯。 -> 無法讀取此人設，因此無法在此編輯。 |
| `utility.editor.personaUnreadable` | de | A | New English states unreadable, not an unverified newer-version cause. | Diese Persona wurde von einer neueren Version gespeichert und kann hier nicht bearbeitet werden. -> Diese Persona ist nicht lesbar und kann deshalb hier nicht bearbeitet werden. |
| `utility.editor.personaUnreadable` | es | A | New English removes the unverified 'newer version' cause; es must say it can't be read. | Esta persona fue guardada por una versión más reciente y no se puede editar aquí. -> Esta persona no se puede leer, así que no se puede editar aquí. |
| `utility.editor.personaUnreadable` | vi | A | English changed: unverified newer-version cause removed; vi must say it can't be read, so can't be edited. | Persona này được lưu bởi phiên bản mới hơn nên không thể chỉnh sửa tại đây. -> Không thể đọc persona này nên không thể chỉnh sửa tại đây. |
| `utility.errorCapped` | ko | K | Matches English; count exact; interpolation intact. |  |
| `utility.errorCapped` | ja | K | Matches English, count placeholder kept, stop consequence preserved. |  |
| `utility.errorCapped` | cn | K | Matches English, {errors} count preserved, 工具调用 and 模型 consistent. |  |
| `utility.errorCapped` | zh-Hant | K | matches English; {errors} kept; 工具呼叫 and 模型 consistent. |  |
| `utility.errorCapped` | de | K | Matches English, count interpolation exact, 'Tool-Aufrufe' consistent with hooks area. |  |
| `utility.errorCapped` | es | K | Matches English, {errors} kept, count exact; 'modelo' and 'herramientas' consistent. |  |
| `utility.errorCapped` | vi | K | Matches English, {errors} kept, 'mô hình' used correctly. |  |
| `utility.failedPrefix` | ko | K | Short prefix with colon, matches English and precedes error text. |  |
| `utility.failedPrefix` | ja | K | Matches English; full-width colon consistent with ja strings. |  |
| `utility.failedPrefix` | cn | K | Matches English, fullwidth colon fits cn convention before appended error text. |  |
| `utility.failedPrefix` | zh-Hant | K | short label prefix, fullwidth colon matches locale convention. |  |
| `utility.failedPrefix` | de | K | Short prefix matches English and the 'Fehlgeschlagen' term used across de. |  |
| `utility.failedPrefix` | es | K | 'Error:' is a natural prefix before any failure text; reads fine concatenated with all failure messages. |  |
| `utility.failedPrefix` | vi | K | Short prefix matching English 'Failed:'; consistent with Thất bại elsewhere. |  |
| `utility.failurePresetGone` | ko | K | Matches English; name interpolation intact; 이(가) is the established placeholder-name particle form. |  |
| `utility.failurePresetGone` | ja | K | Matches English, name interpolation exact. |  |
| `utility.failurePresetGone` | cn | K | Matches English, interpolation intact, nothing unguaranteed. |  |
| `utility.failurePresetGone` | zh-Hant | K | matches English, ${name} kept, corner quotes and 預設集 consistent. |  |
| `utility.failurePresetGone` | de | K | Matches English, interpolation exact, term consistent with Home 'Aufgaben-Voreinstellung'. |  |
| `utility.failurePresetGone` | es | K | Matches English, interpolation intact, 'preset de tarea' consistent. |  |
| `utility.failurePresetGone` | vi | K | Matches English, ${name} intact, term consistent with 'cài đặt trước tác vụ'. |  |
| `utility.failureRunInProgress` | ko | K | Matches English; 유틸리티 consistent with failureUnavailable. |  |
| `utility.failureRunInProgress` | ja | K | Matches English and the call site. |  |
| `utility.failureRunInProgress` | cn | K | Matches English; 工具 is the cn term for Utility in chatShellUtility, so wording is consistent. |  |
| `utility.failureRunInProgress` | zh-Hant | K | matches English; 工具 equals the Utility title term in this locale. |  |
| `utility.failureRunInProgress` | de | K | Matches English; 'Dienstprogramm' is the established de term for Utility in data/home keys. |  |
| `utility.failureRunInProgress` | es | K | Matches English and the 'Utilidad' term used across the es Utility strings. |  |
| `utility.failureRunInProgress` | vi | K | Matches English meaning; Tiện ích matches the screen name. |  |
| `utility.failureUnavailable` | ko | K | Matches English, no unguaranteed claim. |  |
| `utility.failureUnavailable` | ja | K | Matches English and the call site. |  |
| `utility.failureUnavailable` | cn | K | Matches English, uses cn term 工具 for Utility. |  |
| `utility.failureUnavailable` | zh-Hant | K | matches English and uses the same 工具 term as the Utility title. |  |
| `utility.failureUnavailable` | de | K | Matches English, no added claim. |  |
| `utility.failureUnavailable` | es | K | Matches English; 'Utilidad' is the established es product term. |  |
| `utility.failureUnavailable` | vi | K | Matches English; 'Tiện ích' is the established name of the screen. |  |
| `utility.failureUnsupportedReply` | ko | K | Matches English meaning and register. |  |
| `utility.failureUnsupportedReply` | ja | K | Matches English and the call site. |  |
| `utility.failureUnsupportedReply` | cn | K | Matches English, no added claim. |  |
| `utility.failureUnsupportedReply` | zh-Hant | K | matches English; 回傳/不受支援 standard Traditional terms. |  |
| `utility.failureUnsupportedReply` | de | K | Matches English meaning. |  |
| `utility.failureUnsupportedReply` | es | K | Matches English, no unguaranteed claim. |  |
| `utility.failureUnsupportedReply` | vi | K | Matches English; 'mô hình' used for the AI model. |  |
| `utility.failureWorkspaceGone` | ko | K | Matches English; 워크스페이스 is the established term in ko. |  |
| `utility.failureWorkspaceGone` | ja | K | Matches English; workspace term consistent. |  |
| `utility.failureWorkspaceGone` | cn | K | Matches English, 工作区 consistent across the hooks keys. |  |
| `utility.failureWorkspaceGone` | zh-Hant | K | matches English; 工作區 consistent with the rest of the hooks strings. |  |
| `utility.failureWorkspaceGone` | de | K | Matches English; 'Arbeitsbereich' consistent across de. |  |
| `utility.failureWorkspaceGone` | es | K | Matches English; 'espacio de trabajo' consistent across the es workspace strings. |  |
| `utility.failureWorkspaceGone` | vi | K | Matches English; 'không gian làm việc' consistent with the rest of the locale. |  |
| `utility.history.deleteAllLeavesUnreadable` | ko | K | Matches English, leading space preserved, states kept outcome accurately. |  |
| `utility.history.deleteAllLeavesUnreadable` | ja | K | Matches English; leading space preserved for appended sentence. |  |
| `utility.history.deleteAllLeavesUnreadable` | cn | K | Matches English, leading space preserved, states unreadable conversations are kept. |  |
| `utility.history.deleteAllLeavesUnreadable` | zh-Hant | K | keeps leading space and the kept-in-place consequence; matches English. |  |
| `utility.history.deleteAllLeavesUnreadable` | de | K | Matches English, leading space preserved, conveys unreadable conversations are kept. |  |
| `utility.history.deleteAllLeavesUnreadable` | es | K | Matches English, leading space preserved for appending; outcome (left in place) kept. |  |
| `utility.history.deleteAllLeavesUnreadable` | vi | K | Matches English, keeps leading space for appending and the kept-in-place consequence. |  |
| `utility.history.unreadableFooter` | ko | K | Matches English, count branches and interpolation intact; reuses existing 읽을 수 없는 phrasing. |  |
| `utility.history.unreadableFooter` | ja | K | Japanese needs no singular/plural split; count interpolation exact, kept-state preserved. |  |
| `utility.history.unreadableFooter` | cn | K | Matches English, count===1 branch and ${count} preserved, kept outcome retained. |  |
| `utility.history.unreadableFooter` | zh-Hant | K | count branches 1 and n both correct, interpolation intact, kept outcome preserved. |  |
| `utility.history.unreadableFooter` | de | K | Singular/plural branches correct for 1, 0, 2, 12345; matches English. |  |
| `utility.history.unreadableFooter` | es | K | Singular/plural branches correct for 1, 0, 2, 12345; matches English meaning. |  |
| `utility.history.unreadableFooter` | vi | K | Both count branches match English and keep the 'kept' outcome; interpolation intact. |  |
| `utility.hooks.configUnreadable` | ko | K | Matches English, keeps read-only and kept-as-is outcome; name interpolation intact. |  |
| `utility.hooks.configUnreadable` | ja | K | Matches English; read-only and kept-as-is outcomes preserved, name interpolation exact. |  |
| `utility.hooks.configUnreadable` | cn | K | Matches English, ${name} intact, read-only and kept-as-is consequences present. |  |
| `utility.hooks.configUnreadable` | zh-Hant | K | matches English; read-only and kept-as-is outcome preserved; Scripts and Servers panels use their own keys. |  |
| `utility.hooks.configUnreadable` | de | K | Matches English, interpolation exact, terms match sibling scripts/skills keys. |  |
| `utility.hooks.configUnreadable` | es | K | Matches English; interpolation intact; 'ganchos' is the es hooks term used throughout the panel. |  |
| `utility.hooks.configUnreadable` | vi | K | Matches English, keeps read-only and kept-as-is outcomes; 'hook' already used in this locale. |  |
| `utility.hooks.outcome.capped-errors` | ko | K | Matches English; clear filter label. |  |
| `utility.hooks.outcome.capped-errors` | ja | K | Short filter label matching English. |  |
| `utility.hooks.outcome.capped-errors` | cn | K | Matches English, short checkbox label consistent with siblings. |  |
| `utility.hooks.outcome.capped-errors` | zh-Hant | K | short checkbox label matching English; 掛鉤/錯誤上限 terms fine. |  |
| `utility.hooks.outcome.capped-errors` | de | K | Matches English; short checkbox label. |  |
| `utility.hooks.outcome.capped-errors` | es | K | Matches English and sibling 'capped-rounds' wording, feminine agreeing with the run-end outcomes. |  |
| `utility.hooks.outcome.capped-errors` | vi | K | Short checkbox label matching English meaning. |  |
| `utility.hooks.outcome.error` | ko | K | Short checkbox label matches English; separate group from outcome.failed. |  |
| `utility.hooks.outcome.error` | ja | K | Short filter label matching English. |  |
| `utility.hooks.outcome.error` | cn | K | Matches English, short checkbox label for tool-call outcome. |  |
| `utility.hooks.outcome.error` | zh-Hant | K | short checkbox label for the tool-call error outcome; 失敗 matches English. |  |
| `utility.hooks.outcome.error` | de | K | Matches English; short checkbox label. |  |
| `utility.hooks.outcome.error` | es | K | Short checkbox label matching English; 'Fallida' agrees with sibling 'Ejecutada' (llamada). |  |
| `utility.hooks.outcome.error` | vi | K | Short checkbox label equal to English 'Failed'. |  |
| `utility.hooks.outcome.failed` | ko | K | Short checkbox label matches English. |  |
| `utility.hooks.outcome.failed` | ja | K | Short filter label matching English. |  |
| `utility.hooks.outcome.failed` | cn | K | Matches English, short checkbox label for run-end outcome. |  |
| `utility.hooks.outcome.failed` | zh-Hant | K | short checkbox label for the run-end failed outcome; matches English. |  |
| `utility.hooks.outcome.failed` | de | K | Matches English; short checkbox label. |  |
| `utility.hooks.outcome.failed` | es | K | Short checkbox label matching English; agrees with 'Hecha/Detenida' siblings (respuesta). |  |
| `utility.hooks.outcome.failed` | vi | K | Short checkbox label equal to English 'Failed'. |  |
| `utility.hooks.presets.say-tool-failed.description` | ko | K | Matches English; 훅/어시스턴트 terms consistent. |  |
| `utility.hooks.presets.say-tool-failed.description` | ja | K | Matches English; clear enough in context. |  |
| `utility.hooks.presets.say-tool-failed.description` | cn | K | Matches English meaning, 工具调用 and 助手 consistent, no added claim. |  |
| `utility.hooks.presets.say-tool-failed.description` | zh-Hant | K | matches English; 助理 and 工具呼叫 consistent with the locale. |  |
| `utility.hooks.presets.say-tool-failed.description` | de | K | Matches English; third-person descriptive register matches siblings. |  |
| `utility.hooks.presets.say-tool-failed.description` | es | K | Matches English and sibling preset descriptions ('Indica al asistente...'). |  |
| `utility.hooks.presets.say-tool-failed.description` | vi | K | Matches English, no added claim; terms 'trợ lý', 'lệnh gọi công cụ' consistent. |  |
| `utility.hooks.presets.say-tool-failed.name` | ko | K | Short preset title conveys the rule; 알림 is slightly broad but effective. |  |
| `utility.hooks.presets.say-tool-failed.name` | ja | K | Effective short preset title; hook and tool terms consistent. |  |
| `utility.hooks.presets.say-tool-failed.name` | cn | K | Matches English, concise title also usable as stored rule label. |  |
| `utility.hooks.presets.say-tool-failed.name` | zh-Hant | K | concise preset title matching English meaning. |  |
| `utility.hooks.presets.say-tool-failed.name` | de | K | Matches English intent in a compact label. |  |
| `utility.hooks.presets.say-tool-failed.name` | es | K | Effective short preset title; consistent with other preset names. |  |
| `utility.hooks.presets.say-tool-failed.name` | vi | K | Concise name matching English meaning. |  |
| `utility.hooks.refusal.bad-entry` | ko | R | Korean matches English, but English lists only length limits while the refusal also fires for empty name, unknown tools, bad presets. |  |
| `utility.hooks.refusal.bad-entry` | ja | R | ja faithful, but English lists only length limits while the refusal also fires for empty names, unknown tools and unparseable presets; Engl... |  |
| `utility.hooks.refusal.bad-entry` | cn | K | English unchanged; cn matches it and limits 80/1000/16/200 are correct. Incomplete cause list is an English-source matter. |  |
| `utility.hooks.refusal.bad-entry` | zh-Hant | R | Locale matches English, but English lists only length limits while the refusal also fires for empty name, unknown tools or unparseable pres... |  |
| `utility.hooks.refusal.bad-entry` | de | K | Faithful to English with correct limits 80/1000/16/200; English listing only length limits is an enDefect. |  |
| `utility.hooks.refusal.bad-entry` | es | R | English lists only length limits though the refusal also fires for empty names, unknown tools and unparsable presets; es mirrors it. |  |
| `utility.hooks.refusal.bad-entry` | vi | R | English lists only length limits though the refusal also fires for empty name, unknown tools or unparseable presets; English is the problem. |  |
| `utility.hooks.refusal.bad-ref` | ko | K | Matches English; plain refusal notice, no unguaranteed claim. |  |
| `utility.hooks.refusal.bad-ref` | ja | K | Matches English; live refusal text, no unguaranteed claim. |  |
| `utility.hooks.refusal.bad-ref` | cn | K | Matches English; plain refusal, no unguaranteed claim. |  |
| `utility.hooks.refusal.bad-ref` | zh-Hant | K | Matches English, no unguaranteed claim; terms consistent. |  |
| `utility.hooks.refusal.bad-ref` | de | K | Matches English, neutral, no addressing; no unguaranteed claim. |  |
| `utility.hooks.refusal.bad-ref` | es | K | Matches English; neutral refusal, no unguaranteed claim. |  |
| `utility.hooks.refusal.bad-ref` | vi | K | Matches English; ordinary refusal text, no unguaranteed claim. |  |
| `utility.hooks.refusal.changed` | ko | K | Matches English; remedy preserved. |  |
| `utility.hooks.refusal.changed` | ja | K | Matches English; remedy preserved. |  |
| `utility.hooks.refusal.changed` | cn | K | Matches English, 请 before bare remedy is standard register. |  |
| `utility.hooks.refusal.changed` | zh-Hant | K | matches English; 請 before the imperative remedy is standard register. |  |
| `utility.hooks.refusal.changed` | de | K | Matches English; Sie-form imperative consistent with hooks section. |  |
| `utility.hooks.refusal.changed` | es | K | Matches English; tú register consistent with sibling refusals. |  |
| `utility.hooks.refusal.changed` | vi | K | Matches English meaning and remedy; register consistent with neighbors. |  |
| `utility.hooks.refusal.config-too-large` | ko | K | Matches English; cause is size and is known. |  |
| `utility.hooks.refusal.config-too-large` | ja | K | Matches English; size cause known. |  |
| `utility.hooks.refusal.config-too-large` | cn | K | Matches English, cause (size) is known. |  |
| `utility.hooks.refusal.config-too-large` | zh-Hant | K | matches English; known size cause stated correctly. |  |
| `utility.hooks.refusal.config-too-large` | de | K | Matches English; 'Arbeitsbereich' consistent. |  |
| `utility.hooks.refusal.config-too-large` | es | K | Matches English; cause (size) is known. |  |
| `utility.hooks.refusal.config-too-large` | vi | K | Matches English; cause (size) is known. |  |
| `utility.hooks.refusal.config-unreadable` | ko | K | Matches English; no unguaranteed cause stated. |  |
| `utility.hooks.refusal.config-unreadable` | ja | K | Matches English; consequence preserved. |  |
| `utility.hooks.refusal.config-unreadable` | cn | K | Matches English, consequence and cause phrasing preserved. |  |
| `utility.hooks.refusal.config-unreadable` | zh-Hant | K | matches English; claims only unreadable settings and blocked change. |  |
| `utility.hooks.refusal.config-unreadable` | de | K | Matches English, no added claim. |  |
| `utility.hooks.refusal.config-unreadable` | es | K | Matches English; hooks refusal in WorkspaceHooks only; terms consistent. |  |
| `utility.hooks.refusal.config-unreadable` | vi | K | Matches English cause and outcome; 'hook' term consistent. |  |
| `utility.hooks.refusal.duplicate` | ko | K | Matches English meaning; effective, no added claim. |  |
| `utility.hooks.refusal.duplicate` | ja | K | Matches English meaning, natural register. |  |
| `utility.hooks.refusal.duplicate` | cn | K | Matches English meaning exactly; effective. |  |
| `utility.hooks.refusal.duplicate` | zh-Hant | K | Matches English; 清單 consistent with locale. |  |
| `utility.hooks.refusal.duplicate` | de | K | Matches English; natural German, no register issue. |  |
| `utility.hooks.refusal.duplicate` | es | K | Matches English meaning and register. |  |
| `utility.hooks.refusal.duplicate` | vi | K | Matches English meaning and register. |  |
| `utility.hooks.refusal.hooks-newer` | ko | K | Matches English; 훅 term consistent. |  |
| `utility.hooks.refusal.hooks-newer` | ja | K | Matches English. |  |
| `utility.hooks.refusal.hooks-newer` | cn | K | Matches English, 钩子 and 更新版本 consistent. |  |
| `utility.hooks.refusal.hooks-newer` | zh-Hant | K | matches English; 較新版本 and 掛鉤 consistent. |  |
| `utility.hooks.refusal.hooks-newer` | de | K | Matches English and sibling lockNewer wording. |  |
| `utility.hooks.refusal.hooks-newer` | es | K | Matches English; no unguaranteed claim beyond English. |  |
| `utility.hooks.refusal.hooks-newer` | vi | K | Matches English; newer-version cause is known from the stored version. |  |
| `utility.hooks.refusal.hooks-too-large` | ko | K | Matches English; cause is size and is known. |  |
| `utility.hooks.refusal.hooks-too-large` | ja | K | Matches English. |  |
| `utility.hooks.refusal.hooks-too-large` | cn | K | Matches English, cause (size) known. |  |
| `utility.hooks.refusal.hooks-too-large` | zh-Hant | K | matches English and known size cause. |  |
| `utility.hooks.refusal.hooks-too-large` | de | K | Matches English; consistent with config-too-large. |  |
| `utility.hooks.refusal.hooks-too-large` | es | K | Matches English; cause (size) known and sibling of config-too-large. |  |
| `utility.hooks.refusal.hooks-too-large` | vi | K | Matches English; size cause is known. |  |
| `utility.hooks.refusal.list-unreadable` | ko | K | Matches English and the button label 읽을 수 없는 규칙 삭제; remedy preserved. |  |
| `utility.hooks.refusal.list-unreadable` | ja | K | Matches English; remedy matches the Remove unreadable rules button. |  |
| `utility.hooks.refusal.list-unreadable` | cn | K | Matches English; remedy preserved. English slightly narrow (block as a whole is also removed) but not misleading. |  |
| `utility.hooks.refusal.list-unreadable` | zh-Hant | K | matches English and the on-screen button label 移除無法讀取的規則; minor English imprecision not worth a locale-only change. |  |
| `utility.hooks.refusal.list-unreadable` | de | K | Matches English, Sie-form imperative; matches removeUnreadable button term 'nicht lesbare Regeln'. |  |
| `utility.hooks.refusal.list-unreadable` | es | K | Matches English; the Remove unreadable rules button exists beside it. Minor English imprecision about whole corrupt blocks noted, not a loc... |  |
| `utility.hooks.refusal.list-unreadable` | vi | K | Matches English and the button label 'Xóa các quy tắc không đọc được'; remedy preserved. |  |
| `utility.hooks.refusal.no-workspace` | ko | K | Matches English, no unguaranteed claim. |  |
| `utility.hooks.refusal.no-workspace` | ja | K | Matches English. |  |
| `utility.hooks.refusal.no-workspace` | cn | K | Matches English, no added claim. |  |
| `utility.hooks.refusal.no-workspace` | zh-Hant | K | matches English; states only that the workspace is gone. |  |
| `utility.hooks.refusal.no-workspace` | de | K | Matches English meaning. |  |
| `utility.hooks.refusal.no-workspace` | es | K | Matches English; workspace gone is known. |  |
| `utility.hooks.refusal.no-workspace` | vi | K | Matches English; outcome stated plainly. |  |
| `utility.hooks.refusal.not-admitted` | ko | K | Matches English; effective refusal text. |  |
| `utility.hooks.refusal.not-admitted` | ja | K | Matches English; consistent with bad-ref wording. |  |
| `utility.hooks.refusal.not-admitted` | cn | K | Matches English; same wording as bad-ref, as in English. |  |
| `utility.hooks.refusal.not-admitted` | zh-Hant | K | Matches English, Traditional characters only. |  |
| `utility.hooks.refusal.not-admitted` | de | K | Matches English; effective short refusal. |  |
| `utility.hooks.refusal.not-admitted` | es | K | Matches English; same wording as bad-ref, consistent with 'entrada'. |  |
| `utility.hooks.refusal.not-admitted` | vi | K | Matches English; consistent with bad-ref wording. |  |
| `utility.hooks.refusal.not-found` | ko | K | Matches English: rule no longer in list; term 규칙 consistent. |  |
| `utility.hooks.refusal.not-found` | ja | K | Matches English; ルール consistent with hook rule term. |  |
| `utility.hooks.refusal.not-found` | cn | K | Matches English; 规则 is consistent with hook-rule terminology. |  |
| `utility.hooks.refusal.not-found` | zh-Hant | K | Matches English meaning (rule no longer in list). |  |
| `utility.hooks.refusal.not-found` | de | K | Matches English meaning, rule no longer in list; no added claim. |  |
| `utility.hooks.refusal.not-found` | es | K | Matches English; 'regla' consistent with hook rule terminology in es.ts. |  |
| `utility.hooks.refusal.not-found` | vi | K | Matches English; 'quy tắc' consistent with the rest of the hooks table. |  |
| `utility.hooks.refusal.not-updated` | ko | K | Matches English; no update to accept, nothing added. |  |
| `utility.hooks.refusal.not-updated` | ja | K | Matches English meaning, no added claim. |  |
| `utility.hooks.refusal.not-updated` | cn | K | Matches English; no added claim. |  |
| `utility.hooks.refusal.not-updated` | zh-Hant | K | Matches English; no added claims. |  |
| `utility.hooks.refusal.not-updated` | de | K | Matches English; 'Update zum Übernehmen' is established software wording. |  |
| `utility.hooks.refusal.not-updated` | es | K | Faithful to English, no added claim. |  |
| `utility.hooks.refusal.not-updated` | vi | K | Matches English meaning, no added claim. |  |
| `utility.hooks.refusal.read-only` | ko | K | Matches English; states unavailable-now outcome without over-claiming. |  |
| `utility.hooks.refusal.read-only` | ja | K | Matches English; temporary unavailability conveyed. |  |
| `utility.hooks.refusal.read-only` | cn | K | Matches English, states only known outcome that saving is unavailable. |  |
| `utility.hooks.refusal.read-only` | zh-Hant | K | matches English; 目前無法儲存變更 is accurate for temporary read-only storage. |  |
| `utility.hooks.refusal.read-only` | de | K | Matches English; states cause without overclaim. |  |
| `utility.hooks.refusal.read-only` | es | K | Matches English; 'ahora mismo' conveys possibly temporary state. |  |
| `utility.hooks.refusal.read-only` | vi | K | Matches English; states outcome without extra claim. |  |
| `utility.hooks.refusal.restoring` | ko | K | Matches English; remedy preserved; 복원 consistent. |  |
| `utility.hooks.refusal.restoring` | ja | K | Matches English; remedy preserved. |  |
| `utility.hooks.refusal.restoring` | cn | K | Matches English, 还原 is used widely in cn for restore, remedy kept. |  |
| `utility.hooks.refusal.restoring` | zh-Hant | K | matches English; 請 before retry remedy is standard register. |  |
| `utility.hooks.refusal.restoring` | de | K | Matches English; 'Wiederherstellung' used for restore elsewhere in de. |  |
| `utility.hooks.refusal.restoring` | es | K | Matches English; remedy preserved. |  |
| `utility.hooks.refusal.restoring` | vi | K | Matches English with remedy; 'khôi phục' consistent with restore terms. |  |
| `utility.hooks.refusal.too-many` | ko | K | Matches English; limits 32 and 64 exact and true as capacities. |  |
| `utility.hooks.refusal.too-many` | ja | K | Matches English; limits 32 and 64 exact. English mentions deny lists a plain add cannot hit, but is still accurate. |  |
| `utility.hooks.refusal.too-many` | cn | K | Matches English limits 32 and 64 exactly; English mentions deny lists on a plain add, a minor English issue. |  |
| `utility.hooks.refusal.too-many` | zh-Hant | K | limits 32 and 64 preserved and match English; deny-list mention is an English scoping nuance only. |  |
| `utility.hooks.refusal.too-many` | de | K | Matches English; limits 32 and 64 exact; 'Sperrliste' consistent with 'Sperrregeln'. |  |
| `utility.hooks.refusal.too-many` | es | K | Matches English and the 32/64 limits. English mention of deny lists applies only to the preset path; flagged as EN source issue. |  |
| `utility.hooks.refusal.too-many` | vi | K | Matches English and the 32/64 limits; English deny-list mention is only imprecise for plain add (enDefect, minor). |  |
| `utility.hooks.refusal.unreadable-entry` | ko | K | Matches English; states only that the rule cannot be read. |  |
| `utility.hooks.refusal.unreadable-entry` | ja | K | Matches English; term ルール consistent. |  |
| `utility.hooks.refusal.unreadable-entry` | cn | K | Matches English; 规则 consistent with hooks table. |  |
| `utility.hooks.refusal.unreadable-entry` | zh-Hant | K | Matches English; rule term consistent. |  |
| `utility.hooks.refusal.unreadable-entry` | de | K | Matches English; 'Regel' consistent with hook-rule terms. |  |
| `utility.hooks.refusal.unreadable-entry` | es | K | Faithful to English; 'regla' consistent with adjacent hook strings. |  |
| `utility.hooks.refusal.unreadable-entry` | vi | K | Matches English; 'không đọc được' consistent with adjacent hook strings. |  |
| `utility.hooks.removeUnreadable` | ko | K | Button label matches English; 삭제 agrees with list-unreadable and the confirm. |  |
| `utility.hooks.removeUnreadable` | ja | K | Button label matches English and the list-unreadable remedy. |  |
| `utility.hooks.removeUnreadable` | cn | K | Matches English, concise button label, 移除 consistent with confirm text. |  |
| `utility.hooks.removeUnreadable` | zh-Hant | K | button label matches English; 移除/掛鉤 terms consistent with the confirm text. |  |
| `utility.hooks.removeUnreadable` | de | K | Matches English; fits button; term matches list-unreadable and confirm. |  |
| `utility.hooks.removeUnreadable` | es | K | Matches English button label; 'Quitar' consistent with sibling remove labels. |  |
| `utility.hooks.removeUnreadable` | vi | K | Button label matches English; 'Xóa' consistent with vi delete terms. |  |
| `utility.hooks.removeUnreadableConfirm` | ko | K | Matches English; count, irreversibility and kept readable rules all preserved. |  |
| `utility.hooks.removeUnreadableConfirm` | ja | K | Matches English; count exact, irreversibility and kept-readable rules preserved. |  |
| `utility.hooks.removeUnreadableConfirm` | cn | K | Matches English, ${count} intact, irreversibility and kept-readable consequences retained; Chinese needs no plural branch. |  |
| `utility.hooks.removeUnreadableConfirm` | zh-Hant | K | count interpolation intact (Chinese has no plural), unrecoverable consequence and kept-readable-rules both preserved. |  |
| `utility.hooks.removeUnreadableConfirm` | de | K | Keeps irreversibility and kept-readable-rules consequences; plural branch correct for 1, 2, 12345. |  |
| `utility.hooks.removeUnreadableConfirm` | es | K | Keeps consequence (not restorable) and kept readable rules; plural agreement correct for 0, 1, 2. |  |
| `utility.hooks.removeUnreadableConfirm` | vi | K | Keeps count, irreversibility and kept-readable consequences; vi has no plural inflection so singular/plural handling is not needed. |  |
| `utility.library.page.limitRefusal.limit-out-of-range` | ko | K | Matches English; no unguaranteed claim. |  |
| `utility.library.page.limitRefusal.limit-out-of-range` | ja | K | Matches English; states result only, no unguaranteed claim. |  |
| `utility.library.page.limitRefusal.limit-out-of-range` | cn | K | Matches English; no unguaranteed claim. |  |
| `utility.library.page.limitRefusal.limit-out-of-range` | zh-Hant | K | Matches English; no unguaranteed claim. |  |
| `utility.library.page.limitRefusal.limit-out-of-range` | de | K | Matches English; formal Sie flow irrelevant; no unguaranteed claim. |  |
| `utility.library.page.limitRefusal.limit-out-of-range` | es | K | Matches English; 'intervalo permitido' is correct and no unguaranteed claim. |  |
| `utility.library.page.limitRefusal.limit-out-of-range` | vi | K | Matches English; no unguaranteed claim. |  |
| `utility.library.page.limitRefusal.limitsUnreadable` | ko | A | English changed: unverified newer-version cause removed; locale must say limits can't be read. | 저장된 한도가 더 새로운 버전의 앱에서 저장되어 여기서는 바꿀 수 없습니다. -> 저장된 한도를 읽을 수 없어 여기서는 바꿀 수 없습니다. |
| `utility.library.page.limitRefusal.limitsUnreadable` | ja | A | English changed: unverified newer-app cause removed; text must say limits can't be read. | 保存されている上限は、より新しいバージョンのアプリで保存されたため、ここでは変更できません。 -> 保存されている上限を読み取れないため、ここでは変更できません。 |
| `utility.library.page.limitRefusal.limitsUnreadable` | cn | A | English changed: unverified newer-app cause removed; text must match new English. | 已存储的上限由更新版本的应用保存，无法在此处更改。 -> 已存储的上限无法读取，因此无法在此处更改。 |
| `utility.library.page.limitRefusal.limitsUnreadable` | zh-Hant | A | English changed: drops the unverified newer-version cause; text now says limits can't be read. | 已儲存的上限由較新版本的應用程式儲存，無法在此處變更。 -> 無法讀取已儲存的上限，因此無法在此處變更。 |
| `utility.library.page.limitRefusal.limitsUnreadable` | de | A | English changed: unverified newer-version cause removed; text must say limits can't be read. | Die gespeicherten Limits wurden von einer neueren Version der App gespeichert und können hier nicht geändert ... -> Die gespeicherten Limits können nicht gelesen werden und können daher hier nicht geändert werden. |
| `utility.library.page.limitRefusal.limitsUnreadable` | es | A | English changed: drop the unverified newer-app cause; say the limits can't be read. | Los límites guardados los guardó una versión más reciente de la app y no se pueden cambiar aquí. -> Los límites guardados no se pueden leer, así que no se pueden cambiar aquí. |
| `utility.library.page.limitRefusal.limitsUnreadable` | vi | A | English changed: unverified newer-app cause removed; text must say limits can't be read. | Các giới hạn đã lưu được lưu bởi một phiên bản ứng dụng mới hơn và không thể thay đổi ở đây. -> Không đọc được các giới hạn đã lưu nên không thể thay đổi ở đây. |
| `utility.library.page.limitRefusal.read-only` | ko | K | Matches English; cause (read-only page) is known. |  |
| `utility.library.page.limitRefusal.read-only` | ja | K | Matches English; cause known (read-only page), register consistent. |  |
| `utility.library.page.limitRefusal.read-only` | cn | K | Matches English; cause (page cannot save) is known. |  |
| `utility.library.page.limitRefusal.read-only` | zh-Hant | K | Matches English; 唯讀 cause claim equals English and is guaranteed. |  |
| `utility.library.page.limitRefusal.read-only` | de | K | Faithful to English; cause of read-only is not asserted. |  |
| `utility.library.page.limitRefusal.read-only` | es | K | Faithful to English, natural Spanish, tú register consistent. |  |
| `utility.library.page.limitRefusal.read-only` | vi | K | Matches English; cause (read-only page) is known. |  |
| `utility.library.page.limitRefusal.restoring` | ko | K | Matches English; retry remedy preserved, register consistent with neighbours. |  |
| `utility.library.page.limitRefusal.restoring` | ja | K | Matches English with real remedy; polite register consistent. |  |
| `utility.library.page.limitRefusal.restoring` | cn | K | Matches English; 请 before retry is standard register, remedy kept. |  |
| `utility.library.page.limitRefusal.restoring` | zh-Hant | K | Matches English, keeps retry remedy; 請 register is standard. |  |
| `utility.library.page.limitRefusal.restoring` | de | K | Faithful, Sie register matches surrounding utility strings, remedy preserved. |  |
| `utility.library.page.limitRefusal.restoring` | es | K | Matches English including retry remedy; tú imperative consistent with file. |  |
| `utility.library.page.limitRefusal.restoring` | vi | K | Matches English; retry remedy is valid. |  |
| `utility.library.page.limitsUnreadable` | ko | A | English changed: unverified newer-version cause removed; keep defaults-enforced and nothing-changed statements. | 저장된 한도가 더 새로운 버전의 앱에서 저장되었습니다. 기본값이 적용되며 아무것도 바뀌지 않습니다. -> 저장된 한도를 읽을 수 없습니다. 기본값이 적용되며 아무것도 바뀌지 않습니다. |
| `utility.library.page.limitsUnreadable` | ja | A | English changed: unverified newer-app cause removed; keep defaults-enforced and nothing-changed consequences. | 保存されている上限は、より新しいバージョンのアプリで保存されました。既定値が適用され、何も変更されません。 -> 保存されている上限を読み取れません。既定値が適用され、何も変更されません。 |
| `utility.library.page.limitsUnreadable` | cn | A | English changed: unverified newer-app cause removed; text must match new English. | 已存储的上限由更新版本的应用保存。将使用默认值，且不会更改任何内容。 -> 已存储的上限无法读取。将使用默认值，且不会更改任何内容。 |
| `utility.library.page.limitsUnreadable` | zh-Hant | A | English changed: unverified newer-version cause replaced by 'can't be read'; defaults sentence kept. | 已儲存的上限由較新版本的應用程式儲存。將使用預設值，且不會變更任何內容。 -> 無法讀取已儲存的上限。將使用預設值，且不會變更任何內容。 |
| `utility.library.page.limitsUnreadable` | de | A | English changed: unverified newer-version cause replaced by unreadable limits. | Die gespeicherten Limits wurden von einer neueren Version der App gespeichert. Die Standardwerte gelten und n... -> Die gespeicherten Limits können nicht gelesen werden. Die Standardwerte gelten und nichts wird geändert. |
| `utility.library.page.limitsUnreadable` | es | A | English changed: unverified newer-app cause removed; keep defaults-enforced and nothing-changed outcome. | Los límites guardados los guardó una versión más reciente de la app. Se aplican los valores predeterminados y... -> No se pueden leer los límites guardados. Se aplican los valores predeterminados y no se cambia nada. |
| `utility.library.page.limitsUnreadable` | vi | A | English changed: drop newer-app cause; keep defaults enforced and nothing changed. | Các giới hạn đã lưu được lưu bởi một phiên bản ứng dụng mới hơn. Giá trị mặc định đang được áp dụng và không ... -> Không đọc được các giới hạn đã lưu. Giá trị mặc định đang được áp dụng và không có gì thay đổi. |
| `utility.library.page.listUnreadable` | ko | K | Matches English; 'kept as it is' is guaranteed and no cause is claimed. |  |
| `utility.library.page.listUnreadable` | ja | K | Matches English; states unreadable and kept, no unknown cause asserted. |  |
| `utility.library.page.listUnreadable` | cn | K | Matches English; 技能库 consistent with cn terms; 'kept as is' holds. |  |
| `utility.library.page.listUnreadable` | zh-Hant | K | Matches English; 技能庫 matches sibling sheet/list keys. |  |
| `utility.library.page.listUnreadable` | de | K | Matches English; 'kept as it is' holds, no cause claimed. |  |
| `utility.library.page.listUnreadable` | es | K | Matches English; 'se mantiene tal como está' preserves the kept-unchanged claim. |  |
| `utility.library.page.listUnreadable` | vi | K | Matches English; 'kept as it is' holds per writers. |  |
| `utility.library.page.refusal.bad-layout` | ko | K | Accurate to English and to the layout check. |  |
| `utility.library.page.refusal.bad-layout` | ja | K | Accurate rendering of English layout rule. |  |
| `utility.library.page.refusal.bad-layout` | cn | K | Faithful to English; terms consistent. |  |
| `utility.library.page.refusal.bad-layout` | zh-Hant | K | Matches English meaning and SKILL.md token. |  |
| `utility.library.page.refusal.bad-layout` | de | K | Accurate translation, terms consistent (Ordner, SKILL.md). |  |
| `utility.library.page.refusal.bad-layout` | es | K | Accurate to English; terms 'carpeta superior' consistent with no-skill-md. |  |
| `utility.library.page.refusal.bad-layout` | vi | K | Matches English; terms consistent. |  |
| `utility.library.page.refusal.bundled-name` | ja | K | Matches English, interpolation intact, 「」 quoting used consistently in ja. |  |
| `utility.library.page.refusal.bundled-name` | cn | K | Faithful, interpolation intact, 内置技能 consistent. |  |
| `utility.library.page.refusal.bundled-name` | zh-Hant | K | Matches English; 內建 and 匯入 consistent; interpolation intact. |  |
| `utility.library.page.refusal.bundled-name` | de | K | Interpolation intact, matches English meaning. |  |
| `utility.library.page.refusal.bundled-name` | es | K | Interpolation intact, 'habilidad integrada' consistent, matches English. |  |
| `utility.library.page.refusal.bundled-name` | vi | K | Matches English; name interpolation intact; 'nhập' is the locale's import term. |  |
| `utility.library.page.refusal.entry-too-large` | ko | K | Matches English; both interpolations kept. |  |
| `utility.library.page.refusal.entry-too-large` | ja | K | Matches English; ${size} and ${limit} intact. |  |
| `utility.library.page.refusal.entry-too-large` | cn | K | Faithful; size and limit interpolations intact. |  |
| `utility.library.page.refusal.entry-too-large` | zh-Hant | K | Matches English; interpolations intact. |  |
| `utility.library.page.refusal.entry-too-large` | de | K | Both interpolations kept; matches English. |  |
| `utility.library.page.refusal.entry-too-large` | es | K | Both interpolations kept; matches English meaning. |  |
| `utility.library.page.refusal.entry-too-large` | vi | K | Matches English; both interpolations kept. |  |
| `utility.library.page.refusal.entry-too-large-for-store` | ko | K | Matches English; archive vs device store distinction kept, interpolations intact. |  |
| `utility.library.page.refusal.entry-too-large-for-store` | ja | K | Matches English; interpolations intact; アーカイブ/ストア terms fine. |  |
| `utility.library.page.refusal.entry-too-large-for-store` | cn | K | Faithful; archive vs store distinction preserved. |  |
| `utility.library.page.refusal.entry-too-large-for-store` | zh-Hant | K | Matches English; archive vs device store distinction kept; interpolations intact. |  |
| `utility.library.page.refusal.entry-too-large-for-store` | de | K | Interpolations kept; archive vs store distinction preserved. |  |
| `utility.library.page.refusal.entry-too-large-for-store` | es | K | Interpolations kept; archive vs store distinction preserved. |  |
| `utility.library.page.refusal.entry-too-large-for-store` | vi | K | Matches English; size and limit kept; 'kho lưu trữ' matches the locale's archive term. |  |
| `utility.library.page.refusal.files-refused` | ja | K | Matches English including 'nothing imported' consequence and trailing colon before the list. |  |
| `utility.library.page.refusal.files-refused` | cn | K | Faithful; keeps nothing-imported consequence and trailing colon before list. |  |
| `utility.library.page.refusal.files-refused` | zh-Hant | K | Matches English, keeps 'nothing imported' outcome and trailing colon. |  |
| `utility.library.page.refusal.files-refused` | de | K | Matches English including trailing colon and nothing-imported outcome. |  |
| `utility.library.page.refusal.files-refused` | es | K | Matches English, keeps 'nothing imported' outcome and trailing colon. |  |
| `utility.library.page.refusal.files-refused` | vi | K | Matches English including the trailing colon before the list. |  |
| `utility.library.page.refusal.multiple-skill-md` | ko | K | Matches English; newline and ${paths} structure preserved. |  |
| `utility.library.page.refusal.multiple-skill-md` | ja | K | Matches English; \n and ${paths} preserved. |  |
| `utility.library.page.refusal.multiple-skill-md` | cn | K | Faithful; \n and paths interpolation intact. |  |
| `utility.library.page.refusal.multiple-skill-md` | zh-Hant | K | Matches English; \n and ${paths} preserved. |  |
| `utility.library.page.refusal.multiple-skill-md` | de | K | Newline and ${paths} preserved; matches English. |  |
| `utility.library.page.refusal.multiple-skill-md` | es | K | Escaped newline and ${paths} preserved; matches English. |  |
| `utility.library.page.refusal.multiple-skill-md` | vi | K | Matches English; newline and paths interpolation intact. |  |
| `utility.library.page.refusal.no-skill-md` | ko | K | Matches English and the cases covered. |  |
| `utility.library.page.refusal.no-skill-md` | ja | K | Matches English meaning. |  |
| `utility.library.page.refusal.no-skill-md` | cn | K | Faithful to English. |  |
| `utility.library.page.refusal.no-skill-md` | zh-Hant | K | Matches English meaning. |  |
| `utility.library.page.refusal.no-skill-md` | de | K | Faithful to English. |  |
| `utility.library.page.refusal.no-skill-md` | es | K | Faithful to English; consistent term 'archivo comprimido'. |  |
| `utility.library.page.refusal.no-skill-md` | vi | K | Matches English; no unguaranteed claim. |  |
| `utility.library.page.refusal.too-many-files` | ko | K | Matches English; counter 개 correct for both interpolations. |  |
| `utility.library.page.refusal.too-many-files` | ja | K | Matches English; counter 個 and interpolations intact. |  |
| `utility.library.page.refusal.too-many-files` | cn | K | Faithful; count and limit interpolations intact. |  |
| `utility.library.page.refusal.too-many-files` | zh-Hant | K | Matches English; count classifier 個 correct; interpolations intact. |  |
| `utility.library.page.refusal.too-many-files` | de | K | Interpolations kept; matches English. |  |
| `utility.library.page.refusal.too-many-files` | es | K | Interpolations and plural 'archivos' fine for any count; matches English. |  |
| `utility.library.page.refusal.too-many-files` | vi | K | Matches English; both counts kept. |  |
| `utility.library.page.unreadable` | ko | A | English changed to 'Unreadable entry'; also serves as delete-confirm name. | 더 새로운 버전의 앱이 필요합니다 -> 읽을 수 없는 항목 |
| `utility.library.page.unreadable` | ja | A | English changed to 'Unreadable entry'; also serves as delete-confirm name, so a noun phrase. | より新しいバージョンのアプリが必要です -> 読み取れない項目 |
| `utility.library.page.unreadable` | cn | A | English changed to 'Unreadable entry'; also reads correctly as the name in the delete confirmation. | 需要更新版本的应用 -> 无法读取的条目 |
| `utility.library.page.unreadable` | zh-Hant | A | English changed to 'Unreadable entry'; also works as the name in the delete confirmation. | 需要較新版本的應用程式 -> 無法讀取的項目 |
| `utility.library.page.unreadable` | de | A | English changed to 'Unreadable entry'; also serves as the name in the delete confirmation. | Erfordert eine neuere Version der App -> Nicht lesbarer Eintrag |
| `utility.library.page.unreadable` | es | A | English changed to 'Unreadable entry'; also serves as the name in the delete confirmation. | Necesita una versión más reciente de la app -> Entrada ilegible |
| `utility.library.page.unreadable` | vi | A | English changed to 'Unreadable entry'; also serves as the delete-confirm name. | Cần phiên bản ứng dụng mới hơn -> Mục không đọc được |
| `utility.library.sheet.listUnreadable` | ko | K | Matches English; scope 'from it' retained in Korean as 여기서. |  |
| `utility.library.sheet.listUnreadable` | ja | K | Matches English; library-scoped outcome accurate enough. |  |
| `utility.library.sheet.listUnreadable` | cn | K | Faithful; scope 'from it' limits claim to the library. |  |
| `utility.library.sheet.listUnreadable` | zh-Hant | K | Matches English; term 技能庫 consistent with siblings. |  |
| `utility.library.sheet.listUnreadable` | de | K | Matches English; no cause claimed. |  |
| `utility.library.sheet.listUnreadable` | es | K | Matches English; scope 'desde ella' limits to the library. |  |
| `utility.library.sheet.listUnreadable` | vi | K | Matches English; accurate for library entries. |  |
| `utility.library.skills.configUnreadable` | ko | A | English changed: settings can't be read; newer-app cause removed. Signature and name interpolation kept. | (name) => '워크스페이스 "${name}"의 설정이 더 새로운 버전의 앱에서 저장되었습니다. 스킬, 거부 규칙, 프리셋은 여기서 읽기 전용이며 그대로 유지됩니다.' -> (name: string) => '워크스페이스 "${name}"의 설정을 읽을 수 없습니다. 스킬, 거부 규칙, 프리셋은 여기서 읽기 전용이며 그대로 유지됩니다.' |
| `utility.library.skills.configUnreadable` | ja | A | English changed: newer-app cause replaced by 'can't be read'; read-only consequence kept; matches sibling hooks wording. | (name) => 'ワークスペース「${name}」の設定は、より新しいバージョンのアプリで保存されました。スキル、拒否ルール、プリセットはここでは読み取り専用で、そのまま保持されます。' -> (name: string) => 'ワークスペース「${name}」の設定を読み取れません。スキル、拒否ルール、プリセットはここでは読み取り専用で、そのまま保持されます。' |
| `utility.library.skills.configUnreadable` | cn | A | English changed: newer-app cause removed; wording follows sibling hooks/scripts configUnreadable in cn. | (name) => '工作区“${name}”的设置由更新版本的应用保存。技能、拒绝规则和预设在此处为只读，并将保持原样。' -> (name: string) => '无法读取工作区“${name}”的设置。技能、拒绝规则和预设在此处为只读，并将保持原样。' |
| `utility.library.skills.configUnreadable` | zh-Hant | A | English changed: newer-version cause replaced by 'can't be read'; read-only consequence kept. | (name) => '工作區「${name}」的設定由較新版本的應用程式儲存。技能、拒絕規則和預設集在此處為唯讀，並將維持原樣。' -> (name: string) => '無法讀取工作區「${name}」的設定。技能、拒絕規則和預設集在此處為唯讀，並將維持原樣。' |
| `utility.library.skills.configUnreadable` | de | A | English changed: newer-version cause removed; settings can't be read; read-only and kept claims preserved. | (name) => 'Die Einstellungen des Arbeitsbereichs "${name}" wurden von einer neueren Version der App gespeiche... -> (name: string) => 'Die Einstellungen des Arbeitsbereichs "${name}" können nicht gelesen werden. Skills, Sperr... |
| `utility.library.skills.configUnreadable` | es | A | English changed: replace the newer-app cause with 'can't be read'; keep read-only and kept-as-is outcome. | (name) => 'Los ajustes del espacio de trabajo "${name}" los guardó una versión más reciente de la app. Las ha... -> (name: string) => 'No se pueden leer los ajustes del espacio de trabajo "${name}". Las habilidades, las regla... |
| `utility.library.skills.configUnreadable` | vi | A | English changed: cause is unreadable settings, not a newer app; rest unchanged. | (name) => 'Cài đặt của không gian làm việc "${name}" đã được lưu bởi một phiên bản ứng dụng mới hơn. Kỹ năng,... -> (name: string) => 'Không đọc được cài đặt của không gian làm việc "${name}". Kỹ năng, quy tắc chặn và cài đặt... |
| `utility.library.skills.copyFailed` | ko | K | Matches English; ${cause} kept at end. |  |
| `utility.library.skills.copyFailed` | ja | K | Matches English; ${cause} appended after sentence, spacing preserved. |  |
| `utility.library.skills.copyFailed` | cn | K | Faithful; cause interpolation after first sentence intact. |  |
| `utility.library.skills.copyFailed` | zh-Hant | K | Matches English; ${cause} intact. Passive 未被複製 is stilted but acceptable. |  |
| `utility.library.skills.copyFailed` | de | K | ${cause} preserved; matches English. |  |
| `utility.library.skills.copyFailed` | es | K | Interpolation kept; 'no se copió' matches English outcome. |  |
| `utility.library.skills.copyFailed` | vi | K | Matches English; cause interpolation intact. |  |
| `utility.library.skills.readFailure.damaged` | ko | K | Matches English and follows the copyFailed sentence naturally. |  |
| `utility.library.skills.readFailure.damaged` | ja | K | Matches English; 'its' resolved to このスキル reads fine after copyFailed. |  |
| `utility.library.skills.readFailure.damaged` | cn | K | Faithful; 其 refers to the skill in the preceding sentence. |  |
| `utility.library.skills.readFailure.damaged` | zh-Hant | K | Matches English; 損毀 consistent with locale. |  |
| `utility.library.skills.readFailure.damaged` | de | K | Matches English; pronoun refers to the skill after copyFailed. |  |
| `utility.library.skills.readFailure.damaged` | es | K | Matches English; 'Sus archivos' follows the copyFailed sentence naturally. |  |
| `utility.library.skills.readFailure.damaged` | vi | K | Matches English; reads as second sentence after copyFailed. |  |
| `utility.library.skills.readFailure.missing` | ko | K | Matches English; 'not on this device' is what the code detects. |  |
| `utility.library.skills.readFailure.missing` | ja | K | Matches English; accurate. |  |
| `utility.library.skills.readFailure.missing` | cn | K | Faithful to English. |  |
| `utility.library.skills.readFailure.missing` | zh-Hant | K | Matches English. |  |
| `utility.library.skills.readFailure.missing` | de | K | Matches English. |  |
| `utility.library.skills.readFailure.missing` | es | K | Matches English; device claim guaranteed by store read null. |  |
| `utility.library.skills.readFailure.missing` | vi | K | Matches English; follows copyFailed sentence. |  |
| `utility.library.skills.readFailure.readFailed` | ko | K | Matches English; no cause claimed. |  |
| `utility.library.skills.readFailure.readFailed` | ja | K | Matches English; accurate. |  |
| `utility.library.skills.readFailure.readFailed` | cn | K | Faithful to English. |  |
| `utility.library.skills.readFailure.readFailed` | zh-Hant | K | Matches English. |  |
| `utility.library.skills.readFailure.readFailed` | de | K | Matches English. |  |
| `utility.library.skills.readFailure.readFailed` | es | K | Matches English; no unguaranteed cause. |  |
| `utility.library.skills.readFailure.readFailed` | vi | K | Matches English; follows copyFailed sentence. |  |
| `utility.library.skills.refusal.bad-entry` | ko | K | Matches generic English; wording is effective and not misleading in Korean. |  |
| `utility.library.skills.refusal.bad-entry` | ja | K | Matches English; generic wording is English's, ja renders it faithfully. |  |
| `utility.library.skills.refusal.bad-entry` | cn | K | Matches English; English is generic (main trigger is an unparseable deny pattern) but not wrong. |  |
| `utility.library.skills.refusal.bad-entry` | zh-Hant | K | Matches English; vague source but faithful and harmless. |  |
| `utility.library.skills.refusal.bad-entry` | de | K | Faithful to generic English; English itself is vague. |  |
| `utility.library.skills.refusal.bad-entry` | es | K | Matches English; generic English is mirrored faithfully, flagged for integrator. |  |
| `utility.library.skills.refusal.bad-entry` | vi | K | Matches English; English is generic but vi is faithful. |  |
| `utility.library.skills.refusal.bad-ref` | ko | K | Matches English; 켤 수 없습니다 consistent with enable terminology. |  |
| `utility.library.skills.refusal.bad-ref` | ja | K | Matches English; 有効にできません matches enable wording. |  |
| `utility.library.skills.refusal.bad-ref` | cn | K | Faithful to English. |  |
| `utility.library.skills.refusal.bad-ref` | zh-Hant | K | Matches English. |  |
| `utility.library.skills.refusal.bad-ref` | de | K | Matches English. |  |
| `utility.library.skills.refusal.bad-ref` | es | K | Matches English; 'activar' consistent with enable wording. |  |
| `utility.library.skills.refusal.bad-ref` | vi | K | Matches English; no unguaranteed claim. |  |
| `utility.library.skills.refusal.changed` | ko | K | Matches English; remedy preserved. |  |
| `utility.library.skills.refusal.changed` | ja | K | Matches English with remedy; register consistent. |  |
| `utility.library.skills.refusal.changed` | cn | K | Faithful; remedy kept, 请 standard register. |  |
| `utility.library.skills.refusal.changed` | zh-Hant | K | Matches English and keeps remedy; 請 standard. |  |
| `utility.library.skills.refusal.changed` | de | K | Matches English; Sie register consistent. |  |
| `utility.library.skills.refusal.changed` | es | K | Matches English incl. remedy; tú register consistent. |  |
| `utility.library.skills.refusal.changed` | vi | K | Matches English including the remedy. |  |
| `utility.library.skills.refusal.config-too-large` | ko | K | Matches English; no extra claims. |  |
| `utility.library.skills.refusal.config-too-large` | ja | K | Matches English; accurate. |  |
| `utility.library.skills.refusal.config-too-large` | cn | K | Faithful to English. |  |
| `utility.library.skills.refusal.config-too-large` | zh-Hant | K | Matches English. |  |
| `utility.library.skills.refusal.config-too-large` | de | K | Matches English. |  |
| `utility.library.skills.refusal.config-too-large` | es | K | Matches English; 'ajustes'/'espacio de trabajo' consistent. |  |
| `utility.library.skills.refusal.config-too-large` | vi | K | Matches English; terms match neighbouring keys. |  |
| `utility.library.skills.refusal.config-unreadable` | ko | A | English changed: settings can't be read, so can't be changed; newer-app cause removed. | 이 워크스페이스의 설정이 더 새로운 버전의 앱에서 저장되어 여기서는 바꿀 수 없습니다. -> 이 워크스페이스의 설정을 읽을 수 없어 여기서는 바꿀 수 없습니다. |
| `utility.library.skills.refusal.config-unreadable` | ja | A | English changed: unverified newer-app cause replaced by 'can't be read'. | このワークスペースの設定は、より新しいバージョンのアプリで保存されたため、ここでは変更できません。 -> このワークスペースの設定を読み取れないため、ここでは変更できません。 |
| `utility.library.skills.refusal.config-unreadable` | cn | A | English changed: newer-app cause removed; text must match new English. | 此工作区的设置由更新版本的应用保存，因此无法在此处更改。 -> 无法读取此工作区的设置，因此无法在此处更改。 |
| `utility.library.skills.refusal.config-unreadable` | zh-Hant | A | English changed: drops the unverified newer-app cause. | 此工作區的設定由較新版本的應用程式儲存，因此無法在此處變更。 -> 無法讀取此工作區的設定，因此無法在此處變更。 |
| `utility.library.skills.refusal.config-unreadable` | de | A | English changed: unverified newer-version cause replaced by unreadable settings. | Die Einstellungen dieses Arbeitsbereichs wurden von einer neueren Version der App gespeichert und können hier... -> Die Einstellungen dieses Arbeitsbereichs können nicht gelesen werden und können daher hier nicht geändert wer... |
| `utility.library.skills.refusal.config-unreadable` | es | A | English changed: unverified newer-app cause replaced by 'can't be read'. | Los ajustes de este espacio de trabajo los guardó una versión más reciente de la app, así que no se pueden ca... -> No se pueden leer los ajustes de este espacio de trabajo, así que no se pueden cambiar aquí. |
| `utility.library.skills.refusal.config-unreadable` | vi | A | English changed: settings can't be read, so can't be changed; wording matches sibling hooks key. | Cài đặt của không gian làm việc này đã được lưu bởi một phiên bản ứng dụng mới hơn nên không thể thay đổi ở đ... -> Không đọc được cài đặt của không gian làm việc này nên không thể thay đổi ở đây. |
| `utility.library.skills.refusal.duplicate` | ko | K | Matches English; short and fits skills, MCP and deny lists. |  |
| `utility.library.skills.refusal.duplicate` | ja | K | Matches English; accurate for all callers. |  |
| `utility.library.skills.refusal.duplicate` | cn | K | Faithful; 它 acceptable for 'That' across skill, MCP and deny uses. |  |
| `utility.library.skills.refusal.duplicate` | zh-Hant | K | Matches English. |  |
| `utility.library.skills.refusal.duplicate` | de | K | Matches English. |  |
| `utility.library.skills.refusal.duplicate` | es | K | Matches English; short and accurate for skill, MCP and deny adds. |  |
| `utility.library.skills.refusal.duplicate` | vi | K | Matches English; 'Mục đó' fits skill, server and deny entries. |  |
| `utility.library.skills.refusal.no-workspace` | ko | K | Matches English; 그 워크스페이스 consistent with other keys. |  |
| `utility.library.skills.refusal.no-workspace` | ja | K | Matches English; accurate. |  |
| `utility.library.skills.refusal.no-workspace` | cn | K | Faithful; 工作区 consistent. |  |
| `utility.library.skills.refusal.no-workspace` | zh-Hant | K | Matches English; 工作區 consistent. |  |
| `utility.library.skills.refusal.no-workspace` | de | K | Matches English; Arbeitsbereich consistent. |  |
| `utility.library.skills.refusal.no-workspace` | es | K | Matches English; 'ya no existe' is accurate. |  |
| `utility.library.skills.refusal.no-workspace` | vi | K | Matches English; stale selection case is true. |  |
| `utility.library.skills.refusal.not-found` | ko | K | Matches English; true for stale rows. |  |
| `utility.library.skills.refusal.not-found` | ja | K | Matches English; 項目 consistent with other ja keys. |  |
| `utility.library.skills.refusal.not-found` | cn | K | Faithful to English. |  |
| `utility.library.skills.refusal.not-found` | zh-Hant | K | Matches English. |  |
| `utility.library.skills.refusal.not-found` | de | K | Matches English. |  |
| `utility.library.skills.refusal.not-found` | es | K | Matches English; 'entrada' consistent with bad-entry. |  |
| `utility.library.skills.refusal.not-found` | vi | K | Matches English; covers skill, MCP stale rows. |  |
| `utility.library.skills.refusal.not-updated` | ko | A | English changed from 'skill' to 'entry'; shared with MCP server accepts. Matches sibling script/MCP ko text. | 그 스킬에는 수락할 업데이트가 없습니다. -> 해당 항목에는 수락할 업데이트가 없습니다. |
| `utility.library.skills.refusal.not-updated` | ja | A | English changed from 'skill' to 'entry' (shared with MCP servers); 承認 matches Accept update button. | そのスキルには承認できる更新がありません。 -> その項目には承認できる更新がありません。 |
| `utility.library.skills.refusal.not-updated` | cn | A | English changed from 'skill' to 'entry' because the key is shared with MCP servers. | 该技能没有可接受的更新。 -> 该条目没有可接受的更新。 |
| `utility.library.skills.refusal.not-updated` | zh-Hant | A | English changed from 'skill' to 'entry'; key is shared with MCP server accepts. | 該技能沒有可接受的更新。 -> 該項目沒有可接受的更新。 |
| `utility.library.skills.refusal.not-updated` | de | A | English changed from 'skill' to 'entry'; key is shared with MCP server accept. | Für diesen Skill gibt es keine Aktualisierung zum Annehmen. -> Für diesen Eintrag gibt es keine Aktualisierung zum Annehmen. |
| `utility.library.skills.refusal.not-updated` | es | A | English changed from 'skill' to 'entry': key is also shown for MCP server accepts. | Esa habilidad no tiene ninguna actualización que aceptar. -> Esa entrada no tiene ninguna actualización que aceptar. |
| `utility.library.skills.refusal.not-updated` | vi | A | English changed from 'skill' to 'entry' (shared with MCP servers); current vi says Kỹ năng. | Kỹ năng đó không có bản cập nhật nào để chấp nhận. -> Mục đó không có bản cập nhật nào để chấp nhận. |
| `utility.library.skills.refusal.read-only` | ko | K | Matches English; cause known, identical to sibling key. |  |
| `utility.library.skills.refusal.read-only` | ja | K | Matches English; cause known. |  |
| `utility.library.skills.refusal.read-only` | cn | K | Matches English; cause known. |  |
| `utility.library.skills.refusal.read-only` | zh-Hant | K | Matches English; cause known. |  |
| `utility.library.skills.refusal.read-only` | de | K | Matches English. |  |
| `utility.library.skills.refusal.read-only` | es | K | Matches English; cause known and stated plainly. |  |
| `utility.library.skills.refusal.read-only` | vi | K | Matches English; cause known. |  |
| `utility.library.skills.refusal.restoring` | ko | K | Matches English; retry advice valid. |  |
| `utility.library.skills.refusal.restoring` | ja | K | Matches English with real remedy. |  |
| `utility.library.skills.refusal.restoring` | cn | K | Matches English; retry remedy kept. |  |
| `utility.library.skills.refusal.restoring` | zh-Hant | K | Matches English and keeps retry remedy. |  |
| `utility.library.skills.refusal.restoring` | de | K | Matches English, remedy kept. |  |
| `utility.library.skills.refusal.restoring` | es | K | Matches English with retry remedy. |  |
| `utility.library.skills.refusal.restoring` | vi | K | Matches English; retry remedy valid. |  |
| `utility.library.skills.refusal.too-many` | ko | K | Matches English; short and true for all three lists. |  |
| `utility.library.skills.refusal.too-many` | ja | K | Matches English; short and accurate. |  |
| `utility.library.skills.refusal.too-many` | cn | K | Faithful to English. |  |
| `utility.library.skills.refusal.too-many` | zh-Hant | K | Matches English. |  |
| `utility.library.skills.refusal.too-many` | de | K | Matches English. |  |
| `utility.library.skills.refusal.too-many` | es | K | Matches English; short and true for all three lists. |  |
| `utility.library.skills.refusal.too-many` | vi | K | Matches English. |  |
| `utility.library.skills.state.unreadable` | ko | K | Short conventional label, matches English. |  |
| `utility.library.skills.state.unreadable` | ja | K | Short state label, 読み取れません matches ja unreadable term. |  |
| `utility.library.skills.state.unreadable` | cn | K | Short label, matches English. |  |
| `utility.library.skills.state.unreadable` | zh-Hant | K | Short label, matches English. |  |
| `utility.library.skills.state.unreadable` | de | K | Short label, conventional term, matches English. |  |
| `utility.library.skills.state.unreadable` | es | K | Short label matching English; 'Ilegible' is acceptable for an unreadable state. |  |
| `utility.library.skills.state.unreadable` | vi | K | Short label matching English. |  |
| `utility.library.skills.unreadableName` | ko | K | Matches English placeholder name; terms consistent. |  |
| `utility.library.skills.unreadableName` | ja | K | Matches English placeholder name; no cause claimed. |  |
| `utility.library.skills.unreadableName` | cn | K | Matches English and existing cn 无法读取的库技能 term. |  |
| `utility.library.skills.unreadableName` | zh-Hant | K | Matches English; 程式庫技能 matches sibling deletedName/sourceLibrary terms. |  |
| `utility.library.skills.unreadableName` | de | K | Matches English; Skill/Bibliothek terms consistent. |  |
| `utility.library.skills.unreadableName` | es | K | Matches English; 'habilidad' term consistent with area. |  |
| `utility.library.skills.unreadableName` | vi | K | Placeholder name matching English; 'kỹ năng' consistent. |  |
| `utility.library.skills.unreadableNote` | ko | A | English changed to 'can't be read'; newer-app requirement removed. | 이 라이브러리 항목을 읽으려면 더 새로운 버전의 앱이 필요합니다. -> 이 라이브러리 항목을 읽을 수 없습니다. |
| `utility.library.skills.unreadableNote` | ja | A | English changed: newer-app requirement removed; entry simply can't be read. | このライブラリ項目を読み取るには、より新しいバージョンのアプリが必要です。 -> このライブラリ項目を読み取れません。 |
| `utility.library.skills.unreadableNote` | cn | A | English changed: newer-app requirement removed; text must match new English. | 需要更新版本的应用才能读取此库条目。 -> 无法读取此库条目。 |
| `utility.library.skills.unreadableNote` | zh-Hant | A | English changed: drops the claim that a newer app is needed. | 需要較新版本的應用程式才能讀取此程式庫項目。 -> 無法讀取此程式庫項目。 |
| `utility.library.skills.unreadableNote` | de | A | English changed: 'needs a newer version' cause removed; entry can't be read. | Dieser Bibliothekseintrag erfordert eine neuere Version der App, um gelesen zu werden. -> Dieser Bibliothekseintrag kann nicht gelesen werden. |
| `utility.library.skills.unreadableNote` | es | A | English changed: drop the 'needs a newer app' cause; entry simply can't be read. | Esta entrada de la biblioteca necesita una versión más reciente de la app para poder leerse. -> No se puede leer esta entrada de la biblioteca. |
| `utility.library.skills.unreadableNote` | vi | A | English changed to 'This library entry can't be read.'; newer-app cause removed. | Mục thư viện này cần một phiên bản ứng dụng mới hơn để đọc được. -> Không đọc được mục thư viện này. |
| `utility.refusalConversationFull` | ko | K | Matches English; remedies preserved. |  |
| `utility.refusalConversationFull` | ja | K | Matches English with remedies; 引き上げるかオフ consistent. |  |
| `utility.refusalConversationFull` | cn | K | Faithful; remedies (new, raise, turn off) kept. |  |
| `utility.refusalConversationFull` | zh-Hant | K | Matches English and keeps all three remedies. |  |
| `utility.refusalConversationFull` | de | K | Matches English, remedies kept, Sie register consistent with utility strings. |  |
| `utility.refusalConversationFull` | es | K | Matches English incl. remedies; tú register consistent. |  |
| `utility.refusalConversationFull` | vi | K | Matches English with all remedies. |  |
| `utility.refusalEntryFull` | ko | A | English changed: conversation too large to save another exchange, not 'reached maximum'. | 이 대화가 앱이 저장할 수 있는 최대 크기에 도달했습니다. 새 대화를 시작하세요. -> 이 대화가 너무 커서 한 차례 더 주고받은 내용을 저장할 수 없습니다. 새 대화를 시작하세요. |
| `utility.refusalEntryFull` | ja | A | English changed: predicts next exchange won't fit, not that max size was reached. | この会話は、このアプリが保存できる最大サイズに達しました。新しい会話を始めてください。 -> この会話は大きすぎて、これ以上やり取りを保存できません。新しい会話を始めてください。 |
| `utility.refusalEntryFull` | cn | A | English changed: guard predicts the next exchange will not fit, not that the limit is reached. | 此对话已达到本应用可保存的最大大小；请开始新对话。 -> 此对话过大，无法再保存一轮交流；请开始新对话。 |
| `utility.refusalEntryFull` | zh-Hant | A | English changed: guard predicts the next exchange will not fit, not that the maximum was reached. | 此對話已達到本應用程式可儲存的最大大小；請開始新對話。 -> 此對話過大，無法再儲存一輪交流；請開始新對話。 |
| `utility.refusalEntryFull` | de | A | English changed: guard predicts next exchange won't fit, not that maximum was reached. | Diese Unterhaltung hat die größte Größe erreicht, die diese App speichern kann; beginnen Sie eine neue. -> Diese Unterhaltung ist zu groß, um einen weiteren Austausch zu speichern; beginnen Sie eine neue. |
| `utility.refusalEntryFull` | es | A | English changed: guard predicts next exchange won't fit, not that the maximum was reached. | Esta conversación ha alcanzado el tamaño máximo que esta aplicación puede guardar; empieza una nueva. -> Esta conversación es demasiado grande para guardar otro intercambio; empieza una nueva. |
| `utility.refusalEntryFull` | vi | A | English changed: conversation too large to save another exchange, not 'reached the largest size'. | Cuộc trò chuyện này đã đạt kích thước lớn nhất mà ứng dụng có thể lưu; hãy bắt đầu cuộc mới. -> Cuộc trò chuyện này quá lớn để lưu thêm một lượt trao đổi; hãy bắt đầu cuộc mới. |
| `utility.refusalFormat` | ko | K | Matches English; 유틸리티 consistent with surrounding keys. |  |
| `utility.refusalFormat` | ja | K | Matches English; ユーティリティ term consistent with elsewhere in ja. |  |
| `utility.refusalFormat` | cn | K | Faithful; 工具 matches cn Utility term. |  |
| `utility.refusalFormat` | zh-Hant | K | Matches English; 工具 matches Utility term in locale. |  |
| `utility.refusalFormat` | de | K | Matches English; Dienstprogramm consistent with sibling keys. |  |
| `utility.refusalFormat` | es | K | Matches English; 'Utilidad' matches the mode name in es.ts. |  |
| `utility.refusalFormat` | vi | K | Matches English; 'mô hình' used correctly. |  |
| `utility.refusalHookBlocked` | ko | K | Matches English; {label} preserved, rule note follows after a space. |  |
| `utility.refusalHookBlocked` | ja | A | Register/consistency: ja utility strings quote interpolated names with 「」 (configUnreadable, bundled-name); this one uses ASCII quotes with... | 送信されませんでした。ワークスペースのルール "{label}" がこのメッセージをブロックしています。 -> 送信されませんでした。ワークスペースのルール「{label}」がこのメッセージをブロックしています。 |
| `utility.refusalHookBlocked` | cn | K | Faithful; {label} placeholder intact; 阻止 and 钩子 terms consistent. |  |
| `utility.refusalHookBlocked` | zh-Hant | K | Matches English; {label} preserved; 掛鉤/規則 terms consistent. |  |
| `utility.refusalHookBlocked` | de | K | {label} preserved, matches English. |  |
| `utility.refusalHookBlocked` | es | K | {label} placeholder kept; matches English. |  |
| `utility.refusalHookBlocked` | vi | K | Matches English; {label} placeholder intact. |  |
| `utility.refusalHooksConfig` | ko | K | Matches English; no cause claimed. |  |
| `utility.refusalHooksConfig` | ja | K | Matches English; no cause asserted. |  |
| `utility.refusalHooksConfig` | cn | K | Faithful to English. |  |
| `utility.refusalHooksConfig` | zh-Hant | K | Matches English; no unguaranteed cause. |  |
| `utility.refusalHooksConfig` | de | K | Matches English; no cause claimed. |  |
| `utility.refusalHooksConfig` | es | K | Matches English; no unguaranteed cause. |  |
| `utility.refusalHooksConfig` | vi | K | Matches English; no unguaranteed cause. |  |
| `utility.refusalHooksCorrupt` | ko | A | English changed: rules can't be checked; open Hooks to review, not fix. | 워크스페이스 규칙을 읽을 수 없습니다. 훅을 열어 수정하세요. -> 워크스페이스 규칙을 확인할 수 없습니다. 훅을 열어 검토하세요. |
| `utility.refusalHooksCorrupt` | ja | A | English changed: 'can't be checked' and 'review' replace unverified 'can't be read' and 'fix'. | ワークスペースのルールを読み取れません。フックを開いて修正してください。 -> ワークスペースのルールを確認できません。フックを開いて見直してください。 |
| `utility.refusalHooksCorrupt` | cn | A | English changed: 'can't be read, fix' became 'can't be checked, review' for the shared error path. | 无法读取工作区规则；请打开钩子进行修复。 -> 无法检查工作区规则；请打开钩子进行查看。 |
| `utility.refusalHooksCorrupt` | zh-Hant | A | English changed: 'can't be checked' and 'review' instead of read/fix, covering the evaluate-error path. | 無法讀取工作區規則；請開啟掛鉤進行修復。 -> 無法檢查工作區規則；請開啟掛鉤進行檢閱。 |
| `utility.refusalHooksCorrupt` | de | A | English changed: 'can't be checked' and 'review' replace unverified unreadable cause and fix remedy. | Die Arbeitsbereichsregeln können nicht gelesen werden; öffnen Sie Hooks, um sie zu beheben. -> Die Arbeitsbereichsregeln können nicht geprüft werden; öffnen Sie Hooks, um sie durchzusehen. |
| `utility.refusalHooksCorrupt` | es | A | English changed: 'can't be checked' and 'review' fit both the unreadable and evaluation-error paths. | No se pueden leer las reglas del espacio de trabajo; abre Ganchos para corregirlo. -> No se pueden comprobar las reglas del espacio de trabajo; abre Ganchos para revisarlas. |
| `utility.refusalHooksCorrupt` | vi | A | English changed: rules can't be checked, open Hooks to review; not 'read' and 'fix'. | Không đọc được các quy tắc không gian làm việc; hãy mở Hook để sửa. -> Không kiểm tra được các quy tắc không gian làm việc; hãy mở Hook để xem lại. |
| `utility.refusalHooksNewer` | ko | K | Matches English; version cause is known for this lock. |  |
| `utility.refusalHooksNewer` | ja | K | Matches English; newer-version cause is known for this lock. |  |
| `utility.refusalHooksNewer` | cn | K | Faithful; cause known, update remedy kept. |  |
| `utility.refusalHooksNewer` | zh-Hant | K | Matches English; newer cause known for this lock. |  |
| `utility.refusalHooksNewer` | de | K | Matches English; cause is known here. |  |
| `utility.refusalHooksNewer` | es | K | Matches English; cause known by hooks reader. |  |
| `utility.refusalHooksNewer` | vi | K | Matches English; version cause is known here. |  |
| `utility.refusalNoModel` | ko | K | Matches English; 모델 and 프리셋 consistent. |  |
| `utility.refusalNoModel` | ja | K | Matches English; モデル and プリセット terms consistent. |  |
| `utility.refusalNoModel` | cn | K | Faithful; 任务预设 matches cn terms. |  |
| `utility.refusalNoModel` | zh-Hant | K | Matches English; 預設集 and 模型 consistent with locale. |  |
| `utility.refusalNoModel` | de | K | Matches English; Modell is the correct term. |  |
| `utility.refusalNoModel` | es | K | Matches English; 'preset' consistent with es usage. |  |
| `utility.refusalNoModel` | vi | K | Matches English; 'mô hình' correct for AI model. |  |
| `utility.refusalOpenRouterInstruct` | ko | K | Matches English; instruct kept as in the setting name. |  |
| `utility.refusalOpenRouterInstruct` | ja | K | Matches English; API names preserved. |  |
| `utility.refusalOpenRouterInstruct` | cn | K | Faithful; instruct kept as in English. |  |
| `utility.refusalOpenRouterInstruct` | zh-Hant | K | Matches English; API names and instruct preserved. |  |
| `utility.refusalOpenRouterInstruct` | de | K | Matches English. |  |
| `utility.refusalOpenRouterInstruct` | es | K | Matches English; API names kept. |  |
| `utility.refusalOpenRouterInstruct` | vi | K | Matches English; API names kept. |  |
| `utility.refusalPluginModel` | ko | K | Matches English. |  |
| `utility.refusalPluginModel` | ja | K | Matches English. |  |
| `utility.refusalPluginModel` | cn | K | Faithful to English. |  |
| `utility.refusalPluginModel` | zh-Hant | K | Matches English; 外掛 is the local plugin term. |  |
| `utility.refusalPluginModel` | de | K | Matches English. |  |
| `utility.refusalPluginModel` | es | K | Matches English. |  |
| `utility.refusalPluginModel` | vi | K | Matches English; 'mô hình' correct. |  |
| `utility.refusalReadOnly` | ko | K | Matches English; outcome stated. |  |
| `utility.refusalReadOnly` | ja | K | Matches English. |  |
| `utility.refusalReadOnly` | cn | K | Faithful to English. |  |
| `utility.refusalReadOnly` | zh-Hant | K | Matches English. |  |
| `utility.refusalReadOnly` | de | K | Matches English. |  |
| `utility.refusalReadOnly` | es | K | Matches English; 'solo lectura' consistent. |  |
| `utility.refusalReadOnly` | vi | K | Matches English; outcome accurate. |  |
| `utility.refusalStorageFull` | ko | K | Matches English; both remedies preserved. |  |
| `utility.refusalStorageFull` | ja | K | Matches English with both remedies. |  |
| `utility.refusalStorageFull` | cn | K | Faithful; both remedies kept. |  |
| `utility.refusalStorageFull` | zh-Hant | K | Matches English and keeps both remedies. |  |
| `utility.refusalStorageFull` | de | K | Matches English, both remedies kept. |  |
| `utility.refusalStorageFull` | es | K | Matches English with both remedies. |  |
| `utility.refusalStorageFull` | vi | K | Matches English with both remedies. |  |
| `utility.refusalTurnOverLimit` | ko | K | Matches English; three remedies preserved. |  |
| `utility.refusalTurnOverLimit` | ja | K | Matches English with remedies. |  |
| `utility.refusalTurnOverLimit` | cn | K | Faithful; shorten/raise/turn off remedies kept. |  |
| `utility.refusalTurnOverLimit` | zh-Hant | K | Matches English and keeps all remedies. |  |
| `utility.refusalTurnOverLimit` | de | K | Matches English; 'Beiträge' consistent with the file's message term, remedies kept. |  |
| `utility.refusalTurnOverLimit` | es | K | Matches English with all three remedies. |  |
| `utility.refusalTurnOverLimit` | vi | K | Matches English with all remedies. |  |
| `utility.refusalTurnTooLong` | ko | K | Matches English; remedy preserved. |  |
| `utility.refusalTurnTooLong` | ja | K | Matches English with remedy. |  |
| `utility.refusalTurnTooLong` | cn | K | Faithful to English. |  |
| `utility.refusalTurnTooLong` | zh-Hant | K | Matches English. |  |
| `utility.refusalTurnTooLong` | de | K | Matches English. |  |
| `utility.refusalTurnTooLong` | es | K | Matches English; remedy kept. |  |
| `utility.refusalTurnTooLong` | vi | K | Matches English; remedy kept. |  |
| `utility.scripts.approvalsReadFailed` | ko | K | Matches English; makes no cause claim; register consistent with neighbouring ko approval strings. |  |
| `utility.scripts.approvalsReadFailed` | ja | K | Matches English, no unguaranteed claim; polite register consistent. |  |
| `utility.scripts.approvalsReadFailed` | cn | K | Matches English; no unguaranteed cause; 批准 and 脚本 consistent with sibling approval strings. |  |
| `utility.scripts.approvalsReadFailed` | zh-Hant | K | Matches English; no cause claimed; 請稍後重試 is standard remedy register; terms 核准/指令碼 consistent. |  |
| `utility.scripts.approvalsReadFailed` | de | K | Matches English, formal Sie, Freigabe term consistent; no unguaranteed claim. |  |
| `utility.scripts.approvalsReadFailed` | es | K | Matches English; states the outcome and a retry without claiming a cause. |  |
| `utility.scripts.approvalsReadFailed` | vi | K | Matches English; no unguaranteed cause; terms consistent (phê duyệt, tập lệnh). |  |
| `utility.scripts.approveRefusal.changed` | ko | K | Faithful to English, states result and remedy. |  |
| `utility.scripts.approveRefusal.changed` | ja | K | Matches English and the dialog's Review again flow. |  |
| `utility.scripts.approveRefusal.changed` | cn | K | Matches English meaning and remedy; register consistent. |  |
| `utility.scripts.approveRefusal.changed` | zh-Hant | K | Faithful to English; 您 register matches neighbors; remedy kept. |  |
| `utility.scripts.approveRefusal.changed` | de | K | Faithful to English, Sie register consistent. |  |
| `utility.scripts.approveRefusal.changed` | es | K | Faithful to English; tú register consistent; remedy kept. |  |
| `utility.scripts.approveRefusal.changed` | vi | K | Faithful to English; remedy kept. |  |
| `utility.scripts.approveRefusal.gone` | ko | A | English changed to 'isn't available'; current 'no longer in this workspace' overclaims for unreadable blocks. | 해당 스크립트가 더 이상 이 워크스페이스에 없습니다. -> 해당 스크립트를 사용할 수 없습니다. |
| `utility.scripts.approveRefusal.gone` | ja | A | English changed to "That script isn't available."; ja must follow and drops the unguaranteed "no longer in workspace" claim. | そのスクリプトはこのワークスペースにもうありません。 -> そのスクリプトは利用できません。 |
| `utility.scripts.approveRefusal.gone` | cn | A | English changed to "That script isn't available."; current text still says no longer in workspace. | 该脚本已不在此工作区中。 -> 该脚本不可用。 |
| `utility.scripts.approveRefusal.gone` | zh-Hant | A | English changed; locale must say the script isn't available, dropping the false 'no longer in workspace' claim. | 該指令碼已不在此工作區中。 -> 該指令碼無法使用。 |
| `utility.scripts.approveRefusal.gone` | de | A | English changed; locale must say the new English (script isn't available), dropping the unguaranteed 'no longer in workspace' claim. | Dieses Skript ist nicht mehr in diesem Arbeitsbereich. -> Dieses Skript ist nicht verfügbar. |
| `utility.scripts.approveRefusal.gone` | es | A | English changed; locale must say the new text, dropping the 'ya no está en este espacio' overclaim. | Ese script ya no está en este espacio de trabajo. -> Ese script no está disponible. |
| `utility.scripts.approveRefusal.gone` | vi | A | English changed; locale must say the new 'isn't available' meaning, dropping the unguaranteed 'no longer in workspace' claim. | Tập lệnh đó không còn trong không gian làm việc này. -> Tập lệnh đó không khả dụng. |
| `utility.scripts.approveRefusal.newer` | ko | K | Matches English, keeps cause and remedy. |  |
| `utility.scripts.approveRefusal.newer` | ja | K | Matches English; cause is known and remedy kept. |  |
| `utility.scripts.approveRefusal.newer` | cn | K | Matches English; cause is known; remedy preserved. |  |
| `utility.scripts.approveRefusal.newer` | zh-Hant | K | Matches English, keeps cause and remedy. |  |
| `utility.scripts.approveRefusal.newer` | de | K | Matches English; cause known; Sie register consistent. |  |
| `utility.scripts.approveRefusal.newer` | es | K | Matches English; cause (newer version) is known; remedy preserved. |  |
| `utility.scripts.approveRefusal.newer` | vi | K | Matches English, cause known, remedy kept. |  |
| `utility.scripts.approveRefusal.unreadable` | ko | K | Matches English; 초기화 consistent with the reset control term. |  |
| `utility.scripts.approveRefusal.unreadable` | ja | K | Matches English and remedy; term リセット consistent. |  |
| `utility.scripts.approveRefusal.unreadable` | cn | K | Matches English, remedy 请先重置 preserved. |  |
| `utility.scripts.approveRefusal.unreadable` | zh-Hant | K | Matches English; remedy 請先重設 preserved. |  |
| `utility.scripts.approveRefusal.unreadable` | de | K | Matches English and remedy; consistent Sie. |  |
| `utility.scripts.approveRefusal.unreadable` | es | K | Matches English including the reset remedy; terms consistent. |  |
| `utility.scripts.approveRefusal.unreadable` | vi | K | Matches English; remedy 'đặt lại' consistent with Reset wording. |  |
| `utility.scripts.configUnreadable` | ko | K | Interpolation intact; meaning matches English including read-only and kept-as-is guarantee. |  |
| `utility.scripts.configUnreadable` | ja | K | Interpolation intact, meaning matches English including kept-as-is outcome. |  |
| `utility.scripts.configUnreadable` | cn | K | Matches English, interpolation intact, read-only and kept-as-is outcome preserved; local curly quotes are the cn convention. |  |
| `utility.scripts.configUnreadable` | zh-Hant | K | Interpolation ${name} intact; meaning and kept-as-is consequence match English; 「」 quoting is local style. |  |
| `utility.scripts.configUnreadable` | de | K | Interpolation intact, meaning matches English including kept-as-is outcome. |  |
| `utility.scripts.configUnreadable` | es | K | Interpolation intact; read-only and kept-as-is outcomes match English and the call site. |  |
| `utility.scripts.configUnreadable` | vi | K | Interpolation intact; read-only and kept-as-is outcomes preserved. |  |
| `utility.scripts.refusal.bad-entry` | ko | K | Matches English as it stands; English misleads only in a rare non-plain stored-entry case. |  |
| `utility.scripts.refusal.bad-entry` | ja | K | Matches English; English misleads only in a rare stale case, reported as source issue. |  |
| `utility.scripts.refusal.bad-entry` | cn | K | Matches English; English misleads only in the rare non-plain stored-entry case. |  |
| `utility.scripts.refusal.bad-entry` | zh-Hant | K | Matches English; English caveat for non-plain stored entry noted, minor. |  |
| `utility.scripts.refusal.bad-entry` | de | K | Matches English; English minor misfit only in rare stored-entry case. |  |
| `utility.scripts.refusal.bad-entry` | es | K | Matches English; the rare unmarked-field case is an English-side nuance, not a locale defect. |  |
| `utility.scripts.refusal.bad-entry` | vi | K | Matches English; English minor imprecision in the rare non-plain stored entry case. |  |
| `utility.scripts.refusal.bad-ref` | ko | K | Matches English; effective refusal text. |  |
| `utility.scripts.refusal.bad-ref` | ja | K | Matches English; same wording as hooks table. |  |
| `utility.scripts.refusal.bad-ref` | cn | K | Matches English; effective refusal text. |  |
| `utility.scripts.refusal.bad-ref` | zh-Hant | K | Matches English, no unguaranteed claim. |  |
| `utility.scripts.refusal.bad-ref` | de | K | Matches English; identical to hooks counterpart. |  |
| `utility.scripts.refusal.bad-ref` | es | K | Matches English; neutral refusal. |  |
| `utility.scripts.refusal.bad-ref` | vi | K | Matches English; ordinary refusal text. |  |
| `utility.scripts.refusal.changed` | ko | K | Matches English; shared table use is consistent. |  |
| `utility.scripts.refusal.changed` | ja | K | Matches English; true for all scripts mutation paths. |  |
| `utility.scripts.refusal.changed` | cn | K | Matches English; accurate for save/remove stale cases. |  |
| `utility.scripts.refusal.changed` | zh-Hant | K | Matches English; remedy preserved; terms consistent. |  |
| `utility.scripts.refusal.changed` | de | K | Matches English, Sie consistent. |  |
| `utility.scripts.refusal.changed` | es | K | Matches English; outcome and remedy preserved. |  |
| `utility.scripts.refusal.changed` | vi | K | Matches English and the stale-edit outcome; remedy kept. |  |
| `utility.scripts.refusal.config-too-large` | ko | K | Matches English, cause known and stated. |  |
| `utility.scripts.refusal.config-too-large` | ja | K | Matches English; cause known. |  |
| `utility.scripts.refusal.config-too-large` | cn | K | Matches English; cause known and stated. |  |
| `utility.scripts.refusal.config-too-large` | zh-Hant | K | Faithful to English; 將變得過大 conveys 'would become'. |  |
| `utility.scripts.refusal.config-too-large` | de | K | Matches English; cause known. |  |
| `utility.scripts.refusal.config-too-large` | es | K | Matches English; no unguaranteed claim. |  |
| `utility.scripts.refusal.config-too-large` | vi | K | Matches English; cause known and conveyed. |  |
| `utility.scripts.refusal.config-unreadable` | ko | K | Matches English; no extra claim. |  |
| `utility.scripts.refusal.config-unreadable` | ja | K | Matches English, no extra claim. |  |
| `utility.scripts.refusal.config-unreadable` | cn | K | Matches English; states only the known cause and outcome. |  |
| `utility.scripts.refusal.config-unreadable` | zh-Hant | K | Matches English; no extra claim. |  |
| `utility.scripts.refusal.config-unreadable` | de | K | Matches English; no extra claims. |  |
| `utility.scripts.refusal.config-unreadable` | es | K | Matches English and the stale-panel case; terms consistent. |  |
| `utility.scripts.refusal.config-unreadable` | vi | K | Matches English; no extra cause claimed. |  |
| `utility.scripts.refusal.duplicate` | ko | K | Matches English. |  |
| `utility.scripts.refusal.duplicate` | ja | K | Matches English; ja wording natural. |  |
| `utility.scripts.refusal.duplicate` | cn | K | Matches English, no extra claim. |  |
| `utility.scripts.refusal.duplicate` | zh-Hant | K | Matches English; natural phrasing. |  |
| `utility.scripts.refusal.duplicate` | de | K | Matches English meaning. |  |
| `utility.scripts.refusal.duplicate` | es | K | Matches English; natural Spanish. |  |
| `utility.scripts.refusal.duplicate` | vi | K | Matches English, accurate for add and edit. |  |
| `utility.scripts.refusal.hooks-newer` | ko | K | Matches English; 훅 is the term used throughout ko.ts. |  |
| `utility.scripts.refusal.hooks-newer` | ja | K | Matches English; フック term consistent. |  |
| `utility.scripts.refusal.hooks-newer` | cn | K | Matches English; 钩子 and 更新版本的应用 match lockNewer wording. |  |
| `utility.scripts.refusal.hooks-newer` | zh-Hant | K | Matches English; 掛鉤 is the locale's hook term. |  |
| `utility.scripts.refusal.hooks-newer` | de | K | Matches English; 'Hooks' and 'App' consistent with locale terms. |  |
| `utility.scripts.refusal.hooks-newer` | es | K | Matches English; 'ganchos' is the es term. 'requieren' vs 'necesitan' elsewhere is only verb variation. |  |
| `utility.scripts.refusal.hooks-newer` | vi | K | Matches English and the vi lockNewer term 'hook'; same wording. |  |
| `utility.scripts.refusal.hooks-too-large` | ko | K | Matches English meaning, including would-become-too-large; terms consistent. |  |
| `utility.scripts.refusal.hooks-too-large` | ja | K | Matches English; ワークスペース and フック consistent. |  |
| `utility.scripts.refusal.hooks-too-large` | cn | K | Matches English; 工作区 and 钩子 terms consistent. |  |
| `utility.scripts.refusal.hooks-too-large` | zh-Hant | K | Matches English; 工作區 and 掛鉤 consistent. |  |
| `utility.scripts.refusal.hooks-too-large` | de | K | Matches English; 'Arbeitsbereich' is the locale's workspace term. |  |
| `utility.scripts.refusal.hooks-too-large` | es | K | Matches English and identical to the hooks table string. |  |
| `utility.scripts.refusal.hooks-too-large` | vi | K | Matches English; 'hook' and 'không gian làm việc' consistent with locale. |  |
| `utility.scripts.refusal.list-unreadable` | ko | K | Matches English; 삭제 agrees with the scripts remove button and confirm wording. |  |
| `utility.scripts.refusal.list-unreadable` | ja | K | Matches English and the available remove action; 削除 consistent with button label. |  |
| `utility.scripts.refusal.list-unreadable` | cn | K | Matches English; remedy matches the Remove unreadable scripts button (移除 consistent). |  |
| `utility.scripts.refusal.list-unreadable` | zh-Hant | K | Matches English; remedy matches the Remove unreadable button label (移除). |  |
| `utility.scripts.refusal.list-unreadable` | de | K | Matches English and remedy. |  |
| `utility.scripts.refusal.list-unreadable` | es | K | Matches English and the remove-unreadable remedy; label term consistent. |  |
| `utility.scripts.refusal.list-unreadable` | vi | K | Matches English and the remove-unreadable remedy button label. |  |
| `utility.scripts.refusal.no-workspace` | ko | K | Matches English. |  |
| `utility.scripts.refusal.no-workspace` | ja | K | Matches English; true outcome. |  |
| `utility.scripts.refusal.no-workspace` | cn | K | Matches English, accurate. |  |
| `utility.scripts.refusal.no-workspace` | zh-Hant | K | Matches English; accurate. |  |
| `utility.scripts.refusal.no-workspace` | de | K | Matches English; workspace term consistent (Arbeitsbereich). |  |
| `utility.scripts.refusal.no-workspace` | es | K | Matches English; workspace is gone from the list, claim holds. |  |
| `utility.scripts.refusal.no-workspace` | vi | K | Matches English; accurate. |  |
| `utility.scripts.refusal.not-admitted` | ko | K | Matches English; effective refusal text. |  |
| `utility.scripts.refusal.not-admitted` | ja | K | Matches English; same wording as hooks table. |  |
| `utility.scripts.refusal.not-admitted` | cn | K | Matches English; effective refusal text. |  |
| `utility.scripts.refusal.not-admitted` | zh-Hant | K | Matches English, no unguaranteed claim. |  |
| `utility.scripts.refusal.not-admitted` | de | K | Matches English; effective short refusal. |  |
| `utility.scripts.refusal.not-admitted` | es | K | Matches English; neutral refusal. |  |
| `utility.scripts.refusal.not-admitted` | vi | K | Matches English; consistent with hooks table. |  |
| `utility.scripts.refusal.not-found` | ko | K | Matches English as it stands; English inexact for corrupt or newer entry on a stale Edit. |  |
| `utility.scripts.refusal.not-found` | ja | K | Matches English; shown on stale Edit press, where list removal is the normal cause. Corrupt-entry inaccuracy is an English edge case. |  |
| `utility.scripts.refusal.not-found` | cn | K | Matches English; English inexact only for stale corrupt or newer entries, which Edit normally hides. |  |
| `utility.scripts.refusal.not-found` | zh-Hant | K | Matches English; English inaccuracy only for stale corrupt rows, rare. |  |
| `utility.scripts.refusal.not-found` | de | K | Matches English; mismatch only in a stale corrupt-entry case where Edit is normally hidden. Not a locale defect. |  |
| `utility.scripts.refusal.not-found` | es | K | Matches unchanged English; live Edit-press stale case, accurate enough for the normal path. |  |
| `utility.scripts.refusal.not-found` | vi | K | Matches English as it stands; English 'no longer in the list' is only inexact for a stale Edit on an unreadable entry (enDefect, minor). |  |
| `utility.scripts.refusal.not-updated` | ko | K | Matches English; no update to accept. |  |
| `utility.scripts.refusal.not-updated` | ja | K | Matches English meaning; trivial comma difference from hooks twin, not worth an edit. |  |
| `utility.scripts.refusal.not-updated` | cn | K | Matches English; no added claim. |  |
| `utility.scripts.refusal.not-updated` | zh-Hant | K | Matches English; no added claims. |  |
| `utility.scripts.refusal.not-updated` | de | K | Matches English; same wording as hooks counterpart. |  |
| `utility.scripts.refusal.not-updated` | es | K | Faithful to English, no added claim. |  |
| `utility.scripts.refusal.not-updated` | vi | K | Matches English meaning, no added claim. |  |
| `utility.scripts.refusal.read-only` | ko | K | Matches English; fits the inline line and aria-describedby use. |  |
| `utility.scripts.refusal.read-only` | ja | K | Matches English; no cause claimed. |  |
| `utility.scripts.refusal.read-only` | cn | K | Matches English; no unguaranteed cause. |  |
| `utility.scripts.refusal.read-only` | zh-Hant | K | Matches English; 目前無法儲存變更 correct and consistent with sibling servers key. |  |
| `utility.scripts.refusal.read-only` | de | K | Matches English; no cause claimed. |  |
| `utility.scripts.refusal.read-only` | es | K | Matches English; no cause claimed. |  |
| `utility.scripts.refusal.read-only` | vi | K | Matches English, no cause claimed. |  |
| `utility.scripts.refusal.restoring` | ko | K | Matches English and the same text as writeRefusal.sealed. |  |
| `utility.scripts.refusal.restoring` | ja | K | Matches English; 復元 consistent with restore terms. |  |
| `utility.scripts.refusal.restoring` | cn | K | Matches English; 还原 is the term used by the sibling restoring keys in the same screens. |  |
| `utility.scripts.refusal.restoring` | zh-Hant | K | Matches English; 還原 consistent with zh-Hant restore terminology. |  |
| `utility.scripts.refusal.restoring` | de | K | Matches English; identical to writeRefusal.sealed. |  |
| `utility.scripts.refusal.restoring` | es | K | Matches English; temporary state and remedy preserved. |  |
| `utility.scripts.refusal.restoring` | vi | K | Matches English; remedy kept, same as writeRefusal.sealed. |  |
| `utility.scripts.refusal.scripts-newer` | ko | K | Matches English. |  |
| `utility.scripts.refusal.scripts-newer` | ja | K | Matches English; cause known. |  |
| `utility.scripts.refusal.scripts-newer` | cn | K | Matches English; cause known. |  |
| `utility.scripts.refusal.scripts-newer` | zh-Hant | K | Matches English; cause and remedy implied same as English. |  |
| `utility.scripts.refusal.scripts-newer` | de | K | Matches English; cause known. |  |
| `utility.scripts.refusal.scripts-newer` | es | K | Matches English; cause known. |  |
| `utility.scripts.refusal.scripts-newer` | vi | K | Matches English; cause known. |  |
| `utility.scripts.refusal.too-many` | ko | K | Matches English. |  |
| `utility.scripts.refusal.too-many` | ja | K | Matches English meaning. |  |
| `utility.scripts.refusal.too-many` | cn | K | Matches English meaning; understandable and effective. |  |
| `utility.scripts.refusal.too-many` | zh-Hant | K | Matches English meaning. |  |
| `utility.scripts.refusal.too-many` | de | K | Matches English meaning. |  |
| `utility.scripts.refusal.too-many` | es | K | Matches English; natural phrasing. |  |
| `utility.scripts.refusal.too-many` | vi | K | Matches English; accurate for the limit. |  |
| `utility.scripts.refusal.unreadable-entry` | ko | K | Matches English and the row status wording. |  |
| `utility.scripts.refusal.unreadable-entry` | ja | K | Matches English and the row status. |  |
| `utility.scripts.refusal.unreadable-entry` | cn | K | Matches English; states only the known outcome. |  |
| `utility.scripts.refusal.unreadable-entry` | zh-Hant | K | Matches English; consistent with row status wording. |  |
| `utility.scripts.refusal.unreadable-entry` | de | K | Matches English; no extra claim. |  |
| `utility.scripts.refusal.unreadable-entry` | es | K | Matches English; term consistent with the row status. |  |
| `utility.scripts.refusal.unreadable-entry` | vi | K | Matches English, no unguaranteed claim. |  |
| `utility.scripts.removeUnreadable` | ko | K | Short button label; 삭제 matches the scripts confirm and sibling hooks key. |  |
| `utility.scripts.removeUnreadable` | ja | K | Matches English; concise button label, 削除 consistent. |  |
| `utility.scripts.removeUnreadable` | cn | K | Matches English; 移除 consistent with confirm text. |  |
| `utility.scripts.removeUnreadable` | zh-Hant | K | Button label matches English; short and consistent with 移除 usage. |  |
| `utility.scripts.removeUnreadable` | de | K | Short button label, matches English. |  |
| `utility.scripts.removeUnreadable` | es | K | Concise button label matching English; consistent with list-unreadable remedy. |  |
| `utility.scripts.removeUnreadable` | vi | K | Short button label, matches English; 'Xóa' consistent with remove elsewhere. |  |
| `utility.scripts.removeUnreadableConfirm` | ko | K | Count interpolation kept, 개 counter works for any count; irreversibility and kept readable scripts preserved. |  |
| `utility.scripts.removeUnreadableConfirm` | ja | K | Count interpolation intact; irreversibility and kept readable scripts preserved; counter 件 fits 1 and many. |  |
| `utility.scripts.removeUnreadableConfirm` | cn | K | Matches English; count interpolation intact, loss (无法恢复) and kept readable scripts preserved; Chinese has no plural. |  |
| `utility.scripts.removeUnreadableConfirm` | zh-Hant | K | Interpolation ${count} intact; irreversibility and kept-readable consequences preserved; Chinese needs no plural branch. |  |
| `utility.scripts.removeUnreadableConfirm` | de | K | Count and plural branch intact; keeps irreversibility and untouched readable scripts. |  |
| `utility.scripts.removeUnreadableConfirm` | es | K | Interpolation and singular/plural branches correct; irreversibility and kept-readable scripts preserved. |  |
| `utility.scripts.removeUnreadableConfirm` | vi | K | Count interpolation intact; irreversibility and kept readable scripts preserved; Vietnamese needs no plural branch. |  |
| `utility.scripts.resetRefusal.newer` | ko | K | Matches English, states unchanged outcome and cause. |  |
| `utility.scripts.resetRefusal.newer` | ja | K | Matches English, states not reset and cause. |  |
| `utility.scripts.resetRefusal.newer` | cn | K | Matches English; states not reset and the known cause. |  |
| `utility.scripts.resetRefusal.newer` | zh-Hant | K | Matches English; outcome 'not reset' preserved. |  |
| `utility.scripts.resetRefusal.newer` | de | K | Matches English; states nothing reset. |  |
| `utility.scripts.resetRefusal.newer` | es | K | Matches English; not-reset outcome and cause preserved. |  |
| `utility.scripts.resetRefusal.newer` | vi | K | Matches English; not-reset outcome preserved. |  |
| `utility.scripts.revokeRefusal.newer` | ko | K | Matches English; 해제 matches the Revoke control label. |  |
| `utility.scripts.revokeRefusal.newer` | ja | K | Matches English; 取り消す fits revoke. |  |
| `utility.scripts.revokeRefusal.newer` | cn | K | Matches English; remedy preserved, 撤销 matches revoke. |  |
| `utility.scripts.revokeRefusal.newer` | zh-Hant | K | Matches English; 撤銷 matches revoke action. |  |
| `utility.scripts.revokeRefusal.newer` | de | K | Matches English and remedy. |  |
| `utility.scripts.revokeRefusal.newer` | es | K | Matches English; revoke verb correct, remedy preserved. |  |
| `utility.scripts.revokeRefusal.newer` | vi | K | Matches English; 'thu hồi' fits revoke; remedy kept. |  |
| `utility.scripts.revokeRefusal.unreadable` | ko | K | Matches English, keeps cause, consequence and reset remedy. |  |
| `utility.scripts.revokeRefusal.unreadable` | ja | K | Matches English incl. no script approved and reset remedy. |  |
| `utility.scripts.revokeRefusal.unreadable` | cn | K | Matches English; distinction and reset remedy preserved. |  |
| `utility.scripts.revokeRefusal.unreadable` | zh-Hant | K | Matches English; both the no-approval fact and reset remedy preserved. |  |
| `utility.scripts.revokeRefusal.unreadable` | de | K | Matches English incl. reset remedy. |  |
| `utility.scripts.revokeRefusal.unreadable` | es | K | Matches English including no-approved-script outcome and reset remedy. |  |
| `utility.scripts.revokeRefusal.unreadable` | vi | K | Matches English; no-approval fact and reset remedy preserved. |  |
| `utility.scripts.writeRefusal.invalid` | ko | A | English changed to 'approval can't be changed'; old text said approve even on the revoke path. | 이 스크립트는 승인할 수 없습니다. -> 이 스크립트의 승인 상태를 변경할 수 없습니다. |
| `utility.scripts.writeRefusal.invalid` | ja | A | English changed to "approval can't be changed"; fits both Approve and Revoke paths. | このスクリプトは承認できません。 -> このスクリプトの承認は変更できません。 |
| `utility.scripts.writeRefusal.invalid` | cn | A | English changed to "approval can't be changed"; covers approve and revoke; uses existing term 批准. | 无法批准此脚本。 -> 无法更改此脚本的批准状态。 |
| `utility.scripts.writeRefusal.invalid` | zh-Hant | A | English changed to cover both approve and revoke; locale said 無法核准 only. | 無法核准此指令碼。 -> 無法變更此指令碼的核准狀態。 |
| `utility.scripts.writeRefusal.invalid` | de | A | English changed to cover approve and revoke; uses existing 'Freigabe' term for approval. | Dieses Skript kann nicht freigegeben werden. -> Die Freigabe dieses Skripts kann nicht geändert werden. |
| `utility.scripts.writeRefusal.invalid` | es | A | English changed to cover both approve and revoke; locale must follow the new English. | Este script no se puede aprobar. -> No se puede cambiar la aprobación de este script. |
| `utility.scripts.writeRefusal.invalid` | vi | A | English changed to 'approval can't be changed'; covers both Approve and Revoke paths. Keeps existing 'phê duyệt' term. | Không thể phê duyệt tập lệnh này. -> Không thể thay đổi việc phê duyệt tập lệnh này. |
| `utility.scripts.writeRefusal.sealed` | ko | K | Matches English; same text as refusal.restoring. |  |
| `utility.scripts.writeRefusal.sealed` | ja | K | Matches English; same wording as refusal.restoring. |  |
| `utility.scripts.writeRefusal.sealed` | cn | K | Matches English and the sibling restoring strings. |  |
| `utility.scripts.writeRefusal.sealed` | zh-Hant | K | Matches English and sibling restoring text. |  |
| `utility.scripts.writeRefusal.sealed` | de | K | Matches English; same text as refusal.restoring. |  |
| `utility.scripts.writeRefusal.sealed` | es | K | Matches English; temporary block and remedy preserved. |  |
| `utility.scripts.writeRefusal.sealed` | vi | K | Matches English and refusal.restoring wording. |  |
| `utility.scripts.writeRefusal.writeFailed` | ko | K | Matches English, no unguaranteed claim. |  |
| `utility.scripts.writeRefusal.writeFailed` | ja | K | Matches English; states not saved, claims no cause. |  |
| `utility.scripts.writeRefusal.writeFailed` | cn | K | Matches English; no cause claimed. |  |
| `utility.scripts.writeRefusal.writeFailed` | zh-Hant | K | Matches English; no unguaranteed claim about file state. |  |
| `utility.scripts.writeRefusal.writeFailed` | de | K | Matches English; no cause claimed. |  |
| `utility.scripts.writeRefusal.writeFailed` | es | K | Matches English; claims only that the save failed. |  |
| `utility.scripts.writeRefusal.writeFailed` | vi | K | Matches English; no cause claimed. |  |
| `utility.servers.editor.failed` | ko | A | English changed to 'change could not be applied'; old 'server not saved' misfit LAN and sign-in failures. | 서버를 저장하지 못했습니다. -> 변경 사항을 적용하지 못했습니다. |
| `utility.servers.editor.failed` | ja | A | English changed to "The change could not be applied."; ja must follow, covering LAN toggle and sign-in failures. | サーバーを保存できませんでした。 -> 変更を適用できませんでした。 |
| `utility.servers.editor.failed` | cn | A | English changed to "The change could not be applied."; current says server could not be saved. | 无法保存服务器。 -> 无法应用此更改。 |
| `utility.servers.editor.failed` | zh-Hant | A | English changed to 'change could not be applied'; old text claimed a save that LAN/sign-in paths never attempt. | 無法儲存伺服器。 -> 無法套用變更。 |
| `utility.servers.editor.failed` | de | A | English changed; old text claimed a failed save on LAN-toggle and sign-in paths where none was attempted. | Der Server konnte nicht gespeichert werden. -> Die Änderung konnte nicht angewendet werden. |
| `utility.servers.editor.failed` | es | A | English changed from save to generic change; locale must follow. | No se pudo guardar el servidor. -> No se pudo aplicar el cambio. |
| `utility.servers.editor.failed` | vi | A | English changed to 'change could not be applied'; old text claimed a save that LAN toggle and sign-in failures never attempted. | Không thể lưu máy chủ. -> Không thể áp dụng thay đổi. |
| `utility.servers.page.listUnreadable` | ko | K | Matches English; kept-as-is guarantee is true (no write). |  |
| `utility.servers.page.listUnreadable` | ja | K | Matches English; kept-as-is is true (no write). |  |
| `utility.servers.page.listUnreadable` | cn | K | Matches English; kept-as-is claim is true (no write). |  |
| `utility.servers.page.listUnreadable` | zh-Hant | K | Matches English; kept-as-is claim true (no write). |  |
| `utility.servers.page.listUnreadable` | de | K | Matches English; kept-as-is is true (no write). |  |
| `utility.servers.page.listUnreadable` | es | K | Matches English; kept-as-is is true (no write). |  |
| `utility.servers.page.listUnreadable` | vi | K | Matches English; kept-as-is outcome is true (no write). |  |
| `utility.servers.page.removeConfirmUnreadable` | ko | K | Matches English, keeps irreversibility; 제거 consistent with servers.page.removeConfirm. |  |
| `utility.servers.page.removeConfirmUnreadable` | ja | K | Matches English; irreversibility preserved. |  |
| `utility.servers.page.removeConfirmUnreadable` | cn | K | Matches English; irreversibility preserved. |  |
| `utility.servers.page.removeConfirmUnreadable` | zh-Hant | K | Matches English; irreversibility preserved; 項目 consistent. |  |
| `utility.servers.page.removeConfirmUnreadable` | de | K | Matches English; keeps irreversibility. |  |
| `utility.servers.page.removeConfirmUnreadable` | es | K | Matches English; irreversibility preserved, Quitar consistent with the other es remove strings. |  |
| `utility.servers.page.removeConfirmUnreadable` | vi | K | Matches English; irreversibility preserved. |  |
| `utility.servers.page.unreadable` | ko | A | English changed to 'can't be read by this version'; old text asserted an unverified newer-version cause. | 더 새로운 버전의 앱이 필요합니다 -> 이 버전의 앱에서는 읽을 수 없습니다 |
| `utility.servers.page.unreadable` | ja | A | English changed to "Can't be read by this version of the app"; drops unverified newer-version cause. | 新しいバージョンのアプリが必要です -> このバージョンのアプリでは読み取れません |
| `utility.servers.page.unreadable` | cn | A | English changed to "Can't be read by this version of the app"; current asserts newer version needed. | 需要更新版本的应用 -> 此版本的应用无法读取 |
| `utility.servers.page.unreadable` | zh-Hant | A | English changed to 'Can't be read by this version'; old text asserted an unverified newer-version cause. | 需要更新版本的應用程式 -> 此版本的應用程式無法讀取 |
| `utility.servers.page.unreadable` | de | A | English changed; old text asserted an unverified newer-version cause for any unreadable entry. | Benötigt eine neuere Version der App -> Kann von dieser Version der App nicht gelesen werden |
| `utility.servers.page.unreadable` | es | A | English changed from needs-newer-version to cannot-be-read; locale must follow. | Necesita una versión más reciente de la aplicación -> No se puede leer con esta versión de la aplicación |
| `utility.servers.page.unreadable` | vi | A | English changed to 'Can't be read by this version'; drops unverified newer-version cause. Label, no final period. | Cần phiên bản ứng dụng mới hơn -> Phiên bản ứng dụng này không đọc được |
| `utility.servers.redirectRefused` | ko | K | Interpolation kept; matches English; 이(가) is the file's convention for variable subjects. |  |
| `utility.servers.redirectRefused` | ja | K | Interpolation intact, meaning and remedy match English. |  |
| `utility.servers.redirectRefused` | cn | K | Matches English; ${server} interpolation intact; remedy preserved. |  |
| `utility.servers.redirectRefused` | zh-Hant | K | Interpolation ${server} intact; matches English with remedy; 重新導向/標頭 standard terms. |  |
| `utility.servers.redirectRefused` | de | K | Interpolation intact, matches English and remedy. |  |
| `utility.servers.redirectRefused` | es | K | Interpolation intact; matches English and remedy. |  |
| `utility.servers.redirectRefused` | vi | K | Interpolation intact; matches English and remedy. |  |
| `utility.servers.refusal.args` | ko | K | Limits 64 and 1,024 preserved; matches English. |  |
| `utility.servers.refusal.args` | ja | K | Limits exact and match English. |  |
| `utility.servers.refusal.args` | cn | K | Matches English; limits exact. |  |
| `utility.servers.refusal.args` | zh-Hant | K | Limits 64 and 1,024 exact; 引數 consistent. |  |
| `utility.servers.refusal.args` | de | K | Limits exact; German number format 1.024 correct. |  |
| `utility.servers.refusal.args` | es | K | Matches English; limits exact. |  |
| `utility.servers.refusal.args` | vi | K | Limits exact; 'đối số' standard term. |  |
| `utility.servers.refusal.changed` | ko | K | Matches English. |  |
| `utility.servers.refusal.changed` | ja | K | Matches English; true for remove and editor paths. |  |
| `utility.servers.refusal.changed` | cn | K | Matches English; accurate for remove and editor stale cases. |  |
| `utility.servers.refusal.changed` | zh-Hant | K | Matches English; remedy preserved. |  |
| `utility.servers.refusal.changed` | de | K | Matches English. |  |
| `utility.servers.refusal.changed` | es | K | Matches English; outcome and remedy preserved. |  |
| `utility.servers.refusal.changed` | vi | K | Matches English; remedy kept. |  |
| `utility.servers.refusal.code-env` | ko | K | Matches English, keeps reason and remedy. |  |
| `utility.servers.refusal.code-env` | ja | K | Matches English incl. remedy; シークレット consistent within servers strings. |  |
| `utility.servers.refusal.code-env` | cn | K | Matches English; remedy preserved; 密钥 consistent with the secrets label. |  |
| `utility.servers.refusal.code-env` | zh-Hant | K | Matches English; 金鑰 for secret is used across the file; remedy preserved. |  |
| `utility.servers.refusal.code-env` | de | K | Matches English incl. remedy. |  |
| `utility.servers.refusal.code-env` | es | K | Matches English; reason and remedy kept. |  |
| `utility.servers.refusal.code-env` | vi | K | Matches English; reason and remedy preserved; 'bí mật' consistent with locale. |  |
| `utility.servers.refusal.command` | ko | K | Matches English, limit 256 preserved. |  |
| `utility.servers.refusal.command` | ja | K | Matches English limit. |  |
| `utility.servers.refusal.command` | cn | K | Matches English; limit exact. |  |
| `utility.servers.refusal.command` | zh-Hant | K | Matches English limit 256 and remedy. |  |
| `utility.servers.refusal.command` | de | K | Matches English limit. |  |
| `utility.servers.refusal.command` | es | K | Matches English; limit exact. |  |
| `utility.servers.refusal.command` | vi | K | Matches English; limit exact. |  |
| `utility.servers.refusal.env` | ko | K | All limits and name rules preserved; matches English. |  |
| `utility.servers.refusal.env` | ja | K | All limits and name rules preserved. |  |
| `utility.servers.refusal.env` | cn | K | Matches English; all limits and name rules preserved. |  |
| `utility.servers.refusal.env` | zh-Hant | K | All limits (64, 4,096) and name rules preserved. |  |
| `utility.servers.refusal.env` | de | K | Matches English rules and limits. |  |
| `utility.servers.refusal.env` | es | K | Matches English; all three limits preserved. |  |
| `utility.servers.refusal.env` | vi | K | Matches English; all limits and rules preserved. |  |
| `utility.servers.refusal.header` | ko | K | Matches English; header names kept verbatim. |  |
| `utility.servers.refusal.header` | ja | K | Matches English incl. examples; ヘッダー term fine. |  |
| `utility.servers.refusal.header` | cn | K | Matches English; header names kept verbatim, 请求头 term consistent in cn. |  |
| `utility.servers.refusal.header` | zh-Hant | K | Matches English; header names and example list preserved. |  |
| `utility.servers.refusal.header` | de | K | Matches English; header names kept. |  |
| `utility.servers.refusal.header` | es | K | Matches English; header names kept verbatim. |  |
| `utility.servers.refusal.header` | vi | K | Matches English; examples kept; 'header' as loanword is understandable, taste-only to change. |  |
| `utility.servers.refusal.list-unreadable` | ko | K | Matches English; 'nothing saved' holds since every path returns before writing. |  |
| `utility.servers.refusal.list-unreadable` | ja | K | Matches English; nothing saved is true on all paths. |  |
| `utility.servers.refusal.list-unreadable` | cn | K | Matches English; nothing-saved claim true on every path. |  |
| `utility.servers.refusal.list-unreadable` | zh-Hant | K | Matches English; nothing-saved claim true per tracer. |  |
| `utility.servers.refusal.list-unreadable` | de | K | Matches English; nothing saved is true. |  |
| `utility.servers.refusal.list-unreadable` | es | K | Matches English; nothing-saved claim is true on every path. |  |
| `utility.servers.refusal.list-unreadable` | vi | K | Matches English; nothing-saved claim is true. |  |
| `utility.servers.refusal.name` | ko | K | Matches English; English omits control-character refusal, minor. |  |
| `utility.servers.refusal.name` | ja | K | Matches English; English omits control characters, minor. |  |
| `utility.servers.refusal.name` | cn | K | Matches English; English omits control-character rule only. |  |
| `utility.servers.refusal.name` | zh-Hant | K | Matches English; omission of control characters is an English-side minor gap. |  |
| `utility.servers.refusal.name` | de | K | Matches English; English omits control-character rule, minor. |  |
| `utility.servers.refusal.name` | es | K | Matches English; omitted control-character rule is an English-side minor gap. |  |
| `utility.servers.refusal.name` | vi | K | Matches English; English omits control-character rule, minor. |  |
| `utility.servers.refusal.not-admitted` | ko | K | Matches English as it stands; English explains only the scheme rule. |  |
| `utility.servers.refusal.not-admitted` | ja | K | Matches English meaning and register; scheme-only explanation is an English-source limitation, locale not at fault. |  |
| `utility.servers.refusal.not-admitted` | cn | K | Matches English; English explains only the scheme rule though other URL faults also trigger it. |  |
| `utility.servers.refusal.not-admitted` | zh-Hant | K | Matches English; English only explains scheme rule, noted in enDefect. |  |
| `utility.servers.refusal.not-admitted` | de | K | Matches English, formal Sie, URL tokens intact. Only gap is English explaining just the scheme rule. |  |
| `utility.servers.refusal.not-admitted` | es | K | Matches English and gives an actionable URL remedy; English only partly covers the reasons. |  |
| `utility.servers.refusal.not-admitted` | vi | K | Matches English; English explains only the scheme rule, minor. |  |
| `utility.servers.refusal.not-found` | ko | A | English changed to 'isn't available'; old 'no longer exists' overclaims when the list is unreadable. | 해당 서버가 더 이상 없습니다. -> 해당 서버를 사용할 수 없습니다. |
| `utility.servers.refusal.not-found` | ja | A | English changed to "That server isn't available."; ja drops the unguaranteed "no longer exists" claim. | そのサーバーは存在しなくなりました。 -> そのサーバーは利用できません。 |
| `utility.servers.refusal.not-found` | cn | A | English changed to "That server isn't available."; current says it no longer exists. | 该服务器已不存在。 -> 该服务器不可用。 |
| `utility.servers.refusal.not-found` | zh-Hant | A | English changed to 'isn't available'; old text claimed it no longer exists, unverified when list is unreadable. | 該伺服器已不存在。 -> 該伺服器無法使用。 |
| `utility.servers.refusal.not-found` | de | A | English changed; 'existiert nicht mehr' overclaimed when the list or entry is merely unreadable. | Dieser Server existiert nicht mehr. -> Dieser Server ist nicht verfügbar. |
| `utility.servers.refusal.not-found` | es | A | English changed to 'isn't available'; drop the 'ya no existe' overclaim. | Ese servidor ya no existe. -> Ese servidor no está disponible. |
| `utility.servers.refusal.not-found` | vi | A | English changed to 'isn't available'; old 'no longer exists' overclaimed for an unreadable list or entry. | Máy chủ đó không còn tồn tại. -> Máy chủ đó không khả dụng. |
| `utility.servers.refusal.read-only` | ko | K | Matches English and the scripts read-only text. |  |
| `utility.servers.refusal.read-only` | ja | K | Matches English; same as scripts read-only wording. |  |
| `utility.servers.refusal.read-only` | cn | K | Matches English and the scripts read-only string. |  |
| `utility.servers.refusal.read-only` | zh-Hant | K | Matches English and the scripts sibling. |  |
| `utility.servers.refusal.read-only` | de | K | Matches English. |  |
| `utility.servers.refusal.read-only` | es | K | Matches English; no cause claimed. |  |
| `utility.servers.refusal.read-only` | vi | K | Matches English and scripts read-only text. |  |
| `utility.servers.refusal.reference-only` | ko | K | ${NAME} token kept literal; matches English. |  |
| `utility.servers.refusal.reference-only` | ja | K | ${NAME} preserved; matches English. |  |
| `utility.servers.refusal.reference-only` | cn | K | Matches English; ${NAME} kept literally. |  |
| `utility.servers.refusal.reference-only` | zh-Hant | K | ${NAME} preserved verbatim; matches English. |  |
| `utility.servers.refusal.reference-only` | de | K | ${NAME} token preserved; matches English. |  |
| `utility.servers.refusal.reference-only` | es | K | Matches English; ${NAME} kept exactly. |  |
| `utility.servers.refusal.reference-only` | vi | K | Matches English; ${NAME} token intact. |  |
| `utility.servers.refusal.restoring` | ko | K | Matches English; 끝난 뒤 vs scripts 끝난 후 is taste only. |  |
| `utility.servers.refusal.restoring` | ja | K | Matches English; identical to scripts restoring text. |  |
| `utility.servers.refusal.restoring` | cn | A | Inconsistent term: sibling restoring keys in cn use 还原 with 正在进行; this one alone uses 正在恢复. | 正在恢复。请在完成后重试。 -> 正在进行还原。请在完成后重试。 |
| `utility.servers.refusal.restoring` | zh-Hant | K | Matches English; same wording as scripts sibling. |  |
| `utility.servers.refusal.restoring` | de | K | Matches English; wording variant 'nach Abschluss' is equivalent. |  |
| `utility.servers.refusal.restoring` | es | K | Matches English; temporary state and remedy preserved. |  |
| `utility.servers.refusal.restoring` | vi | K | Matches English; remedy kept. |  |
| `utility.servers.refusal.slot-name` | ko | A | New English drops the character rule; locale must match (meaning mismatch). | 비밀 값 이름에는 영문자, 숫자, - 및 _를 사용합니다. oauth-refresh와 oauth-client-secret은 예약된 이름입니다. -> oauth-refresh와 oauth-client-secret은 예약된 이름입니다. |
| `utility.servers.refusal.slot-name` | ja | A | New English drops the character rule; locale must match the new meaning. | シークレット名には英字、数字、- と _ を使用できます。oauth-refresh と oauth-client-secret は予約されています。 -> oauth-refresh と oauth-client-secret という名前は予約されています。 |
| `utility.servers.refusal.slot-name` | cn | A | English changed: character rule removed; text must say only the two names are reserved. | 密钥名称由字母、数字、- 和 _ 组成。名称 oauth-refresh 和 oauth-client-secret 为保留名称。 -> 名称 oauth-refresh 和 oauth-client-secret 为保留名称。 |
| `utility.servers.refusal.slot-name` | zh-Hant | A | New English drops the character rule; locale must match it. | 金鑰名稱由字母、數字、- 和 _ 組成。名稱 oauth-refresh 和 oauth-client-secret 為保留名稱。 -> 名稱 oauth-refresh 和 oauth-client-secret 為保留名稱。 |
| `utility.servers.refusal.slot-name` | de | A | English changed: character rule removed; text now states only the reserved names. | Namen geheimer Werte bestehen aus Buchstaben, Ziffern, - und _. Die Namen oauth-refresh und oauth-client-secr... -> Die Namen oauth-refresh und oauth-client-secret sind reserviert. |
| `utility.servers.refusal.slot-name` | es | A | English changed: character rule removed; text now matches new English. | Los nombres de secretos usan letras, dígitos, - y _. Los nombres oauth-refresh y oauth-client-secret están re... -> Los nombres oauth-refresh y oauth-client-secret están reservados. |
| `utility.servers.refusal.slot-name` | vi | A | New English drops the character rule; vi still states it, so it must match the new English. | Tên bí mật gồm chữ cái, chữ số, - và _. Tên oauth-refresh và oauth-client-secret được dành riêng. -> Tên oauth-refresh và oauth-client-secret được dành riêng. |
| `utility.servers.refusal.slot-value` | ko | K | Limit 8,192 preserved; matches English. |  |
| `utility.servers.refusal.slot-value` | ja | K | Limit matches English. |  |
| `utility.servers.refusal.slot-value` | cn | K | Matches English; limit exact. |  |
| `utility.servers.refusal.slot-value` | zh-Hant | K | Limit 8,192 preserved; matches English. |  |
| `utility.servers.refusal.slot-value` | de | K | Matches English limit; 8.192 format correct. |  |
| `utility.servers.refusal.slot-value` | es | K | Matches English; limit exact. |  |
| `utility.servers.refusal.slot-value` | vi | K | Matches English; limit exact. |  |
| `utility.servers.refusal.slots` | ko | K | Limit 16 preserved; matches English. |  |
| `utility.servers.refusal.slots` | ja | K | Limit matches English. |  |
| `utility.servers.refusal.slots` | cn | K | Matches English; limit exact. |  |
| `utility.servers.refusal.slots` | zh-Hant | K | Limit 16 preserved; matches English. |  |
| `utility.servers.refusal.slots` | de | K | Matches English limit. |  |
| `utility.servers.refusal.slots` | es | K | Matches English; limit exact. |  |
| `utility.servers.refusal.slots` | vi | K | Matches English; limit exact. |  |
| `utility.servers.refusal.too-many` | ko | K | Limit 64 preserved; matches English. |  |
| `utility.servers.refusal.too-many` | ja | K | Limit matches English. |  |
| `utility.servers.refusal.too-many` | cn | K | Matches English; limit exact. |  |
| `utility.servers.refusal.too-many` | zh-Hant | K | Limit 64 preserved; 伺服器庫 is understandable; matches English 'library'. |  |
| `utility.servers.refusal.too-many` | de | K | Matches English limit. |  |
| `utility.servers.refusal.too-many` | es | K | Matches English; limit exact. |  |
| `utility.servers.refusal.too-many` | vi | K | Matches English; limit exact. |  |
| `utility.servers.refusal.unreadable-entry` | ko | A | Match new English: unreadable by this version, not 'needs newer version'. | 이 서버는 더 새로운 버전의 앱이 필요하므로 여기서 변경할 수 없습니다. -> 이 서버는 이 버전의 앱에서 읽을 수 없으므로 여기서 변경할 수 없습니다. |
| `utility.servers.refusal.unreadable-entry` | ja | A | New English states unreadable by this version, not newer version needed. | このサーバーには新しいバージョンのアプリが必要なため、ここでは変更できません。 -> このサーバーはこのバージョンのアプリでは読み取れないため、ここでは変更できません。 |
| `utility.servers.refusal.unreadable-entry` | cn | A | English changed: cause is now unreadable by this version, not a newer version needed. | 此服务器需要更新版本的应用，因此无法在此处更改。 -> 当前版本的应用无法读取此服务器，因此无法在此处更改。 |
| `utility.servers.refusal.unreadable-entry` | zh-Hant | A | New English says unreadable by this version, not newer version needed. | 此伺服器需要更新版本的應用程式，因此無法在此處變更。 -> 此版本的應用程式無法讀取此伺服器，因此無法在此處變更。 |
| `utility.servers.refusal.unreadable-entry` | de | A | English changed: unreadable by this version, no longer 'needs newer version'. | Dieser Server benötigt eine neuere Version der App und kann hier nicht geändert werden. -> Dieser Server kann von dieser Version der App nicht gelesen werden und kann daher hier nicht geändert werden. |
| `utility.servers.refusal.unreadable-entry` | es | A | English changed: cause is unreadable entry, not a newer version. | Este servidor necesita una versión más reciente de la aplicación, así que no se puede cambiar aquí. -> Esta versión de la aplicación no puede leer este servidor, así que no se puede cambiar aquí. |
| `utility.servers.refusal.unreadable-entry` | vi | A | New English says the server can't be read by this version, not that a newer version is needed. | Máy chủ này cần phiên bản ứng dụng mới hơn nên không thể thay đổi tại đây. -> Phiên bản ứng dụng này không đọc được máy chủ này, nên không thể thay đổi tại đây. |
| `utility.servers.refusal.url` | ko | K | Matches English; length cause is known; register consistent. |  |
| `utility.servers.refusal.url` | ja | K | Matches English; cause (length) is known. |  |
| `utility.servers.refusal.url` | cn | K | Matches English; cause (length) is known. |  |
| `utility.servers.refusal.url` | zh-Hant | K | Matches English; no unguaranteed claim. |  |
| `utility.servers.refusal.url` | de | K | Matches English; cause (length) is known from the record validator. |  |
| `utility.servers.refusal.url` | es | K | Matches English; cause (length) is known. |  |
| `utility.servers.refusal.url` | vi | K | Matches English; the length cause is known to the validator. |  |
| `utility.servers.secretUnavailable` | ko | A | Match new English: drop 'in a moment' (transient cause unknown). | (server) => '${server}의 비밀 값을 지금은 읽을 수 없습니다. 잠시 후 다시 시도하세요.' -> (server: string) => '${server}의 비밀 값을 지금은 읽을 수 없습니다. 다시 시도하세요.' |
| `utility.servers.secretUnavailable` | ja | A | New English drops 'in a moment'; remove しばらくしてから to match. | (server) => '${server} のシークレット値を現在読み取れません。しばらくしてからもう一度お試しください。' -> (server: string) => '${server} のシークレット値を現在読み取れません。もう一度お試しください。' |
| `utility.servers.secretUnavailable` | cn | A | English changed: 'in a moment' dropped, so remove 请稍后再试 transient implication. | (server) => '目前无法读取 ${server} 的密钥值。请稍后再试。' -> (server: string) => '目前无法读取 ${server} 的密钥值。请重试。' |
| `utility.servers.secretUnavailable` | zh-Hant | A | New English drops 'in a moment'; locale still says 稍後. | (server) => '目前無法讀取 ${server} 的金鑰值。請稍後再試。' -> (server: string) => '目前無法讀取 ${server} 的金鑰值。請重試。' |
| `utility.servers.secretUnavailable` | de | A | English changed: 'in a moment' removed; remedy is plain retry, Sie kept. | (server) => 'Ein geheimer Wert für ${server} kann gerade nicht gelesen werden. Versuchen Sie es gleich noch e... -> (server: string) => 'Ein geheimer Wert für ${server} kann gerade nicht gelesen werden. Versuchen Sie es erneu... |
| `utility.servers.secretUnavailable` | es | A | English changed: 'in a moment' removed; same tú register, interpolation kept. | (server) => 'Ahora mismo no se puede leer un valor secreto de ${server}. Inténtalo de nuevo en un momento.' -> (server: string) => 'Ahora mismo no se puede leer un valor secreto de ${server}. Inténtalo de nuevo.' |
| `utility.servers.secretUnavailable` | vi | A | New English drops 'in a moment'; vi must drop the transient 'sau giây lát'. | (server) => 'Hiện không thể đọc giá trị bí mật của ${server}. Hãy thử lại sau giây lát.' -> (server: string) => 'Hiện không thể đọc giá trị bí mật của ${server}. Hãy thử lại.' |
| `utility.servers.sheet.listUnreadable` | ko | K | Faithful to English, no unguaranteed claim. |  |
| `utility.servers.sheet.listUnreadable` | ja | K | Faithful to English, no unguaranteed claim. |  |
| `utility.servers.sheet.listUnreadable` | cn | K | Matches English, no unguaranteed claim. |  |
| `utility.servers.sheet.listUnreadable` | zh-Hant | K | Matches English; effective. |  |
| `utility.servers.sheet.listUnreadable` | de | K | Faithful to English; no unguaranteed claim. |  |
| `utility.servers.sheet.listUnreadable` | es | K | Matches English; no unguaranteed cause claimed. |  |
| `utility.servers.sheet.listUnreadable` | vi | K | Faithful to English, no unguaranteed cause. |  |
| `utility.servers.signIn.denied` | ko | K | Matches English; 로그인 consistent with sibling sign-in keys. |  |
| `utility.servers.signIn.denied` | ja | K | Matches English; サインイン term consistent with ja sign-in strings. |  |
| `utility.servers.signIn.denied` | cn | K | Matches English; interpolation intact. |  |
| `utility.servers.signIn.denied` | zh-Hant | K | Matches English; terms consistent. |  |
| `utility.servers.signIn.denied` | de | K | Matches English; neutral passive, does not name the denying party. |  |
| `utility.servers.signIn.denied` | es | K | Matches English; sign-in terminology consistent. |  |
| `utility.servers.signIn.denied` | vi | K | Matches English; passive voice leaves the denying party open. |  |
| `utility.servers.signIn.endpointRefused` | ko | K | Matches English, interpolations intact, outcome (canceled) stated. |  |
| `utility.servers.signIn.endpointRefused` | ja | K | Matches English, interpolations intact, cancel outcome preserved. |  |
| `utility.servers.signIn.endpointRefused` | cn | K | Matches English, both interpolations kept, outcome stated. |  |
| `utility.servers.signIn.endpointRefused` | zh-Hant | K | Matches English, interpolations intact. |  |
| `utility.servers.signIn.endpointRefused` | de | K | Matches English, both interpolations kept, Sie-neutral. |  |
| `utility.servers.signIn.endpointRefused` | es | K | Matches English; host interpolation and cancel outcome preserved. |  |
| `utility.servers.signIn.endpointRefused` | vi | K | Matches English; both interpolations kept; outcome 'Đã hủy đăng nhập' is accurate. |  |
| `utility.servers.signIn.failed` | ko | K | Matches English; generic failure with remedy, no unknown cause claimed. |  |
| `utility.servers.signIn.failed` | ja | K | Matches English; generic outcome plus remedy. |  |
| `utility.servers.signIn.failed` | cn | K | Matches English; generic outcome plus remedy. |  |
| `utility.servers.signIn.failed` | zh-Hant | K | Matches English. |  |
| `utility.servers.signIn.failed` | de | K | Matches English; Sie register correct. |  |
| `utility.servers.signIn.failed` | es | K | Matches English; generic failure with remedy. |  |
| `utility.servers.signIn.failed` | vi | K | Matches English, cause not named, remedy kept. |  |
| `utility.servers.unavailableEntry` | ko | A | Match new English: missing or can't be read; newer-version cause removed. | 이 워크스페이스에서 켜 둔 서버 중 하나를 찾을 수 없거나, 그 서버를 쓰려면 더 새로운 버전의 앱이 필요합니다. -> 이 워크스페이스에서 켜 둔 서버 중 하나를 찾을 수 없거나 읽을 수 없습니다. |
| `utility.servers.unavailableEntry` | ja | A | New English says missing or can't be read, not newer version. | このワークスペースで有効にしたサーバーが見つからないか、新しいバージョンのアプリが必要です。 -> このワークスペースで有効にしたサーバーが見つからないか、読み取れません。 |
| `utility.servers.unavailableEntry` | cn | A | English changed: newer-version cause replaced by 'can't be read'. | 此工作区中启用的某个服务器缺失，或需要更新版本的应用。 -> 此工作区中启用的某个服务器缺失或无法读取。 |
| `utility.servers.unavailableEntry` | zh-Hant | A | New English replaces newer-version cause with can't be read. | 此工作區中啟用的某個伺服器不存在，或需要更新版本的應用程式。 -> 此工作區中啟用的某個伺服器不存在，或無法讀取。 |
| `utility.servers.unavailableEntry` | de | A | English changed: missing or can't be read, not newer version. | Ein in diesem Arbeitsbereich aktivierter Server fehlt oder benötigt eine neuere Version der App. -> Ein in diesem Arbeitsbereich aktivierter Server fehlt oder kann nicht gelesen werden. |
| `utility.servers.unavailableEntry` | es | A | English changed: 'newer version' replaced by 'can't be read'. | Un servidor activado en este espacio de trabajo no existe o necesita una versión más reciente de la aplicació... -> Un servidor activado en este espacio de trabajo no existe o no se puede leer. |
| `utility.servers.unavailableEntry` | vi | A | New English says missing or can't be read, not newer version. | Một máy chủ được bật trong không gian làm việc này bị thiếu hoặc cần phiên bản ứng dụng mới hơn. -> Một máy chủ được bật trong không gian làm việc này bị thiếu hoặc không đọc được. |
| `utility.servers.workspace.refusal.list-unreadable` | ko | K | Matches English, cause not claimed. |  |
| `utility.servers.workspace.refusal.list-unreadable` | ja | K | Matches English, no unguaranteed claim. |  |
| `utility.servers.workspace.refusal.list-unreadable` | cn | K | Matches English, no unguaranteed claim. |  |
| `utility.servers.workspace.refusal.list-unreadable` | zh-Hant | K | Matches English. |  |
| `utility.servers.workspace.refusal.list-unreadable` | de | K | Matches English; no cause claimed. |  |
| `utility.servers.workspace.refusal.list-unreadable` | es | K | Matches English; no unguaranteed cause. |  |
| `utility.servers.workspace.refusal.list-unreadable` | vi | K | Matches English, no unguaranteed cause. |  |
| `utility.servers.workspace.refusal.not-admitted` | ko | K | Matches English including the remedy; terms consistent. |  |
| `utility.servers.workspace.refusal.not-admitted` | ja | K | Matches English meaning and remedy; register consistent. |  |
| `utility.servers.workspace.refusal.not-admitted` | cn | K | Matches English including remedy. |  |
| `utility.servers.workspace.refusal.not-admitted` | zh-Hant | K | Matches English; remedy preserved. |  |
| `utility.servers.workspace.refusal.not-admitted` | de | K | Matches English; Sie imperative consistent. |  |
| `utility.servers.workspace.refusal.not-admitted` | es | K | Matches English; cause and remedy preserved; tú register consistent. |  |
| `utility.servers.workspace.refusal.not-admitted` | vi | K | Matches English including the remedy; register 'Hãy' consistent with neighbours. |  |
| `utility.servers.workspace.refusal.unreadable-entry` | ko | A | Match new English: 'That server can't be read.' | 이 서버는 더 새로운 버전의 앱이 필요합니다. -> 이 서버를 읽을 수 없습니다. |
| `utility.servers.workspace.refusal.unreadable-entry` | ja | A | New English says can't be read; drops the newer-version claim. | そのサーバーには新しいバージョンのアプリが必要です。 -> そのサーバーは読み取れません。 |
| `utility.servers.workspace.refusal.unreadable-entry` | cn | A | English changed to 'That server can't be read.' | 该服务器需要更新版本的应用。 -> 该服务器无法读取。 |
| `utility.servers.workspace.refusal.unreadable-entry` | zh-Hant | A | New English states only that the server can't be read. | 該伺服器需要更新版本的應用程式。 -> 無法讀取該伺服器。 |
| `utility.servers.workspace.refusal.unreadable-entry` | de | A | English changed: 'That server can't be read.' | Dieser Server benötigt eine neuere Version der App. -> Dieser Server kann nicht gelesen werden. |
| `utility.servers.workspace.refusal.unreadable-entry` | es | A | English changed: 'That server can't be read.' | Ese servidor necesita una versión más reciente de la aplicación. -> Ese servidor no se puede leer. |
| `utility.servers.workspace.refusal.unreadable-entry` | vi | A | New English says the server can't be read; newer-version claim removed. | Máy chủ đó cần phiên bản ứng dụng mới hơn. -> Không đọc được máy chủ đó. |
| `utility.servers.workspace.state.unreadable` | ko | K | Short state label, accurate and neutral on cause. |  |
| `utility.servers.workspace.state.unreadable` | ja | K | Short state label matching English and sibling states. |  |
| `utility.servers.workspace.state.unreadable` | cn | K | Short state label matching English; consistent with 无法读取 used elsewhere. |  |
| `utility.servers.workspace.state.unreadable` | zh-Hant | K | Short state label, matches English. |  |
| `utility.servers.workspace.state.unreadable` | de | K | Short state label, matches English; 'Nicht lesbar' is established. |  |
| `utility.servers.workspace.state.unreadable` | es | K | Short state label matches English. |  |
| `utility.servers.workspace.state.unreadable` | vi | K | Short state label, matches English and the 'Không đọc được' wording used elsewhere. |  |
| `utility.servers.workspace.unreadableNote` | ko | A | Match new English: can't be read by this version, not newer-version claim. | 이 서버를 읽으려면 더 새로운 버전의 앱이 필요합니다. -> 이 버전의 앱에서는 이 서버를 읽을 수 없습니다. |
| `utility.servers.workspace.unreadableNote` | ja | A | New English says unreadable by this version, not newer version needed. | このサーバーを読み取るには新しいバージョンのアプリが必要です。 -> このサーバーはこのバージョンのアプリでは読み取れません。 |
| `utility.servers.workspace.unreadableNote` | cn | A | English changed: unreadable by this version, not a newer version required. | 需要更新版本的应用才能读取此服务器。 -> 当前版本的应用无法读取此服务器。 |
| `utility.servers.workspace.unreadableNote` | zh-Hant | A | New English: can't be read by this version, no newer-version claim. | 需要更新版本的應用程式才能讀取此伺服器。 -> 此版本的應用程式無法讀取此伺服器。 |
| `utility.servers.workspace.unreadableNote` | de | A | English changed: unreadable by this version, not a newer-version requirement. | Zum Lesen dieses Servers wird eine neuere Version der App benötigt. -> Dieser Server kann von dieser Version der App nicht gelesen werden. |
| `utility.servers.workspace.unreadableNote` | es | A | English changed: states unreadable by this version, not a newer-version requirement. | Se necesita una versión más reciente de la aplicación para leer este servidor. -> Esta versión de la aplicación no puede leer este servidor. |
| `utility.servers.workspace.unreadableNote` | vi | A | New English says this version can't read the server, not that a newer version is needed. | Cần phiên bản ứng dụng mới hơn để đọc máy chủ này. -> Phiên bản ứng dụng này không đọc được máy chủ này. |
| `utility.slash.compactUnavailable` | ko | A | Match new English: remove wrong 'check task preset' remedy. | 지금은 이 대화를 압축할 수 없습니다. 작업 프리셋을 확인한 후 다시 시도하세요. -> 지금은 이 대화를 압축할 수 없습니다. |
| `utility.slash.compactUnavailable` | ja | A | New English drops the check-task-preset remedy. | この会話は現在圧縮できません。タスクプリセットを確認してから、もう一度お試しください。 -> この会話は現在圧縮できません。 |
| `utility.slash.compactUnavailable` | cn | A | English changed: the 'check the task preset' remedy was removed. | 目前无法压缩此对话。请检查任务预设，然后重试。 -> 目前无法压缩此对话。 |
| `utility.slash.compactUnavailable` | zh-Hant | A | New English drops the check-preset remedy. | 目前無法壓縮此對話。請檢查任務預設，然後重試。 -> 目前無法壓縮此對話。 |
| `utility.slash.compactUnavailable` | de | A | English changed: preset remedy removed; du remedy sentence dropped with it. | Diese Unterhaltung kann gerade nicht komprimiert werden. Prüfe das Aufgaben-Preset und versuche es dann erneu... -> Diese Unterhaltung kann gerade nicht komprimiert werden. |
| `utility.slash.compactUnavailable` | es | A | English changed: preset-check remedy removed. | Esta conversación no se puede compactar ahora. Revisa el preset de tarea e inténtalo de nuevo. -> Esta conversación no se puede compactar ahora. |
| `utility.slash.compactUnavailable` | vi | A | New English drops the check-the-preset remedy; vi must drop it too. | Hiện không thể nén cuộc trò chuyện này. Hãy kiểm tra preset tác vụ rồi thử lại. -> Hiện không thể nén cuộc trò chuyện này. |
| `utility.slash.skillReadFailed` | ko | K | Matches English incl. {name} twice, escaped quotes and remedy; 스킬 term consistent. |  |
| `utility.slash.skillReadFailed` | ja | K | Matches English, {name} placeholders intact, remedy and nothing-sent outcome preserved. |  |
| `utility.slash.skillReadFailed` | cn | A | ASCII comma after the quote is inconsistent with the fullwidth punctuation of the rest of the cn string; fix punctuation only. | 无法读取技能"{name}",因此未发送任何内容。请重新输入 /skill {name}，或确认它在此工作区中仍处于启用状态。 -> 无法读取技能"{name}"，因此未发送任何内容。请重新输入 /skill {name}，或确认它在此工作区中仍处于启用状态。 |
| `utility.slash.skillReadFailed` | zh-Hant | A | Mixed punctuation: ASCII comma after 」 while the rest uses full-width marks. | 無法讀取技能「{name}」,因此未傳送任何內容。請重新輸入 /skill {name}，或確認它在此工作區中仍處於啟用狀態。 -> 無法讀取技能「{name}」，因此未傳送任何內容。請重新輸入 /skill {name}，或確認它在此工作區中仍處於啟用狀態。 |
| `utility.slash.skillReadFailed` | es | K | Matches English; 'skill' and tú register consistent with sibling slash keys; {name} preserved. |  |
| `utility.slash.skillReadFailed` | vi | K | Matches English, {name} twice kept, 'kỹ năng' consistent with sibling slash keys. |  |
| `utility.sources.damagedHeading` | ko | A | Match new English: 'cannot be read', not permanent loss (유실). | 텍스트가 유실되어 건너뜀 -> 텍스트를 읽을 수 없어 건너뜀 |
| `utility.sources.damagedHeading` | ja | A | New English says text cannot be read, not lost. | テキストが失われているためスキップ -> テキストを読み取れないためスキップ |
| `utility.sources.damagedHeading` | cn | A | English changed: 'lost' replaced by 'cannot be read'; avoids implying permanent loss. | 因文本丢失而被跳过 -> 因文本无法读取而被跳过 |
| `utility.sources.damagedHeading` | zh-Hant | A | New English says cannot be read, not lost. | 因文字遺失而被略過 -> 因文字無法讀取而被略過 |
| `utility.sources.damagedHeading` | de | A | English changed: 'cannot be read' replaces 'is lost' (no permanent-loss claim). | Übersprungen, weil ihr Text verloren ist -> Übersprungen, weil ihr Text nicht gelesen werden kann |
| `utility.sources.damagedHeading` | es | A | English changed: 'cannot be read' replaces 'is lost'; no permanent-loss claim. | Omitidos porque su texto se perdió -> Omitidos porque no se puede leer su texto |
| `utility.sources.damagedHeading` | vi | A | New English says text cannot be read, not lost; removes the permanent-loss implication. | Bị bỏ qua vì mất văn bản -> Bị bỏ qua vì không đọc được văn bản |
| `utility.steps.blockedByHook` | ko | K | Short outcome word, accurate; 훅 is an established term. |  |
| `utility.steps.blockedByHook` | ja | K | Short outcome label matching English; フック is the standard term. |  |
| `utility.steps.blockedByHook` | cn | K | 钩子 matches the cn hooks heading term. |  |
| `utility.steps.blockedByHook` | zh-Hant | K | Matches English; consistent with sibling blocked words. |  |
| `utility.steps.blockedByHook` | de | K | Short outcome word, matches English; 'Hook' is the established term. |  |
| `utility.steps.blockedByHook` | es | K | 'gancho' matches es term 'Ganchos' used for the hooks screen. |  |
| `utility.steps.blockedByHook` | vi | K | Matches English; 'hook' is the term used elsewhere in vi. |  |
| `utility.steps.blockedByRule` | ko | K | Accurate short outcome word, matches English. |  |
| `utility.steps.blockedByRule` | ja | K | Matches English, consistent with sibling blocked labels. |  |
| `utility.steps.blockedByRule` | cn | K | Matches English and cn 工作区规则 term. |  |
| `utility.steps.blockedByRule` | zh-Hant | K | Matches English. |  |
| `utility.steps.blockedByRule` | de | K | Matches English; 'Arbeitsbereich' consistent with the locale. |  |
| `utility.steps.blockedByRule` | es | K | Matches English; 'espacio de trabajo' consistent. |  |
| `utility.steps.blockedByRule` | vi | K | Matches English; 'không gian làm việc' consistent. |  |
| `utility.steps.blockedBySafetyRule` | ko | K | Accurate short outcome word, matches English. |  |
| `utility.steps.blockedBySafetyRule` | ja | K | Matches English, consistent with sibling blocked labels. |  |
| `utility.steps.blockedBySafetyRule` | cn | K | Matches English; consistent with sibling blocked words. |  |
| `utility.steps.blockedBySafetyRule` | zh-Hant | K | Matches English. |  |
| `utility.steps.blockedBySafetyRule` | de | K | Matches English and sibling outcome words. |  |
| `utility.steps.blockedBySafetyRule` | es | K | Matches English. |  |
| `utility.steps.blockedBySafetyRule` | vi | K | Matches English, consistent with sibling blocked labels. |  |
| `utility.steps.outcome.denied` | ko | K | Matches English; 거부됨 distinct from 차단됨 for app refusals. |  |
| `utility.steps.outcome.denied` | ja | K | Short outcome word matching English; 拒否 matches toolApprovalDeny. |  |
| `utility.steps.outcome.denied` | cn | K | Short outcome word matching English. |  |
| `utility.steps.outcome.denied` | zh-Hant | K | Matches English; distinct from refused. |  |
| `utility.steps.outcome.denied` | de | K | 'verweigert' for the user's no is clear and distinct from refused 'abgelehnt'. |  |
| `utility.steps.outcome.denied` | es | K | 'denegado' matches decision.deny 'Denegada' term. |  |
| `utility.steps.outcome.denied` | vi | K | Matches English and sibling outcome words. |  |
| `utility.steps.outcome.error` | ko | K | Matches English 'failed'; no overclaim. |  |
| `utility.steps.outcome.error` | ja | K | Short outcome word matching English. |  |
| `utility.steps.outcome.error` | cn | K | Short outcome word matching English. |  |
| `utility.steps.outcome.error` | zh-Hant | K | Matches English. |  |
| `utility.steps.outcome.error` | de | K | 'fehlgeschlagen' matches English 'failed'. |  |
| `utility.steps.outcome.error` | es | K | Matches English 'failed'. |  |
| `utility.steps.outcome.error` | vi | K | Short outcome word matching English 'failed'. |  |
| `utility.steps.outcome.refused` | ko | K | 차단됨 conveys app refusal, distinct from user-denied 거부됨; effective. |  |
| `utility.steps.outcome.refused` | ja | K | ブロック keeps refused (app) distinct from denied (user) and aligns with blockedBy labels. |  |
| `utility.steps.outcome.refused` | cn | K | Matches English; distinct from denied, same family as blocked words. |  |
| `utility.steps.outcome.refused` | zh-Hant | K | Keeps refused distinct from denied and matches blockedBy words. |  |
| `utility.steps.outcome.refused` | de | K | 'abgelehnt' matches English and distinguishes app refusal from the user's denial. |  |
| `utility.steps.outcome.refused` | es | K | 'rechazado' matches decision.refused 'Rechazada'; distinct from denegado. |  |
| `utility.steps.outcome.refused` | vi | K | 'bị chặn' distinguishes app refusal from user 'bị từ chối' (denied); effective. |  |
| `utility.toolAudit.clearBlocked` | ko | K | Matches unchanged English. Unwritable mode is only set when the stored log is unreadable (toolAudit.ts markUnwritable callers), so 'cannot ... |  |
| `utility.toolAudit.clearBlocked` | ja | K | Matches English meaning and keeps the kept-as-is and cannot-clear distinction; register consistent. |  |
| `utility.toolAudit.clearBlocked` | cn | K | English unchanged; cn matches it. Version-cause presumption is an English-source matter (unwritable storage also reaches it), flagged for i... |  |
| `utility.toolAudit.clearBlocked` | zh-Hant | K | Matches English as it stands; no locale defect (English cause presumption is an en matter). |  |
| `utility.toolAudit.clearBlocked` | de | K | Matches English, Sie-neutral. English 'this version' may not fit the unwritable-storage case; flag to integrator, not a de defect. |  |
| `utility.toolAudit.clearBlocked` | es | R | English presumes version cause though unwritable storage also disables Clear; es mirrors English faithfully, so English decision needed fir... |  |
| `utility.toolAudit.clearBlocked` | vi | R | English presumes a version cause though unwritable storage also disables Clear; vi mirrors English, so wait for the English decision. |  |
| `utility.toolAudit.clearFailed` | ko | K | Matches English; states result only. |  |
| `utility.toolAudit.clearFailed` | ja | K | Matches English, no unguaranteed claim. |  |
| `utility.toolAudit.clearFailed` | cn | K | Matches English; states result without unguaranteed claims. |  |
| `utility.toolAudit.clearFailed` | zh-Hant | K | Matches English; no extra claim. |  |
| `utility.toolAudit.clearFailed` | de | K | Matches English; states only the failure, no unguaranteed claim. |  |
| `utility.toolAudit.clearFailed` | es | K | Matches English; 'borrar' consistent with the Clear log button. |  |
| `utility.toolAudit.clearFailed` | vi | K | Matches English; 'nhật ký' and 'xóa' consistent with the log section. |  |
| `utility.toolAudit.decision.refused` | ko | K | 차단됨 matches app-refused meaning and the steps wording consistently. |  |
| `utility.toolAudit.decision.refused` | ja | A | Wrong term: 拒否されました nearly collides with user deny 拒否 in the same log; steps.outcome.refused already uses ブロック for app refusal. | 拒否されました -> ブロックされました |
| `utility.toolAudit.decision.refused` | cn | A | Wrong term: 已被拒绝 nearly collides with user deny 已拒绝 in the same list; steps.outcome.refused uses 已被阻止. | 已被拒绝 -> 已被阻止 |
| `utility.toolAudit.decision.refused` | zh-Hant | A | 已被拒絕 collides with deny 已拒絕; refused (app) vs denied (user) distinction lost; steps.outcome.refused uses 已被阻擋. | 已被拒絕 -> 已被阻擋 |
| `utility.toolAudit.decision.refused` | de | K | 'Abgelehnt' matches English and the sibling decision words. |  |
| `utility.toolAudit.decision.refused` | es | K | Matches English; gender agrees with sibling decision words (Denegada, Detenida). |  |
| `utility.toolAudit.decision.refused` | vi | A | Term inconsistency: 'Bị từ chối' is indistinguishable from 'Đã từ chối' (deny) in the same list; steps.outcome.refused uses 'bị chặn'. | Bị từ chối -> Bị chặn |
| `utility.toolGrants.revokeFailed` | ko | K | Matches English; 승인을 해제 consistent with revoked key at ko.ts:6724. |  |
| `utility.toolGrants.revokeFailed` | ja | K | Matches English, no unguaranteed claim. |  |
| `utility.toolGrants.revokeFailed` | cn | K | Matches English; 批准 consistent with cn approval term. |  |
| `utility.toolGrants.revokeFailed` | zh-Hant | K | Matches English; term 核准 consistent. |  |
| `utility.toolGrants.revokeFailed` | de | K | Matches English; 'Freigabe' is the locale term for approval. |  |
| `utility.toolGrants.revokeFailed` | es | K | Matches English; 'aprobación' consistent with approvals terms. |  |
| `utility.toolGrants.revokeFailed` | vi | K | Matches English; 'phê duyệt' consistent with approval terms elsewhere. |  |
| `utility.turnUnreadable` | ko | K | Matches English, neutral on cause, placeholder text. |  |
| `utility.turnUnreadable` | ja | K | Matches English placeholder; ターン is the established term. |  |
| `utility.turnUnreadable` | cn | K | Matches English; fullwidth parentheses consistent with cn. |  |
| `utility.turnUnreadable` | zh-Hant | K | Matches English placeholder; full-width parentheses fit locale. |  |
| `utility.turnUnreadable` | de | K | Matches English; 'Beitrag' is used for messages elsewhere in the Utility block. |  |
| `utility.turnUnreadable` | es | K | Matches English; 'turno' consistent. |  |
| `utility.turnUnreadable` | vi | K | Matches English; 'lượt' fits a conversation turn. |  |
| `utility.workspaces.archive.damaged` | ko | K | Matches English; 압축 파일 is the right object for a zip. |  |
| `utility.workspaces.archive.damaged` | ja | K | Matches English, アーカイブ is established. |  |
| `utility.workspaces.archive.damaged` | cn | K | Matches English, no unguaranteed claim. |  |
| `utility.workspaces.archive.damaged` | zh-Hant | K | Matches English. |  |
| `utility.workspaces.archive.damaged` | de | K | Matches English; 'Archiv' consistent. |  |
| `utility.workspaces.archive.damaged` | es | K | Matches English; 'archivo' for archive consistent with sibling archive keys. |  |
| `utility.workspaces.archive.damaged` | vi | K | Consistent with sibling archive.* strings using 'Kho lưu trữ'. |  |
| `utility.workspaces.capsRefused` | ko | K | Matches English, ${cause} intact; 가져오기 widely used in ko for import. |  |
| `utility.workspaces.capsRefused` | ja | K | Matches English, ${cause} preserved, nothing-imported outcome kept. |  |
| `utility.workspaces.capsRefused` | cn | K | Matches English; interpolation intact and outcome stated. |  |
| `utility.workspaces.capsRefused` | zh-Hant | K | Matches English; cause interpolation intact. |  |
| `utility.workspaces.capsRefused` | de | K | Matches English; interpolation kept, outcome 'nothing imported' preserved. |  |
| `utility.workspaces.capsRefused` | es | K | Matches English; ${cause} preserved. |  |
| `utility.workspaces.capsRefused` | vi | K | Matches English; ${cause} kept; 'nhập' is the import term. |  |
| `utility.workspaces.damaged` | ko | K | Short state label matching English. |  |
| `utility.workspaces.damaged` | ja | K | Short state label matching English. |  |
| `utility.workspaces.damaged` | cn | K | Short label matching English. |  |
| `utility.workspaces.damaged` | zh-Hant | K | Short label, matches English. |  |
| `utility.workspaces.damaged` | de | K | Short state label matching English. |  |
| `utility.workspaces.damaged` | es | K | Short label matches English. |  |
| `utility.workspaces.damaged` | vi | K | Short state label matching English. |  |
| `utility.workspaces.damagedNote` | ko | K | Keeps both consequences (assistant cannot use, excluded from export) and the Delete remedy. |  |
| `utility.workspaces.damagedNote` | ja | K | Matches English; both consequences (unusable, left out of export) and the remedy are kept. |  |
| `utility.workspaces.damagedNote` | cn | K | Matches English, both consequences and remedy retained. |  |
| `utility.workspaces.damagedNote` | zh-Hant | K | Keeps both consequences and the Delete remedy. |  |
| `utility.workspaces.damagedNote` | de | K | Keeps both consequences (assistant can't use it, left out of export) and the Delete remedy; Sie correct. |  |
| `utility.workspaces.damagedNote` | es | K | Matches English; both enforced consequences and the remedy preserved. |  |
| `utility.workspaces.damagedNote` | vi | K | Keeps both consequences (assistant cannot use it, left out of export) and the Delete remedy. |  |
| `utility.workspaces.folderRefusedAppData` | ko | K | Matches English; cause known and stated. |  |
| `utility.workspaces.folderRefusedAppData` | ja | K | Matches English, cause known. |  |
| `utility.workspaces.folderRefusedAppData` | cn | K | Matches English; cause known. |  |
| `utility.workspaces.folderRefusedAppData` | zh-Hant | K | Matches English. |  |
| `utility.workspaces.folderRefusedAppData` | de | K | Matches English meaning. |  |
| `utility.workspaces.folderRefusedAppData` | es | K | Matches English meaning. |  |
| `utility.workspaces.folderRefusedAppData` | vi | K | Matches English, cause known. |  |
| `utility.workspaces.folderRefusedDriveRoot` | ko | K | Matches English with remedy. |  |
| `utility.workspaces.folderRefusedDriveRoot` | ja | K | Matches English including remedy. |  |
| `utility.workspaces.folderRefusedDriveRoot` | cn | K | Matches English with remedy. |  |
| `utility.workspaces.folderRefusedDriveRoot` | zh-Hant | K | Matches English with remedy. |  |
| `utility.workspaces.folderRefusedDriveRoot` | de | K | Matches English, keeps remedy; Sie imperative. |  |
| `utility.workspaces.folderRefusedDriveRoot` | es | K | Matches English; remedy preserved. |  |
| `utility.workspaces.folderRefusedDriveRoot` | vi | K | Matches English including remedy. |  |
| `utility.workspaces.folderRefusedFloorDir` | ko | K | Matches English; .ssh example preserved. |  |
| `utility.workspaces.folderRefusedFloorDir` | ja | K | Matches English, .ssh example preserved. |  |
| `utility.workspaces.folderRefusedFloorDir` | cn | K | Matches English; .ssh example preserved. |  |
| `utility.workspaces.folderRefusedFloorDir` | zh-Hant | K | Matches English. |  |
| `utility.workspaces.folderRefusedFloorDir` | de | K | Matches English; .ssh example preserved. |  |
| `utility.workspaces.folderRefusedFloorDir` | es | K | Matches English; .ssh example preserved. |  |
| `utility.workspaces.folderRefusedFloorDir` | vi | K | Matches English; .ssh kept. |  |
| `utility.workspaces.folderRefusedProfileRoot` | ko | K | Matches English with remedy. |  |
| `utility.workspaces.folderRefusedProfileRoot` | ja | K | Matches English including remedy. |  |
| `utility.workspaces.folderRefusedProfileRoot` | cn | K | Matches English with remedy. |  |
| `utility.workspaces.folderRefusedProfileRoot` | zh-Hant | K | Matches English with remedy. |  |
| `utility.workspaces.folderRefusedProfileRoot` | de | K | Matches English; Sie ('Ihr') consistent. |  |
| `utility.workspaces.folderRefusedProfileRoot` | es | K | Matches English; tú register consistent. |  |
| `utility.workspaces.folderRefusedProfileRoot` | vi | K | Matches English including remedy. |  |
| `utility.workspaces.folderRefusedUnusable` | ko | K | Generic fallback names no cause, as required. |  |
| `utility.workspaces.folderRefusedUnusable` | ja | K | Generic fallback names no cause, as required. |  |
| `utility.workspaces.folderRefusedUnusable` | cn | K | Generic fallback, names no cause, matches English. |  |
| `utility.workspaces.folderRefusedUnusable` | zh-Hant | K | Generic, names no cause. |  |
| `utility.workspaces.folderRefusedUnusable` | de | K | Generic fallback names no cause, as required. |  |
| `utility.workspaces.folderRefusedUnusable` | es | K | Generic fallback names no cause, as required. |  |
| `utility.workspaces.folderRefusedUnusable` | vi | K | Generic fallback, names no cause, matches English. |  |
| `utility.workspaces.folderUndoCannotBeUndone` | ko | K | Matches English and introduces the file list; 실행 취소 term consistent. |  |
| `utility.workspaces.folderUndoCannotBeUndone` | ja | K | Matches English, colon introduces the file list. |  |
| `utility.workspaces.folderUndoCannotBeUndone` | cn | K | Matches English; 撤销 term consistent with the rest of the file. |  |
| `utility.workspaces.folderUndoCannotBeUndone` | zh-Hant | K | Matches English; 復原 consistent. |  |
| `utility.workspaces.folderUndoCannotBeUndone` | de | K | Matches English; 'Rückgängig' term consistent with the file. |  |
| `utility.workspaces.folderUndoCannotBeUndone` | es | K | Matches English; 'deshacer' consistent with undo terminology. |  |
| `utility.workspaces.folderUndoCannotBeUndone` | vi | K | Matches English; colon introducing list kept. |  |
| `utility.workspaces.folderUndoCopyFailed` | ko | K | States the change was not made and the cause, matching English. |  |
| `utility.workspaces.folderUndoCopyFailed` | ja | K | Matches English; states the change was not made and the cause. |  |
| `utility.workspaces.folderUndoCopyFailed` | cn | K | Matches English, keeps unchanged-file outcome and cause. |  |
| `utility.workspaces.folderUndoCopyFailed` | zh-Hant | K | Matches English; states change not made. |  |
| `utility.workspaces.folderUndoCopyFailed` | de | K | Matches English; states change not made and the cause, as the code guarantees. |  |
| `utility.workspaces.folderUndoCopyFailed` | es | K | Matches English; states change was not made. |  |
| `utility.workspaces.folderUndoCopyFailed` | vi | K | Keeps the outcome (change not made) and cause as in English. |  |
| `utility.workspaces.folderUndoCopyUnreadable` | ko | K | Short row note matching English, cause not claimed. |  |
| `utility.workspaces.folderUndoCopyUnreadable` | ja | K | Matches English fragment; reads correctly after 'path:' in skip rows and as a row note. |  |
| `utility.workspaces.folderUndoCopyUnreadable` | cn | K | Matches English; short row text. |  |
| `utility.workspaces.folderUndoCopyUnreadable` | zh-Hant | K | Matches English. |  |
| `utility.workspaces.folderUndoCopyUnreadable` | de | K | Short skip/row phrase matching English; no cause claimed. |  |
| `utility.workspaces.folderUndoCopyUnreadable` | es | K | Matches English; lowercase fragment suits skip-row use. |  |
| `utility.workspaces.folderUndoCopyUnreadable` | vi | K | Short lowercase fragment matching English, fits row and skip-row use. |  |
| `utility.workspaces.folderUndoReason.blocked` | ko | K | Matches English; fits inside the parenthesized reason slot. |  |
| `utility.workspaces.folderUndoReason.blocked` | ja | K | Matches English parenthetical reason, no unguaranteed claim. |  |
| `utility.workspaces.folderUndoReason.blocked` | cn | K | Matches English as a reason inside the stopped-undo sentence. |  |
| `utility.workspaces.folderUndoReason.blocked` | zh-Hant | K | Matches English. |  |
| `utility.workspaces.folderUndoReason.blocked` | de | K | Matches English catch-all reason inside the stopped-undo sentence. |  |
| `utility.workspaces.folderUndoReason.blocked` | es | K | Matches English; fits the parenthesized reason slot. |  |
| `utility.workspaces.folderUndoReason.blocked` | vi | K | Fragment fits the parenthesized slot and matches English. |  |
| `utility.workspaces.folderUndoReason.copyFailed` | ko | K | Matches English; fits reason slot. |  |
| `utility.workspaces.folderUndoReason.copyFailed` | ja | K | Matches English reason, embedded in the stopped-undo sentence. |  |
| `utility.workspaces.folderUndoReason.copyFailed` | cn | K | Matches English; consistent with folderUndoCopyFailed wording. |  |
| `utility.workspaces.folderUndoReason.copyFailed` | zh-Hant | K | Matches English. |  |
| `utility.workspaces.folderUndoReason.copyFailed` | de | K | Matches English; fits the parenthesized reason slot. |  |
| `utility.workspaces.folderUndoReason.copyFailed` | es | K | Matches English; fits the parenthesized reason slot. |  |
| `utility.workspaces.folderUndoReason.copyFailed` | vi | K | Matches English and fits the parenthesized slot. |  |
| `utility.workspaces.reason.damaged` | ko | K | Matches English; reads correctly after 'name: ' in the refused line. |  |
| `utility.workspaces.reason.damaged` | ja | K | Matches English reason after 'name：'; 破損しています reads correctly. |  |
| `utility.workspaces.reason.damaged` | cn | K | Matches English; fits 'name：reason' line for one entry. |  |
| `utility.workspaces.reason.damaged` | zh-Hant | K | Reads correctly after 'name：'. |  |
| `utility.workspaces.reason.damaged` | de | K | Reads correctly after 'name:' for a file entry; matches English. |  |
| `utility.workspaces.reason.damaged` | es | K | Matches English; masculine 'dañado' fits 'archivo' in the name: reason line. |  |
| `utility.workspaces.reason.damaged` | vi | K | Reason fragment after 'name:' reads correctly and matches English. |  |
| `utility.workspaces.refusedHeading` | ko | K | Korean count form 개 has no plural problem for 0, 1, 2, 12345; matches English. |  |
| `utility.workspaces.refusedHeading` | ja | K | Japanese 個 counter has no plural problem; count interpolation intact. |  |
| `utility.workspaces.refusedHeading` | cn | K | cn uses classifier without plural issue; interpolation intact. English singular defect does not affect cn. |  |
| `utility.workspaces.refusedHeading` | zh-Hant | K | Chinese has no plural; count interpolation intact. |  |
| `utility.workspaces.refusedHeading` | de | A | Plural form broken: count 1 reads '1 Dateien'; add singular branch, as studioImportRefused does (MC-5631), expression ${count} kept. | (count) => '${count} Dateien wurden nicht importiert:' -> (count: number) => count === 1 ? '${count} Datei wurde nicht importiert:' : '${count} Dateien wurden nicht im... |
| `utility.workspaces.refusedHeading` | es | A | Plural form: count 1 reads 'No se importaron 1 archivos' (MC-5631, call site has count). English has the same defect. | (count) => 'No se importaron ${count} archivos:' -> (count: number) => count === 1 ? 'No se importó 1 archivo:' : 'No se importaron ${count} archivos:' |
| `utility.workspaces.refusedHeading` | vi | K | Vietnamese has no plural marking, so the count-of-1 English defect does not affect vi. |  |
| `utility.workspaces.refusedLine` | ko | K | Interpolations and separator match English. |  |
| `utility.workspaces.refusedLine` | ja | K | Interpolations intact; fullwidth colon matches ja refusedHeading style. |  |
| `utility.workspaces.refusedLine` | cn | K | Fullwidth colon is correct cn punctuation; interpolations intact. |  |
| `utility.workspaces.refusedLine` | zh-Hant | K | Full-width colon matches locale; expressions intact. |  |
| `utility.workspaces.refusedLine` | de | K | Same structure as English; interpolations exact. |  |
| `utility.workspaces.refusedLine` | es | K | Interpolation-only line with ASCII colon, matching other Latin-script locales. |  |
| `utility.workspaces.refusedLine` | vi | K | Format identical to English, interpolations exact. |  |
| `vaultExportKeysUnavailableNow` | ko | K | Keeps every consequence: empty keys in backup, confirm question; ${names} intact. |  |
| `vaultExportKeysUnavailableNow` | ja | K | Matches English: keys carried empty, confirm question preserved, names interpolation intact. |  |
| `vaultExportKeysUnavailableNow` | cn | K | Punctuation-only taste edit; sibling vaultExportKeysLeftOutLate and slashNoticeAutoDenied use the same ASCII colon/comma, so changing one s... |  |
| `vaultExportKeysUnavailableNow` | zh-Hant | K | Punctuation-only taste edit; neighbouring zh-Hant vault strings use ASCII colon/comma. Meaning and consequences intact. |  |
| `vaultExportKeysUnavailableNow` | de | K | Keeps empty-keys consequence, temporary cause and the decline-safe question; Sie-neutral. |  |
| `vaultExportKeysUnavailableNow` | es | K | Matches English; keys-empty consequence and cancel-path question preserved. |  |
| `vaultExportKeysUnavailableNow` | vi | K | Keeps empty-key consequence and decline question; both interpolations kept. |  |
| `vaultExportUnreadableKeys` | ko | K | Keeps empty-key consequence, untouched device keys and confirm question. |  |
| `vaultExportUnreadableKeys` | ja | K | Matches English: keys written empty, on-device keys unchanged, confirm question kept. |  |
| `vaultExportUnreadableKeys` | cn | K | Punctuation-only taste edit; same-dialog sibling strings keep ASCII colon/comma. Text matches English consequences (empty keys, device keys... |  |
| `vaultExportUnreadableKeys` | zh-Hant | K | Punctuation-only taste edit; same-dialog siblings keep ASCII punctuation, so editing one diverges. Consequences preserved. |  |
| `vaultExportUnreadableKeys` | de | K | Keeps empty-key consequence and 'untouched on this device' distinction, matching English. |  |
| `vaultExportUnreadableKeys` | es | K | Matches English; empty-key and untouched-keys distinctions preserved. |  |
| `vaultExportUnreadableKeys` | vi | K | Keeps empty keys in backup and device keys untouched; matches English. |  |
| `vaultKeyTemporarilyUnavailable` | ko | K | Matches English; 'temporarily' framing intrinsic to the key's name and flow. |  |
| `vaultKeyTemporarilyUnavailable` | ja | K | Matches English, temporary-unavailability distinction kept. |  |
| `vaultKeyTemporarilyUnavailable` | cn | K | Matches English; fullwidth punctuation; request was not sent. |  |
| `vaultKeyTemporarilyUnavailable` | zh-Hant | K | Matches English; term 金鑰 consistent. |  |
| `vaultKeyTemporarilyUnavailable` | de | K | Matches English; retry hint is an English-source matter and likely transient. |  |
| `vaultKeyTemporarilyUnavailable` | es | K | Matches English; key name itself states temporary unavailability by design. |  |
| `vaultKeyTemporarilyUnavailable` | vi | K | Matches English; 'temporary' claim comes from the English source. |  |
| `vaultKeyTemporarilyUnavailableHint` | ko | K | Faithful to unchanged English; conditional 'once decrypted' wording is the English source's, flagged for integrator. |  |
| `vaultKeyTemporarilyUnavailableHint` | ja | R | English promises the key appears once decrypted, which the app does not guarantee; ja mirrors it. Needs English fix first. |  |
| `vaultKeyTemporarilyUnavailableHint` | cn | K | English unchanged; cn faithfully matches. The 'will appear once decrypted' promise is an English-source matter, flagged for integrator. |  |
| `vaultKeyTemporarilyUnavailableHint` | zh-Hant | K | Faithful to English; terminology matches other vault key strings. |  |
| `vaultKeyTemporarilyUnavailableHint` | de | K | Matches English. English promise 'will appear once decrypted' is unguaranteed; flag to integrator, English unchanged. |  |
| `vaultKeyTemporarilyUnavailableHint` | es | R | English promises the key appears once decrypted, which the app does not guarantee; es mirrors it, so English decision needed first. |  |
| `vaultKeyTemporarilyUnavailableHint` | vi | R | English promises the key appears once decrypted, which the app does not guarantee; vi mirrors it, so wait for the English decision. |  |

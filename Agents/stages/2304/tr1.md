STATUS: DRAFTS READY (read-only; nothing written in repo)

## Summary
Apply verbatim. No apostrophes occur in any string, so no \' escapes needed. Line ending of values/strings.xml and values-ko/strings.xml: CRLF (15 CRLF / 15 LF, 11/11), UTF-8 no BOM. Neither existing file has an XML declaration (starts with `<resources>`); the brief asks for `<?xml version="1.0" encoding="utf-8"?>` in the new files, so keep that, CRLF, 4-space indent.

Ko insertion: values-ko/strings.xml, after line 4 (`reply_channel_description`) and before `shortcut_no_pack_short` (line 5), mirroring values/strings.xml order.

## Strings (name / description)
- ko: `예약 답변 알림` / `앱이 백그라운드에 있는 동안 예약된 답변이 끝났습니다.`
- de: `Geplante Antworten` / `Eine geplante Antwort wurde beendet, während die App im Hintergrund war.`
- es: `Respuestas programadas` / `Una respuesta programada terminó mientras la app estaba en segundo plano.`
- ja: `予約された返信` / `アプリがバックグラウンドにある間に、予約された返信が完了しました。`
- vi: `Phản hồi theo lịch` / `Một phản hồi theo lịch đã hoàn tất khi ứng dụng đang chạy nền.`
- zh-rCN: `计划回复` / `应用在后台时，一条计划回复已完成。`
- zh-rTW: `排程回覆` / `應用程式在背景執行時，一則排程回覆已完成。`

Element form: `<string name="sched_channel_name">…</string>` and `<string name="sched_channel_description">…</string>`.

## Terminology sources
- ko: src/lang/ko.ts settingsShellDataKindSchedules ("알림 및 예약 실행"), restoreSchedulesClearFailed ("예약 실행"); 답변 and "~이 끝났습니다" from values-ko reply_channel_name/description (precedent). ko.ts uses 합니다체 in error/notice text, so used it.
- de: de.ts settingsShellDataKindSchedules ("geplante Läufe"); form "geplant".
- es: es.ts settingsShellDataKindSchedules ("ejecuciones programadas"); "programada".
- ja: ja.ts settingsShellDataKindSchedules ("予約実行"); "予約" root.
- vi: vi.ts settingsShellDataKindSchedules ("lượt chạy theo lịch"); "theo lịch".
- zh-rCN: cn.ts settingsShellDataKindSchedules ("提醒和计划运行"); "计划".
- zh-rTW: zh-Hant.ts settingsShellDataKindSchedules ("提醒和排程執行"); "排程"; 應用程式 as used in zh-Hant.ts restore strings.

## Low confidence
- "Reply" word per locale (de Antwort, es respuesta, ja 返信, vi phản hồi, zh 回复/回覆) was chosen from general usage, not from a channel precedent (no other locale's reply_channel strings exist). Check against each locale's chat-reply wording in src/lang if the integrator wants strict consistency.
- ko name "예약 답변 알림" adds 알림 to mirror "답변 알림" (en omits "notifications" in both).
- Caller context not inspected (brief scoped to strings only).

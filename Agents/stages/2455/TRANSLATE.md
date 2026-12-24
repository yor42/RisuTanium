STATUS: DONE
All 12 keys added to cn, de, es, ja, ko, vi, zh-Hant after offAppNote (en order). Files are LF on disk; unchanged. Signatures/interpolations exact; nodeKeyRefNote is a double-quoted string with literal ${NAME}.
Tests: node node_modules/vitest/vitest.mjs run src/lang -> 16 files, 365 tests passed.
Terms: runner = cn 运行器 / zh-Hant 執行器 / de Runner / es ejecutor / ja ランナー / ko 러너 / vi trình chạy; unpair = 取消配对 / 取消配對 / entkoppeln / desvincular / ペアリングを解除 / 페어링 해제 / hủy ghép nối. Utility/Hybrid use each locale's existing labels. No locale had an existing time zone term; used 时区/時區/Zeitzone/zona horaria/タイムゾーン/시간대/múi giờ.
Low confidence: ja nodeRunnerOffline "missed" -> 実行されずに終わります; de/es spell out "Runner für geplante Ausführungen"/"ejecutor de ejecuciones programadas" (wordy); ko 새로고침 for reload (no existing term found); cn/zh-Hant "schedules" -> 计划/排程 in unpair confirm; ko/ja "schedules" -> 일정/スケジュール.
Ambiguity (en): nodeNoRunner "Set one up" has no named control; "Schedules" in nodeUnpairConfirm could mean schedule definitions.

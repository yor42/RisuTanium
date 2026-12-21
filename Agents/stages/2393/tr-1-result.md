DONE. All 7 locales: switchLockedNote removed; 16 keys inserted in en order (switchConfirmAndroid..clockChangedSummary) plus failNativeRefused after failStoreRefused (17 total). CRLF preserved (CR count == line count).
Terms kept per locale: ko 예약 실행 / API 키; cn 定时运行 / API 密钥; zh-Hant 排程執行 / API 金鑰; ja スケジュール実行 / APIキー; vi lượt chạy theo lịch / khóa API; de geplante Ausführung / API-Schlüssel; es ejecución programada / clave de API.
Count keys: same (count: number) signature, no plural branch (en has none); de/es/vi/ko use plural nouns or classifiers.
Test: node node_modules/vitest/vitest.mjs run src/lang -> 17 files, 356 tests passed.
Low confidence: clockChanged wording ("catches up") rendered literally; de formal Sie, es informal tu per existing locale register.

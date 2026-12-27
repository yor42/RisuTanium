DONE (parity test passes; full pnpm check did not complete: out of memory)

## Summary
7 locales x 7 keys = 49 of 49 added (COMPLETE), 49 insertions, no existing line changed, CRLF kept.
Caveats: `pnpm check` not verified. cn and de "quoted button" strings use straight quotes (MC-5630) while adjacent older strings use curly ones.

## LOCALES x KEYS
Keys: S1 savedHeading, S2 savedOtherHeading, S3 savedOmitted (all `(count: number)`, `${count}` kept), C outcomeSkippedCap, L outcomeSkippedTooLong, RC lastReasonCap, RL lastReasonTooLong.

| Locale | Key | Text | Back-translation |
|---|---|---|---|
| ko | S1 | 도구 단계 (${count}) | Tool steps |
| ko | S2 | 그 밖의 도구 단계 (${count}) | Other tool steps |
| ko | S3 | 보관하지 않은 단계: ${count} | Steps not kept |
| ko | C | 예약 실행 건너뜀: 대화가 토큰 한도에 도달했습니다 | Scheduled run skipped: the conversation reached the token limit |
| ko | L | 예약 실행 건너뜀: 대화가 너무 깁니다 | Scheduled run skipped: the conversation is too long |
| ko | RC | 대화가 토큰 한도에 도달했습니다. 계속하려면 한도를 높이세요. | The conversation reached the token limit. To continue, raise the limit. |
| ko | RL | 대화가 예약 실행을 하기에는 너무 깁니다. 대화를 열고 "지금 압축"을 선택하세요. | Too long for a scheduled run. Open the conversation and choose "Compact now". |
| cn | S1 | 工具步骤（${count}） | Tool steps |
| cn | S2 | 其他工具步骤（${count}） | Other tool steps |
| cn | S3 | 未保留的步骤：${count} | Steps not kept |
| cn | C | 定时运行已跳过：对话已达到 Token 上限 | Scheduled run skipped: the conversation reached the token cap |
| cn | L | 定时运行已跳过：对话过长 | Scheduled run skipped: conversation too long |
| cn | RC | 对话已达到 Token 上限。请调高上限以继续。 | The conversation reached the token cap. Raise the cap to continue. |
| cn | RL | 对话过长，无法进行定时运行。请打开该对话并选择"立即压缩"。 | Too long for a scheduled run. Open it and choose "Compact now". |
| zh-Hant | S1 | 工具步驟（${count}） | Tool steps |
| zh-Hant | S2 | 其他工具步驟（${count}） | Other tool steps |
| zh-Hant | S3 | 未保留的步驟：${count} | Steps not kept |
| zh-Hant | C | 排程執行已略過：對話已達到 Token 上限 | Scheduled run skipped: the conversation reached the token cap |
| zh-Hant | L | 排程執行已略過：對話過長 | Scheduled run skipped: conversation too long |
| zh-Hant | RC | 對話已達到 Token 上限。請調高上限以繼續。 | The conversation reached the token cap. Raise the cap to continue. |
| zh-Hant | RL | 對話過長，無法進行排程執行。請開啟該對話並選擇「立即壓縮」。 | Too long for a scheduled run. Open it and choose "Compact now". |
| ja | S1 | ツールステップ (${count}) | Tool steps |
| ja | S2 | その他のツールステップ (${count}) | Other tool steps |
| ja | S3 | 保持されなかったステップ: ${count} | Steps that were not kept |
| ja | C | スケジュール実行をスキップしました: 会話がトークン上限に達しました | Skipped the scheduled run: the conversation reached the token cap |
| ja | L | スケジュール実行をスキップしました: 会話が長すぎます | Skipped the scheduled run: the conversation is too long |
| ja | RC | 会話がトークン上限に達しました。続行するには上限を引き上げてください。 | The conversation reached the token cap. Raise the cap to continue. |
| ja | RL | 会話が長すぎるため、スケジュール実行できません。会話を開いて「今すぐ圧縮」を選んでください。 | Too long, so it cannot run on schedule. Open the conversation and choose "Compact now". |
| vi | S1 | Các bước công cụ (${count}) | Tool steps |
| vi | S2 | Các bước công cụ khác (${count}) | Other tool steps |
| vi | S3 | Số bước không được giữ lại: ${count} | Number of steps not kept |
| vi | C | Đã bỏ qua lượt chạy theo lịch: cuộc trò chuyện đã đạt giới hạn token | Skipped the scheduled run: the conversation reached the token limit |
| vi | L | Đã bỏ qua lượt chạy theo lịch: cuộc trò chuyện quá dài | Skipped the scheduled run: conversation too long |
| vi | RC | Cuộc trò chuyện đã đạt giới hạn token. Hãy tăng giới hạn để tiếp tục. | The conversation reached the token limit. Raise the limit to continue. |
| vi | RL | Cuộc trò chuyện quá dài đối với lượt chạy theo lịch. Hãy mở cuộc trò chuyện và chọn "Nén ngay". | Too long for a scheduled run. Open the conversation and choose "Compact now". |
| de | S1 | Werkzeugschritte (${count}) | Tool steps |
| de | S2 | Weitere Werkzeugschritte (${count}) | Further tool steps |
| de | S3 | Nicht behaltene Schritte: ${count} | Steps not kept |
| de | C | Geplante Ausführung übersprungen: Die Unterhaltung hat ihr Token-Limit erreicht | Scheduled run skipped: the conversation reached its token limit |
| de | L | Geplante Ausführung übersprungen: Die Unterhaltung ist zu lang | Scheduled run skipped: the conversation is too long |
| de | RC | Die Unterhaltung hat ihr Token-Limit erreicht. Erhöhen Sie das Limit, um fortzufahren. | The conversation reached its token limit. Raise the limit to continue. |
| de | RL | Die Unterhaltung ist für eine geplante Ausführung zu lang. Öffnen Sie sie und wählen Sie "Jetzt komprimieren". | Too long for a scheduled run. Open it and choose "Compact now". |
| es | S1 | Pasos de herramientas (${count}) | Tool steps |
| es | S2 | Otros pasos de herramientas (${count}) | Other tool steps |
| es | S3 | Pasos no conservados: ${count} | Steps not kept |
| es | C | Ejecución programada omitida: la conversación alcanzó su límite de tokens | Scheduled run skipped: the conversation reached its token limit |
| es | L | Ejecución programada omitida: la conversación es demasiado larga | Scheduled run skipped: the conversation is too long |
| es | RC | La conversación alcanzó su límite de tokens. Sube el límite para continuar. | The conversation reached its token limit. Raise the limit to continue. |
| es | RL | La conversación es demasiado larga para una ejecución programada. Ábrela y elige "Compactar ahora". | Too long for a scheduled run. Open it and choose "Compact now". |

Quoted labels (existing `utility.compactNow`, letter for letter): ko 지금 압축, cn 立即压缩, zh-Hant 立即壓縮, ja 今すぐ圧縮, vi Nén ngay, de Jetzt komprimieren, es Compactar ahora.
Cap term follows `utility.capLabel`: 토큰 한도, Token 上限, Token 上限, トークン上限, Giới hạn token, Token-Limit, Límite de tokens.

## PRE-EXISTING DIFFS
None in src/lang at start (git status clean).

## CONFLICTS
None with maintainer edits. Quote style: MC-5630 (straight) vs curly quotes in neighbouring cn/de `outcomeSkippedTools`; the ruling was followed.

## EN SOURCE ISSUES
None. Callers checked: SavedToolSteps.svelte (S1-S3), runCopy.ts (C, L, RC, RL).

## LOW-CONFIDENCE STRINGS
None.

## VERIFICATION
- `lightrun.mjs node node_modules/vitest/vitest.mjs run src/lang/localeParity.test.ts --maxWorkers=2`: 1 file, 7/7 tests passed, exit 0.
- `svelte-check --tsconfig ./tsconfig.json`: exit 134 (JavaScript heap out of memory), twice, the second with an 8192 MB heap. NOT VERIFIED; no baseline was stated.
- Narrow `tsc --noEmit` on the 7 locale files (without the project config): exit 2 from missing ambient types and path aliases; the errors shown for the six non-ja locale files are `Cannot find name 'DeepPartial'` at the end of the file. This is not a substitute for pnpm check.

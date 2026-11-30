# MC entries: ticket #1043 B12 ko follow-up, block 5840..5849

- MC-5840 (2026-11-30): The maintainer reviewed the ko proposals of MC-5796 ("reviewed; looks fine to me") and they are applied to src/lang/ko.ts, nothing else: `playground.inlayDeleteConfirm` drops "정말" ("\"{name}\"을(를) 삭제하시겠습니까?"), `playground.inlayDeleteMultipleConfirm` drops "정말" ("선택한 {count}개의 에셋을 삭제하시겠습니까?"), `pluginUpdateFoundInstallIt` becomes "플러그인 업데이트가 발견되었습니다. 설치하시겠습니까?". No key added, renamed or removed; interpolations and CRLF line endings unchanged; localeParity and src/lang tests pass.

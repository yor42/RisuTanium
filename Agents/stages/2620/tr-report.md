STATUS: DONE

Inserted needsServerLan and signInAppOnly directly after appOnly (before serverChanged) in ko, ja, cn, zh-Hant, de, es, vi. All files stay CRLF (git ls-files --eol: w/crlf). Diff is +2 lines per file.

Terms follow each locale's neighbours: app = 앱/アプリ/应用/應用程式/App/aplicación/ứng dụng; server = 서버/サーバー/服务器/伺服器/Server/servidor/máy chủ; "this reply" = 이 답변/この返信/本次回复/本次回覆/dieser Antwort/esta respuesta/câu trả lời này.

Strings (needsServerLan / signInAppOnly):
- ko: `${server}은(는) 로컬 네트워크에 있습니다. 서버는 운영자가 RISU_PROXY_ALLOW_PRIVATE=1을 설정한 경우에만 이 서버에 접근할 수 있습니다.` / `${server}은(는) 로그인이 필요하며, 로그인은 앱에서만 가능합니다. 이 답변에서는 해당 도구를 사용할 수 없습니다.`
- ja: `${server} はローカルネットワーク上にあります。サーバーから接続できるのは、運営者が RISU_PROXY_ALLOW_PRIVATE=1 を設定した場合のみです。` / `${server} にはサインインが必要ですが、サインインはアプリでのみ使用できます。この返信ではそのツールを使用できません。`
- cn: `${server} 位于本地网络。仅当服务器运营者设置 RISU_PROXY_ALLOW_PRIVATE=1 时，服务器才能访问它。` / `${server} 需要登录，而登录仅在应用中可用。其工具在本次回复中不可用。`
- zh-Hant: `${server} 位於區域網路。僅當伺服器營運者設定 RISU_PROXY_ALLOW_PRIVATE=1 時，伺服器才能存取它。` / `${server} 需要登入，而登入僅能在應用程式中使用。其工具在本次回覆中無法使用。`
- de: `${server} befindet sich in einem lokalen Netzwerk. Der Server erreicht es nur, wenn sein Betreiber RISU_PROXY_ALLOW_PRIVATE=1 setzt.` / `${server} erfordert eine Anmeldung, die nur in der App funktioniert. Die Tools dieses Servers sind in dieser Antwort nicht verfügbar.`
- es: `${server} está en una red local. El servidor solo puede acceder a él si su operador establece RISU_PROXY_ALLOW_PRIVATE=1.` / `${server} requiere iniciar sesión, algo que solo funciona en la aplicación. Sus herramientas no están disponibles en esta respuesta.`
- vi: `${server} nằm trong mạng cục bộ. Máy chủ chỉ truy cập được khi người vận hành đặt RISU_PROXY_ALLOW_PRIVATE=1.` / `${server} cần đăng nhập, và đăng nhập chỉ hoạt động trong ứng dụng. Các công cụ của máy chủ này không khả dụng trong câu trả lời này.`

Low confidence: ko needsServerLan uses "이 서버" for the MCP server and "서버" for the person's Node server; this is a little ambiguous in Korean. Neighbouring keys call the signed-in-from-app flow "로그인/Anmeldung/サインイン" per locale.

Test: node node_modules/vitest/vitest.mjs run src/lang/localeParity.test.ts, 1 file passed, 7 tests passed.

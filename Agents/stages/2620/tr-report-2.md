STATUS: DONE

Added utility.servers.keyRejected (before signInAppOnly), library kind-badge needsServerLan (before signedIn) and workspace.run.needsServerLan (before needsSecret) in all 7 locales. CRLF kept. localeParity: 7/7 passed.

"key" term: ko 키, ja キー, cn 密钥, zh-Hant 金鑰, de Schlüssel, es clave, vi khóa. Neighbouring needsSecret keys use the "secret value" term (ko 비밀 값, ja シークレット, de geheimer Wert, es secreto, vi bí mật), but keyRejected means the access key, so I used the plain key term. cn/zh-Hant needsSecret already say 密钥/金鑰, so those match.

keyRejected:
- ko: `${server}이(가) 키를 거부했습니다. 서버 설정에서 키를 확인하세요. 이 답변에서는 해당 도구를 사용할 수 없습니다.`
- ja: `${server} がキーを拒否しました。サーバーの設定でキーを確認してください。この返信ではそのツールを使用できません。`
- cn: `${server} 拒绝了其密钥。请在服务器的设置中检查密钥。其工具在本次回复中不可用。`
- zh-Hant: `${server} 拒絕了其金鑰。請在伺服器的設定中檢查金鑰。其工具在本次回覆中無法使用。`
- de: `${server} hat seinen Schlüssel abgelehnt. Prüfen Sie den Schlüssel in den Servereinstellungen. Die Tools dieses Servers sind in dieser Antwort nicht verfügbar.`
- es: `${server} rechazó su clave. Revisa la clave en los ajustes del servidor. Sus herramientas no están disponibles en esta respuesta.`
- vi: `${server} đã từ chối khóa của nó. Hãy kiểm tra khóa trong phần cài đặt của máy chủ. Các công cụ của máy chủ này không khả dụng trong câu trả lời này.`

needsServerLan badge (same text in both places):
- ko 서버가 로컬 주소를 허용해야 함; ja サーバーでローカルアドレスの許可が必要; cn 服务器须允许本地地址; zh-Hant 伺服器須允許本機位址; de Server muss lokale Adressen erlauben; es El servidor debe permitir direcciones locales; vi Máy chủ phải cho phép địa chỉ cục bộ

Low confidence: zh-Hant uses 本機位址 for "local addresses" while the neighbouring needsLan uses 區域網路 (network); es/de badges are longer than the neighbouring badges.

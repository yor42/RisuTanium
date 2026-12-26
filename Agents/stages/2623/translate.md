STATUS: DONE - 14 keys added to each of the 7 locales; tests pass (19 files, 411 tests)

# nodestdio-translate (#2623)

## Summary
- LOCALES x KEYS: ko, ja, cn, zh-Hant, de, es, vi x 14 = 98 strings. Additions only (14/0 per file), CRLF kept, `git diff --check` clean. No existing string, no en.ts, no other file changed. Uncommitted.
- PRE-EXISTING DIFFS: none in src/lang (worktree was clean at start).
- CONFLICTS: none.

## Back-translations (literal)
Consent questions, both variants. The module variant replaces the trust clause with "only if you trust where this module came from".
- ko Q: Start the program with these arguments? Allow only if you trust this MCP server. The program runs with the permissions of the RisuTanium server, and can read and change the server's files, including the save folder that holds chats and saved keys. It is not restricted to the folders you allowed access to.
- ja Q: Start this program with these arguments? Allow only if you can trust this MCP server. This program runs with the permissions of the RisuTanium server and can read and change the server's files, including the save folder containing chats and saved keys. It is not limited to folders you allowed access to.
- cn / zh-Hant Q: Start this program with these arguments? Allow only when you trust this MCP server: the program runs with the permissions of the RisuTanium server, can read and change the server's files, including the save folder holding your chats and saved keys. It is not limited to folders you have granted access to.
- de Q: Start this program with these arguments? Allow it only if you trust this MCP server: the program runs with the rights of the RisuTanium server and can read and change its files, including the save folder with your chats and saved keys. It is not restricted to the folders you granted access to.
- es Q: Start this program with these arguments? Allow it only if you trust this MCP server: the program runs with the permissions of the RisuTanium server and can read and modify its files, including the save folder with your chats and saved keys. It is not limited to the folders you granted access to.
- vi Q: Start this program with the arguments above? Allow only if you trust this MCP server: the program runs with the rights of the RisuTanium server and can read and change that server's files, including the save folder containing your chats and saved keys. The program is not limited to the folders you granted access to.

programsOff:
- ko: Because the host does not run programs, program servers are hidden. The host operator can turn this feature on with RISU_MCP_PROGRAMS=1.
- ja: Since the host does not run programs, program servers are hidden. The host's operator can enable this with RISU_MCP_PROGRAMS=1.
- cn / zh-Hant: Because the host does not run programs, program servers are hidden. The host's operator can turn this on via RISU_MCP_PROGRAMS=1.
- de: Program servers are hidden because the host runs no programs. Its operator can activate this with RISU_MCP_PROGRAMS=1.
- es: Program-type servers are hidden because the host does not run programs. Its operator can activate it with RISU_MCP_PROGRAMS=1.
- vi: Program-type servers are hidden because the host machine does not run programs. The host machine's operator can turn this on with RISU_MCP_PROGRAMS=1.

## Added strings (from the diff)
+++ b/src/lang/cn.ts
+        "mcpHostProgramsOff": (module: string) => `模块 ${module} 需要启动程序，但主机不运行程序。主机的运营者可以通过 RISU_MCP_PROGRAMS=1 开启此功能。`,
+        "mcpHostStdioConsent": (server: string, workspace: string) => `工作区 ${workspace} 中的 MCP 服务器 ${server} 想在托管 RisuTanium 的计算机上启动程序。`,
+        "mcpHostStdioConsentQuestion": "是否使用这些参数启动此程序？仅当您信任此 MCP 服务器时才允许：该程序以 RisuTanium 服务器的权限运行，可以读取并更改服务器的文件，包括存有您的聊天和已保存密钥的保存文件夹。它不限于您已授予访问权限的文件夹。",
+        "mcpHostStdioModuleConsent": (moduleName: string) => `模块 ${moduleName} 想要在托管 RisuTanium 的计算机上启动一个程序，以提供 MCP 工具。`,
+        "mcpHostStdioModuleConsentQuestion": "是否使用这些参数启动此程序？仅当您信任此模块的来源时才允许：该程序以 RisuTanium 服务器的权限运行，可以读取并更改服务器的文件，包括存有您的聊天和已保存密钥的保存文件夹。它不限于您已授予访问权限的文件夹。",
+        "mcpHostStdioConsentSessionHelp": "在此页面重新加载或服务器重新启动之前不再询问。",
+            "notInstalled": (server: string, program: string) => `${server} 需要 ${program}，但托管 RisuTanium 的计算机上未安装它。`,
+            "notAllowed": (server: string) => `${server} 无法在此启动。主机仅运行 node、npm、npx、uvx 和 docker。`,
+            "hostBusy": (server: string) => `主机已在运行 16 个程序，因此未启动 ${server}。请在其中一个结束后重试。`,
+                "programsOff": "由于主机不运行程序，程序服务器已隐藏。主机的运营者可以通过 RISU_MCP_PROGRAMS=1 开启此功能。",
+                "folderLabelHost": "服务器可访问的主机上的文件夹",
+                "folderRightsNoteHost": "该程序以 RisuTanium 服务器的权限运行，可以读取并更改服务器的文件，包括保存文件夹。它不限于您已授予访问权限的文件夹。",
+                "programRightsNoteHost": "该程序以 RisuTanium 服务器的权限运行，可以读取并更改服务器的文件，包括保存文件夹。它不限于您已授予访问权限的文件夹。",
+            "helpHost": "模块或 Utility 工作区请求启动程序时，您选择记住的程序。撤销后，下次启动时会再次询问。已在运行的程序不受影响。这些批准保存在主机上，适用于您用来访问它的所有设备。",
+++ b/src/lang/de.ts
+        "mcpHostProgramsOff": (module: string) => `Das Modul ${module} muss ein Programm starten, aber der Host führt keine Programme aus. Sein Betreiber kann dies mit RISU_MCP_PROGRAMS=1 aktivieren.`,
+        "mcpHostStdioConsent": (server: string, workspace: string) => `Der MCP-Server ${server} im Arbeitsbereich ${workspace} möchte auf dem Computer, der RisuTanium hostet, ein Programm starten.`,
+        "mcpHostStdioConsentQuestion": "Dieses Programm mit diesen Argumenten starten? Erlauben Sie es nur, wenn Sie diesem MCP-Server vertrauen: Das Programm läuft mit den Rechten des RisuTanium-Servers und kann dessen Dateien lesen und ändern, einschließlich des Speicherordners mit Ihren Chats und gespeicherten Schlüsseln. Es ist nicht auf die Ordner beschränkt, für die Sie Zugriff gewährt haben.",
+        "mcpHostStdioModuleConsent": (moduleName: string) => `Das Modul ${moduleName} möchte auf dem Computer, der RisuTanium hostet, ein Programm starten, um MCP-Werkzeuge bereitzustellen.`,
+        "mcpHostStdioModuleConsentQuestion": "Dieses Programm mit diesen Argumenten starten? Erlauben Sie es nur, wenn Sie der Herkunft dieses Moduls vertrauen: Das Programm läuft mit den Rechten des RisuTanium-Servers und kann dessen Dateien lesen und ändern, einschließlich des Speicherordners mit Ihren Chats und gespeicherten Schlüsseln. Es ist nicht auf die Ordner beschränkt, für die Sie Zugriff gewährt haben.",
+        "mcpHostStdioConsentSessionHelp": "Nicht erneut fragen, bis diese Seite neu geladen oder der Server neu gestartet wird.",
+            "notInstalled": (server: string, program: string) => `${server} benötigt ${program}, das auf dem Computer, der RisuTanium hostet, nicht installiert ist.`,
+            "notAllowed": (server: string) => `${server} kann hier nicht gestartet werden. Der Host führt nur node, npm, npx, uvx und docker aus.`,
+            "hostBusy": (server: string) => `${server} wurde nicht gestartet, weil der Host bereits 16 Programme ausführt. Versuchen Sie es erneut, wenn eines beendet ist.`,
+                "programsOff": "Programmserver sind ausgeblendet, weil der Host keine Programme ausführt. Sein Betreiber kann dies mit RISU_MCP_PROGRAMS=1 aktivieren.",
+                "folderLabelHost": "Ordner auf dem Host, auf den der Server zugreifen darf",
+                "folderRightsNoteHost": "Das Programm läuft mit den Rechten des RisuTanium-Servers und kann dessen Dateien lesen und ändern, einschließlich des Speicherordners. Es ist nicht auf die Ordner beschränkt, für die Sie Zugriff gewährt haben.",
+                "programRightsNoteHost": "Das Programm läuft mit den Rechten des RisuTanium-Servers und kann dessen Dateien lesen und ändern, einschließlich des Speicherordners. Es ist nicht auf die Ordner beschränkt, für die Sie Zugriff gewährt haben.",
+            "helpHost": "Programme, die Sie sich merken ließen, als ein Modul oder ein Arbeitsbereich des Dienstprogramms ihren Start angefordert hat. Wenn Sie eines widerrufen, werden Sie beim nächsten Start erneut gefragt. Ein bereits laufendes Programm läuft weiter. Diese Freigaben werden auf dem Host gespeichert und gelten auf jedem Gerät, mit dem Sie ihn nutzen.",
+++ b/src/lang/es.ts
+        "mcpHostProgramsOff": (module: string) => `El módulo ${module} necesita iniciar un programa, pero el host no ejecuta programas. Su operador puede activarlo con RISU_MCP_PROGRAMS=1.`,
+        "mcpHostStdioConsent": (server: string, workspace: string) => `El servidor MCP ${server} del espacio de trabajo ${workspace} quiere iniciar un programa en el equipo que aloja RisuTanium.`,
+        "mcpHostStdioConsentQuestion": "¿Iniciar este programa con estos argumentos? Permítelo solo si confías en este servidor MCP: el programa se ejecuta con los permisos del servidor de RisuTanium y puede leer y modificar sus archivos, incluida la carpeta de guardado con tus chats y claves guardadas. No se limita a las carpetas a las que has concedido acceso.",
+        "mcpHostStdioModuleConsent": (moduleName: string) => `El módulo ${moduleName} quiere iniciar un programa en el equipo que aloja RisuTanium para proporcionar herramientas MCP.`,
+        "mcpHostStdioModuleConsentQuestion": "¿Iniciar este programa con estos argumentos? Permítelo solo si confías en el origen de este módulo: el programa se ejecuta con los permisos del servidor de RisuTanium y puede leer y modificar sus archivos, incluida la carpeta de guardado con tus chats y claves guardadas. No se limita a las carpetas a las que has concedido acceso.",
+        "mcpHostStdioConsentSessionHelp": "No volver a preguntar hasta que se recargue esta página o se reinicie el servidor.",
+            notInstalled: (server: string, program: string) => `${server} necesita ${program}, que no está instalado en el equipo que aloja RisuTanium.`,
+            notAllowed: (server: string) => `${server} no se puede iniciar aquí. El host solo ejecuta node, npm, npx, uvx y docker.`,
+            hostBusy: (server: string) => `No se inició ${server} porque el host ya está ejecutando 16 programas. Vuelve a intentarlo cuando uno haya terminado.`,
+                programsOff: "Los servidores de tipo programa están ocultos porque el host no ejecuta programas. Su operador puede activarlo con RISU_MCP_PROGRAMS=1.",
+                folderLabelHost: "Carpeta del host a la que puede acceder el servidor",
+                folderRightsNoteHost: "El programa se ejecuta con los permisos del servidor de RisuTanium y puede leer y modificar sus archivos, incluida la carpeta de guardado. No se limita a las carpetas a las que has concedido acceso.",
+                programRightsNoteHost: "El programa se ejecuta con los permisos del servidor de RisuTanium y puede leer y modificar sus archivos, incluida la carpeta de guardado. No se limita a las carpetas a las que has concedido acceso.",
+            helpHost: "Programas que elegiste recordar cuando un módulo o un espacio de trabajo de Utilidad pidió iniciarlos. Si revocas uno, se te volverá a preguntar la próxima vez que se inicie. Un programa que ya se está ejecutando sigue ejecutándose. Estas aprobaciones se guardan en el host y se aplican en todos los dispositivos desde los que lo usas.",
+++ b/src/lang/ja.ts
+        mcpHostProgramsOff: (module: string) => `モジュール ${module} はプログラムを開始する必要がありますが、ホストはプログラムを実行しません。ホストの運営者は RISU_MCP_PROGRAMS=1 でこの機能を有効にできます。`,
+        mcpHostStdioConsent: (server: string, workspace: string) => `ワークスペース ${workspace} の MCP サーバー ${server} が、RisuTanium をホストしているコンピューターでプログラムを開始しようとしています。`,
+        mcpHostStdioConsentQuestion: "これらの引数でこのプログラムを開始しますか？この MCP サーバーを信頼できる場合にのみ許可してください。このプログラムは RisuTanium サーバーの権限で実行され、チャットや保存されたキーが入った保存フォルダーを含め、サーバーのファイルを読み取り、変更することができます。アクセスを許可したフォルダーに限定されません。",
+        mcpHostStdioModuleConsent: (moduleName: string) => `モジュール ${moduleName} が、MCP ツールを提供するために RisuTanium をホストしているコンピューターでプログラムを開始しようとしています。`,
+        mcpHostStdioModuleConsentQuestion: "これらの引数でこのプログラムを開始しますか？このモジュールの提供元を信頼できる場合にのみ許可してください。このプログラムは RisuTanium サーバーの権限で実行され、チャットや保存されたキーが入った保存フォルダーを含め、サーバーのファイルを読み取り、変更することができます。アクセスを許可したフォルダーに限定されません。",
+        mcpHostStdioConsentSessionHelp: "このページを再読み込みするか、サーバーを再起動するまで再確認しません。",
+            notInstalled: (server: string, program: string) => `${server} には ${program} が必要ですが、RisuTanium をホストしているコンピューターにインストールされていません。`,
+            notAllowed: (server: string) => `${server} はここでは開始できません。ホストが実行するのは node、npm、npx、uvx、docker のみです。`,
+            hostBusy: (server: string) => `ホストではすでに 16 個のプログラムが実行中のため、${server} は開始されませんでした。いずれかが終了してからもう一度お試しください。`,
+                programsOff: "ホストがプログラムを実行しないため、プログラムサーバーは非表示になっています。ホストの運営者は RISU_MCP_PROGRAMS=1 でこの機能を有効にできます。",
+                folderLabelHost: "サーバーがアクセスできるホスト上のフォルダー",
+                folderRightsNoteHost: "このプログラムは RisuTanium サーバーの権限で実行され、保存フォルダーを含め、サーバーのファイルを読み取り、変更することができます。アクセスを許可したフォルダーに限定されません。",
+                programRightsNoteHost: "このプログラムは RisuTanium サーバーの権限で実行され、保存フォルダーを含め、サーバーのファイルを読み取り、変更することができます。アクセスを許可したフォルダーに限定されません。",
+            helpHost: "モジュールまたはユーティリティのワークスペースがプログラムの起動を求めたときに、記憶するよう選んだプログラムです。取り消すと、次に起動するときに再び確認されます。すでに実行中のプログラムはそのまま実行され続けます。これらの承認はホストに保存され、ホストを利用するすべてのデバイスに適用されます。",
+++ b/src/lang/ko.ts
+        "mcpHostProgramsOff": (module: string) => `모듈 ${module}이(가) 프로그램을 시작해야 하지만 호스트에서 프로그램을 실행하지 않습니다. 호스트 운영자가 RISU_MCP_PROGRAMS=1로 이 기능을 켤 수 있습니다.`,
+        "mcpHostStdioConsent": (server: string, workspace: string) => `${workspace} 워크스페이스의 MCP 서버 ${server}이(가) RisuTanium을 호스팅하는 컴퓨터에서 프로그램을 시작하려고 합니다.`,
+        "mcpHostStdioConsentQuestion": "이 인수로 프로그램을 시작할까요? 이 MCP 서버를 신뢰하는 경우에만 허용하세요. 프로그램은 RisuTanium 서버의 권한으로 실행되며, 채팅과 저장된 키가 들어 있는 저장 폴더를 포함해 서버의 파일을 읽고 변경할 수 있습니다. 접근을 허용한 폴더로 제한되지 않습니다.",
+        "mcpHostStdioModuleConsent": (moduleName: string) => `모듈 ${moduleName}이(가) MCP 도구를 제공하기 위해 RisuTanium을 호스팅하는 컴퓨터에서 프로그램을 시작하려고 합니다.`,
+        "mcpHostStdioModuleConsentQuestion": "이 인수로 프로그램을 시작할까요? 이 모듈의 출처를 신뢰하는 경우에만 허용하세요. 프로그램은 RisuTanium 서버의 권한으로 실행되며, 채팅과 저장된 키가 들어 있는 저장 폴더를 포함해 서버의 파일을 읽고 변경할 수 있습니다. 접근을 허용한 폴더로 제한되지 않습니다.",
+        "mcpHostStdioConsentSessionHelp": "이 페이지를 새로 고치거나 서버를 다시 시작할 때까지 다시 묻지 않습니다.",
+            notInstalled: (server: string, program: string) => `${server}에는 ${program}이(가) 필요하지만 RisuTanium을 호스팅하는 컴퓨터에 설치되어 있지 않습니다.`,
+            notAllowed: (server: string) => `${server}은(는) 여기에서 시작할 수 없습니다. 호스트는 node, npm, npx, uvx, docker만 실행합니다.`,
+            hostBusy: (server: string) => `호스트에서 이미 프로그램 16개가 실행 중이므로 ${server}을(를) 시작하지 않았습니다. 하나가 종료된 후 다시 시도하세요.`,
+                programsOff: "호스트에서 프로그램을 실행하지 않으므로 프로그램 서버가 숨겨져 있습니다. 호스트 운영자가 RISU_MCP_PROGRAMS=1로 이 기능을 켤 수 있습니다.",
+                folderLabelHost: "서버가 접근할 수 있는 호스트의 폴더",
+                folderRightsNoteHost: "프로그램은 RisuTanium 서버의 권한으로 실행되며, 저장 폴더를 포함해 서버의 파일을 읽고 변경할 수 있습니다. 접근을 허용한 폴더로 제한되지 않습니다.",
+                programRightsNoteHost: "프로그램은 RisuTanium 서버의 권한으로 실행되며, 저장 폴더를 포함해 서버의 파일을 읽고 변경할 수 있습니다. 접근을 허용한 폴더로 제한되지 않습니다.",
+            helpHost: "모듈이나 유틸리티 워크스페이스가 시작을 요청했을 때 기억하도록 선택한 프로그램입니다. 해제하면 다음에 시작할 때 다시 묻습니다. 이미 실행 중인 프로그램은 계속 실행됩니다. 이 승인은 호스트에 보관되며 호스트에 접속해 사용하는 모든 기기에 적용됩니다.",
+++ b/src/lang/vi.ts
+        "mcpHostProgramsOff": (module: string) => `Mô-đun ${module} cần khởi chạy một chương trình, nhưng máy host không chạy chương trình. Người vận hành máy host có thể bật tính năng này bằng RISU_MCP_PROGRAMS=1.`,
+        "mcpHostStdioConsent": (server: string, workspace: string) => `Máy chủ MCP ${server} trong không gian làm việc ${workspace} muốn khởi chạy một chương trình trên máy tính đang chạy RisuTanium.`,
+        "mcpHostStdioConsentQuestion": "Khởi chạy chương trình này với các đối số trên? Chỉ cho phép nếu bạn tin tưởng máy chủ MCP này: chương trình chạy với quyền của máy chủ RisuTanium và có thể đọc và thay đổi các tệp của máy chủ đó, bao gồm thư mục lưu chứa các cuộc trò chuyện và khóa đã lưu của bạn. Chương trình không giới hạn trong các thư mục bạn đã cấp quyền truy cập.",
+        "mcpHostStdioModuleConsent": (moduleName: string) => `Mô-đun ${moduleName} muốn khởi chạy một chương trình trên máy tính đang chạy RisuTanium để cung cấp công cụ MCP.`,
+        "mcpHostStdioModuleConsentQuestion": "Khởi chạy chương trình này với các đối số trên? Chỉ cho phép nếu bạn tin tưởng nguồn gốc của mô-đun này: chương trình chạy với quyền của máy chủ RisuTanium và có thể đọc và thay đổi các tệp của máy chủ đó, bao gồm thư mục lưu chứa các cuộc trò chuyện và khóa đã lưu của bạn. Chương trình không giới hạn trong các thư mục bạn đã cấp quyền truy cập.",
+        "mcpHostStdioConsentSessionHelp": "Không hỏi lại cho đến khi tải lại trang này hoặc khởi động lại máy chủ.",
+            notInstalled: (server: string, program: string) => `${server} cần ${program}, nhưng chương trình này chưa được cài đặt trên máy tính đang chạy RisuTanium.`,
+            notAllowed: (server: string) => `Không thể khởi chạy ${server} tại đây. Máy host chỉ chạy node, npm, npx, uvx và docker.`,
+            hostBusy: (server: string) => `${server} không được khởi chạy vì máy host đang chạy 16 chương trình. Hãy thử lại khi một chương trình đã kết thúc.`,
+                programsOff: "Các máy chủ loại chương trình bị ẩn vì máy host không chạy chương trình. Người vận hành máy host có thể bật tính năng này bằng RISU_MCP_PROGRAMS=1.",
+                folderLabelHost: "Thư mục trên máy host mà máy chủ được truy cập",
+                folderRightsNoteHost: "Chương trình chạy với quyền của máy chủ RisuTanium và có thể đọc và thay đổi các tệp của máy chủ đó, bao gồm thư mục lưu. Chương trình không giới hạn trong các thư mục bạn đã cấp quyền truy cập.",
+                programRightsNoteHost: "Chương trình chạy với quyền của máy chủ RisuTanium và có thể đọc và thay đổi các tệp của máy chủ đó, bao gồm thư mục lưu. Chương trình không giới hạn trong các thư mục bạn đã cấp quyền truy cập.",
+            helpHost: "Các chương trình bạn đã chọn ghi nhớ khi một mô-đun hoặc không gian làm việc của Tiện ích yêu cầu khởi chạy chúng. Thu hồi một chương trình thì lần khởi chạy tiếp theo bạn sẽ được hỏi lại. Chương trình đang chạy vẫn tiếp tục chạy. Các phê duyệt này được lưu trên máy host và áp dụng cho mọi thiết bị bạn dùng để truy cập máy đó.",
+++ b/src/lang/zh-Hant.ts
+        "mcpHostProgramsOff": (module: string) => `模組 ${module} 需要啟動程式，但主機不執行程式。主機的營運者可以透過 RISU_MCP_PROGRAMS=1 開啟此功能。`,
+        "mcpHostStdioConsent": (server: string, workspace: string) => `工作區 ${workspace} 中的 MCP 伺服器 ${server} 想在託管 RisuTanium 的電腦上啟動程式。`,
+        "mcpHostStdioConsentQuestion": "是否使用這些參數啟動此程式？僅當您信任此 MCP 伺服器時才允許：該程式以 RisuTanium 伺服器的權限執行，可以讀取並變更伺服器的檔案，包括存有您的聊天和已儲存金鑰的儲存資料夾。它不限於您已授予存取權限的資料夾。",
+        "mcpHostStdioModuleConsent": (moduleName: string) => `模組 ${moduleName} 想要在託管 RisuTanium 的電腦上啟動一個程式，以提供 MCP 工具。`,
+        "mcpHostStdioModuleConsentQuestion": "是否使用這些參數啟動此程式？僅當您信任此模組的來源時才允許：該程式以 RisuTanium 伺服器的權限執行，可以讀取並變更伺服器的檔案，包括存有您的聊天和已儲存金鑰的儲存資料夾。它不限於您已授予存取權限的資料夾。",
+        "mcpHostStdioConsentSessionHelp": "在此頁面重新載入或伺服器重新啟動之前不再詢問。",
+            "notInstalled": (server: string, program: string) => `${server} 需要 ${program}，但託管 RisuTanium 的電腦上未安裝它。`,
+            "notAllowed": (server: string) => `${server} 無法在此啟動。主機僅執行 node、npm、npx、uvx 和 docker。`,
+            "hostBusy": (server: string) => `主機已在執行 16 個程式，因此未啟動 ${server}。請在其中一個結束後重試。`,
+                "programsOff": "由於主機不執行程式，程式伺服器已隱藏。主機的營運者可以透過 RISU_MCP_PROGRAMS=1 開啟此功能。",
+                "folderLabelHost": "伺服器可存取的主機上的資料夾",
+                "folderRightsNoteHost": "該程式以 RisuTanium 伺服器的權限執行，可以讀取並變更伺服器的檔案，包括儲存資料夾。它不限於您已授予存取權限的資料夾。",
+                "programRightsNoteHost": "該程式以 RisuTanium 伺服器的權限執行，可以讀取並變更伺服器的檔案，包括儲存資料夾。它不限於您已授予存取權限的資料夾。",
+            "helpHost": "模組或 Utility 工作區要求啟動程式時，您選擇記住的程式。撤銷後，下次啟動時會再次詢問。已在執行的程式不受影響。這些核准儲存在主機上，適用於您用來存取它的所有裝置。",

## EN SOURCE ISSUES (not changed)
- mcpHostStdioConsentSessionHelp says "the server restarts". Under a workspace prompt whose question says "MCP server", a bare "server" could be read as the MCP server; it means the RisuTanium server. Translated faithfully as "server".
- mcpHostStdioConsentQuestion / ModuleConsentQuestion: "its files" follows "RisuTanium server", so "its" is the RisuTanium server. Translated that way.

## LOW-CONFIDENCE STRINGS
- vi: "host" is "máy host" (existing needsServerLan term); "the computer that hosts RisuTanium" is "máy tính đang chạy RisuTanium" (a paraphrase: "running", not "hosting"), because "máy chủ" already means "server".
- es/vi programsOff: "program servers" rendered as "program-type servers"; a native reader may prefer other wording.
- ko mcpHostProgramsOff, notInstalled and siblings use the "이(가)/을(를)" paired-particle style already used in ko.ts.

## VERIFICATION
- lightrun `vitest run src/lang src/lib/Others/tests/stdioConsentPrompt.svelte.test.ts --maxWorkers=2`: exit 0, 19 files passed, 411 tests passed (includes localeParity). Log: nodestdio/tr-test.log.
- `git diff --check`: clean. `git diff --numstat`: 14 0 for each of the 7 files.
- Consent names carry no added quotes; the two questions contain no line break; folderRightsNoteHost equals programRightsNoteHost in every locale; helpHost is the sibling help with only the last sentence replaced.
- Not run: pnpm check, build, full suite, any visual check. No independent review is claimed.
- Insert script: nodestdio/add_tr.py.

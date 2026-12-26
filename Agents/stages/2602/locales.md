# pb3-t1 locale strings (#2602)

## ko

### pauseContinuing
    EN  pauseContinuing: 'Answered. The run is continuing.',
    ko  "pauseContinuing": "답변했습니다. 실행을 계속합니다.",

### pauseRanAgain
    EN  pauseRanAgain: 'This schedule has run again since.',
    ko  "pauseRanAgain": "그 뒤에 이 일정이 다시 실행되었습니다.",

### pauseAlwaysNote
    EN  pauseAlwaysNote: (limit: number) => `Allowed changes run without asking, up to ${limit} per run or reply. A scheduled run still asks before it changes program or script files or makes a change without an Undo copy. Once it has asked you, it also asks before it makes another new file that your message doesn't name. "Always" lasts until you turn it off in this assistant's settings or turn off its workspace folder.`,
    ko  "pauseAlwaysNote": (limit: number) => `허용된 변경은 묻지 않고 실행되며, 실행 또는 답변당 최대 ${limit}개입니다. 예약 실행은 프로그램이나 스크립트 파일을 변경하거나 실행 취소용 사본 없이 변경하기 전에는 계속 묻습니다. 한 번 물어본 뒤에는 메시지에 이름이 없는 새 파일을 더 만들기 전에도 묻습니다. "항상"은 이 어시스턴트의 설정에서 끄거나 워크스페이스 폴더를 끌 때까지 유지됩니다.`,

### pauseBefore
    EN  pauseBefore: (list: string) => `Earlier in this run: ${list}`,
    ko  "pauseBefore": (list: string) => `이번 실행에서 앞서 한 작업: ${list}`,

### pauseBeforeNew
    EN  pauseBeforeNew: (name: string) => `${name} (new)`,
    ko  "pauseBeforeNew": (name: string) => `${name} (새 파일)`,

### pauseBeforeChanged
    EN  pauseBeforeChanged: (name: string) => `${name} (changed)`,
    ko  "pauseBeforeChanged": (name: string) => `${name} (변경됨)`,

### pauseBeforeMoved
    EN  pauseBeforeMoved: (name: string) => `${name} (moved)`,
    ko  "pauseBeforeMoved": (name: string) => `${name} (이동됨)`,

### pauseBeforeDenied
    EN  pauseBeforeDenied: (name: string) => `${name} (not allowed)`,
    ko  "pauseBeforeDenied": (name: string) => `${name} (허용 안 함)`,

### pauseBeforeCalled
    EN  pauseBeforeCalled: (server: string, count: number) => count === 1 ? `${server} (1 call)` : `${server} (${count} calls)`,
    ko  "pauseBeforeCalled": (server: string, count: number) => `${server} (호출 ${count}회)`,

### pauseBeforeMore
    EN  pauseBeforeMore: (count: number) => `${count} more`,
    ko  "pauseBeforeMore": (count: number) => `외 ${count}개`,

### pauseThenRounds
    EN  pauseThenRounds: 'The run then stopped without a reply: it used all its tool rounds.',
    ko  "pauseThenRounds": "그 후 도구 사용 라운드를 모두 소진하여 답변 없이 실행이 중단되었습니다.",

### pauseThenToolErrors
    EN  pauseThenToolErrors: 'The run then stopped without a reply: its tool calls kept failing.',
    ko  "pauseThenToolErrors": "그 후 도구 호출이 계속 실패하여 답변 없이 실행이 중단되었습니다.",

### pauseThenDayLimit
    EN  pauseThenDayLimit: 'The run then stopped without a reply: the daily token limit was reached.',
    ko  "pauseThenDayLimit": "그 후 일일 토큰 한도에 도달하여 답변 없이 실행이 중단되었습니다.",

### pauseThenTimeout
    EN  pauseThenTimeout: 'The run then stopped without a reply: it reached its time per run.',
    ko  "pauseThenTimeout": "그 후 실행당 시간에 도달하여 답변 없이 실행이 중단되었습니다.",

### pauseThenStopped
    EN  pauseThenStopped: 'The run was then stopped, so there is no reply.',
    ko  "pauseThenStopped": "그 후 실행이 중지되어 답변이 없습니다.",

### pauseThenInterrupted
    EN  pauseThenInterrupted: 'The run was then cut off, so there is no reply. It may have changed other files.',
    ko  "pauseThenInterrupted": "그 후 실행이 도중에 끊겨 답변이 없습니다. 다른 파일이 변경되었을 수 있습니다.",

### pauseThenEnded
    EN  pauseThenEnded: 'The run then ended without a reply.',
    ko  "pauseThenEnded": "그 후 실행이 답변 없이 끝났습니다.",

### cardPauseNote
    EN  cardPauseNote: "The run stops when a file change needs your approval, up to 3 times. It continues and replies after you answer. If you don't answer in time, or an allowed change can't be made, it ends without a reply. Other steps that aren't allowed are skipped and reported.",
    ko  "cardPauseNote": "파일 변경에 승인이 필요하면 실행이 멈추며, 최대 3번까지 멈춥니다. 답변하면 이어서 실행하고 답장합니다. 제때 답변하지 않거나 허용한 변경을 수행할 수 없으면 답장 없이 끝납니다. 허용되지 않는 다른 단계는 건너뛰고 보고합니다.",

### cardPauseNoteNoReply
    EN  cardPauseNoteNoReply: "The run stops at the first file change that needs your approval. This model type can't continue after your answer yet, so if you allow it, only that change is made and there is no reply. Other steps that aren't allowed are skipped and reported.",
    ko  "cardPauseNoteNoReply": "승인이 필요한 첫 번째 파일 변경에서 실행이 멈춥니다. 이 모델 유형은 아직 답변 후에 이어서 실행할 수 없으므로, 허용하면 그 변경만 이루어지고 답장은 없습니다. 허용되지 않는 다른 단계는 건너뛰고 보고합니다.",

## cn

### pauseContinuing
    EN  pauseContinuing: 'Answered. The run is continuing.',
    cn  "pauseContinuing": "已回答。运行正在继续。",

### pauseRanAgain
    EN  pauseRanAgain: 'This schedule has run again since.',
    cn  "pauseRanAgain": "此后该定时计划又运行过。",

### pauseAlwaysNote
    EN  pauseAlwaysNote: (limit: number) => `Allowed changes run without asking, up to ${limit} per run or reply. A scheduled run still asks before it changes program or script files or makes a change without an Undo copy. Once it has asked you, it also asks before it makes another new file that your message doesn't name. "Always" lasts until you turn it off in this assistant's settings or turn off its workspace folder.`,
    cn  "pauseAlwaysNote": (limit: number) => `允许的更改无需询问即可执行，每次运行或回复最多 ${limit} 次。定时运行在更改程序或脚本文件，或进行没有撤销副本的更改之前仍会询问。一旦询问过你，它在创建你的消息中未指明名称的其他新文件之前也会询问。"始终"持续到你在此助手的设置中关闭它，或关闭其工作区文件夹为止。`,

### pauseBefore
    EN  pauseBefore: (list: string) => `Earlier in this run: ${list}`,
    cn  "pauseBefore": (list: string) => `本次运行此前：${list}`,

### pauseBeforeNew
    EN  pauseBeforeNew: (name: string) => `${name} (new)`,
    cn  "pauseBeforeNew": (name: string) => `${name}（新建）`,

### pauseBeforeChanged
    EN  pauseBeforeChanged: (name: string) => `${name} (changed)`,
    cn  "pauseBeforeChanged": (name: string) => `${name}（已更改）`,

### pauseBeforeMoved
    EN  pauseBeforeMoved: (name: string) => `${name} (moved)`,
    cn  "pauseBeforeMoved": (name: string) => `${name}（已移动）`,

### pauseBeforeDenied
    EN  pauseBeforeDenied: (name: string) => `${name} (not allowed)`,
    cn  "pauseBeforeDenied": (name: string) => `${name}（未允许）`,

### pauseBeforeCalled
    EN  pauseBeforeCalled: (server: string, count: number) => count === 1 ? `${server} (1 call)` : `${server} (${count} calls)`,
    cn  "pauseBeforeCalled": (server: string, count: number) => `${server}（${count} 次调用）`,

### pauseBeforeMore
    EN  pauseBeforeMore: (count: number) => `${count} more`,
    cn  "pauseBeforeMore": (count: number) => `另外 ${count} 项`,

### pauseThenRounds
    EN  pauseThenRounds: 'The run then stopped without a reply: it used all its tool rounds.',
    cn  "pauseThenRounds": "随后运行停止且没有回复：已用完全部工具轮次。",

### pauseThenToolErrors
    EN  pauseThenToolErrors: 'The run then stopped without a reply: its tool calls kept failing.',
    cn  "pauseThenToolErrors": "随后运行停止且没有回复：工具调用持续失败。",

### pauseThenDayLimit
    EN  pauseThenDayLimit: 'The run then stopped without a reply: the daily token limit was reached.',
    cn  "pauseThenDayLimit": "随后运行停止且没有回复：已达到每日 token 上限。",

### pauseThenTimeout
    EN  pauseThenTimeout: 'The run then stopped without a reply: it reached its time per run.',
    cn  "pauseThenTimeout": "随后运行停止且没有回复：已达到每次运行时长。",

### pauseThenStopped
    EN  pauseThenStopped: 'The run was then stopped, so there is no reply.',
    cn  "pauseThenStopped": "随后运行被停止，因此没有回复。",

### pauseThenInterrupted
    EN  pauseThenInterrupted: 'The run was then cut off, so there is no reply. It may have changed other files.',
    cn  "pauseThenInterrupted": "随后运行被中断，因此没有回复。它可能已更改其他文件。",

### pauseThenEnded
    EN  pauseThenEnded: 'The run then ended without a reply.',
    cn  "pauseThenEnded": "随后运行结束，没有回复。",

### cardPauseNote
    EN  cardPauseNote: "The run stops when a file change needs your approval, up to 3 times. It continues and replies after you answer. If you don't answer in time, or an allowed change can't be made, it ends without a reply. Other steps that aren't allowed are skipped and reported.",
    cn  "cardPauseNote": "当某项文件更改需要你批准时，运行会停止，最多 3 次。你回答后，它会继续运行并回复。如果你未及时回答，或已允许的更改无法进行，运行结束且没有回复。其他不被允许的步骤会被跳过并报告。",

### cardPauseNoteNoReply
    EN  cardPauseNoteNoReply: "The run stops at the first file change that needs your approval. This model type can't continue after your answer yet, so if you allow it, only that change is made and there is no reply. Other steps that aren't allowed are skipped and reported.",
    cn  "cardPauseNoteNoReply": "运行会在第一项需要你批准的文件更改处停止。此模型类型目前还无法在你回答后继续，因此如果你允许，只进行该更改，且没有回复。其他不被允许的步骤会被跳过并报告。",

## zh-Hant

### pauseContinuing
    EN  pauseContinuing: 'Answered. The run is continuing.',
    zh-Hant  "pauseContinuing": "已回答。執行正在繼續。",

### pauseRanAgain
    EN  pauseRanAgain: 'This schedule has run again since.',
    zh-Hant  "pauseRanAgain": "此後該排程又執行過。",

### pauseAlwaysNote
    EN  pauseAlwaysNote: (limit: number) => `Allowed changes run without asking, up to ${limit} per run or reply. A scheduled run still asks before it changes program or script files or makes a change without an Undo copy. Once it has asked you, it also asks before it makes another new file that your message doesn't name. "Always" lasts until you turn it off in this assistant's settings or turn off its workspace folder.`,
    zh-Hant  "pauseAlwaysNote": (limit: number) => `允許的變更無需詢問即可執行，每次執行或回覆最多 ${limit} 次。排程執行在變更程式或指令碼檔案，或進行沒有復原副本的變更之前仍會詢問。一旦詢問過你，它在建立你的訊息中未指明名稱的其他新檔案之前也會詢問。「一律」持續到你在此助手的設定中關閉它，或關閉其工作區資料夾為止。`,

### pauseBefore
    EN  pauseBefore: (list: string) => `Earlier in this run: ${list}`,
    zh-Hant  "pauseBefore": (list: string) => `本次執行先前：${list}`,

### pauseBeforeNew
    EN  pauseBeforeNew: (name: string) => `${name} (new)`,
    zh-Hant  "pauseBeforeNew": (name: string) => `${name}（新增）`,

### pauseBeforeChanged
    EN  pauseBeforeChanged: (name: string) => `${name} (changed)`,
    zh-Hant  "pauseBeforeChanged": (name: string) => `${name}（已變更）`,

### pauseBeforeMoved
    EN  pauseBeforeMoved: (name: string) => `${name} (moved)`,
    zh-Hant  "pauseBeforeMoved": (name: string) => `${name}（已移動）`,

### pauseBeforeDenied
    EN  pauseBeforeDenied: (name: string) => `${name} (not allowed)`,
    zh-Hant  "pauseBeforeDenied": (name: string) => `${name}（未允許）`,

### pauseBeforeCalled
    EN  pauseBeforeCalled: (server: string, count: number) => count === 1 ? `${server} (1 call)` : `${server} (${count} calls)`,
    zh-Hant  "pauseBeforeCalled": (server: string, count: number) => `${server}（${count} 次呼叫）`,

### pauseBeforeMore
    EN  pauseBeforeMore: (count: number) => `${count} more`,
    zh-Hant  "pauseBeforeMore": (count: number) => `另外 ${count} 項`,

### pauseThenRounds
    EN  pauseThenRounds: 'The run then stopped without a reply: it used all its tool rounds.',
    zh-Hant  "pauseThenRounds": "隨後執行停止且沒有回覆：已用完所有工具輪次。",

### pauseThenToolErrors
    EN  pauseThenToolErrors: 'The run then stopped without a reply: its tool calls kept failing.',
    zh-Hant  "pauseThenToolErrors": "隨後執行停止且沒有回覆：工具呼叫持續失敗。",

### pauseThenDayLimit
    EN  pauseThenDayLimit: 'The run then stopped without a reply: the daily token limit was reached.',
    zh-Hant  "pauseThenDayLimit": "隨後執行停止且沒有回覆：已達到每日 token 上限。",

### pauseThenTimeout
    EN  pauseThenTimeout: 'The run then stopped without a reply: it reached its time per run.',
    zh-Hant  "pauseThenTimeout": "隨後執行停止且沒有回覆：已達到每次執行時間。",

### pauseThenStopped
    EN  pauseThenStopped: 'The run was then stopped, so there is no reply.',
    zh-Hant  "pauseThenStopped": "隨後執行被停止，因此沒有回覆。",

### pauseThenInterrupted
    EN  pauseThenInterrupted: 'The run was then cut off, so there is no reply. It may have changed other files.',
    zh-Hant  "pauseThenInterrupted": "隨後執行中斷，因此沒有回覆。它可能已變更其他檔案。",

### pauseThenEnded
    EN  pauseThenEnded: 'The run then ended without a reply.',
    zh-Hant  "pauseThenEnded": "隨後執行結束，沒有回覆。",

### cardPauseNote
    EN  cardPauseNote: "The run stops when a file change needs your approval, up to 3 times. It continues and replies after you answer. If you don't answer in time, or an allowed change can't be made, it ends without a reply. Other steps that aren't allowed are skipped and reported.",
    zh-Hant  "cardPauseNote": "當某項檔案變更需要你核准時，執行會停止，最多 3 次。你回答後，它會繼續執行並回覆。如果你未及時回答，或已允許的變更無法進行，執行結束且沒有回覆。其他不被允許的步驟會被略過並回報。",

### cardPauseNoteNoReply
    EN  cardPauseNoteNoReply: "The run stops at the first file change that needs your approval. This model type can't continue after your answer yet, so if you allow it, only that change is made and there is no reply. Other steps that aren't allowed are skipped and reported.",
    zh-Hant  "cardPauseNoteNoReply": "執行會在第一項需要你核准的檔案變更處停止。此模型類型目前還無法在你回答後繼續，因此如果你允許，只進行該變更，且沒有回覆。其他不被允許的步驟會被略過並回報。",

## vi

### pauseContinuing
    EN  pauseContinuing: 'Answered. The run is continuing.',
    vi  "pauseContinuing": "Đã trả lời. Lượt chạy đang tiếp tục.",

### pauseRanAgain
    EN  pauseRanAgain: 'This schedule has run again since.',
    vi  "pauseRanAgain": "Lịch này đã chạy lại kể từ đó.",

### pauseAlwaysNote
    EN  pauseAlwaysNote: (limit: number) => `Allowed changes run without asking, up to ${limit} per run or reply. A scheduled run still asks before it changes program or script files or makes a change without an Undo copy. Once it has asked you, it also asks before it makes another new file that your message doesn't name. "Always" lasts until you turn it off in this assistant's settings or turn off its workspace folder.`,
    vi  "pauseAlwaysNote": (limit: number) => `Các thay đổi được phép sẽ chạy mà không hỏi, tối đa ${limit} lần mỗi lượt chạy hoặc phản hồi. Lượt chạy theo lịch vẫn hỏi trước khi thay đổi tệp chương trình hoặc tập lệnh, hoặc thực hiện thay đổi không có bản sao hoàn tác. Sau khi đã hỏi bạn một lần, nó cũng hỏi trước khi tạo thêm tệp mới mà tin nhắn của bạn không nêu tên. "Luôn" có hiệu lực cho đến khi bạn tắt trong cài đặt của trợ lý này hoặc tắt thư mục không gian làm việc của trợ lý.`,

### pauseBefore
    EN  pauseBefore: (list: string) => `Earlier in this run: ${list}`,
    vi  "pauseBefore": (list: string) => `Trước đó trong lượt chạy này: ${list}`,

### pauseBeforeNew
    EN  pauseBeforeNew: (name: string) => `${name} (new)`,
    vi  "pauseBeforeNew": (name: string) => `${name} (mới)`,

### pauseBeforeChanged
    EN  pauseBeforeChanged: (name: string) => `${name} (changed)`,
    vi  "pauseBeforeChanged": (name: string) => `${name} (đã thay đổi)`,

### pauseBeforeMoved
    EN  pauseBeforeMoved: (name: string) => `${name} (moved)`,
    vi  "pauseBeforeMoved": (name: string) => `${name} (đã di chuyển)`,

### pauseBeforeDenied
    EN  pauseBeforeDenied: (name: string) => `${name} (not allowed)`,
    vi  "pauseBeforeDenied": (name: string) => `${name} (không được phép)`,

### pauseBeforeCalled
    EN  pauseBeforeCalled: (server: string, count: number) => count === 1 ? `${server} (1 call)` : `${server} (${count} calls)`,
    vi  "pauseBeforeCalled": (server: string, count: number) => `${server} (${count} lệnh gọi)`,

### pauseBeforeMore
    EN  pauseBeforeMore: (count: number) => `${count} more`,
    vi  "pauseBeforeMore": (count: number) => `${count} mục khác`,

### pauseThenRounds
    EN  pauseThenRounds: 'The run then stopped without a reply: it used all its tool rounds.',
    vi  "pauseThenRounds": "Sau đó lượt chạy dừng mà không có phản hồi: đã dùng hết số vòng công cụ.",

### pauseThenToolErrors
    EN  pauseThenToolErrors: 'The run then stopped without a reply: its tool calls kept failing.',
    vi  "pauseThenToolErrors": "Sau đó lượt chạy dừng mà không có phản hồi: các lệnh gọi công cụ liên tục không thành công.",

### pauseThenDayLimit
    EN  pauseThenDayLimit: 'The run then stopped without a reply: the daily token limit was reached.',
    vi  "pauseThenDayLimit": "Sau đó lượt chạy dừng mà không có phản hồi: đã đạt giới hạn token hằng ngày.",

### pauseThenTimeout
    EN  pauseThenTimeout: 'The run then stopped without a reply: it reached its time per run.',
    vi  "pauseThenTimeout": "Sau đó lượt chạy dừng mà không có phản hồi: đã đạt thời gian mỗi lượt chạy.",

### pauseThenStopped
    EN  pauseThenStopped: 'The run was then stopped, so there is no reply.',
    vi  "pauseThenStopped": "Sau đó lượt chạy đã bị dừng nên không có phản hồi.",

### pauseThenInterrupted
    EN  pauseThenInterrupted: 'The run was then cut off, so there is no reply. It may have changed other files.',
    vi  "pauseThenInterrupted": "Sau đó lượt chạy bị gián đoạn nên không có phản hồi. Có thể nó đã thay đổi các tệp khác.",

### pauseThenEnded
    EN  pauseThenEnded: 'The run then ended without a reply.',
    vi  "pauseThenEnded": "Sau đó lượt chạy kết thúc mà không có phản hồi.",

### cardPauseNote
    EN  cardPauseNote: "The run stops when a file change needs your approval, up to 3 times. It continues and replies after you answer. If you don't answer in time, or an allowed change can't be made, it ends without a reply. Other steps that aren't allowed are skipped and reported.",
    vi  "cardPauseNote": "Lượt chạy dừng khi một thay đổi tệp cần bạn phê duyệt, tối đa 3 lần. Sau khi bạn trả lời, nó chạy tiếp và phản hồi. Nếu bạn không trả lời kịp hoặc không thể thực hiện thay đổi đã cho phép, lượt chạy kết thúc mà không có phản hồi. Các bước không được phép khác bị bỏ qua và báo cáo.",

### cardPauseNoteNoReply
    EN  cardPauseNoteNoReply: "The run stops at the first file change that needs your approval. This model type can't continue after your answer yet, so if you allow it, only that change is made and there is no reply. Other steps that aren't allowed are skipped and reported.",
    vi  "cardPauseNoteNoReply": "Lượt chạy dừng ở thay đổi tệp đầu tiên cần bạn phê duyệt. Loại mô hình này chưa thể chạy tiếp sau khi bạn trả lời, nên nếu bạn cho phép, chỉ thay đổi đó được thực hiện và không có phản hồi. Các bước không được phép khác bị bỏ qua và báo cáo.",

## de

### pauseContinuing
    EN  pauseContinuing: 'Answered. The run is continuing.',
    de  "pauseContinuing": "Beantwortet. Die Ausführung wird fortgesetzt.",

### pauseRanAgain
    EN  pauseRanAgain: 'This schedule has run again since.',
    de  "pauseRanAgain": "Dieser Zeitplan wurde seitdem erneut ausgeführt.",

### pauseAlwaysNote
    EN  pauseAlwaysNote: (limit: number) => `Allowed changes run without asking, up to ${limit} per run or reply. A scheduled run still asks before it changes program or script files or makes a change without an Undo copy. Once it has asked you, it also asks before it makes another new file that your message doesn't name. "Always" lasts until you turn it off in this assistant's settings or turn off its workspace folder.`,
    de  "pauseAlwaysNote": (limit: number) => `Zugelassene Änderungen werden ohne Nachfrage ausgeführt, höchstens ${limit} pro Ausführung oder Antwort. Eine geplante Ausführung fragt weiterhin nach, bevor sie Programm- oder Skriptdateien ändert oder eine Änderung ohne Rückgängig-Kopie vornimmt. Nachdem sie Sie einmal gefragt hat, fragt sie auch, bevor sie eine weitere neue Datei erstellt, die Ihre Nachricht nicht nennt. "Immer" gilt, bis Sie es in den Einstellungen dieses Assistenten ausschalten oder dessen Arbeitsbereichsordner ausschalten.`,

### pauseBefore
    EN  pauseBefore: (list: string) => `Earlier in this run: ${list}`,
    de  "pauseBefore": (list: string) => `Zuvor in dieser Ausführung: ${list}`,

### pauseBeforeNew
    EN  pauseBeforeNew: (name: string) => `${name} (new)`,
    de  "pauseBeforeNew": (name: string) => `${name} (neu)`,

### pauseBeforeChanged
    EN  pauseBeforeChanged: (name: string) => `${name} (changed)`,
    de  "pauseBeforeChanged": (name: string) => `${name} (geändert)`,

### pauseBeforeMoved
    EN  pauseBeforeMoved: (name: string) => `${name} (moved)`,
    de  "pauseBeforeMoved": (name: string) => `${name} (verschoben)`,

### pauseBeforeDenied
    EN  pauseBeforeDenied: (name: string) => `${name} (not allowed)`,
    de  "pauseBeforeDenied": (name: string) => `${name} (nicht zugelassen)`,

### pauseBeforeCalled
    EN  pauseBeforeCalled: (server: string, count: number) => count === 1 ? `${server} (1 call)` : `${server} (${count} calls)`,
    de  "pauseBeforeCalled": (server: string, count: number) => count === 1 ? `${server} (1 Aufruf)` : `${server} (${count} Aufrufe)`,

### pauseBeforeMore
    EN  pauseBeforeMore: (count: number) => `${count} more`,
    de  "pauseBeforeMore": (count: number) => `${count} weitere`,

### pauseThenRounds
    EN  pauseThenRounds: 'The run then stopped without a reply: it used all its tool rounds.',
    de  "pauseThenRounds": "Die Ausführung hielt danach ohne Antwort an: Alle Tool-Runden waren verbraucht.",

### pauseThenToolErrors
    EN  pauseThenToolErrors: 'The run then stopped without a reply: its tool calls kept failing.',
    de  "pauseThenToolErrors": "Die Ausführung hielt danach ohne Antwort an: Die Tool-Aufrufe sind wiederholt fehlgeschlagen.",

### pauseThenDayLimit
    EN  pauseThenDayLimit: 'The run then stopped without a reply: the daily token limit was reached.',
    de  "pauseThenDayLimit": "Die Ausführung hielt danach ohne Antwort an: Das Tageslimit für Token wurde erreicht.",

### pauseThenTimeout
    EN  pauseThenTimeout: 'The run then stopped without a reply: it reached its time per run.',
    de  "pauseThenTimeout": "Die Ausführung hielt danach ohne Antwort an: Die Zeit pro Ausführung wurde erreicht.",

### pauseThenStopped
    EN  pauseThenStopped: 'The run was then stopped, so there is no reply.',
    de  "pauseThenStopped": "Die Ausführung wurde danach angehalten, daher gibt es keine Antwort.",

### pauseThenInterrupted
    EN  pauseThenInterrupted: 'The run was then cut off, so there is no reply. It may have changed other files.',
    de  "pauseThenInterrupted": "Die Ausführung wurde danach abgebrochen, daher gibt es keine Antwort. Möglicherweise wurden andere Dateien geändert.",

### pauseThenEnded
    EN  pauseThenEnded: 'The run then ended without a reply.',
    de  "pauseThenEnded": "Die Ausführung endete danach ohne Antwort.",

### cardPauseNote
    EN  cardPauseNote: "The run stops when a file change needs your approval, up to 3 times. It continues and replies after you answer. If you don't answer in time, or an allowed change can't be made, it ends without a reply. Other steps that aren't allowed are skipped and reported.",
    de  "cardPauseNote": "Die Ausführung hält an, wenn eine Dateiänderung Ihre Freigabe braucht, bis zu 3-mal. Nach Ihrer Antwort läuft sie weiter und antwortet. Wenn Sie nicht rechtzeitig antworten oder eine zugelassene Änderung nicht vorgenommen werden kann, endet sie ohne Antwort. Andere nicht erlaubte Schritte werden übersprungen und gemeldet.",

### cardPauseNoteNoReply
    EN  cardPauseNoteNoReply: "The run stops at the first file change that needs your approval. This model type can't continue after your answer yet, so if you allow it, only that change is made and there is no reply. Other steps that aren't allowed are skipped and reported.",
    de  "cardPauseNoteNoReply": "Die Ausführung hält bei der ersten Dateiänderung an, die Ihre Freigabe braucht. Dieser Modelltyp kann nach Ihrer Antwort noch nicht weiterlaufen. Wenn Sie die Änderung zulassen, wird daher nur sie vorgenommen, und es gibt keine Antwort. Andere nicht erlaubte Schritte werden übersprungen und gemeldet.",

## es

### pauseContinuing
    EN  pauseContinuing: 'Answered. The run is continuing.',
    es  "pauseContinuing": "Respondido. La ejecución continúa.",

### pauseRanAgain
    EN  pauseRanAgain: 'This schedule has run again since.',
    es  "pauseRanAgain": "Esta programación se ha vuelto a ejecutar desde entonces.",

### pauseAlwaysNote
    EN  pauseAlwaysNote: (limit: number) => `Allowed changes run without asking, up to ${limit} per run or reply. A scheduled run still asks before it changes program or script files or makes a change without an Undo copy. Once it has asked you, it also asks before it makes another new file that your message doesn't name. "Always" lasts until you turn it off in this assistant's settings or turn off its workspace folder.`,
    es  "pauseAlwaysNote": (limit: number) => `Los cambios permitidos se ejecutan sin preguntar, hasta ${limit} por ejecución o respuesta. Una ejecución programada sigue preguntando antes de cambiar archivos de programa o de script, o de hacer un cambio sin copia para deshacer. Una vez que te ha preguntado, también pregunta antes de crear otro archivo nuevo que tu mensaje no nombre. "Siempre" se mantiene hasta que lo desactives en los ajustes de este asistente o desactives su carpeta de espacio de trabajo.`,

### pauseBefore
    EN  pauseBefore: (list: string) => `Earlier in this run: ${list}`,
    es  "pauseBefore": (list: string) => `Antes en esta ejecución: ${list}`,

### pauseBeforeNew
    EN  pauseBeforeNew: (name: string) => `${name} (new)`,
    es  "pauseBeforeNew": (name: string) => `${name} (nuevo)`,

### pauseBeforeChanged
    EN  pauseBeforeChanged: (name: string) => `${name} (changed)`,
    es  "pauseBeforeChanged": (name: string) => `${name} (modificado)`,

### pauseBeforeMoved
    EN  pauseBeforeMoved: (name: string) => `${name} (moved)`,
    es  "pauseBeforeMoved": (name: string) => `${name} (movido)`,

### pauseBeforeDenied
    EN  pauseBeforeDenied: (name: string) => `${name} (not allowed)`,
    es  "pauseBeforeDenied": (name: string) => `${name} (no permitido)`,

### pauseBeforeCalled
    EN  pauseBeforeCalled: (server: string, count: number) => count === 1 ? `${server} (1 call)` : `${server} (${count} calls)`,
    es  "pauseBeforeCalled": (server: string, count: number) => count === 1 ? `${server} (1 llamada)` : `${server} (${count} llamadas)`,

### pauseBeforeMore
    EN  pauseBeforeMore: (count: number) => `${count} more`,
    es  "pauseBeforeMore": (count: number) => `${count} más`,

### pauseThenRounds
    EN  pauseThenRounds: 'The run then stopped without a reply: it used all its tool rounds.',
    es  "pauseThenRounds": "Después, la ejecución se detuvo sin respuesta: usó todas sus rondas de herramientas.",

### pauseThenToolErrors
    EN  pauseThenToolErrors: 'The run then stopped without a reply: its tool calls kept failing.',
    es  "pauseThenToolErrors": "Después, la ejecución se detuvo sin respuesta: sus llamadas a herramientas siguieron fallando.",

### pauseThenDayLimit
    EN  pauseThenDayLimit: 'The run then stopped without a reply: the daily token limit was reached.',
    es  "pauseThenDayLimit": "Después, la ejecución se detuvo sin respuesta: se alcanzó el límite diario de tokens.",

### pauseThenTimeout
    EN  pauseThenTimeout: 'The run then stopped without a reply: it reached its time per run.',
    es  "pauseThenTimeout": "Después, la ejecución se detuvo sin respuesta: alcanzó su tiempo por ejecución.",

### pauseThenStopped
    EN  pauseThenStopped: 'The run was then stopped, so there is no reply.',
    es  "pauseThenStopped": "Después, la ejecución se detuvo, así que no hay respuesta.",

### pauseThenInterrupted
    EN  pauseThenInterrupted: 'The run was then cut off, so there is no reply. It may have changed other files.',
    es  "pauseThenInterrupted": "Después, la ejecución se interrumpió, así que no hay respuesta. Puede que haya cambiado otros archivos.",

### pauseThenEnded
    EN  pauseThenEnded: 'The run then ended without a reply.',
    es  "pauseThenEnded": "Después, la ejecución terminó sin respuesta.",

### cardPauseNote
    EN  cardPauseNote: "The run stops when a file change needs your approval, up to 3 times. It continues and replies after you answer. If you don't answer in time, or an allowed change can't be made, it ends without a reply. Other steps that aren't allowed are skipped and reported.",
    es  "cardPauseNote": "La ejecución se detiene cuando un cambio de archivo necesita tu aprobación, hasta 3 veces. Continúa y responde después de que contestes. Si no contestas a tiempo, o no se puede hacer un cambio permitido, termina sin respuesta. Los demás pasos no permitidos se omiten y se informan.",

### cardPauseNoteNoReply
    EN  cardPauseNoteNoReply: "The run stops at the first file change that needs your approval. This model type can't continue after your answer yet, so if you allow it, only that change is made and there is no reply. Other steps that aren't allowed are skipped and reported.",
    es  "cardPauseNoteNoReply": "La ejecución se detiene en el primer cambio de archivo que necesite tu aprobación. Este tipo de modelo todavía no puede continuar después de tu contestación, así que, si lo permites, solo se hace ese cambio y no hay respuesta. Los demás pasos no permitidos se omiten y se informan.",

## ja

### pauseContinuing
    EN  pauseContinuing: 'Answered. The run is continuing.',
    ja  pauseContinuing: "回答しました。実行を続行しています。",

### pauseRanAgain
    EN  pauseRanAgain: 'This schedule has run again since.',
    ja  pauseRanAgain: "このスケジュールはその後、再び実行されました。",

### pauseAlwaysNote
    EN  pauseAlwaysNote: (limit: number) => `Allowed changes run without asking, up to ${limit} per run or reply. A scheduled run still asks before it changes program or script files or makes a change without an Undo copy. Once it has asked you, it also asks before it makes another new file that your message doesn't name. "Always" lasts until you turn it off in this assistant's settings or turn off its workspace folder.`,
    ja  pauseAlwaysNote: (limit: number) => `許可された変更は確認なしで実行され、1回の実行または返信につき最大${limit}件です。スケジュール実行は、プログラムやスクリプトのファイルを変更する前や、元に戻すコピーのない変更を行う前には引き続き確認します。一度確認した後は、メッセージで名前を指定していない新しいファイルを追加で作成する前にも確認します。「常に」は、このアシスタントの設定でオフにするか、そのワークスペースフォルダーをオフにするまで有効です。`,

### pauseBefore
    EN  pauseBefore: (list: string) => `Earlier in this run: ${list}`,
    ja  pauseBefore: (list: string) => `この実行のこれまで: ${list}`,

### pauseBeforeNew
    EN  pauseBeforeNew: (name: string) => `${name} (new)`,
    ja  pauseBeforeNew: (name: string) => `${name}（新規）`,

### pauseBeforeChanged
    EN  pauseBeforeChanged: (name: string) => `${name} (changed)`,
    ja  pauseBeforeChanged: (name: string) => `${name}（変更）`,

### pauseBeforeMoved
    EN  pauseBeforeMoved: (name: string) => `${name} (moved)`,
    ja  pauseBeforeMoved: (name: string) => `${name}（移動）`,

### pauseBeforeDenied
    EN  pauseBeforeDenied: (name: string) => `${name} (not allowed)`,
    ja  pauseBeforeDenied: (name: string) => `${name}（不許可）`,

### pauseBeforeCalled
    EN  pauseBeforeCalled: (server: string, count: number) => count === 1 ? `${server} (1 call)` : `${server} (${count} calls)`,
    ja  pauseBeforeCalled: (server: string, count: number) => `${server}（呼び出し ${count} 回）`,

### pauseBeforeMore
    EN  pauseBeforeMore: (count: number) => `${count} more`,
    ja  pauseBeforeMore: (count: number) => `他 ${count} 件`,

### pauseThenRounds
    EN  pauseThenRounds: 'The run then stopped without a reply: it used all its tool rounds.',
    ja  pauseThenRounds: "その後、返信なしで実行が停止しました: ツールのラウンドをすべて使い切りました。",

### pauseThenToolErrors
    EN  pauseThenToolErrors: 'The run then stopped without a reply: its tool calls kept failing.',
    ja  pauseThenToolErrors: "その後、返信なしで実行が停止しました: ツール呼び出しが失敗し続けました。",

### pauseThenDayLimit
    EN  pauseThenDayLimit: 'The run then stopped without a reply: the daily token limit was reached.',
    ja  pauseThenDayLimit: "その後、返信なしで実行が停止しました: 1日のトークン上限に達しました。",

### pauseThenTimeout
    EN  pauseThenTimeout: 'The run then stopped without a reply: it reached its time per run.',
    ja  pauseThenTimeout: "その後、返信なしで実行が停止しました: 1回あたりの時間に達しました。",

### pauseThenStopped
    EN  pauseThenStopped: 'The run was then stopped, so there is no reply.',
    ja  pauseThenStopped: "その後、実行が停止されたため、返信はありません。",

### pauseThenInterrupted
    EN  pauseThenInterrupted: 'The run was then cut off, so there is no reply. It may have changed other files.',
    ja  pauseThenInterrupted: "その後、実行が中断されたため、返信はありません。他のファイルが変更されている可能性があります。",

### pauseThenEnded
    EN  pauseThenEnded: 'The run then ended without a reply.',
    ja  pauseThenEnded: "その後、実行は返信なしで終了しました。",

### cardPauseNote
    EN  cardPauseNote: "The run stops when a file change needs your approval, up to 3 times. It continues and replies after you answer. If you don't answer in time, or an allowed change can't be made, it ends without a reply. Other steps that aren't allowed are skipped and reported.",
    ja  cardPauseNote: "ファイル変更に承認が必要になると実行は停止します（最大3回）。回答すると実行を続行して返信します。期限内に回答しない場合や、許可した変更を行えない場合は、返信なしで終了します。許可されていないその他のステップは、スキップして報告されます。",

### cardPauseNoteNoReply
    EN  cardPauseNoteNoReply: "The run stops at the first file change that needs your approval. This model type can't continue after your answer yet, so if you allow it, only that change is made and there is no reply. Other steps that aren't allowed are skipped and reported.",
    ja  cardPauseNoteNoReply: "実行は、承認が必要な最初のファイル変更で停止します。このモデルの種類では、回答後の続行にまだ対応していないため、許可するとその変更だけが行われ、返信はありません。許可されていないその他のステップは、スキップして報告されます。",

## Unsure / flags
- ko: cardPauseNote uses 답장 for "reply" (as the previous ko cardPauseNote did) and 답변 for the person's answer and in pauseThen* (as servicesNotice does). The file mixes both for "reply".
- de: toolApprovalAssistantChangesNote addresses the person as "du", the scheduledRuns block as "Sie". pauseAlwaysNote sits in scheduledRuns and uses "Sie". The older key was not changed (outside assignment).
- es: the person's answer is "contestar" in cardPauseNote* so that it does not collide with "respuesta" (reply).
- All: "another new file" in pauseAlwaysNote is rendered as "further new file"; low risk.
- All: "not allowed" (pauseBeforeDenied) follows the English; it marks a change the person denied.
- cn/zh-Hant/ja: the caller (pauseAnswer.ts, earlierText) joins the list with ", " in every language, so CJK shows a Latin comma. Caller-side composition; not changed.

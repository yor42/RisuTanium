# #2999: Note 9 row, 2026-12-26

Phone 1 (Android 10), Wi-Fi off, synthetic data, a fake server on the PC. Run by a `device-tester`; the coordinator read the result file and server log and looked at two screenshots.

**Build ("test transport").** A debug build of 4ea42e400 with one scratch line changed, signed with the test key. SHA-256 `d58bc0910633023e71767543604c24619dbba44bcb527ff04edd7cc52c5d8eff`. Never committed or published. The change, in `build_request` of `src-tauri/src/streamed_fetch.rs`:

```diff
-        "POST" => client.post(&request.url).body(decode_body(&request.body)?),
+        "POST" => client.post(request.url.replacen("https://api.openai.com/", "http://127.0.0.1:6272/", 1)).body(decode_body(&request.body)?),
```

So the network step used plain HTTP on loopback instead of TLS. Everything before it is the reviewed code.

| Row | Result |
|---|---|
| Foreground | Pass. The text grew about every 0.5 s. Between the two texts the line read "Using tools", then "Waiting for a reply...", for about 0.2 s, and was gone with the next text. That comes from an in-page sampler; no screenshot caught it. Two requests, both streamed, one tool answer. |
| Hidden, streamed, twice | Pass both times. The second request reached the server 19 s after Home and ended 39 s after it. The app came back after 68 s and 69 s, and the reply was already finished: both texts once, one step, same process. The keep-alive service was in the foreground. |
| Restart | Pass on the texts: unchanged, no mark, no new request. No step list shows. The list covers the current run only and is emptied when a conversation is opened, also on main. The step is stored in the same write as the text, which tests check; the stored bytes on the phone were not read. |
| Control, "Simplified tool usage" on | Two unstreamed requests, the second also sent while hidden. The first text is missing from the reply, which is what that setting does. |
| Stop during the first text | Pass. Marked stopped within 1.8 s, text kept, no second request. |

No crash, ANR or process death outside the planned force-stops. One stray input inside the app before the second hidden run (a script error) sent nothing.

Not covered: a Stop while a tool runs (`calculate` is too fast; tests cover it), other Android versions, a real provider.

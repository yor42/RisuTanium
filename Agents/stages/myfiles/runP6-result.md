STATUS: P6 ran (read-only diagnostic). Lease myfiles-phone5; helper start already ran ok by the orchestrator.

Commands: lease-renew granted. One guard call: adbg.mjs ... -- shell dumpsys package io.github.yor42.risutanium, exit 0, 586 lines saved to runP6\dumpsys-pkg.txt (host).

## Verbatim: .MainActivity filters with Scheme "content" or a Path line (Activity Resolver Table, "Schemes: content" section and the others; identical filter ids repeat in several tables)

filter 8d2281b
  Action: "android.intent.action.VIEW"
  Category: "android.intent.category.DEFAULT"
  Scheme: "content"
  Type: "application/octet-stream"
  Type: "application/zip"
  Type: "application/x-zip-compressed"

filter e3d56f6   (listed only under "Schemes: content")
  Action: "android.intent.action.VIEW"
  Category: "android.intent.category.DEFAULT"
  Scheme: "content"
  Authority: "": -1 WILD
  Path: "PatternMatcher{GLOB: .*\.rtb}"

filter 8e12af7   (Non-Data Actions: android.intent.action.VIEW)
  Action: "android.intent.action.VIEW"
  Category: "android.intent.category.DEFAULT"
  Category: "android.intent.category.BROWSABLE"
  Path: "PatternMatcher{GLOB: .*\.risum}"
  Path: "PatternMatcher{GLOB: .*\.risup}"
  Path: "PatternMatcher{GLOB: .*\.charx}"
  Path: "PatternMatcher{GLOB: .*\.byaf}"

filter a5d4bcd
  Action: "android.intent.action.SEND"
  Action: "android.intent.action.SEND_MULTIPLE"
  Action: "android.intent.action.VIEW"
  Category: "android.intent.category.DEFAULT"
  Category: "android.intent.category.BROWSABLE"
  Path: "PatternMatcher{GLOB: .*\.jpg}"
  Path: "PatternMatcher{GLOB: .*\.jpeg}"
  Type: "image/jpeg"

filter 500bd64
  Action: "android.intent.action.SEND"
  Action: "android.intent.action.SEND_MULTIPLE"
  Action: "android.intent.action.VIEW"
  Category: "android.intent.category.DEFAULT"
  Category: "android.intent.category.BROWSABLE"
  Path: "PatternMatcher{GLOB: .*\.png}"
  Type: "image/png"

filter 45fec82
  Action: "android.intent.action.SEND"
  Action: "android.intent.action.SEND_MULTIPLE"
  Action: "android.intent.action.VIEW"
  Category: "android.intent.category.DEFAULT"
  Category: "android.intent.category.BROWSABLE"
  Path: "PatternMatcher{GLOB: .*\.json}"
  Type: "application/json"

Other MainActivity filters (no content scheme, no Path): 9957db8 (SEND) and 544c791 (SEND_MULTIPLE), both with Types octet-stream, zip, x-zip-compressed; 7b5422a (MAIN, LAUNCHER and LEANBACK_LAUNCHER).

## Observations (kept apart from interpretation)
- The installed content+.rtb filter (e3d56f6) shows Authority: "": -1 WILD, that is an empty host with wildcard port, and it has no Type line. The dump shows no host com.sec.android.app.myfiles.FileProvider on it.
- No filter lists the Authority com.sec.android.app.myfiles.FileProvider.
- The earlier probe run (runP3) resolved the same VIEW intent to this activity when the probe catch-all filters were installed.

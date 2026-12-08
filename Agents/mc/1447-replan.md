### MC-9730 — #1447, 2026-12-08: A script call may run for 10 seconds

One script call may run for 10 s of wall-clock time, counted from the call start with engine start-up included. When the time is up, the page terminates the call's Worker. Asked by the #1447 re-plan session; the maintainer chose "10 s per call" over the recommended 5 s.

### MC-9731 — #1447, 2026-12-08: A script call's Lua heap is capped at 32 MiB

The Lua heap of one script call is capped at 32 MiB by an allocator limit inside the Worker. A call that trips the limit ends, and its Worker is terminated. Asked by the #1447 re-plan session; answer "32 MiB (Recommended)". Amended 2026-12-09 (senior-advisor flag 2, answer "Keeps running (Recommended)"). The cap is hard, so an allocation above 32 MiB always fails. A script that catches its own out-of-memory error keeps running under the same memory and 10 s caps. Only an uncaught memory error ends the call. A refused allocation that Lua recovers from does not end it. Amended again 2026-12-09 (Gate 1 round 2 finding N1, answer "128 MiB total (Recommended)"). Because of fragmentation, the Lua heap cap alone does not bound the Worker's wasm memory, which counts against the WebView. A second hard bound therefore caps the Worker's whole wasm linear memory at 128 MiB. The allocator refuses growth past either bound. A script that hits the 128 MiB bound gets a memory error, and only an uncaught one ends the call.

### MC-9732 — #1447, 2026-12-08: Scripts run in every page that has storage, never on a server

Scripts run in every page that has storage: the Android app, Tauri desktop, and a browser on the self-hosted Node server. They always run in the page's own Worker, never in a server process. A plain web page has no storage and so no scripts. Asked by the #1447 re-plan session; answer "Every page with storage (Recommended)".

### MC-9733 — #1447, 2026-12-08: Every call re-checks script consent

Each script call reads the device-local approval store again and compares the hash. If another window or tab edited the script or revoked its approval, the stale page refuses its next call. No cross-tab broadcast is sent, and a call that is already running finishes or hits its caps. This settles Gate 1 E8 of #1270. Asked by the #1447 re-plan session; answer "Re-check at every call (Recommended)".

### MC-9734 — #1447, 2026-12-08: Scripts live in their own workspace config key

A script's source lives under a new top-level `scripts` key in the workspace config, with its own 24 KiB sub-budget. It is not a `hooks` addition and not a library kind. Workspaces are left out of `.bin` exports, so scripts never reach upstream. Library entries come with the later import stage. This settles advisor NI-2 of #1270. Asked by the #1447 re-plan session; answer "Own workspace key (Recommended)".

### MC-9735 — #1447, 2026-12-08: An approved script still asks on every call

Approving a script's source makes the tool callable, and nothing more. It stays a `code-run` tool, so the T2 gate asks on every call: there is no "always" choice and no "allow for this reply". The elevate and server-grant prerequisite is therefore not needed in this ticket. Asked by the #1447 re-plan session; answer "Ask every call (Recommended)". Amended 2026-12-09 (senior-advisor optional question 4, answer "No, name only (Recommended)"): the audit row of a script call names the tool as for any tool and keeps the audit entry shape unchanged; it records no hash.

### MC-9736 — #1447, 2026-12-08: Scripts are approved in workspace settings

Workspace settings get a Scripts section next to Hooks. There the user types or pastes a script and approves it on a screen that shows the full source, the description, the input schema and the tool name. One canonical hash covers all four, and any change voids the approval. An unapproved script, such as one restored from a `.rtb`, is shown as inert with Approve available and is never advertised to the model. Asked by the #1447 re-plan session; answer "Workspace settings screen (Recommended)".

### MC-9737 — #1447, 2026-12-08: v1 runs scripts on the module Worker behind a host that can be replaced

The maintainer asked whether Lua's memory and other resources should be taken out of the WebView's budget. On Android a Worker lives in the WebView renderer process, so its heap counts against the renderer. Version 1 still runs scripts on the module Worker that the spike proved, behind a narrow script-host interface, so that a native out-of-process host can replace it later. That native host is explored separately, under #1619 or a new ticket, and is not designed in #1447. Native Lua on a thread inside the app process was named and set aside, because such a thread cannot be killed. Asked by the #1447 re-plan session; answer "Worker v1, host swappable (Recommended)".

### MC-9738 — #1447, 2026-12-08: An approvals file the build cannot read approves no script

If this build cannot read the device-local script approvals file, no script runs. A file written by a newer build is kept, and Approve tells the user to update the app. A corrupt file can be cleared with "Reset script approvals", which asks for confirmation and then writes an empty file. Only device-local approvals are lost, and the user approves the scripts again. Asked by the #1447 re-plan session (plan item O-1); answer "Approve none; reset if corrupt (Recommended)".

### MC-9739 — #1447, 2026-12-08: Name clashes, Revoke all, removal and Hybrid runs

The plan's items O-2 to O-5, each answered with the recommended option:
- A script whose tool name equals a workspace server tool's name wins. The server tool is skipped and counted in the existing "skipped tools" notice.
- Amended 2026-12-09 (senior-advisor flag 3, answer "Built-in wins, rename (Recommended)"). When a stored script has the name of a built-in tool, including one a later build adds, the built-in wins. The script stays readable and editable, is never offered to the model, and is marked "rename to use", so its source is never lost. A reserved name is never read as corrupt.
- The settings action that revokes all "always" approvals does not touch script approvals, which are managed per script in the Scripts section.
- Removing a script asks for confirmation first, because its source is lost.
- Approved scripts are offered in Hybrid runs that have a workspace, just as workspace servers are.

Asked by the #1447 re-plan session.

# #1732 stage handoff: cold start C (docs-only PR, Refs #1732)

Date 2026-12-11. Base origin/main 89a0d3d53, branch `claude/1732`. No application code changed; no MC entries (no decision).

- Result: `Agents/Findings-2026-12-11-1732-entry-eval.md`. The 300-330 ms entry-module task is mostly native parse/compile of the 6.6 MB eager graph ((program) 55-65% of the window, 0 JS frames in the device profile); real top-level JS is spread over many modules (largest 5 ms unthrottled), so there is no top-level work worth moving.
- No fix built: the only candidates (katex, postcss-selector-parser, yaml) sit on the chat renderer path and give about 8-10% of the task. G1-G3 in the findings are unfiled; the maintainer is asked before any starts.
- Device: none used (desktop Chrome profile with the CPU profiler started before navigation; device profiles of #1731 reused).

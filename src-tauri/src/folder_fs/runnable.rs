//! The native name twin of the page's `folderRunnable`: whether a leaf names something a
//! machine can run. An automatic create (`folder_write` with `auto`) is refused for such
//! a leaf, so no runnable file is made without a card.
//!
//! Only the name rule has a twin here; the execute-bit and `#!` rules of the page stay
//! on the page. Both twins read `folder-runnable-cases.json`, so a list or rule that
//! drifts on one side fails a test.

/// The runnable extensions, lower case with their dot: a copy of the page's table.
pub(crate) const RUNNABLE_EXTENSIONS: &[&str] = &[
    ".exe", ".com", ".scr", ".pif", ".msi", ".msp", ".msix", ".appx", ".appxbundle", ".cpl", ".dll", ".sys", ".jar", ".apk",
    ".app", ".dmg", ".pkg", ".deb", ".rpm", ".appimage", ".run",
    ".bat", ".cmd", ".ps1", ".psm1", ".psd1", ".ps1xml", ".vbs", ".vbe", ".js", ".jse", ".mjs", ".cjs", ".wsf", ".wsh", ".hta",
    ".sh", ".bash", ".zsh", ".fish", ".ksh", ".csh", ".py", ".pyw", ".pyz", ".rb", ".pl", ".php", ".lua", ".command", ".reg",
    ".inf", ".scf", ".msc", ".application",
    ".lnk", ".url", ".desktop", ".webloc", ".appref-ms", ".website",
    ".ws", ".wsc", ".sct", ".vb", ".msh", ".jnlp", ".xll",
];

/// Whether `leaf` names something runnable: it holds `:`, or its last extension, after
/// the case fold and with trailing dots and spaces dropped, is listed. A leading dot
/// counts as an extension start, so `.sh` is runnable and `sh` is not.
pub(crate) fn runnable_name(leaf: &str) -> bool {
    if leaf.contains(':') {
        return true;
    }
    let folded = leaf.to_lowercase();
    let trimmed = folded.trim_end_matches(['.', ' ']);
    trimmed.rfind('.').is_some_and(|dot| RUNNABLE_EXTENSIONS.contains(&&trimmed[dot..]))
}

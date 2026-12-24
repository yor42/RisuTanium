# #2886 orchestrator amendments to plan-v1 (binding; answer each met / not met / amendment requested)

C1. Comparable storage example is `irisEnabled` (rapidCbsEngine's MC-15704 is superseded by MC-15956/15972). Authority for the silent `.bin` leave-out and the settings-only `.rtb` exclusion is MC-16211 (maintainer answer), not the opt-in statement. MC-16212: nothing quieter while off.
C2. In PluginSettings.v21.svelte.test.ts, scope BOTH page-wide input queries (controlCount and the "opened 3.0 row ... still renders them" `input >= 1`) to the plugin list box.
C3. Pin I7: a test line asserting `allowedDbKeys` does not contain 'pluginSlowNotice' (find where other fork-only keys have this guard).
C4. Also run PluginSettings.valueNames as an unchanged guard.
C5. T5 asserts the stored `true` before the import.

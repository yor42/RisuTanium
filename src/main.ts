import { MEASURE } from "./ts/process/memory/measureFlag";
import { bootMark } from "./ts/bootMarks";
import "./ts/polyfill";
import "./ts/corejsTargeted"
import "./ts/storage/database.svelte"
import App from "./App.svelte";
import { loadData } from "./ts/bootstrap";
import { initHotkey } from "./ts/hotkey";
import { preLoadCheck } from "./preload";
import { startKeepAliveService } from "./ts/android/keepAliveService";
import { flushPageBeforeLeaving, startSaveOnHide } from "./ts/process/saveOnHide";
import { mount } from "svelte";
import { installBackGuard } from "./ts/backHandlers";
import { installBrowserBack, shouldInstallBrowserBack } from "./ts/browserBack";
import { isIOS, isMobile, isNodeServer, isTauri } from "./ts/platform";
import QuitPill from "./lib/Nexus/pattern/QuitPill.svelte";
import { hideQuitPill, showQuitPill } from "./ts/quitPill.svelte";
import { registerStore2Boot } from "./ts/storage/store2/bootActive";
import { dispatchStore2Boot } from "./ts/storage/store2/bootDispatch";
import { markerOwnerProbeFor } from "./ts/storage/store2/abandonedMarker";
import { createProductionBootUi } from "./ts/storage/store2/ui/productionBootUi";
import { runnerDispatchDeps } from "./ts/storage/store2/ui/runnerBootUi";
import { installMotionPrefs } from "./ts/chatShell/motionPrefs.svelte";
import { installCardAnimationVisibilityHold } from "./ts/gui/cardAnimationHold";
import { installTauriLinkRouter } from "./ts/tauriLinkRouter";
import { installPreloadErrorAlert } from "./ts/preloadErrorAlert";
import { installRunnerDialogs, installRunnerHooks, isRunnerPage } from "./ts/process/utility/schedules/runnerPage";
import { setHeadlessPrompts } from "./ts/alertPrompts";

// The runner page has no one to answer a native dialog: they are replaced before anything can raise one.
if (isRunnerPage()) installRunnerDialogs(window)
installPreloadErrorAlert(window, (message) => alert(message));
// The device's low-power and reduced-motion marks are on the root before anything paints.
installMotionPrefs()
// Card animations are held while the page is hidden.
installCardAnimationVisibilityHold()
// On Tauri, external links open through the app's scoped opener; the shell plugin's own click listener is neutralised.
installTauriLinkRouter()

if (MEASURE) bootMark('main-body-start')
preLoadCheck()
let app = mount(App, {
    target: document.getElementById("app"),
});
// A second root, so the quit pill's live region is mounted for the page's whole life without touching the app root.
mount(QuitPill, { target: document.body });
installBackGuard({
    showToast: showQuitPill,
    hideToast: hideQuitPill,
    flush: flushPageBeforeLeaving,
})
// A phone browser has no Back hook, so the page's history entries stand in for it.
if (shouldInstallBrowserBack({ isNodeServer, isTauri, isMobile, isIOS: isIOS(), isRunner: isRunnerPage() })) installBrowserBack()
// The import flow is loaded on first use: a boot that never imports does not load the backup code.
registerStore2Boot((env) => dispatchStore2Boot(env, isRunnerPage() ? runnerDispatchDeps() : {
    ui: createProductionBootUi(),
    markerOwnerProbe: (kind) => markerOwnerProbeFor(kind),
    importBackup: async (target) => (await import("./ts/drive/backuplocal")).loadBackupAtBoot(target),
}))
if (MEASURE) bootMark('app-mounted')
// The runner hooks and the headless prompts are in place before loadData starts its first request.
if (isRunnerPage()) installRunnerHooks({ headlessPrompts: setHeadlessPrompts })
loadData()
initHotkey()
startKeepAliveService()
startSaveOnHide()
document.getElementById('preloading').remove()
if (MEASURE) bootMark('main-body-end')

export default app;
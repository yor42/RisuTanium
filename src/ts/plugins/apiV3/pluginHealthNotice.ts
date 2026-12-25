import { language } from "src/lang";
import { dismissUndo, postUndoToast } from "src/ts/toast/toastHost.svelte";
import { WARNING_COOLDOWN_MS, type HeartbeatEvent } from "./pluginWatchdog";

/** How long the warning stays on screen with its stop action. */
const SLOW_NOTICE_MS = 10_000;

const slowNoticeId = (pluginName: string) => `plugin-slow:${pluginName}`;

/** The text of the slow-plugin warning, from the shipped language table. */
export function slowPluginWarning(pluginName: string): string {
    return language.pluginsPage.slowWarning.replace('{name}', pluginName);
}

/** Removes the warning of a plugin that no longer runs, so its stop action cannot report on a stopped plugin. */
export function dismissSlowPluginNotice(pluginName: string): void {
    dismissUndo(slowNoticeId(pluginName));
}

/**
 * Builds the heartbeat listener of one plugin: it shows a toast naming the plugin, with an action that calls `stop`,
 * when the plugin turns slow, at most once per `WARNING_COOLDOWN_MS`. The plugin keeps running unless the action is
 * pressed.
 */
export function pluginHealthNotifier(pluginName: string, stop: () => Promise<void>, now: () => number = () => Date.now()): (event: HeartbeatEvent) => void {
    let lastWarnedAt = -Infinity;
    return (event) => {
        if (event.state !== 'slow') return;
        const t = now();
        if (t - lastWarnedAt < WARNING_COOLDOWN_MS) return;
        lastWarnedAt = t;
        const actionId = slowNoticeId(pluginName);
        dismissUndo(actionId);
        postUndoToast({
            text: slowPluginWarning(pluginName),
            actionLabel: language.pluginsPage.slowStop,
            durationMs: SLOW_NOTICE_MS,
            action: {
                id: actionId,
                failedText: language.pluginsPage.slowStopFailed,
                run: async () => {
                    await stop();
                    return { ok: true, text: language.pluginsPage.slowStopped.replace('{name}', () => pluginName) };
                },
            },
        });
    };
}

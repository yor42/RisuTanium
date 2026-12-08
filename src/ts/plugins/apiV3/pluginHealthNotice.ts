import { language } from "src/lang";
import { alertToast } from "src/ts/alert";
import { WARNING_COOLDOWN_MS, type HeartbeatEvent } from "./pluginWatchdog";

/** The text of the slow-plugin warning, from the shipped language table. */
export function slowPluginWarning(pluginName: string): string {
    return language.pluginsPage.slowWarning.replace('{name}', pluginName);
}

/**
 * Builds the heartbeat listener of one plugin: it shows a toast naming the plugin when the plugin turns slow, at most
 * once per `WARNING_COOLDOWN_MS`. The plugin keeps running.
 */
export function pluginHealthNotifier(pluginName: string, now: () => number = () => Date.now()): (event: HeartbeatEvent) => void {
    let lastWarnedAt = -Infinity;
    return (event) => {
        if (event.state !== 'slow') return;
        const t = now();
        if (t - lastWarnedAt < WARNING_COOLDOWN_MS) return;
        lastWarnedAt = t;
        alertToast(slowPluginWarning(pluginName));
    };
}

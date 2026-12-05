import { language } from '../../../lang'
import type { TaskToastPresenter } from '../../../ts/alertTask.svelte'
import type { TaskToastAnnouncement, TaskToastContent, TaskToastPhase, ToastHost } from '../../../ts/toast/toastHost.svelte'
import { joinDataLine } from './dataLine'
import { afterFrameSettle } from './patternFocus'
import { taskAnnouncement, taskToastContent, taskToastPhase, type TaskLabels, type TaskView } from './taskProgress'

export function buildTaskLabels(): TaskLabels {
    return {
        stepOf: language.patternTaskStepOf,
        fileOf: language.patternTaskFileOf,
        count: language.patternTaskCount,
        countFound: language.patternTaskCountFound,
        bytes: language.patternTaskBytes,
        cancelling: language.patternTaskCancelling,
        cancelledHeadline: language.patternTaskCancelled,
        skippedTitle: language.patternTaskSkippedTitle,
        dataLine: (failure) => {
            const base = failure.dataState === 'same'
                ? language.patternTaskDataSame
                : failure.dataState === 'partial'
                    ? language.patternTaskDataPartial(failure.kept ?? 0, failure.failed ?? 0)
                    : language.patternTaskDataUnknown
            return joinDataLine(base, failure.detail)
        },
    }
}

function toastContent(view: TaskView, labels: TaskLabels): TaskToastContent {
    const phase = taskToastPhase(view)
    return {
        ...taskToastContent(view, labels),
        phase,
        openLabel: phase === 'running' ? language.patternTaskToastOpen : language.patternTaskToastResult,
    }
}

/**
 * What is spoken when a task ends: the headline, then the first line of its result (the skipped count or a notice), so a
 * clean finish with a note is not silent. A failure speaks its headline alone, assertively. Later result lines are not read.
 */
function endAnnouncement(view: TaskView, content: TaskToastContent, labels: TaskLabels): TaskToastAnnouncement {
    if (view.state === 'failed') return { text: taskAnnouncement(view, labels), assertive: true }
    return { text: content.line ? `${content.title}. ${content.line}` : content.title }
}

/**
 * Maps a backgrounded task's view to its toast and decides what is spoken: once when the task goes to the background and
 * once when it leaves `running`. Step and progress changes are never announced. The backgrounding notice is written a
 * frame and the settle after the post, because the focus return that comes with backgrounding is spoken first and would
 * cut a text written in the same turn; a task that has left `running`, or ended, by then gets no notice.
 */
export function createTaskToastPresenter(host: ToastHost): TaskToastPresenter {
    const phases = new Map<number, TaskToastPhase>()
    const latest = new Map<number, TaskToastContent>()
    const pendingNotice = new Map<number, () => void>()
    function forget(id: number): void {
        phases.delete(id)
        latest.delete(id)
        pendingNotice.get(id)?.()
        pendingNotice.delete(id)
    }
    return {
        post(view, on) {
            const labels = buildTaskLabels()
            const content = toastContent(view, labels)
            const id = host.postTask({
                ...content,
                onOpen: on.open,
                onEnd: () => {
                    forget(id)
                    on.end()
                },
            })
            phases.set(id, content.phase)
            latest.set(id, content)
            pendingNotice.set(id, afterFrameSettle(() => {
                pendingNotice.delete(id)
                const current = latest.get(id)
                if (current !== undefined && phases.get(id) === 'running') {
                    host.updateTask(id, current, { text: language.patternTaskBackgrounded(view.title) })
                }
            }))
            return id
        },
        update(id, view) {
            const labels = buildTaskLabels()
            const content = toastContent(view, labels)
            const before = phases.get(id)
            phases.set(id, content.phase)
            latest.set(id, content)
            const leftRunning = before === 'running' && content.phase !== 'running'
            host.updateTask(id, content, leftRunning ? endAnnouncement(view, content, labels) : undefined)
        },
        end(id, opts) {
            forget(id)
            host.endTask(id, opts)
        },
    }
}

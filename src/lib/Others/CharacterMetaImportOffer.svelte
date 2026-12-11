<script lang="ts">
    import { flushSync, onDestroy } from "svelte";
    import { language } from "src/lang";
    import { alertToast } from "src/ts/alert";
    import { charMetaEntry } from "src/ts/characterMeta";
    import { requestSaveNow, saveAsset } from "src/ts/globalApi.svelte";
    import type { ImportThumbDeps } from "src/ts/pluginImport/cmv5";
    import type { OfferState } from "src/ts/pluginImport/offer";
    import { DBState } from "src/ts/stores.svelte";
    import { postUndoToast } from "src/ts/toast/toastHost.svelte";

    interface Props {
        chaId: string;
        // Stores the text typed so far, so the import never replaces it.
        commitTyped: () => void;
        // Shows the memo now stored in the text field.
        onMemo: (text: string) => void;
        thumbDeps?: ImportThumbDeps;
    }

    let { chaId, commitTyped, onMemo, thumbDeps }: Props = $props();

    // The import cores load on use: an offer that cannot load shows nothing and never breaks the dialog.
    async function answerOf(id: string): Promise<OfferState> {
        let offerModule: typeof import("src/ts/pluginImport/offer");
        try {
            offerModule = await import("src/ts/pluginImport/offer");
        } catch {
            return "hidden";
        }
        return offerModule.offerState("cmv5", { kind: "character", chaId: id });
    }

    let offer: OfferState = $state("hidden");
    let working = $state(false);
    let unmounted = false;
    // An answer for a character the dialog no longer shows is dropped.
    let token = 0;

    $effect(() => {
        const id = chaId;
        const mine = ++token;
        void answerOf(id).then((state) => {
            if (mine === token && !unmounted) {
                offer = state;
            }
        });
    });
    onDestroy(() => {
        unmounted = true;
    });

    async function importNow(): Promise<void> {
        if (working) {
            return;
        }
        working = true;
        const id = chaId;
        const memos: [string, string][] = [];
        const thumbs: [string, string][] = [];
        try {
            const { applyMemoImport, importThumb, planMemoImport, readCmv5 } = await import("src/ts/pluginImport/cmv5");
            const { pageThumbDeps } = await import("src/ts/characterMetaThumb");
            commitTyped();
            const read = await readCmv5();
            if (!("error" in read)) {
                if (read.memos instanceof Map) {
                    const text = read.memos.get(id);
                    if (text !== undefined) {
                        const plan = planMemoImport(DBState.db, new Map([[id, text]]));
                        const applied = plan.unreadable ? null : applyMemoImport(DBState.db, plan);
                        if (applied !== null && applied.status !== "unreadable") {
                            memos.push(...applied.written);
                        }
                    }
                }
                if (memos.length > 0) {
                    onMemo(memos[0][1]);
                    flushSync();
                    requestSaveNow();
                }
                const data = read.thumbs instanceof Map ? read.thumbs.get(id) ?? "" : "";
                if (data !== "") {
                    const base = thumbDeps ?? { ...pageThumbDeps, save: (bytes: Uint8Array) => saveAsset(bytes, "", "thumb.jpg") };
                    let saved = "";
                    const deps: ImportThumbDeps = { ...base, save: async (bytes) => { saved = await base.save(bytes); return saved; } };
                    if (await importThumb(() => DBState.db, id, data, deps, new AbortController().signal) === "written") {
                        thumbs.push([id, saved]);
                        flushSync();
                        requestSaveNow();
                    }
                }
            }
        } finally {
            working = false;
        }
        if (memos.length === 0 && thumbs.length === 0) {
            alertToast(language.pluginImportNothing);
        } else {
            postUndoToast({
                text: language.pluginImportOfferDoneCmv5(memos.length, thumbs.length),
                actionLabel: language.uiCommon.undo,
                action: {
                    id: "plugin-import-offer",
                    failedText: language.pluginImportUndoFailed,
                    run: async () => {
                        const { undoAction } = await import("src/ts/pluginImport/undo");
                        const outcome = await undoAction({ memos, thumbs, done: [], folders: [] }).run();
                        if (!unmounted) {
                            onMemo(charMetaEntry(DBState.db, id)?.memo ?? "");
                        }
                        return outcome;
                    },
                },
            });
        }
        offer = await answerOf(id);
    }

    async function notNow(): Promise<void> {
        offer = "hidden";
        try {
            (await import("src/ts/pluginImport/offer")).dismiss("cmv5");
        } catch {
            // Nothing to record: the offer stays hidden for this visit.
        }
    }
</script>

{#if offer !== "hidden"}
    <div class="flex flex-wrap items-center gap-2 rounded-lg border border-darkborderc p-2">
        <p class="min-w-0 flex-1 text-sm text-textcolor2">{language.pluginImportOfferCmv5}</p>
        <button
            type="button"
            class="risu-focus-ring min-h-11 min-w-11 rounded-lg border border-darkborderc px-4 text-sm text-textcolor hover:bg-darkbutton disabled:opacity-50"
            disabled={working}
            onclick={() => void importNow()}
        >
            {language.pluginImportOfferImport}
        </button>
        <button
            type="button"
            class="risu-focus-ring min-h-11 min-w-11 rounded-lg border border-darkborderc px-4 text-sm text-textcolor hover:bg-darkbutton disabled:opacity-50"
            disabled={working}
            onclick={() => void notNow()}
        >
            {language.pluginImportOfferNotNow}
        </button>
    </div>
{/if}

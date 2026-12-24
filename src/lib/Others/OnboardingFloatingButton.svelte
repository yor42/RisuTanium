<script lang="ts">
    import { CompassIcon } from "@lucide/svelte";
    import { untrack } from "svelte";
    import { language } from "src/lang";
    import { ReloadGUIPointer } from "src/ts/stores.svelte";
    import type { character, CharacterOnboarding } from "src/ts/storage/database.svelte";
    import { parseOnboardingHTML } from "src/ts/parser/parser.svelte";
    import { createCoalescedRender } from "src/ts/onboardingRender";

    interface Props {
        char: character;
        onboarding: CharacterOnboarding;
        onclick: () => void;
        /** Classes of the default button, so each surface keeps its own floating-action style. */
        buttonClass?: string;
    }

    let { char, onboarding, onclick, buttonClass = '' }: Props = $props();

    const customHTML = $derived(onboarding.floatingButtonHTML?.trim() ?? '');

    let renderedHTML = $state('');
    let renderSeq = 0;

    // The current chat's variables can change on every live write of an open onboarding, so re-renders are throttled:
    // at most one parse per interval plus one trailing parse that sees the latest values.
    const renderer = createCoalescedRender({ run: renderButton, minIntervalMs: 250 });

    $effect(() => {
        const html = customHTML;
        const targetChar = char;
        const chat = targetChar?.chats?.[targetChar.chatPage];
        // Tracked reads: the done mark, the GUI reload pointer and every variable of the chat (shallow).
        void chat?.onboardingDone;
        void $ReloadGUIPointer;
        if (chat?.scriptstate) {
            for (const key of Object.keys(chat.scriptstate)) {
                void chat.scriptstate[key];
            }
        }
        if (!html || !targetChar) {
            renderedHTML = '';
            return;
        }
        renderer.request();
    });

    $effect(() => () => renderer.dispose());

    async function renderButton() {
        const html = untrack(() => customHTML);
        const targetChar = untrack(() => char);
        if (!html || !targetChar) {
            return;
        }
        const seq = ++renderSeq;
        try {
            const nextHTML = await parseOnboardingHTML(html, targetChar);
            if (seq !== renderSeq) {
                return;
            }
            renderedHTML = nextHTML;
        } catch (error) {
            console.error('onboarding floating button render failed', error);
        }
    }
</script>

{#if customHTML}
    <div
        class="chattext max-w-[260px] max-h-[160px] overflow-hidden cursor-pointer"
        role="button"
        tabindex="0"
        title={onboarding.title || language.charOnboarding}
        aria-label={onboarding.title || language.charOnboarding}
        onclick={onclick}
        onkeydown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onclick();
            }
        }}
    >
        {@html renderedHTML}
    </div>
{:else}
    <button
        class={buttonClass || 'bg-darkbutton text-textcolor border border-darkborderc px-4 py-2 rounded-full shadow-lg flex items-center gap-2 hover:bg-selected transition-colors'}
        title={onboarding.title || language.charOnboarding}
        aria-label={onboarding.title || language.charOnboarding}
        onclick={onclick}
    >
        <CompassIcon size={20} aria-hidden="true" />
    </button>
{/if}

<script module lang="ts">
    const DRAWN = ['origin-navy', 'banana-cocoa', 'scratch-white', 'office-sheet', 'terran-eclipse', 'aqua-halo', 'elemental-ivory'] as const

    /** True when a built-in has its own drawn thumbnail; any other slug keeps the generated tile. */
    export function hasBuiltinThumb(slug: string): boolean {
        return (DRAWN as readonly string[]).includes(slug)
    }
</script>

<script lang="ts">
    /**
     * The picker tile of a built-in pack: a miniature of the chat screen in that pack's own palette and shapes. The colours
     * are the pack's, not the app's, so the tile looks the same under either app scheme. The ground rect is the pack's
     * secondary colour, as on the generated tile.
     */
    let { slug }: { slug: string } = $props()

    // Gradient ids are document-global, so each instance gets its own.
    const uid = $props.id()
    const skyId = `thumb-sky-${uid}`
    // Handwriting: one wave per 8 units, a line of n waves drawn from x 20 at height y.
    function scribble(y: number, waves: number): string {
        return `M20 ${y}q4-1.6 8 0` + 't8 0'.repeat(waves - 1)
    }
    const RULER = Array.from({ length: 19 }, (_, i) => ({ x: 12 + 4 * i, top: i % 6 === 0 ? 14 : i % 3 === 0 ? 16 : 16.5 }))
</script>

<svg viewBox="0 0 96 96" class="w-full h-full block" aria-hidden="true" style="forced-color-adjust:none" data-part="theme-pack-tile" data-thumb={slug}>
    {#if slug === 'origin-navy'}
        <rect width="96" height="96" fill="#21222c" data-part="tile-ground" />
        <rect width="96" height="16" fill="#282a36" />
        <rect y="15.5" width="96" height="1" fill="#7482b8" />
        <circle cx="9" cy="8" r="4" fill="#44475a" stroke="#8be9fd" stroke-width="1" />
        <rect x="17" y="6.5" width="26" height="3" rx="1.5" fill="#f8f8f2" />
        <circle cx="81" cy="8" r="1.6" fill="#9aa5c8" />
        <circle cx="87" cy="8" r="1.6" fill="#9aa5c8" />
        <circle cx="9" cy="27" r="4" fill="#6272a4" />
        <rect x="17" y="21" width="16" height="2.5" rx="1.25" fill="#ffb86c" />
        <rect x="17" y="26" width="62" height="21" rx="4" fill="#282a36" stroke="#7482b8" stroke-width="0.9" />
        <rect x="21" y="30" width="50" height="2.4" rx="1.2" fill="#c3c9de" />
        <rect x="21" y="35" width="42" height="2.4" rx="1.2" fill="#c3c9de" />
        <rect x="21" y="40" width="10" height="2.4" rx="1.2" fill="#bd93f9" />
        <rect x="33" y="40" width="24" height="2.4" rx="1.2" fill="#9aa5c8" />
        <rect x="38" y="53" width="52" height="14" rx="4" fill="#44475a" />
        <path d="M42 53a4 4 0 0 0-4 4v6a4 4 0 0 0 4 4" fill="none" stroke="#8be9fd" stroke-width="1.6" />
        <rect x="44" y="58.8" width="36" height="2.4" rx="1.2" fill="#f8f8f2" />
        <rect y="76" width="96" height="20" fill="#282a36" />
        <rect y="75.5" width="96" height="1" fill="#7482b8" />
        <path data-tile="tab" d="M0 68h22l8 8H0z" fill="#21222c" /><path d="M0 68h22l8 8" fill="none" stroke="#8be9fd" stroke-width="1.2" /><rect x="4" y="71" width="12" height="2" rx="1" fill="#f8f8f2" /><path d="M18.5 72.2l1.6-1.6 1.6 1.6" fill="none" stroke="#f8f8f2" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round" />
        <rect x="6.4" y="80.4" width="11.2" height="11.2" rx="3.6" fill="#33374c" stroke="#7482b8" stroke-width="0.9" />
        <path data-tile="plus" d="M9.6 86h4.8m-2.4-2.4v4.8" fill="none" stroke="#8be9fd" stroke-width="1.3" stroke-linecap="round" />
        <rect x="21" y="80" width="49" height="12" rx="5" fill="#21222c" stroke="#7482b8" stroke-width="0.9" />
        <rect x="25" y="85.8" width="22" height="2.4" rx="1.2" fill="#9aa5c8" />
        <rect x="74" y="80" width="16" height="12" rx="4" fill="#8be9fd" />
        <g data-tile="send" transform="translate(78.6 82.6) scale(0.285)" fill="none" stroke="#21222c" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.714 3.048a.498.498 0 0 0-.683.627l2.843 7.627a2 2 0 0 1 0 1.396l-2.842 7.627a.498.498 0 0 0 .682.627l18-8.5a.5.5 0 0 0 0-.904z" /><path d="M6 12h16" /></g>
    {:else if slug === 'banana-cocoa'}
        <rect width="96" height="96" fill="#bccedd" data-part="tile-ground" />
        <path d="M7 8.5l3.5-3.5M7 8.5l3.5 3.5" fill="none" stroke="#3B2A20" stroke-width="1.4" stroke-linecap="round" />
        <rect x="15" y="7" width="26" height="3" rx="1.5" fill="#3B2A20" />
        <circle cx="82" cy="8.5" r="2.6" fill="none" stroke="#3B2A20" stroke-width="1.2" />
        <path d="M84 10.5l2 2" stroke="#3B2A20" stroke-width="1.2" stroke-linecap="round" />
        <!-- The partner's squircle avatar sits above its bubble, beside the name line. -->
        <rect x="6" y="17" width="10" height="10" rx="3.8" fill="#FFFFFF" />
        <circle cx="9.6" cy="21.4" r="0.8" fill="#3B2A20" />
        <circle cx="12.4" cy="21.4" r="0.8" fill="#3B2A20" />
        <rect x="19" y="20.4" width="14" height="2.4" rx="1.2" fill="#3B2A20" />
        <!-- The first bubble of a run has one small corner as its tail: top left for the partner, top right for the user. -->
        <path d="M10 31h44a7 7 0 0 1 7 7v1a7 7 0 0 1-7 7h-43a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z" fill="#FFFFFF" />
        <rect x="14" y="36.8" width="36" height="2.4" rx="1.2" fill="#3B2A20" />
        <rect x="14" y="41.2" width="22" height="2.4" rx="1.2" fill="#3B2A20" />
        <path d="M46 55h42a2 2 0 0 1 2 2v6a7 7 0 0 1-7 7h-37a7 7 0 0 1-7-7v0a7 7 0 0 1 7-7z" fill="#FFE14D" />
        <rect x="50" y="61.8" width="32" height="2.4" rx="1.2" fill="#3B2A20" />
        <rect y="76" width="96" height="20" fill="#bccedd" />
        <rect y="75.5" width="96" height="1" fill="#e6e0d0" />
        <path data-tile="tab" d="M0 68h22l8 8H0z" fill="#bccedd" /><path d="M0 68h22l8 8" fill="none" stroke="#6b4a3a" stroke-width="1.2" /><rect x="4" y="71" width="12" height="2" rx="1" fill="#3B2A20" /><path d="M18.5 72.2l1.6-1.6 1.6 1.6" fill="none" stroke="#3B2A20" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="12" cy="86" r="6" fill="#F0F0EE" />
        <path data-tile="plus" d="M9.6 86h4.8m-2.4-2.4v4.8" fill="none" stroke="#3B2A20" stroke-width="1.3" stroke-linecap="round" />
        <rect x="21" y="80" width="49" height="12" rx="6" fill="#F0F0EE" stroke="rgb(59 42 32 / 0.55)" stroke-width="0.8" />
        <rect x="26" y="85.8" width="20" height="2.4" rx="1.2" fill="#9aa1ad" />
        <circle cx="82" cy="86" r="6" fill="#FFE14D" />
        <g data-tile="send" transform="translate(78.6 82.6) scale(0.285)" fill="none" stroke="#3B2A20" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.714 3.048a.498.498 0 0 0-.683.627l2.843 7.627a2 2 0 0 1 0 1.396l-2.842 7.627a.498.498 0 0 0 .682.627l18-8.5a.5.5 0 0 0 0-.904z" /><path d="M6 12h16" /></g>
    {:else if slug === 'scratch-white'}
        <rect width="96" height="96" fill="#fdfdfa" data-part="tile-ground" />
        <rect width="96" height="15" fill="#f6f6f1" />
        <path d="M17 6.5q5-2 10 0t10 0t8 0" fill="none" stroke="#2b2e34" stroke-width="1.6" stroke-linecap="round" />
        <line x1="0" y1="15.5" x2="96" y2="15.5" stroke="rgb(43 46 52 / 0.55)" stroke-width="1.2" stroke-dasharray="3 2" />
        <line x1="15" y1="16" x2="15" y2="77" stroke="#f0a8a6" stroke-width="1.3" />
        <circle cx="7" cy="31" r="2.6" fill="#e4e4de" />
        <circle cx="7" cy="61" r="2.6" fill="#e4e4de" />
        <g fill="none" stroke-linecap="round">
            <path d={scribble(24, 6)} stroke="#2b2e34" stroke-width="1.3" />
            <path d={scribble(30, 5)} stroke="#2b2e34" stroke-width="1.3" />
            <path d={scribble(43, 5)} stroke="#1f4aa8" stroke-width="1.4" />
            <path d={scribble(49, 3)} stroke="#1f4aa8" stroke-width="1.4" />
            <path d={scribble(62, 7)} stroke="#2b2e34" stroke-width="1.3" />
            <path d={scribble(68, 3)} stroke="#2b2e34" stroke-width="1.3" />
        </g>
        <g stroke="#b9cfe9" stroke-width="0.9">
            <line x1="0" y1="36" x2="96" y2="36" />
            <line x1="0" y1="55" x2="96" y2="55" />
            <line x1="0" y1="72" x2="96" y2="72" />
        </g>
        <line x1="0" y1="78" x2="96" y2="78" stroke="rgb(43 46 52 / 0.55)" stroke-width="1.2" stroke-dasharray="3 2" />
        <path data-tile="tab" d="M0 70h22l8 8H0z" fill="#fdfdfa" /><path d="M0 70h22l8 8" fill="none" stroke="#1f4aa8" stroke-width="1.2" /><rect x="4" y="73" width="12" height="2" rx="1" fill="#2b2e34" /><path d="M18.5 74.2l1.6-1.6 1.6 1.6" fill="none" stroke="#2b2e34" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round" />
        <rect x="6.4" y="81.4" width="11.2" height="11.2" rx="2" fill="none" stroke="rgb(43 46 52 / 0.55)" stroke-width="0.9" />
        <path data-tile="plus" d="M9.6 87h4.8m-2.4-2.4v4.8" fill="none" stroke="#2b2e34" stroke-width="1.3" stroke-linecap="round" />
        <rect x="21" y="81" width="49" height="12" rx="2" fill="none" stroke="rgb(43 46 52 / 0.55)" stroke-width="0.9" />
        <rect x="25" y="86.8" width="20" height="2.4" rx="1.2" fill="#9aa1ad" />
        <rect x="74" y="81" width="16" height="12" rx="2" fill="#1f4aa8" />
        <g data-tile="send" transform="translate(78.6 83.6) scale(0.285)" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.714 3.048a.498.498 0 0 0-.683.627l2.843 7.627a2 2 0 0 1 0 1.396l-2.842 7.627a.498.498 0 0 0 .682.627l18-8.5a.5.5 0 0 0 0-.904z" /><path d="M6 12h16" /></g>
    {:else if slug === 'office-sheet'}
        <rect width="96" height="96" fill="#f3f4f6" data-part="tile-ground" />
        <rect y="19" width="96" height="59" fill="#e3e5e8" />
        <text x="7" y="10" font-family="ui-serif, serif" font-size="7.5" font-weight="700" fill="#1f2328">B</text>
        <text x="15" y="10" font-family="ui-serif, serif" font-size="7.5" font-style="italic" fill="#1f2328">I</text>
        <text x="21" y="10" font-family="ui-serif, serif" font-size="7.5" text-decoration="underline" fill="#1f2328">U</text>
        <rect x="31" y="5" width="0.8" height="6" fill="#c4c8ce" />
        <rect x="36" y="6.5" width="10" height="1.4" fill="#50565f" />
        <rect x="36" y="9" width="7" height="1.4" fill="#50565f" />
        <rect x="80" y="4.5" width="10" height="7" rx="1.5" fill="#1a55ba" />
        <line x1="0" y1="18.5" x2="96" y2="18.5" stroke="#c4c8ce" stroke-width="1" />
        <g stroke="#8c939c" stroke-width="0.7">
            {#each RULER as tick (tick.x)}
                <line x1={tick.x} y1="18" x2={tick.x} y2={tick.top} />
            {/each}
        </g>
        <rect x="13" y="25" width="72" height="51" fill="rgb(0 0 0 / 0.18)" />
        <rect x="12" y="24" width="72" height="52" fill="#ffffff" stroke="#c4c8ce" stroke-width="0.8" />
        <text x="18" y="35" font-family="ui-serif, serif" font-size="9" fill="#1f2328">Aa</text>
        <rect x="18" y="39" width="58" height="1.8" fill="#1f2328" />
        <rect x="18" y="43.5" width="60" height="1.8" fill="#1f2328" />
        <rect x="18" y="48" width="44" height="1.8" fill="#1f2328" />
        <rect x="18" y="52" width="60" height="15" fill="#f1f5fb" />
        <rect x="18" y="52" width="2.2" height="15" fill="#1a55ba" />
        <rect x="24" y="55.5" width="48" height="1.8" fill="#1a55ba" />
        <rect x="24" y="60.5" width="30" height="1.8" fill="#1a55ba" />
        <rect x="18" y="70" width="56" height="1.8" fill="#474d55" />
        <rect y="78" width="96" height="18" fill="#f3f4f6" />
        <line x1="0" y1="78.5" x2="96" y2="78.5" stroke="#c4c8ce" stroke-width="1" />
        <path data-tile="tab" d="M0 70h22l8 8H0z" fill="#f3f4f6" /><path d="M0 70h22l8 8" fill="none" stroke="#1a55ba" stroke-width="1.2" /><rect x="4" y="73" width="12" height="2" rx="1" fill="#1f2328" /><path d="M18.5 74.2l1.6-1.6 1.6 1.6" fill="none" stroke="#1f2328" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round" />
        <rect x="5.4" y="81.4" width="11.2" height="11.2" rx="2" fill="#ffffff" stroke="#c4c8ce" stroke-width="0.9" />
        <path data-tile="plus" d="M8.6 87h4.8m-2.4-2.4v4.8" fill="none" stroke="#1f2328" stroke-width="1.3" stroke-linecap="round" />
        <rect x="19" y="81" width="53" height="12" rx="2" fill="#e4e5e9" stroke="#7b7f87" stroke-width="0.9" />
        <rect x="23" y="86.8" width="20" height="2.4" rx="1.2" fill="#9aa1ad" />
        <rect x="76" y="81" width="14" height="12" rx="2" fill="#1a55ba" />
        <g data-tile="send" transform="translate(79.6 83.6) scale(0.285)" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.714 3.048a.498.498 0 0 0-.683.627l2.843 7.627a2 2 0 0 1 0 1.396l-2.842 7.627a.498.498 0 0 0 .682.627l18-8.5a.5.5 0 0 0 0-.904z" /><path d="M6 12h16" /></g>
    {:else if slug === 'terran-eclipse'}
        <rect width="96" height="96" fill="#1e2125" data-part="tile-ground" />
        <rect x="14" y="22" width="68" height="52" fill="#1e2125" stroke="#4a5058" stroke-width="0.8" />
        <rect x="14" y="22" width="68" height="12" fill="#16181b" />
        <rect x="14" y="22" width="68" height="2" fill="#4da6ff" />
        <rect x="20" y="27.5" width="26" height="3" fill="#e6e9ec" />
        <rect x="20" y="40" width="54" height="2.4" fill="#aab1b9" />
        <rect x="20" y="46" width="44" height="2.4" fill="#aab1b9" />
        <g transform="translate(14 0)"><path data-tile="tab" d="M0 51h22l8 8H0z" fill="#1e2125" /><path d="M0 51h22l8 8" fill="none" stroke="#4da6ff" stroke-width="1.2" /><rect x="4" y="54" width="12" height="2" rx="1" fill="#e6e9ec" /><path d="M18.5 55.2l1.6-1.6 1.6 1.6" fill="none" stroke="#e6e9ec" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round" /></g>
        <rect x="19.5" y="59.5" width="9" height="9" fill="#16181b" stroke="#8a8f96" stroke-width="0.9" />
        <path data-tile="plus" d="M21.6 64h4.8m-2.4-2.4v4.8" fill="none" stroke="#e6e9ec" stroke-width="1.3" stroke-linecap="round" />
        <rect x="31" y="59.5" width="30" height="9" fill="#33363b" stroke="#8a8f96" stroke-width="0.9" />
        <rect x="34" y="63" width="16" height="2.4" fill="#9aa1ad" />
        <rect x="64" y="59.5" width="12" height="9" fill="#4da6ff" />
        <g data-tile="send" transform="translate(66.6 60.6) scale(0.285)" fill="none" stroke="#16181b" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.714 3.048a.498.498 0 0 0-.683.627l2.843 7.627a2 2 0 0 1 0 1.396l-2.842 7.627a.498.498 0 0 0 .682.627l18-8.5a.5.5 0 0 0 0-.904z" /><path d="M6 12h16" /></g>
        <rect x="14" y="72" width="68" height="2" fill="#4da6ff" />
    {:else if slug === 'aqua-halo'}
        <defs>
            <linearGradient id={skyId} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a9daf2" /><stop offset="1" stop-color="#bce2f5" /></linearGradient>
        </defs>
        <rect width="96" height="96" fill="#bce2f5" data-part="tile-ground" />
        <rect width="96" height="96" fill="url(#{skyId})" />
        <rect width="96" height="16" fill="#e4f4fc" />
        <rect y="15" width="96" height="2" fill="#175699" />
        <ellipse cx="11" cy="8" rx="4.6" ry="1.9" fill="none" stroke="#f3d23c" stroke-width="1.1" />
        <rect x="19" y="6.5" width="26" height="3" rx="1.5" fill="#14243f" />
        <ellipse cx="11" cy="23" rx="6.6" ry="2.2" fill="none" stroke="#ffffff" stroke-width="1.2" />
        <circle cx="11" cy="30" r="4.5" fill="#7fd6f7" stroke="#175699" stroke-width="0.9" />
        <rect x="21" y="22" width="16" height="2.5" rx="1.25" fill="#124f8a" />
        <path d="M21 27h40a14 14 0 0 1 14 14v0a2 2 0 0 1-2 2h-50a2 2 0 0 1-2-2v-12a2 2 0 0 1 2-2z" fill="#ffffff" stroke="#335a82" stroke-width="0.9" />
        <path d="M21.5 27.5h8l-8 8z" fill="#7fd6f7" />
        <rect x="26" y="31" width="42" height="2.4" rx="1.2" fill="#14243f" />
        <rect x="26" y="36" width="28" height="2.4" rx="1.2" fill="#33476a" />
        <path d="M44 50h34a12 12 0 0 1 12 12v1a2 2 0 0 1-2 2h-44a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z" fill="#d3ecfa" stroke="#175699" stroke-width="0.9" />
        <path d="M90 50.5h-8l8 8z" fill="#f3d23c" />
        <rect x="50" y="55.8" width="34" height="2.4" rx="1.2" fill="#14243f" />
        <rect y="76" width="96" height="20" fill="#e4f4fc" />
        <rect y="76" width="96" height="1.6" fill="#175699" />
        <path data-tile="tab" d="M0 68h22l8 8H0z" fill="#bce2f5" /><path d="M0 68h22l8 8" fill="none" stroke="#175699" stroke-width="1.2" /><rect x="4" y="71" width="12" height="2" rx="1" fill="#14243f" /><path d="M18.5 72.2l1.6-1.6 1.6 1.6" fill="none" stroke="#14243f" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M7.5 80h5.5a5 5 0 0 1 5 5v5.5a1.5 1.5 0 0 1 -1.5 1.5h-5.5a5 5 0 0 1 -5 -5v-5.5a1.5 1.5 0 0 1 1.5 -1.5z" fill="#ffffff" stroke="#335a82" stroke-width="0.9" />
        <path d="M8 90h9" stroke="#9cc7e4" stroke-width="1.6" stroke-linecap="round" />
        <path data-tile="plus" d="M9.6 85.6h4.8m-2.4-2.4v4.8" fill="none" stroke="#14243f" stroke-width="1.3" stroke-linecap="round" />
        <path d="M22.5 80h42.5a5 5 0 0 1 5 5v5.5a1.5 1.5 0 0 1 -1.5 1.5h-42.5a5 5 0 0 1 -5 -5v-5.5a1.5 1.5 0 0 1 1.5 -1.5z" fill="#ffffff" stroke="#335a82" stroke-width="0.9" />
        <rect x="26" y="85.8" width="20" height="2.4" rx="1.2" fill="#33476a" />
        <path d="M75.5 80h9.5a5 5 0 0 1 5 5v5.5a1.5 1.5 0 0 1 -1.5 1.5h-9.5a5 5 0 0 1 -5 -5v-5.5a1.5 1.5 0 0 1 1.5 -1.5z" fill="#175699" />
        <path d="M76 91h12" stroke="#124a86" stroke-width="1.6" stroke-linecap="round" />
        <g data-tile="send" transform="translate(78.6 82.19999999999999) scale(0.285)" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.714 3.048a.498.498 0 0 0-.683.627l2.843 7.627a2 2 0 0 1 0 1.396l-2.842 7.627a.498.498 0 0 0 .682.627l18-8.5a.5.5 0 0 0 0-.904z" /><path d="M6 12h16" /></g>
    {:else if slug === 'elemental-ivory'}
        <rect width="96" height="96" fill="#12152a" data-part="tile-ground" />
        <g fill="#e8d5a6">
            <circle cx="14" cy="62" r="0.7" opacity="0.7" />
            <circle cx="88" cy="22" r="0.8" opacity="0.7" />
            <circle cx="52" cy="72" r="0.6" opacity="0.6" />
            <circle cx="76" cy="70" r="0.7" opacity="0.7" />
        </g>
        <rect width="96" height="16" fill="#1b1f33" />
        <rect y="15.5" width="96" height="1" fill="#9a8250" />
        <rect x="30" y="15.3" width="36" height="1.4" fill="#dcb866" />
        <path d="M9 4.5l1.3 3.2 3.2 1.3-3.2 1.3-1.3 3.2-1.3-3.2-3.2-1.3 3.2-1.3z" fill="#dcb866" />
        <rect x="18" y="6.5" width="26" height="3" rx="1.5" fill="#e8d5a6" />
        <circle cx="9" cy="28" r="4" fill="#232843" stroke="#dcb866" stroke-width="1" />
        <rect x="17" y="23" width="16" height="2.5" rx="1.25" fill="#dcb866" />
        <rect x="17" y="28" width="62" height="21" rx="4" fill="#232843" stroke="#ece5d8" stroke-width="0.9" />
        <rect x="21" y="32" width="50" height="2.4" rx="1.2" fill="#e8d5a6" />
        <rect x="21" y="37" width="38" height="2.4" rx="1.2" fill="#c4ad7c" />
        <rect x="21" y="42" width="14" height="2.4" rx="1.2" fill="#dcb866" />
        <rect x="38" y="55" width="52" height="14" rx="4" fill="#ece5d8" />
        <rect x="43" y="60.8" width="36" height="2.4" rx="1.2" fill="#3a2a1c" />
        <line x1="6" y1="73" x2="38" y2="73" stroke="#9a8250" stroke-width="0.8" />
        <line x1="58" y1="73" x2="90" y2="73" stroke="#9a8250" stroke-width="0.8" />
        <path d="M48 69.8l3.2 3.2-3.2 3.2-3.2-3.2z" fill="#dcb866" />
        <rect y="78" width="96" height="18" fill="#1b1f33" />
        <rect y="78" width="96" height="0.9" fill="#9a8250" />
        <path data-tile="tab" d="M0 70h22l8 8H0z" fill="#12152a" /><path d="M0 70h22l8 8" fill="none" stroke="#dcb866" stroke-width="1.2" /><rect x="4" y="73" width="12" height="2" rx="1" fill="#e8d5a6" /><path d="M18.5 74.2l1.6-1.6 1.6 1.6" fill="none" stroke="#e8d5a6" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="12" cy="87" r="6" fill="none" stroke="#9a8250" stroke-width="0.9" />
        <path data-tile="plus" d="M9.6 87h4.8m-2.4-2.4v4.8" fill="none" stroke="#dcb866" stroke-width="1.3" stroke-linecap="round" />
        <rect x="21" y="82" width="49" height="10" rx="5" fill="#232843" stroke="#9a8250" stroke-width="0.9" />
        <rect x="26" y="85.8" width="20" height="2.4" rx="1.2" fill="#c1ab7d" />
        <circle cx="82" cy="87" r="6" fill="#dcb866" />
        <g data-tile="send" transform="translate(78.6 83.6) scale(0.285)" fill="none" stroke="#2e2216" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.714 3.048a.498.498 0 0 0-.683.627l2.843 7.627a2 2 0 0 1 0 1.396l-2.842 7.627a.498.498 0 0 0 .682.627l18-8.5a.5.5 0 0 0 0-.904z" /><path d="M6 12h16" /></g>
    {/if}
</svg>

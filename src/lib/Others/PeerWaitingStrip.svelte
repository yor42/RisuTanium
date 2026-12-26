<script lang="ts">
  import { language } from "src/lang";
  import { peerWaitingStatus } from "src/ts/stores.svelte";
</script>

<!-- The waiting line in the flow of a surface that covers the page corner (see SavePopupIcon), so that it covers no control of that surface. -->
{#if $peerWaitingStatus}
  <div
    role="status"
    data-testid="peer-waiting-strip"
    class="shrink-0 border border-darkborderc bg-darkbg px-3 py-2 text-xs text-textcolor"
  >
    {$peerWaitingStatus === 'question' ? language.store2Boot.peerWaitingQuestion : language.store2Boot.peerWaitingSend}
  </div>
{/if}

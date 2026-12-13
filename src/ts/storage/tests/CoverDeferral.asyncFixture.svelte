<script lang="ts">
    import { DBState } from 'src/ts/stores.svelte'

    // A pending markup await over the selected character's name: while it is pending, the batch that carries a write to
    // that name is held, which is the state the deferral diagnostic observes.
    let { load }: { load: (name: string) => Promise<string> } = $props()
</script>

<p>{await load(DBState.db.characters[0].name)}</p>

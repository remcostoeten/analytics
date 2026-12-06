<script lang="ts">
  import Child from "./child.svelte";

  let { run, inner }: { run: () => void; inner?: () => void } = $props();
  run();
</script>

{#if inner}
  <Child run={inner} />
{/if}

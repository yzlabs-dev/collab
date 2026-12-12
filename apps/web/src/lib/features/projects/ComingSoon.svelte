<!--
  ComingSoon: placeholder for a project section that later tasks fill in.
  Keyboard: links/actions are native.
  Usage: <ComingSoon title="Milestones" />
-->
<script lang="ts">
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import { Construction } from 'lucide-svelte';

  export interface ComingSoonProps {
    title: string;
    description?: string;
  }

  let {
    title,
    description = 'This section is not available yet. It will appear in a later update.',
  }: ComingSoonProps = $props();
</script>

<EmptyState {title} {description}>
  {#snippet icon()}<Construction size={28} aria-hidden="true" />{/snippet}
</EmptyState>

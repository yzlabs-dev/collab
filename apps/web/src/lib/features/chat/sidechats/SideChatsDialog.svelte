<!--
  SideChatsDialog: entry point from a milestone row or document item. Lists the
  item's side chats and creates a new one, reusing SideChatsPanel.
-->
<script lang="ts">
  import type { ChannelParentType } from '@collab/shared';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import SideChatsPanel from './SideChatsPanel.svelte';

  export interface SideChatsDialogProps {
    open?: boolean;
    parentType: ChannelParentType;
    parentId: string;
    parentTitle: string;
    readOnly?: boolean;
  }

  let {
    open = $bindable(false),
    parentType,
    parentId,
    parentTitle,
    readOnly = false,
  }: SideChatsDialogProps = $props();
</script>

<Dialog
  bind:open
  title="Side chats"
  description={parentTitle
    ? `Conversations linked to “${parentTitle}”.`
    : 'Conversations linked to this item.'}
>
  <SideChatsPanel {parentType} {parentId} {parentTitle} {readOnly} />
</Dialog>

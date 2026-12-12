<!--
  DocumentTypeIcon: a type icon paired with its text label elsewhere.
  Keyboard: decorative; the item always shows the type label as text.
  Usage: <DocumentTypeIcon kind={documentKind(mime, name)} />
-->
<script lang="ts">
  import type { DocumentKind } from '$lib/features/documents/format';
  import {
    File,
    FileArchive,
    FileAudio,
    FileImage,
    FileSpreadsheet,
    FileText,
    FileVideo,
    Presentation,
  } from 'lucide-svelte';

  export interface DocumentTypeIconProps {
    kind: DocumentKind;
    size?: number;
  }

  let { kind, size = 18 }: DocumentTypeIconProps = $props();

  const icons = {
    image: FileImage,
    pdf: FileText,
    text: FileText,
    spreadsheet: FileSpreadsheet,
    presentation: Presentation,
    archive: FileArchive,
    audio: FileAudio,
    video: FileVideo,
    file: File,
  } as const;

  const Icon = $derived(icons[kind]);
</script>

<Icon {size} aria-hidden="true" class="shrink-0 text-text-muted" />

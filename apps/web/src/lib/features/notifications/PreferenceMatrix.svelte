<!--
  PreferenceMatrix: per-type notification channels grouped by product area.
  Email is shown only for critical types (`NOTIFICATIONS_AND_EVENTS.md` §8).
  Keyboard: native checkboxes; every switch is labelled for its type.
-->
<script lang="ts">
  import type { NotificationPreferenceDto, NotificationType } from '@collab/shared';
  import { notificationTypeGroups, notificationTypeLabel } from './labels';

  export type PreferenceField = 'inApp' | 'push' | 'email';

  export interface PreferenceMatrixProps {
    items: NotificationPreferenceDto[];
    disabled?: boolean;
    onchange: (type: NotificationType, field: PreferenceField, value: boolean) => void;
  }

  let { items, disabled = false, onchange }: PreferenceMatrixProps = $props();

  const byType = $derived(new Map(items.map((item) => [item.type, item])));

  function changed(
    type: NotificationType,
    field: PreferenceField,
    event: Event & { currentTarget: HTMLInputElement },
  ): void {
    onchange(type, field, event.currentTarget.checked);
  }
</script>

<div class="space-y-6">
  {#each notificationTypeGroups as group (group.id)}
    <section aria-labelledby={`notification-group-${group.id}`}>
      <h2 id={`notification-group-${group.id}`} class="text-base font-semibold">
        {group.label}
      </h2>
      <div class="mt-2 overflow-x-auto">
        <table class="w-full min-w-[32rem] border-collapse text-sm">
          <caption class="sr-only">{group.label} notification preferences</caption>
          <thead>
            <tr class="border-b border-border text-left text-xs text-text-muted">
              <th scope="col" class="px-2 py-2 font-medium">Type</th>
              <th scope="col" class="w-24 px-2 py-2 font-medium">In-app</th>
              <th scope="col" class="w-24 px-2 py-2 font-medium">Push</th>
              <th scope="col" class="w-24 px-2 py-2 font-medium">Email (critical only)</th>
            </tr>
          </thead>
          <tbody>
            {#each group.types as type (type)}
              {@const item = byType.get(type)}
              <tr class="border-b border-border last:border-b-0">
                <th scope="row" class="px-2 py-2 text-left font-normal">
                  {notificationTypeLabel(type)}
                </th>
                <td class="px-2 py-2">
                  <input
                    type="checkbox"
                    role="switch"
                    class="size-5 accent-accent"
                    aria-label={`${notificationTypeLabel(type)} in-app notifications`}
                    aria-checked={item?.inApp ?? false}
                    checked={item?.inApp ?? false}
                    {disabled}
                    onchange={(event) => changed(type, 'inApp', event)}
                  />
                </td>
                <td class="px-2 py-2">
                  <input
                    type="checkbox"
                    role="switch"
                    class="size-5 accent-accent"
                    aria-label={`${notificationTypeLabel(type)} push notifications`}
                    aria-checked={item?.push ?? false}
                    checked={item?.push ?? false}
                    {disabled}
                    onchange={(event) => changed(type, 'push', event)}
                  />
                </td>
                <td class="px-2 py-2">
                  {#if item?.critical}
                    <input
                      type="checkbox"
                      role="switch"
                      class="size-5 accent-accent"
                      aria-label={`${notificationTypeLabel(type)} email notifications`}
                      aria-checked={item.email}
                      checked={item.email}
                      {disabled}
                      onchange={(event) => changed(type, 'email', event)}
                    />
                  {:else}
                    <span aria-hidden="true" class="text-text-muted">—</span>
                    <span class="sr-only">
                      Email is only available for critical notifications
                    </span>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  {/each}
</div>

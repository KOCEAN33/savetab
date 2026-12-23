<script lang="ts" generics="T extends string">
  import { t } from '@/lib/i18n';

  let {
    label,
    device = false,
    value,
    options,
    onchange,
  }: {
    label: string;
    /** The setting stays on this device and does not sync. */
    device?: boolean;
    value: T;
    options: [T, string][];
    onchange: (v: T) => void;
  } = $props();
</script>

<label class="setting">
  <span>{label}{#if device}<span class="meta">{t('thisDeviceOnly')}</span>{/if}</span>
  <select {value} onchange={(e) => onchange(e.currentTarget.value as T)}>
    {#each options as [v, name] (v)}<option value={v}>{name}</option>{/each}
  </select>
</label>

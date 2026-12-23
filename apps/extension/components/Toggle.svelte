<script lang="ts">
  import { t } from '@/lib/i18n';

  let {
    label,
    device = false,
    on,
    onchange,
  }: {
    label: string;
    /** The setting stays on this device and does not sync. */
    device?: boolean;
    on: boolean;
    onchange: (on: boolean) => void;
  } = $props();
</script>

<label class="setting">
  <span>{label}{#if device}<span class="meta">{t('thisDeviceOnly')}</span>{/if}</span>
  <input type="checkbox" checked={on} onchange={(e) => onchange(e.currentTarget.checked)} />
</label>

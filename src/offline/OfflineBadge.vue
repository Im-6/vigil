<script setup>
/**
 * VIGIL offline badge (fork addition): shown while offline mode is on, under
 * the top toolbar. It names the mode, counts the requests the boot script
 * refused (proof that nothing left the device) and goes back online.
 */
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../i18n/index.js';
import UiButton from '../ui/kit/UiButton.vue';
import UiIcon from '../ui/kit/UiIcon.vue';
import { BLOCKED_EVENT, blockedRequests, setOffline } from './state.js';

const blocked = ref(blockedRequests().count);
// Just under the top toolbar, wherever the layout puts it.
const top = ref(78);
const place = () => {
  const bar = globalThis.document?.getElementById('top-center-actions');
  const rect = bar?.getBoundingClientRect?.();
  if (rect && rect.height > 0) top.value = Math.round(rect.bottom + 8);
};
let timer = null;
const recent = ref('');
const refresh = () => {
  const now = blockedRequests();
  blocked.value = now.count;
  recent.value = now.recent.slice(-8).join('\n');
};
onMounted(() => {
  refresh();
  place();
  globalThis.addEventListener(BLOCKED_EVENT, refresh);
  globalThis.addEventListener('resize', place);
  // The toolbar mounts with the app and moves with its layout; a light
  // once-a-second check follows it without watching every HUD repaint.
  timer = setInterval(place, 1000);
});
onBeforeUnmount(() => {
  globalThis.removeEventListener(BLOCKED_EVENT, refresh);
  globalThis.removeEventListener('resize', place);
  clearInterval(timer);
});
</script>

<template>
  <div
    class="vigil-offline-badge tw:font-[family-name:var(--font-mono)] tw:fixed tw:left-1/2 tw:z-[150] tw:flex tw:-translate-x-1/2 tw:items-center tw:gap-2 tw:rounded-full tw:border tw:border-amber-400/60 tw:bg-[var(--glass-bg)] tw:py-1 tw:pl-3 tw:pr-1 tw:text-[0.7rem] tw:text-amber-300 tw:backdrop-blur-md"
    role="status"
    :title="recent"
    :style="{ top: `${top}px` }"
  >
    <UiIcon name="cloud_off" :size="14" />
    <span class="tw:font-semibold tw:uppercase tw:tracking-[0.12em]">{{
      t('Offline · air-gapped')
    }}</span>
    <span class="tw:text-[var(--text-secondary)]">{{
      t('{count} blocked', { count: blocked })
    }}</span>
    <UiButton
      class="tw:rounded-full tw:border tw:border-[var(--glass-border)] tw:px-2.5 tw:py-0.5 tw:text-[var(--text-primary)] tw:hover:border-[var(--glass-border-hover)]"
      @click="setOffline(false)"
      >{{ t('Go online') }}</UiButton
    >
  </div>
</template>

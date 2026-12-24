<script setup>
/**
 * VIGIL Themes page (fork addition): look, mode, accent, fonts and the
 * status banner, with live previews. Opens over the globe from the palette button in the top toolbar.
 * Styled with Tailwind (`tw:` prefix) on the app's own CSS variables, so the
 * page re-themes itself as choices are made.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import UiButton from '../ui/kit/UiButton.vue';
import UiCheckbox from '../ui/kit/UiCheckbox.vue';
import UiCloseButton from '../ui/kit/UiCloseButton.vue';
import UiIcon from '../ui/kit/UiIcon.vue';
import {
  ACCENTS,
  DEFAULTS,
  LOOKS,
  MODES,
  MONO_FONTS,
  OPEN_EVENT,
  SANS_FONTS,
  accentHue,
  loadTheme,
  resolvedMode,
  setTheme,
} from './themeState.js';

const open = ref(false);
const theme = ref(loadTheme());
const dialog = ref(null);
let returnFocus = null;

const shownMode = computed(() => resolvedMode(theme.value));
const currentHue = computed(() => accentHue(theme.value));

function update(patch) {
  theme.value = setTheme({ ...theme.value, ...patch });
}
function reset() {
  theme.value = setTheme({ ...DEFAULTS });
}

async function show() {
  theme.value = loadTheme();
  returnFocus = globalThis.document?.activeElement ?? null;
  open.value = true;
  await nextTick();
  dialog.value?.querySelector('[data-autofocus]')?.focus();
}
function close() {
  open.value = false;
  returnFocus?.focus?.();
}
function onKey(event) {
  if (open.value && event.key === 'Escape') {
    event.stopPropagation();
    close();
  }
}

onMounted(() => {
  globalThis.addEventListener(OPEN_EVENT, show);
  globalThis.addEventListener('keydown', onKey, true);
});
onBeforeUnmount(() => {
  globalThis.removeEventListener(OPEN_EVENT, show);
  globalThis.removeEventListener('keydown', onKey, true);
});

const swatch = (accent) =>
  accent.hue === 'custom' ? `hsl(${theme.value.hue} 85% 55%)` : accent.swatch;
const HUE_TRACK =
  'linear-gradient(90deg, hsl(0 85% 55%), hsl(60 85% 55%), hsl(120 85% 55%), hsl(180 85% 55%), hsl(240 85% 55%), hsl(300 85% 55%), hsl(360 85% 55%))';

const card =
  'tw:relative tw:flex tw:flex-col tw:gap-1 tw:rounded tw:border tw:p-3 tw:text-left tw:transition tw:cursor-pointer tw:border-[var(--glass-border)] tw:bg-[var(--glass-bg)] tw:hover:border-[var(--glass-border-hover)]';
const selected = 'tw:border-[var(--accent)]! tw:ring-1 tw:ring-[var(--accent)]';
</script>

<template>
  <div
    v-if="open"
    class="vigil-themes tw:fixed tw:inset-0 tw:z-[10000] tw:flex tw:items-center tw:justify-center tw:p-4 tw:bg-black/40 tw:backdrop-blur-sm"
    @click.self="close"
  >
    <section
      ref="dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vigil-themes-title"
      class="tw:flex tw:max-h-[min(92vh,820px)] tw:w-[min(720px,100%)] tw:flex-col tw:overflow-hidden tw:rounded-md tw:border tw:border-[var(--glass-border-hover)] tw:bg-[var(--menu-bg)] tw:text-[var(--text-primary)] tw:shadow-2xl"
      style="font-family: var(--font-sans)"
    >
      <header
        class="tw:flex tw:items-center tw:gap-3 tw:border-b tw:border-[var(--glass-border)] tw:px-5 tw:py-4"
      >
        <UiIcon name="palette" :size="22" class="tw:text-[var(--accent)]" />
        <div class="tw:flex-1">
          <h2
            id="vigil-themes-title"
            class="tw:text-lg tw:font-semibold tw:tracking-wide"
            >Themes</h2
          >
          <p class="tw:text-xs tw:text-[var(--text-secondary)]"
            >Look, mode, accent color and fonts. Saved on this device.</p
          >
        </div>
        <UiButton
          class="tw:rounded-sm tw:border tw:border-[var(--glass-border)] tw:px-3 tw:py-1.5 tw:text-xs tw:text-[var(--text-secondary)] tw:hover:text-[var(--text-primary)]"
          @click="reset"
        >
          Reset
        </UiButton>
        <UiCloseButton
          label="Close themes"
          glyph="icon"
          bare
          data-autofocus
          class="tw:grid tw:size-8 tw:place-items-center tw:rounded-sm tw:border tw:border-[var(--glass-border)] tw:hover:border-[var(--glass-border-hover)]"
          @click="close"
        />
      </header>

      <div
        class="tw:flex tw:flex-col tw:gap-6 tw:overflow-y-auto tw:px-5 tw:py-5 ui-scroll"
      >
        <!-- Look -->
        <fieldset class="tw:m-0 tw:min-w-0 tw:border-0 tw:p-0">
          <legend
            class="tw:mb-2 tw:text-[0.65rem] tw:font-medium tw:uppercase tw:tracking-[0.14em] tw:text-[var(--text-secondary)]"
            >Look</legend
          >
          <div
            class="tw:grid tw:grid-cols-1 tw:gap-2 tw:sm:grid-cols-2"
            role="radiogroup"
            aria-label="Look"
          >
            <UiButton
              v-for="look in LOOKS"
              :key="look.id"
              role="radio"
              :aria-checked="theme.look === look.id"
              :class="[card, theme.look === look.id && selected]"
              @click="update({ look: look.id })"
            >
              <span
                class="tw:mb-1 tw:flex tw:h-12 tw:items-end tw:gap-1 tw:overflow-hidden tw:border tw:p-1.5"
                :class="
                  look.id === 'console' ? 'tw:rounded-sm' : 'tw:rounded-lg'
                "
                :style="
                  look.id === 'console'
                    ? {
                        background: '#0b0e13',
                        borderColor: 'rgba(150,170,195,0.22)',
                      }
                    : {
                        background: 'linear-gradient(135deg,#0a0a0f,#121a26)',
                        borderColor: 'rgba(0,212,255,0.35)',
                        boxShadow: 'inset 0 0 18px rgba(0,212,255,0.22)',
                      }
                "
                aria-hidden="true"
              >
                <span
                  v-for="bar in [40, 70, 55, 85, 30]"
                  :key="bar"
                  class="tw:w-full"
                  :style="{
                    height: `${bar}%`,
                    background:
                      look.id === 'console'
                        ? 'hsl(208 45% 52% / 0.75)'
                        : 'rgba(0,212,255,0.8)',
                    boxShadow:
                      look.id === 'console'
                        ? 'none'
                        : '0 0 8px rgba(0,212,255,0.7)',
                    borderRadius: look.id === 'console' ? '1px' : '3px',
                  }"
                ></span>
              </span>
              <span class="tw:text-sm tw:font-medium">{{ look.label }}</span>
              <span class="tw:text-[0.7rem] tw:text-[var(--text-secondary)]">{{
                look.note
              }}</span>
            </UiButton>
          </div>
          <UiCheckbox
            v-if="theme.look === 'console'"
            class="tw:mt-3 tw:gap-2 tw:text-xs tw:text-[var(--text-secondary)]"
            :model-value="theme.banner"
            @update:model-value="update({ banner: $event })"
          >
            Show the status banner across the top
          </UiCheckbox>
        </fieldset>

        <!-- Mode -->
        <fieldset class="tw:m-0 tw:min-w-0 tw:border-0 tw:p-0">
          <legend
            class="tw:mb-2 tw:text-[0.65rem] tw:font-medium tw:uppercase tw:tracking-[0.14em] tw:text-[var(--text-secondary)]"
            >Mode</legend
          >
          <div
            class="tw:grid tw:grid-cols-3 tw:gap-2"
            role="radiogroup"
            aria-label="Color mode"
          >
            <UiButton
              v-for="mode in MODES"
              :key="mode.id"
              role="radio"
              :aria-checked="theme.mode === mode.id"
              :class="[card, theme.mode === mode.id && selected]"
              @click="update({ mode: mode.id })"
            >
              <span
                class="tw:mb-1 tw:h-12 tw:rounded-sm tw:border tw:border-black/10"
                :style="{
                  background:
                    mode.id === 'dark'
                      ? 'linear-gradient(135deg,#0a0a0f,#1b1e2b)'
                      : mode.id === 'light'
                        ? 'linear-gradient(135deg,#f6f6fa,#dfe3ea)'
                        : 'linear-gradient(135deg,#0a0a0f 0 50%,#f6f6fa 50% 100%)',
                }"
              ></span>
              <span
                class="tw:flex tw:items-center tw:gap-1.5 tw:text-sm tw:font-medium"
              >
                <UiIcon :name="mode.icon" :size="16" /> {{ mode.label }}
              </span>
              <span
                v-if="mode.id === 'system'"
                class="tw:text-[0.7rem] tw:text-[var(--text-secondary)]"
                >Now {{ shownMode }}</span
              >
            </UiButton>
          </div>
        </fieldset>

        <!-- Accent -->
        <fieldset class="tw:m-0 tw:min-w-0 tw:border-0 tw:p-0">
          <legend
            class="tw:mb-2 tw:text-[0.65rem] tw:font-medium tw:uppercase tw:tracking-[0.14em] tw:text-[var(--text-secondary)]"
            >Accent color</legend
          >
          <div
            class="tw:flex tw:flex-wrap tw:gap-2"
            role="radiogroup"
            aria-label="Accent color"
          >
            <UiButton
              v-for="accent in ACCENTS"
              :key="accent.id"
              role="radio"
              :aria-checked="theme.accent === accent.id"
              :class="[
                'tw:flex tw:items-center tw:gap-2 tw:rounded-full tw:border tw:py-1.5 tw:pl-1.5 tw:pr-3 tw:text-sm tw:transition tw:border-[var(--glass-border)] tw:bg-[var(--glass-bg)] tw:hover:border-[var(--glass-border-hover)]',
                theme.accent === accent.id && selected,
              ]"
              @click="update({ accent: accent.id })"
            >
              <span
                class="tw:size-5 tw:rounded-full tw:border tw:border-black/15"
                :style="{ background: swatch(accent) }"
              ></span>
              {{ accent.label }}
            </UiButton>
          </div>
          <label
            v-if="theme.accent === 'custom'"
            class="tw:mt-3 tw:flex tw:items-center tw:gap-3 tw:text-xs tw:text-[var(--text-secondary)]"
          >
            Hue
            <input
              type="range"
              min="0"
              max="359"
              :value="theme.hue"
              class="vigil-hue tw:h-2 tw:flex-1 tw:cursor-pointer tw:appearance-none tw:rounded-full"
              :style="{ background: HUE_TRACK }"
              aria-label="Custom accent hue"
              @input="update({ hue: Number($event.target.value) })"
            />
            <span
              class="tw:w-10 tw:text-right tw:tabular-nums"
              style="font-family: var(--font-mono)"
              >{{ currentHue }}°</span
            >
          </label>
        </fieldset>

        <!-- Interface font -->
        <fieldset class="tw:m-0 tw:min-w-0 tw:border-0 tw:p-0">
          <legend
            class="tw:mb-2 tw:text-[0.65rem] tw:font-medium tw:uppercase tw:tracking-[0.14em] tw:text-[var(--text-secondary)]"
            >Interface font</legend
          >
          <div
            class="tw:grid tw:grid-cols-1 tw:gap-2 tw:sm:grid-cols-2"
            role="radiogroup"
            aria-label="Interface font"
          >
            <UiButton
              v-for="font in SANS_FONTS"
              :key="font.id"
              role="radio"
              :aria-checked="theme.sans === font.id"
              :class="[card, theme.sans === font.id && selected]"
              @click="update({ sans: font.id })"
            >
              <span
                class="tw:text-xl tw:leading-tight"
                :style="{ fontFamily: font.stack }"
                >Watch over the world</span
              >
              <span
                class="tw:flex tw:items-baseline tw:justify-between tw:gap-2"
              >
                <span
                  class="tw:text-sm tw:font-medium"
                  :style="{ fontFamily: font.stack }"
                  >{{ font.label }}</span
                >
                <span
                  class="tw:text-[0.7rem] tw:text-[var(--text-secondary)]"
                  >{{ font.note }}</span
                >
              </span>
            </UiButton>
          </div>
        </fieldset>

        <!-- Data font -->
        <fieldset class="tw:m-0 tw:min-w-0 tw:border-0 tw:p-0">
          <legend
            class="tw:mb-2 tw:text-[0.65rem] tw:font-medium tw:uppercase tw:tracking-[0.14em] tw:text-[var(--text-secondary)]"
            >Data &amp; HUD font</legend
          >
          <div
            class="tw:grid tw:grid-cols-1 tw:gap-2 tw:sm:grid-cols-2"
            role="radiogroup"
            aria-label="Data and HUD font"
          >
            <UiButton
              v-for="font in MONO_FONTS"
              :key="font.id"
              role="radio"
              :aria-checked="theme.mono === font.id"
              :class="[card, theme.mono === font.id && selected]"
              @click="update({ mono: font.id })"
            >
              <span
                class="tw:text-base tw:text-[var(--accent)]"
                :style="{ fontFamily: font.stack }"
                >ALT 35,000 FT · 51.507°N</span
              >
              <span
                class="tw:flex tw:items-baseline tw:justify-between tw:gap-2"
              >
                <span
                  class="tw:text-sm tw:font-medium"
                  :style="{ fontFamily: font.stack }"
                  >{{ font.label }}</span
                >
                <span
                  class="tw:text-[0.7rem] tw:text-[var(--text-secondary)]"
                  >{{ font.note }}</span
                >
              </span>
            </UiButton>
          </div>
        </fieldset>

        <p
          class="tw:text-[0.7rem] tw:leading-relaxed tw:text-[var(--text-dim)]"
        >
          All fonts ship with VIGIL — none load from Google Fonts. The globe
          imagery is not themed; the look and light mode recolor the panels,
          menus and controls around it.
        </p>
      </div>
    </section>
  </div>
</template>

<style>
.vigil-hue::-webkit-slider-thumb {
  appearance: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  border: 2px solid rgba(0, 0, 0, 0.35);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
}
.vigil-hue::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #fff;
  border: 2px solid rgba(0, 0, 0, 0.35);
}
</style>

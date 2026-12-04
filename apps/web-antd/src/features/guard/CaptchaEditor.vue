<script setup lang="ts">
import type { components } from '#/api/guard.gen';

import { computed, useId, watch } from 'vue';

import { useI18n } from '@vben/locales';

import contract from '../../../../../contracts/guard.openapi.json';

type Configuration = components['schemas']['CaptchaConfiguration'];
type Scene = Configuration['scenes'][number];
type Category = Configuration['categories'][number];

const props = defineProps<{ modelValue: Configuration; readOnly?: boolean }>();
const emit = defineEmits<{
  'update:modelValue': [settings: Configuration];
  validity: [valid: boolean];
}>();
const { t } = useI18n();
const prefix = useId();
const sceneSchema = contract.components.schemas.CaptchaScene.properties.scene_id;
const scenePattern = new RegExp(sceneSchema.pattern);

function validScene(scene: Scene) {
  return scene.scene_id.length <= sceneSchema.maxLength
    && scenePattern.test(scene.scene_id)
    && (!props.modelValue.enabled || scene.scene_id.length > 0);
}

const duplicateScenes = computed(() => {
  const ids = props.modelValue.scenes.map((scene) => scene.scene_id).filter(Boolean);
  return props.modelValue.enabled && new Set(ids).size !== ids.length;
});
const noEnabledCategory = computed(() => props.modelValue.enabled && !props.modelValue.categories.some(({ enabled }) => enabled));
const valid = computed(() => props.modelValue.scenes.every((scene) => validScene(scene)) && !duplicateScenes.value && !noEnabledCategory.value);
watch(valid, (value) => emit('validity', value), { immediate: true });

function patch(change: Partial<Configuration>) {
  if (!props.readOnly) emit('update:modelValue', { ...props.modelValue, ...change });
}

function updateScene(level: Scene['level'], sceneId: string) {
  patch({ scenes: props.modelValue.scenes.map((scene) => scene.level === level ? { ...scene, scene_id: sceneId } : scene) });
}

function updateCategory(category: Category['category'], enabled: boolean) {
  patch({ categories: props.modelValue.categories.map((current) => current.category === category ? { ...current, enabled } : current) });
}
</script>

<template>
  <section class="grid min-w-0 gap-4" :aria-labelledby="`${prefix}-title`">
    <div class="grid gap-1">
      <h2 :id="`${prefix}-title`" class="text-lg font-semibold">{{ t('page.accessGuard.captcha.title') }}</h2>
      <p class="text-muted-foreground">{{ t('page.accessGuard.captcha.activation') }}</p>
    </div>
    <div class="grid min-w-0 gap-3">
      <div class="flex min-w-0 items-start gap-2">
        <input
          :id="`${prefix}-enabled`"
          class="mt-1 shrink-0"
          type="checkbox"
          :checked="modelValue.enabled"
          :disabled="readOnly"
          @change="patch({ enabled: ($event.target as HTMLInputElement).checked })"
        />
        <label :for="`${prefix}-enabled`">{{ t('page.accessGuard.captcha.enabled') }}</label>
      </div>
      <div class="flex min-w-0 items-start gap-2">
        <input
          :id="`${prefix}-emergency`"
          class="mt-1 shrink-0"
          type="checkbox"
          :checked="modelValue.emergency_quota_only"
          :disabled="readOnly"
          @change="patch({ emergency_quota_only: ($event.target as HTMLInputElement).checked })"
        />
        <label :for="`${prefix}-emergency`">{{ t('page.accessGuard.captcha.emergency') }}</label>
      </div>
    </div>
    <fieldset class="grid min-w-0 gap-3 rounded-md border p-3" :disabled="readOnly">
      <legend class="w-auto px-1 text-sm font-medium">{{ t('page.accessGuard.captcha.scenes') }}</legend>
      <div class="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <div v-for="scene in modelValue.scenes" :key="scene.level" class="grid min-w-0 gap-1 self-start">
          <label :for="`${prefix}-scene-${scene.level}`">
            {{ t('page.accessGuard.captcha.scene', { level: t(`page.accessGuard.level.L${scene.level}`) }) }}
          </label>
          <input
            :id="`${prefix}-scene-${scene.level}`"
            class="ant-input w-full disabled:cursor-not-allowed disabled:opacity-60"
            type="text"
            dir="ltr"
            :value="scene.scene_id"
            :maxlength="sceneSchema.maxLength"
            :aria-invalid="!validScene(scene)"
            :aria-describedby="validScene(scene) ? undefined : `${prefix}-scene-${scene.level}-error`"
            :disabled="readOnly"
            autocomplete="off"
            spellcheck="false"
            @input="updateScene(scene.level, ($event.target as HTMLInputElement).value)"
          />
          <p v-if="!validScene(scene)" :id="`${prefix}-scene-${scene.level}-error`" class="text-sm text-destructive">
            {{ t('page.accessGuard.captcha.invalidScene') }}
          </p>
        </div>
      </div>
      <p v-if="duplicateScenes" role="status" class="text-sm text-destructive">
        {{ t('page.accessGuard.captcha.duplicateScenes') }}
      </p>
    </fieldset>
    <fieldset class="grid min-w-0 gap-3 rounded-md border p-3" :disabled="readOnly">
      <legend class="w-auto px-1 text-sm font-medium">{{ t('page.accessGuard.captcha.categories') }}</legend>
      <div class="grid min-w-0 gap-3 sm:grid-cols-2">
        <div v-for="item in modelValue.categories" :key="item.category" class="flex min-w-0 items-start gap-2">
          <input
            :id="`${prefix}-category-${item.category}`"
            class="mt-1 shrink-0"
            type="checkbox"
            :checked="item.enabled"
            :disabled="readOnly"
            @change="updateCategory(item.category, ($event.target as HTMLInputElement).checked)"
          />
          <label :for="`${prefix}-category-${item.category}`">
            {{ t('page.accessGuard.captcha.category', { category: t(`page.accessGuard.category.${item.category}`) }) }}
          </label>
        </div>
      </div>
      <p v-if="noEnabledCategory" role="status" class="text-sm text-destructive">
        {{ t('page.accessGuard.captcha.noEnabledCategory') }}
      </p>
    </fieldset>
  </section>
</template>

import type { components } from '@stuhelper/sdk/generated/guard';

export type Disposition = components['schemas']['Disposition'];
export type ReadingCategory = components['schemas']['ReadingCategory'];
export type RuleMode = components['schemas']['RuleMode'];
export type ThresholdSource = components['schemas']['ThresholdSource'];
export type TideMode = components['schemas']['TideMode'];

export const GUARD_DISPOSITIONS: readonly Disposition[] = [
  'allow',
  'rate_limit',
  'captcha',
  'suspend',
];

export const GUARD_TIDE_MODES: readonly TideMode[] = ['normal', 'enrollment', 'exams'];

export const GUARD_TIDE_MULTIPLIER_BOUNDS = {
  minimum: 1,
  maximum: 10,
} as const;

export const GUARD_RULE_MODES: readonly RuleMode[] = ['off', 'shadow', 'enforce'];

export const GUARD_THRESHOLD_SOURCES: readonly ThresholdSource[] = ['automatic', 'manual'];

export const GUARD_THRESHOLD_MANUAL_BOUNDS = {
  minimum: 1,
  maximum: 1_000_000_000_000_000,
} as const;

export const GUARD_SIGNAL_BOUNDS = {
  weight: { minimum: 0, maximum: 100 },
  decay_seconds: { minimum: 1, maximum: 86_400 },
} as const;

export const GUARD_CAPTCHA_SCENE_ID = {
  minLength: 0,
  maxLength: 64,
  pattern: /^[A-Za-z0-9_-]*$/,
} as const;

export const GUARD_READING_CATEGORIES: readonly ReadingCategory[] = [
  'catalog.list',
  'catalog.detail',
  'teacher.list',
  'teacher.detail',
  'review.read',
  'resource.meta',
  'resource.download',
  'search',
];

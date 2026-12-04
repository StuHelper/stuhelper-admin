import type { TypedSchema } from 'vee-validate';

import { isObject } from '@vben-core/shared/utils';

import {
  ZodArray,
  ZodBoolean,
  ZodDefault,
  ZodIntersection,
  ZodNullable,
  ZodNumber,
  ZodObject,
  ZodOptional,
  ZodPipe,
  ZodRecord,
  ZodString,
  ZodTransform,
  ZodTuple,
  ZodType,
  ZodUnion,
} from 'zod';

export function getInnerRule(rule: ZodType): ZodType | undefined {
  const inner =
    rule instanceof ZodDefault ||
    rule instanceof ZodNullable ||
    rule instanceof ZodOptional
      ? rule.unwrap()
      : undefined;
  return inner instanceof ZodType ? inner : undefined;
}

function inputRule(rule: ZodType): ZodType | undefined {
  if (!(rule instanceof ZodPipe)) return getInnerRule(rule);
  const input = rule.in instanceof ZodTransform ? rule.out : rule.in;
  return input instanceof ZodType ? input : undefined;
}

export function getBaseRules(rule: ZodType): ZodType {
  const input = inputRule(rule);
  return input ? getBaseRules(input) : rule;
}

export function getRuleDefault(rule: ZodType): unknown {
  if (rule instanceof ZodDefault) return rule.parse(undefined);
  const input = inputRule(rule);
  return input ? getRuleDefault(input) : undefined;
}

export function isRuleRequired(rule: ZodType): boolean {
  const input = rule instanceof ZodDefault ? getInnerRule(rule) : rule;
  return input !== undefined && !input.isOptional();
}

function initialValue(rule: unknown): unknown {
  return rule instanceof ZodType ? getRuleInitialValue(rule) : undefined;
}

export function getRuleInitialValue(rule: ZodType): unknown {
  const explicit = getRuleDefault(rule);
  if (explicit !== undefined) return explicit;
  if (rule instanceof ZodOptional || rule instanceof ZodNullable) return;
  if (rule instanceof ZodString) return '';
  if (rule instanceof ZodNumber) return 0;
  if (rule instanceof ZodBoolean) return false;
  if (rule instanceof ZodArray) return [];
  if (rule instanceof ZodRecord) return {};
  if (rule instanceof ZodObject) {
    return Object.fromEntries(
      Object.entries(rule.shape)
        .map(([key, field]) => [key, initialValue(field)])
        .filter(([, value]) => value !== undefined),
    );
  }
  if (rule instanceof ZodTuple) return rule.def.items.map(initialValue);
  if (rule instanceof ZodUnion) return initialValue(rule.options[0]);
  if (rule instanceof ZodPipe) return initialValue(inputRule(rule));
  if (rule instanceof ZodIntersection) {
    const left = initialValue(rule.def.left);
    const right = initialValue(rule.def.right);
    return isObject(left) && isObject(right) ? { ...left, ...right } : left ?? right;
  }
}

// VeeValidate 4 accepts TypedSchema but does not consume Standard Schema directly.
export function toTypedSchema(rule: ZodType): TypedSchema<unknown> {
  return {
    __type: 'VVTypedSchema',
    async parse(value) {
      const result = await rule.safeParseAsync(value);
      if (result.success) return { value: result.data, errors: [] };
      return {
        errors: result.error.issues.map((issue) => ({
          path: issue.path.map(String).join('.'),
          errors: [issue.message],
        })),
      };
    },
  };
}

export function isEventObjectLike(value: unknown) {
  return isObject(value) && Reflect.has(value, 'target') && Reflect.has(value, 'stopPropagation');
}

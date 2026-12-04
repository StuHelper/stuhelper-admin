import type { ComputedRef } from 'vue';

import type { ExtendedFormApi, FormActions, VbenFormProps } from './types';

import { computed, toRaw, unref, useSlots } from 'vue';

import { createContext } from '@vben-core/shadcn-ui';
import { isString, set } from '@vben-core/shared/utils';

import { useForm } from 'vee-validate';

import { getRuleInitialValue } from './form-render/helper';

type ExtendFormProps = VbenFormProps & { formApi?: ExtendedFormApi };

export const [injectFormProps, provideFormProps] =
  createContext<[ComputedRef<ExtendFormProps> | ExtendFormProps, FormActions]>(
    'VbenFormProps',
  );

export const [injectComponentRefMap, provideComponentRefMap] =
  createContext<Map<string, unknown>>('ComponentRefMap');

export function useFormInitial(
  props: ComputedRef<VbenFormProps> | VbenFormProps,
) {
  const slots = useSlots();
  const initialValues = generateInitialValues();

  const form = useForm({
    ...(Object.keys(initialValues)?.length ? { initialValues } : {}),
  });

  const delegatedSlots = computed(() => {
    const resultSlots: string[] = [];

    for (const key of Object.keys(slots)) {
      if (key !== 'default') {
        resultSlots.push(key);
      }
    }
    return resultSlots;
  });

  function generateInitialValues() {
    const values: Record<string, unknown> = {};
    for (const field of unref(props).schema ?? []) {
      if (Reflect.has(field, 'defaultValue')) {
        set(values, field.fieldName, field.defaultValue);
      } else if (field.rules && !isString(field.rules)) {
        const value = getRuleInitialValue(toRaw(field.rules));
        if (value !== undefined) set(values, field.fieldName, value);
      }
    }
    return values;
  }

  return {
    delegatedSlots,
    form,
  };
}

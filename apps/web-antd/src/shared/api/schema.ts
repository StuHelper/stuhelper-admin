import { ApiError } from './errors';

/**
 * Runtime validation of untrusted JSON against the shipped OpenAPI 3.0 schema.
 * Generated TypeScript types describe the contract but do not check responses,
 * so every response passes through this function before it is typed.
 */
type Schema = Record<string, unknown>;
export type SchemaSet = Record<string, unknown>;

export interface ValidationOptions {
  maxItems?: number;
}

const maxDepth = 24;
const maxItems = 1000;
const dateTime =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function calendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// JSON Schema compares objects independently of their member order.
function sortedJson(_key: string, value: unknown): unknown {
  return record(value)
    ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => a < b ? -1 : Number(a > b)))
    : value;
}

function validString(value: string, schema: Schema) {
  const length = [...value].length;
  if (typeof schema.maxLength === 'number' && length > schema.maxLength)
    return false;
  if (typeof schema.minLength === 'number' && length < schema.minLength)
    return false;
  if (schema.format === 'date' && !calendarDate(value)) return false;
  if (schema.format === 'date-time' && !(dateTime.test(value) && calendarDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value)))) return false;
  if (schema.format === 'uuid' && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)) return false;
  if (schema.format === 'byte' && !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return false;
  if (schema.format === 'uri' && (!URL.canParse(value) || /\s/u.test(value) || [...value].some(char => (char.codePointAt(0) ?? 0) < 32))) return false;
  if (typeof schema.pattern === 'string') {
    try {
      return new RegExp(schema.pattern, 'u').test(value);
    } catch {
      return false;
    }
  }
  return true;
}

function validNumber(value: number, schema: Schema) {
  if (!Number.isFinite(value)) return false;
  if (schema.type === 'integer' && !Number.isSafeInteger(value)) return false;
  if (schema.format === 'int32' && (value < -2_147_483_648 || value > 2_147_483_647)) return false;
  const { minimum, maximum } = schema;
  if (
    typeof minimum === 'number' &&
    (schema.exclusiveMinimum === true ? value <= minimum : value < minimum)
  )
    return false;
  if (
    typeof maximum === 'number' &&
    (schema.exclusiveMaximum === true ? value >= maximum : value > maximum)
  )
    return false;
  return true;
}

export function validates(
  value: unknown,
  schema: unknown,
  schemas: SchemaSet,
  depth = 0,
  options?: ValidationOptions,
): boolean {
  if (!record(schema) || depth > maxDepth) return false;
  if (typeof schema.$ref === 'string') {
    // OpenAPI 3.0 writes a nullable reference as { $ref, nullable: true }; the
    // nullable flag sits next to the reference, not inside the target.
    if (value === null && schema.nullable === true) return true;
    const target = schemas[schema.$ref.split('/').at(-1) ?? ''];
    return validates(value, target, schemas, depth + 1, options);
  }
  if (value === null) return schema.nullable === true;
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return false;
  if (schema.not !== undefined && validates(value, schema.not, schemas, depth + 1, options)) return false;
  if (Array.isArray(schema.allOf) && !schema.allOf.every(part => validates(value, part, schemas, depth + 1, options))) return false;
  if (Array.isArray(schema.oneOf) && schema.oneOf.filter(part => validates(value, part, schemas, depth + 1, options)).length !== 1) return false;
  if (Array.isArray(schema.anyOf) && !schema.anyOf.some(part => validates(value, part, schemas, depth + 1, options))) return false;
  // Subschemas in not/allOf can constrain a value without declaring its type.
  const type = schema.type ?? (Array.isArray(value) ? 'array' : typeof value);
  switch (type) {
    case 'array': {
      const arrayLimit =
        typeof schema.maxItems === 'number'
          ? schema.maxItems
          : (options?.maxItems ?? maxItems);
      if (!Array.isArray(value) || value.length > arrayLimit) return false;
      if (typeof schema.minItems === 'number' && value.length < schema.minItems)
        return false;
      if (schema.items !== undefined && !value.every((item) => validates(item, schema.items, schemas, depth + 1, options))) return false;
      if (schema.uniqueItems === true) {
        const seen = new Set<string>();
        for (const item of value) {
          const key = JSON.stringify(item, sortedJson);
          if (seen.has(key)) return false;
          seen.add(key);
        }
      }
      return true;
    }
    case 'boolean': {
      return typeof value === 'boolean';
    }
    case 'integer':
    case 'number': {
      return typeof value === 'number' && validNumber(value, schema);
    }
    case 'object': {
      if (!record(value)) return false;
      const keys = Object.keys(value);
      if (keys.length > maxItems) return false;
      if (
        typeof schema.minProperties === 'number' &&
        keys.length < schema.minProperties
      )
        return false;
      if (
        typeof schema.maxProperties === 'number' &&
        keys.length > schema.maxProperties
      )
        return false;
      if (schema.properties !== undefined && !record(schema.properties))
        return false;
      const properties = record(schema.properties) ? schema.properties : {};
      if (
        Array.isArray(schema.required) &&
        schema.required.some(
          (key) => typeof key !== 'string' || !(key in value),
        )
      )
        return false;
      return keys.every((key) => {
        if (key in properties)
          return validates(
            value[key],
            properties[key],
            schemas,
            depth + 1,
            options,
          );
        if (record(schema.additionalProperties))
          return validates(
            value[key],
            schema.additionalProperties,
            schemas,
            depth + 1,
            options,
          );
        return schema.additionalProperties !== false;
      });
    }
    case 'string': {
      return typeof value === 'string' && validString(value, schema);
    }
    default: {
      return false;
    }
  }
}

export type Validator<T> = (value: unknown) => T;

/** Build a validator for one named component schema or a list of it. */
export function schemaOf<T>(
  schemas: SchemaSet,
  name: string,
  list = false,
  options?: ValidationOptions,
): Validator<T> {
  const target = schemas[name];
  if (!record(target)) throw new Error(`Unknown contract schema: ${name}`);
  const shape = list ? { type: 'array', items: target } : target;
  return (value) => {
    if (!validates(value, shape, schemas, 0, options))
      throw new ApiError('incompatible');
    // The value matched the contract schema that the generated type is derived from.
    return value as T;
  };
}

export const stringList: Validator<string[]> = (value) => {
  if (
    !Array.isArray(value) ||
    value.length > maxItems ||
    !value.every((item) => typeof item === 'string')
  )
    throw new ApiError('incompatible');
  return value;
};

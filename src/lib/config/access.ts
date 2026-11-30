/**
 * Pure key-path access over validated config data (design "access.ts (pure)",
 * decisions D6 and D8).
 *
 * "Unknown key" and "unset key" are told apart by walking the zod schema shape,
 * not the data (D6): an absent schema-defined key and a key that does not
 * exist look the same in parsed data.
 *
 * A path segment whose schema is a ZodObject (after seeing through wrappers
 * such as optional, nullable, default, pipe/preprocess, readonly, catch and
 * lazy) is a section; any other schema is a leaf. Arrays are leaves and their
 * elements are not addressable (D8).
 *
 * No file system access happens here.
 */
import { z } from "zod";
import { unknownKeyError, unsetError } from "./errors";

/** A zod object schema of any shape and strictness. */
export type ObjectSchema = z.ZodObject<z.core.$ZodShape, z.core.$ZodObjectConfig>;

/** True for a Null_Value: `null`, `undefined` (absent) or `""` (Requirement 10.7). */
export function isNullValue(v: unknown): boolean {
  return v === null || v === undefined || v === "";
}

/** True when `v` is not a Null_Value. `0`, `false` and `[]` are set values. */
export function isSetValue(v: unknown): boolean {
  return !isNullValue(v);
}

/**
 * Returns the ZodObject inside `schema` when `schema` is a section, seeing
 * through the wrapper types zod adds around a schema; otherwise `undefined`.
 */
function asSection(
  schema: z.core.$ZodType,
  depth = 0,
): z.core.$ZodObject | undefined {
  // Guards against pathological self-referencing lazy schemas.
  if (depth > 32) return undefined;
  if (schema instanceof z.core.$ZodObject) return schema;
  if (
    schema instanceof z.core.$ZodOptional ||
    schema instanceof z.core.$ZodNullable ||
    schema instanceof z.core.$ZodDefault ||
    schema instanceof z.core.$ZodPrefault ||
    schema instanceof z.core.$ZodNonOptional ||
    schema instanceof z.core.$ZodCatch ||
    schema instanceof z.core.$ZodReadonly
  ) {
    return asSection(schema._zod.def.innerType, depth + 1);
  }
  if (schema instanceof z.core.$ZodPipe) {
    // preprocess = pipe(transform, base): the object is on the output side.
    // object.transform(...) = pipe(object, transform): it is on the input side.
    return (
      asSection(schema._zod.def.out, depth + 1) ??
      asSection(schema._zod.def.in, depth + 1)
    );
  }
  if (schema instanceof z.core.$ZodLazy) {
    return asSection(schema._zod.def.getter(), depth + 1);
  }
  return undefined;
}

function shapeOf(section: z.core.$ZodObject): Readonly<Record<string, z.core.$ZodType>> {
  return section._zod.def.shape;
}

function hasOwn(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

/**
 * True when `keyPath` names a leaf of `schema`. A path that ends at a section,
 * continues past a leaf, contains an empty segment or names a key missing from
 * the shape is not a leaf path.
 */
export function schemaHasPath(schema: ObjectSchema, keyPath: string): boolean {
  const segments = keyPath.split(".");
  let section: z.core.$ZodObject = schema;
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    const shape = shapeOf(section);
    if (segment === undefined || segment === "" || !hasOwn(shape, segment)) {
      return false;
    }
    const child = shape[segment];
    if (child === undefined) return false;
    const childSection = asSection(child);
    const isLast = i === segments.length - 1;
    if (isLast) return childSection === undefined;
    if (childSection === undefined) return false; // continues past a leaf
    section = childSection;
  }
  return false;
}

/** Every leaf (non-section) key of `schema` as a dotted path, in shape order. */
export function listLeafPaths(schema: ObjectSchema): string[] {
  const out: string[] = [];
  const walk = (section: z.core.$ZodObject, prefix: string): void => {
    for (const [key, child] of Object.entries(shapeOf(section))) {
      const path = prefix === "" ? key : `${prefix}.${key}`;
      const childSection = asSection(child);
      if (childSection === undefined) out.push(path);
      else walk(childSection, path);
    }
  };
  walk(schema, "");
  return out;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Returns the value at `keyPath` in validated `data`.
 *
 * Throws ConfigError `unknown_key` when `keyPath` is not a leaf of `schema`,
 * and `unset` when the value is a Null_Value. `sourcePath` is the config file
 * path used in the message. No default value is ever supplied.
 */
export function resolveKey(
  schema: ObjectSchema,
  data: unknown,
  keyPath: string,
  sourcePath: string,
): unknown {
  if (!schemaHasPath(schema, keyPath)) {
    throw unknownKeyError(keyPath, sourcePath);
  }
  let current: unknown = data;
  for (const segment of keyPath.split(".")) {
    current =
      isRecord(current) && hasOwn(current, segment) ? current[segment] : undefined;
    if (current === undefined) break;
  }
  if (isNullValue(current)) {
    throw unsetError(keyPath, sourcePath);
  }
  return current;
}

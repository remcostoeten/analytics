import { Type } from "@sinclair/typebox";
import type { ObjectOptions, SchemaOptions, TLiteral, TSchema, TUnion } from "@sinclair/typebox";

import { registerFormats } from "./formats";

registerFormats();

type Literals<Values extends readonly (string | number)[]> = {
  -readonly [Key in keyof Values]: TLiteral<Values[Key]>;
};

/**
 * @name nullable
 * @description Accepts the given schema or `null`, for fields that are always present but may be
 * empty; `options` carries annotations such as `description` onto the union.
 *
 * @example
 * const Geo = Type.Object({ city: nullable(Type.String()) });
 */
export function nullable<Schema extends TSchema>(schema: Schema, options?: SchemaOptions) {
  return Type.Union([schema, Type.Null()], options);
}

export const NextCursor = nullable(
  Type.String({ description: "Pass as `cursor` for the next page; null on the last page." }),
);

export type List<Item> = { data: Item[]; nextCursor: string | null };

/**
 * @name listOf
 * @description Wraps an item schema in the paginated list shape every list route returns;
 * `options` carries annotations such as `examples`.
 *
 * @example
 * const TokenList = listOf(ApiToken, { examples: [tokenList] });
 */
export function listOf<Item extends TSchema>(item: Item, options?: ObjectOptions) {
  return Type.Object(
    {
      data: Type.Array(item),
      nextCursor: NextCursor,
    },
    options,
  );
}

/**
 * @name dataOf
 * @description Wraps a schema in the `{ data }` envelope single-resource routes return.
 *
 * @example
 * const ProjectResponse = dataOf(Project);
 */
export function dataOf<Value extends TSchema>(value: Value) {
  return Type.Object({ data: value });
}

/**
 * @name oneOf
 * @description A union of string or number literals, the TypeBox 0.34 form of a finite set such as
 * `"public" | "private"`. Its static type is the union of the given values; `options` carries
 * annotations such as `description` into the OpenAPI document.
 *
 * @example
 * const Visibility = oneOf(["public", "private"]);
 */
export function oneOf<const Values extends readonly [string | number, ...(string | number)[]]>(
  values: Values,
  options?: SchemaOptions,
): TUnion<Literals<Values>> {
  // Array.map cannot carry a tuple type through, so the union of literals is restated for TypeBox.
  return Type.Union(
    values.map((value) => Type.Literal(value)),
    options,
  ) as TUnion<Literals<Values>>;
}

export type Choices<Value extends string> = TUnion<TLiteral<Value>[]>;

/**
 * @name valuesOf
 * @description Reads the values of a finite set built with `oneOf`, or of a union of its
 * literals, in their declared order.
 *
 * @example
 * valuesOf(Visibility); // ["public", "private"]
 */
export function valuesOf<Value extends string>(schema: Choices<Value>): readonly Value[] {
  return schema.anyOf.map((literal) => literal.const);
}

/**
 * @name isOneOf
 * @description Builds a type guard that tells whether a string is one of the values of a finite
 * set built with `oneOf`.
 *
 * @example
 * const isVisibility = isOneOf(Visibility);
 * if (isVisibility(raw)) return raw;
 */
export function isOneOf<Value extends string>(schema: Choices<Value>) {
  const values = new Set<string>(valuesOf(schema));
  return (value: string): value is Value => values.has(value);
}

export const Timestamp = Type.String({
  format: "date-time",
  description: "ISO 8601 timestamp in UTC.",
});
export const Day = Type.String({ format: "date" });
export const Id = Type.String({ minLength: 1, maxLength: 128 });
export const Count = Type.Integer({ minimum: 0 });
export const Ratio = Type.Number({
  minimum: 0,
  maximum: 1,
  description: "A fraction from 0 to 1; `0.25` is 25%.",
});
export const Milliseconds = Type.Number({ minimum: 0 });
export const Url = Type.String({ format: "uri" });

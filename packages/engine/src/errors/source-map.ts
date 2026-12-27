import type { Nullable } from "@spoar/shared/semantic";

export type SourceMap = {
  version: number;
  sources: string[];
  names: string[];
  mappings: string;
  sourceRoot?: string;
};

export type OriginalPosition = {
  file: string;
  line: number;
  column: number;
  function: Nullable<string>;
};

const digits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

// Base64 variable-length quantities: five bits a digit, the sixth continuing, the lowest the sign.
function decodeSegment(segment: string) {
  const values: number[] = [];
  let value = 0;
  let shift = 0;
  for (const char of segment) {
    const digit = digits.indexOf(char);
    if (digit < 0) return [];
    value += (digit & 31) << shift;
    if (digit & 32) shift += 5;
    else {
      values.push(value & 1 ? -(value >>> 1) : value >>> 1);
      value = 0;
      shift = 0;
    }
  }
  return values;
}

/**
 * @name originalPosition
 * @description Where a generated position came from, by a version 3 source map: `line` and
 * `column` count from 1 as browsers report them, and so does the answer. Null when the map has
 * nothing for that line at or before the column.
 *
 * @example
 * originalPosition(map, 1, 3021); // { file: "src/cart.ts", line: 12, column: 5, function: "total" }
 */
export function originalPosition(
  map: SourceMap,
  line: number,
  column: number,
): Nullable<OriginalPosition> {
  const lines = map.mappings.split(";");
  if (line < 1 || line > lines.length) return null;
  let source = 0;
  let sourceLine = 0;
  let sourceColumn = 0;
  let name = 0;
  let found: Nullable<OriginalPosition> = null;
  for (let index = 0; index < line; index += 1) {
    let generated = 0;
    for (const segment of (lines[index] ?? "").split(",")) {
      const fields = decodeSegment(segment);
      const [step = 0, sourceStep, lineStep = 0, columnStep = 0, nameStep] = fields;
      generated += step;
      if (sourceStep === undefined) continue;
      source += sourceStep;
      sourceLine += lineStep;
      sourceColumn += columnStep;
      if (nameStep !== undefined) name += nameStep;
      if (index !== line - 1 || generated > column - 1) continue;
      const file = map.sources[source];
      if (file === undefined) continue;
      found = {
        file: `${map.sourceRoot ?? ""}${file}`,
        line: sourceLine + 1,
        column: sourceColumn + 1,
        function: nameStep === undefined ? null : (map.names[name] ?? null),
      };
    }
  }
  return found;
}

/**
 * @name fileKey
 * @description The name a frame's script and its source map are matched on: the last path
 * segment, without query or hash.
 *
 * @example
 * fileKey("https://site.test/assets/app-9f8a.js?v=2"); // "app-9f8a.js"
 */
export function fileKey(file: string) {
  const [path = ""] = file.split(/[?#]/);
  return path.slice(path.lastIndexOf("/") + 1);
}

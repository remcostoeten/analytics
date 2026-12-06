import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";

import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";
import type ts from "typescript";

export type PropType = "string" | "number" | "boolean" | "null" | "object" | "array";

export type DeclaredProp = {
  key: string;
  optional: boolean;
  types: PropType[];
  literals: Nullable<string[]>;
};

export type DeclaredEvent = { name: string; props: DeclaredProp[] };

export type Declared = { events: DeclaredEvent[]; warnings: string[] };

export type DeclaredSource = { file: string; type: string; tsconfig: string };

type TypeScript = typeof ts;

type Classified = {
  types: Set<PropType>;
  literals: string[];
  openString: boolean;
  optional: boolean;
  unresolved: boolean;
};

const allTypes: readonly PropType[] = ["string", "number", "boolean", "null", "object", "array"];
const noInputsFound = 18003;

async function loadTypeScript(): Promise<Nullable<TypeScript>> {
  try {
    const loaded = await import("typescript");
    return loaded.default;
  } catch {
    return null;
  }
}

function message(compiler: TypeScript, diagnostic: ts.Diagnostic) {
  const text = compiler.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
  if (!diagnostic.file || diagnostic.start === undefined) return text;
  const { line, character } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
  const path = relative(process.cwd(), diagnostic.file.fileName);
  return `${path}:${line + 1}:${character + 1} ${text}`;
}

function findType(
  compiler: TypeScript,
  checker: ts.TypeChecker,
  source: ts.SourceFile,
  name: string,
): Nullable<ts.Symbol> {
  const module = checker.getSymbolAtLocation(source);
  if (!module) return null;
  const exported = checker.getExportsOfModule(module).find((symbol) => symbol.name === name);
  if (!exported) return null;
  const target =
    exported.flags & compiler.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
  const typeFlags = compiler.SymbolFlags.TypeAlias | compiler.SymbolFlags.Interface;
  return target.flags & typeFlags ? target : null;
}

function classifyPart(
  compiler: TypeScript,
  checker: ts.TypeChecker,
  part: ts.Type,
  into: Classified,
) {
  const flags = compiler.TypeFlags;
  if (part.flags & (flags.Any | flags.Unknown)) {
    into.unresolved = true;
  } else if (part.flags & flags.Never) {
    return;
  } else if (part.isStringLiteral()) {
    into.types.add("string");
    into.literals.push(part.value);
  } else if (part.flags & (flags.String | flags.TemplateLiteral | flags.StringMapping)) {
    into.types.add("string");
    into.openString = true;
  } else if (part.flags & flags.NumberLike) {
    into.types.add("number");
  } else if (part.flags & flags.BooleanLike) {
    into.types.add("boolean");
  } else if (part.flags & flags.Null) {
    into.types.add("null");
  } else if (part.flags & (flags.Undefined | flags.Void)) {
    into.optional = true;
  } else if (checker.isArrayType(part) || checker.isTupleType(part)) {
    into.types.add("array");
  } else if (part.flags & (flags.Object | flags.NonPrimitive | flags.Intersection)) {
    into.types.add("object");
  } else {
    into.unresolved = true;
  }
}

function readProp(
  compiler: TypeScript,
  checker: ts.TypeChecker,
  event: string,
  symbol: ts.Symbol,
  warnings: string[],
): DeclaredProp {
  const type = checker.getTypeOfSymbol(symbol);
  const classified: Classified = {
    types: new Set(),
    literals: [],
    openString: false,
    optional: (symbol.flags & compiler.SymbolFlags.Optional) !== 0,
    unresolved: false,
  };
  for (const part of type.isUnion() ? type.types : [type]) {
    classifyPart(compiler, checker, part, classified);
  }
  if (classified.unresolved) {
    warnings.push(
      `${event}.${symbol.name} has the type ${checker.typeToString(type)}, which cannot be checked; every value type is allowed`,
    );
    return {
      key: symbol.name,
      optional: classified.optional,
      types: [...allTypes],
      literals: null,
    };
  }
  const closed = classified.types.has("string") && !classified.openString;
  return {
    key: symbol.name,
    optional: classified.optional,
    types: allTypes.filter((candidate) => classified.types.has(candidate)),
    literals: closed ? [...new Set(classified.literals)] : null,
  };
}

function readEvent(
  compiler: TypeScript,
  checker: ts.TypeChecker,
  symbol: ts.Symbol,
  warnings: string[],
): DeclaredEvent {
  const type = checker.getTypeOfSymbol(symbol);
  if (type.flags & (compiler.TypeFlags.Any | compiler.TypeFlags.Unknown)) {
    warnings.push(
      `${symbol.name} has the props type ${checker.typeToString(type)}; no props are declared`,
    );
    return { name: symbol.name, props: [] };
  }
  return {
    name: symbol.name,
    props: checker
      .getPropertiesOfType(checker.getNonNullableType(type))
      .map((prop) => readProp(compiler, checker, symbol.name, prop, warnings)),
  };
}

/**
 * @name readDeclaredEvents
 * @description Reads the events type an app passes to `createAnalytics<Events>()` with the app's
 * own TypeScript compiler and tsconfig, and describes each event and its props as plain data for
 * `spoar check`: the value types each prop allows, whether it may be left out, and the strings
 * of a closed literal union. `typescript` is loaded only when this runs. A missing file, tsconfig
 * or type is an error; type errors in the file and props whose type cannot be checked are
 * warnings, and such props allow every value type.
 *
 * @example
 * const declared = await readDeclaredEvents({ file: "src/events.ts", type: "Events", tsconfig: "tsconfig.json" });
 * if (declared.ok) for (const event of declared.value.events) console.log(event.name);
 */
export async function readDeclaredEvents(
  source: DeclaredSource,
): Promise<Result<Declared, string>> {
  const compiler = await loadTypeScript();
  if (!compiler) {
    return err("typescript is not installed; add it to the project's devDependencies");
  }
  const file = resolve(source.file);
  const tsconfig = resolve(source.tsconfig);
  if (!existsSync(file)) return err(`No events file at ${source.file}; pass --events`);
  if (!existsSync(tsconfig)) return err(`No tsconfig at ${source.tsconfig}; pass --tsconfig`);
  const configProblems: string[] = [];
  const parsed = compiler.getParsedCommandLineOfConfigFile(tsconfig, undefined, {
    ...compiler.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      configProblems.push(message(compiler, diagnostic));
    },
  });
  if (!parsed || configProblems.length > 0) {
    return err(`${source.tsconfig} cannot be read: ${configProblems.join("; ")}`);
  }
  const warnings = parsed.errors
    .filter((diagnostic) => diagnostic.code !== noInputsFound)
    .map((diagnostic) => message(compiler, diagnostic));
  const program = compiler.createProgram({
    rootNames: [file],
    options: { ...parsed.options, noEmit: true },
    projectReferences: parsed.projectReferences,
  });
  const sourceFile = program.getSourceFile(file);
  if (!sourceFile) return err(`${source.file} is not part of the program for ${source.tsconfig}`);
  for (const diagnostic of [
    ...program.getSyntacticDiagnostics(sourceFile),
    ...program.getSemanticDiagnostics(sourceFile),
  ]) {
    warnings.push(message(compiler, diagnostic));
  }
  const checker = program.getTypeChecker();
  const symbol = findType(compiler, checker, sourceFile, source.type);
  if (!symbol)
    return err(`${source.file} does not export a type named ${source.type}; pass --type`);
  const type = checker.getDeclaredTypeOfSymbol(symbol);
  if (!(type.flags & (compiler.TypeFlags.Object | compiler.TypeFlags.Intersection))) {
    return err(
      `${source.type} in ${source.file} must be an object type with one property per event`,
    );
  }
  const events = checker
    .getPropertiesOfType(type)
    .map((event) => readEvent(compiler, checker, event, warnings));
  return ok({ events, warnings });
}

type Option<Value> = { value: Value; label: string };

type Choice<Value> = Value | { value: Value };

function valueOf<Value extends string | number>(choice: Choice<Value>): Value {
  return typeof choice === "object" ? choice.value : choice;
}

/**
 * @name isOption
 * @description Builds a type guard that tells whether a value is one of a fixed list of choices,
 * given either as plain values or as `{ value, label }` options.
 *
 * @example
 * const isPeriod = isOption(periods);
 * if (isPeriod(raw)) router.push(`?period=${raw}`);
 */
export function isOption<Value extends string | number>(choices: readonly Choice<Value>[]) {
  return (value: unknown): value is Value => choices.some((choice) => valueOf(choice) === value);
}

/**
 * @name labelOf
 * @description The label of the option holding `value`, or the value itself when no option has it.
 *
 * @example
 * const label = labelOf(periods, "30d");
 */
export function labelOf<Value extends string | number>(
  options: readonly Option<Value>[],
  value: Value,
) {
  return options.find((option) => option.value === value)?.label ?? String(value);
}

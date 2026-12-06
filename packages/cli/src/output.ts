import type { Environment } from "./config";

export type Stream = { isTTY?: boolean; write: (text: string) => unknown };

export type Output = {
  line: (text?: string) => void;
  bold: (text: string) => string;
  red: (text: string) => string;
  yellow: (text: string) => string;
  dim: (text: string) => string;
};

/**
 * @name usesColor
 * @description Whether output to a stream may carry ANSI colors: only on a TTY, and never when
 * `NO_COLOR` is set to any non-empty value.
 *
 * @example
 * usesColor(process.stdout, process.env); // false in CI logs
 */
export function usesColor(stream: Stream, env: Environment): boolean {
  return stream.isTTY === true && !env.NO_COLOR;
}

/**
 * @name createOutput
 * @description Plain text output to a stream, with color helpers that are no-ops when
 * `usesColor` says no, so the same text reads the same in a terminal and in a CI log.
 *
 * @example
 * const out = createOutput(process.stdout, process.env);
 * out.line(out.red("2 errors"));
 */
export function createOutput(stream: Stream, env: Environment): Output {
  const color = usesColor(stream, env);
  function paint(open: number, close: number) {
    return (text: string) => (color ? `\u001b[${open}m${text}\u001b[${close}m` : text);
  }
  return {
    line: (text = "") => {
      stream.write(`${text}\n`);
    },
    bold: paint(1, 22),
    red: paint(31, 39),
    yellow: paint(33, 39),
    dim: paint(2, 22),
  };
}

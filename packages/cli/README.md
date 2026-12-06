# @spoar/cli

The `spoar` command. Its `check` compares the events an app declares in its `Events` type with the events its project really receives, and fails CI when they drift apart (decision 49 in `docs/v2/plan.md`). This release ships the binary, its configuration, `--help` and `--version`; `check` follows in a later release.

It runs on Node 22 or later and on Bun. `typescript` is a peer dependency, so `check` reads the type with the app's own compiler; `--help` and `--version` work without it.

## Install

```bash
npm install --save-dev @spoar/cli typescript
```

```bash
npx spoar --help
```

## Configuration

Each setting comes from a flag first, then `spoar.json` in the working directory, then the environment.

| Flag | `spoar.json` | Environment | Default |
| --- | --- | --- | --- |
| `--project <id>` | `project` | `SPOAR_PROJECT` | none, required |
| `--api <url>` | `api` | `SPOAR_API` | `https://api.analytics.remcostoeten.nl` |
| `--events <file>` | `events` | | `src/events.ts` |
| `--type <name>` | `type` | | `Events` |
| `--tsconfig <file>` | `tsconfig` | | the nearest `tsconfig.json` |
| `--period <period>` | `period` | | `30d` |
| `--fail-on <level>` | `failOn` | | `error` |

The token is a read-scoped `at_live_` API token in `SPOAR_TOKEN`. It is never a flag or a `spoar.json` key, so it does not land in shell history or in the repository.

```json
{
  "project": "remcostoeten.nl",
  "events": "src/analytics/events.ts"
}
```

## Exit codes

| Code | Means |
| --- | --- |
| `0` | Clean at the chosen `--fail-on` level |
| `1` | Findings at or above `--fail-on` |
| `2` | A configuration, auth or network error |

Output is plain text, without color when `NO_COLOR` is set or stdout is not a terminal.

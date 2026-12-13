# Changelog

All notable changes to the `indianopinion` npm package. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- Requests have a deadline: `IO_TIMEOUT` seconds, default 30, from connect to the last byte, in the CLI (`AbortSignal.timeout`) and in `io.sh` (`curl --max-time`). A server that accepts and stalls now ends as `{"ok":false,"error":"network","message":"No answer from ... within 30 s ..."}`, exit 7, instead of hanging for minutes (#41).
- A 200 whose JSON is not the documented shape is `bad_response`, exit 7, instead of success with zero results: `briefs` needs an object with an `items` list of briefs that each have an `id` and a `title`, and `brief <id>` needs one such brief. `io.sh` makes the same checks when jq is installed, and exits 7 instead of 0 when its jq step fails (#41).
- `io.sh`: an invalid `--limit` (on `briefs`, `digest`, `topics list` and `breaking recent`) or a bad `prefs set --digest`/`--nudges` value now stops with exit 2 before any request. The validators ran inside a command substitution, so the usage error was printed and the command carried on and exited 0; `prefs set --digest maybe` even sent a malformed body. The CLI also checks `--limit` before the request on `digest`, `topics list` and `breaking recent` (#28).
- `io.sh` with jq prints an error from the API in the CLI's shape, `{"ok":false,"error":...,"message":...,"status":...}` plus `field`, `allowed`, `attempts_left`, `suggestion`, `options`, `scope` and `retry_after` when the API sends them, instead of the API's own body (WordPress's `{code, message, data}`). A body that is not JSON gives `http_<status>`, as in the CLI. Without jq the body is still passed through unchanged (#29).
- `brief --include coverage` returns the per-outlet framing as `coverage` (`[{outlet, framing, note}]`, the MCP `get_brief` shape) instead of under the REST name `stances`, in the CLI and in `io.sh`. With `--include`, `stances` is no longer in the output; without `--include` the REST payload is unchanged (#27).
- `briefs --category` with a category that matches nothing no longer looks like a quiet day: when the category is not among those of the newest 100 briefs, the empty answer carries a `warning` and `categories_seen`, in the CLI and in `io.sh` with jq. The exit code stays 0, because the API keeps no list of categories to check against. README and SKILL.md say how `--category` matches and how to list the categories in use (#30).
- README: `npm i -g github:IndianOpinion/cli` installs the `main` branch, not "the newest release" as the comment said; a `#v0.2.2` line installs the tagged release. The registry package is still unpublished (#1).
- `io.sh topics list --limit N` without jq is a usage error (exit 2) that says the flag needs jq, before any request, as `digest --limit` already is. It used to print every suggestion and exit 0, so the limit was silently ignored.
- `briefs` refuses a window whose `--until` is not later than `--since` (exit 6, `invalid_field`, a message that names both values) before any request, in the CLI and in `io.sh`, instead of answering an empty result that reads like "no news matched". Times are compared as instants, so offsets such as `+05:30` count. The MCP server's `search_briefs` does the same (IndianOpinion/mcp#20).

## [0.2.2] - 2026-10-22

### Fixed

- `login start` names `indianopinion login verify --email <address> --code <6 digits>` (in io.sh, `io login verify ...`) as the next step instead of the REST POST, and gives the unsubscribe hint as a full command (#19).
- `topics unfollow` takes what `topics follow` takes: a topic_id, `--id`, `--key` or the topic name; the follow answer's `next` names the CLI command that undoes it (#20).
- `doctor` on a fresh install without a token exits 0: the token check is still reported (`ok: false`, `required: false`) and the answer carries `signed_in: false` (#22).
- `io.sh <command> --help` shows the help and exits 0 (#18); `io.sh` with no arguments exits 2, as the CLI does (#24).
- The #14 regression test runs its child with the TAP reporter, so `npm test` passes on Node 24 (#17).

## [0.2.1] - 2026-10-19

### Added

- `account close --yes`: closes the account through `POST /agent/close`. Every token is revoked,
  every email stops and sign-in is disabled. It is deactivation, not deletion; the answer carries the
  retention statement (IndianOpinion/mcp#3).
- `briefs --until`, and `breaking recent --cursor` for windows of more than 500 events.
- `io.sh`: `briefs --q`, `--category`, `--until` and `--cursor`; `brief <url>` and `--include`;
  `doctor`, `token new`, `browser-link`, `account close`; `prefs set --digest` and `--nudges`;
  `topics follow --id`; `digest --limit`; `breaking recent --limit`, `--would-send` and `--cursor`;
  `--token` and `--api`. With jq it prints the same JSON as the CLI, and a cursor from either works
  in the other (#5, #11).
- SECURITY.md and CONTRIBUTING.md (#16).

### Fixed

- Unknown flags and extra words are usage errors (exit 2) in the CLI and `io.sh`, never ignored (#2).
- Usage errors exit 2 on every path, also through an installed bin; regression tests cover it (#3).
- `doctor` fails the version check only when this build is older than the published one (#4).
- `--since` and `--until` must be ISO 8601; anything else is exit 6 (#6).
- `brief --include` rejects unknown field names with exit 6 (#7).
- `io.sh` URL-encodes query values, so a `+05:30` offset or `&` survives (#12).
- The `io.sh` install line creates `~/bin` first (#13).
- The MCP bridge test skips with a hint when `../mcp` has no `node_modules` (#14).
- Docs, help and the login notice say that verifying a new address switches on the daily digest and
  Breaking News, and that `unsubscribe --what all --yes` stops both (#15).
- Following `--cursor` never skips a brief, even if the API returns more than the page asked for.

## [0.2.0] - 2026-10-18

First public release, from https://github.com/IndianOpinion/cli under the MIT
licence, and the first version meant for the npm registry. Version 0.1.0 was
distributed only as a tarball from https://indianopinion.org/agents/cli/.

### Added

- `briefs` uses the paging of `GET /wp-json/io/v1/briefs`: `--q` and
  `--category` are sent to the API, and `--cursor` follows the API's
  `next_cursor`. Against an API that does not page yet, the CLI filters and
  pages locally as before.
- Public commands: `briefs`, `brief` (by id or article URL).
- Account commands: `login start` and `login verify` (email code), `me`,
  `prefs`, `topics`, `digest`, `breaking`, `unsubscribe`, `token`.
- `mcp`: a stdio bridge to https://indianopinion.org/mcp for clients that only
  speak stdio; it stores the token returned by `signup_verify`.
- `skill install`: writes the Agent Skills file.
- `doctor`, `--help --json`, stable exit codes, JSON output when stdout is not
  a terminal.
- `io.sh`: the same commands for bash and curl, without `mcp` and `skill`.

[0.2.2]: https://github.com/IndianOpinion/cli/releases/tag/v0.2.2
[0.2.1]: https://github.com/IndianOpinion/cli/releases/tag/v0.2.1
[0.2.0]: https://github.com/IndianOpinion/cli/releases/tag/v0.2.0

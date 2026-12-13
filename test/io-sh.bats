#!/usr/bin/env bats
# io.sh tests that need no Node and no network: a fake curl on PATH logs every call and
# answers a canned 200, so a test can check both the exit code and whether a request went out.
#   bats test/io-sh.bats

bats_require_minimum_version 1.5.0

setup() {
  IOSH="$BATS_TEST_DIRNAME/../io.sh"
  FAKE="$BATS_TEST_TMPDIR/bin"
  mkdir -p "$FAKE"
  export CURL_LOG="$BATS_TEST_TMPDIR/curl.log"
  : > "$CURL_LOG"
  cat > "$FAKE/curl" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$CURL_LOG"
printf '%s\n200' '{"ok":true,"count":0,"items":[],"next_cursor":null,"stories":[],"suggested":[],"following":[],"events":[]}'
EOF
  chmod +x "$FAKE/curl"
  export PATH="$FAKE:$PATH"
  export HOME="$BATS_TEST_TMPDIR" XDG_CONFIG_HOME="$BATS_TEST_TMPDIR/.config"
  export IO_API='http://127.0.0.1:9/wp-json/io/v1' IO_TOKEN='ioa_000000000000_testtokentesttoken'
}

requests() { grep -c . "$CURL_LOG" || true; }

# #28: a usage error from a validator must stop io.sh with exit 2 before any request.
@test "#28: briefs --limit out of range or not a number exits 2 and sends nothing" {
  for v in 999 abc 0 -1 101; do
    : > "$CURL_LOG"
    run --separate-stderr bash "$IOSH" briefs --limit "$v"
    [ "$status" -eq 2 ] || { echo "--limit $v: exit $status"; false; }
    [ -z "$output" ] || { echo "--limit $v: stdout: $output"; false; }
    [[ $stderr == *'"error":"usage"'* ]]
    [[ $stderr == *'--limit must be a whole number from 1 to 100.'* ]]
    [ "$(requests)" -eq 0 ] || { echo "--limit $v: a request went out"; cat "$CURL_LOG"; false; }
  done
}

@test "#28: the same holds for digest, topics list and breaking recent --limit" {
  for cmd in "digest" "topics list" "breaking recent"; do
    : > "$CURL_LOG"
    # shellcheck disable=SC2086
    run --separate-stderr bash "$IOSH" $cmd --limit 0
    [ "$status" -eq 2 ] || { echo "$cmd --limit 0: exit $status"; false; }
    [[ $stderr == *'"error":"usage"'* ]]
    [ "$(requests)" -eq 0 ] || { echo "$cmd: a request went out"; cat "$CURL_LOG"; false; }
  done
}

@test "#28: prefs set --digest or --nudges with a bad value exits 2 and sends no PATCH" {
  for flag in --digest --nudges; do
    : > "$CURL_LOG"
    run --separate-stderr bash "$IOSH" prefs set "$flag" maybe
    [ "$status" -eq 2 ] || { echo "$flag maybe: exit $status"; false; }
    [[ $stderr == *"takes on or off"* ]]
    [ "$(requests)" -eq 0 ] || { echo "$flag: a request went out"; cat "$CURL_LOG"; false; }
  done
}

@test "#28: a valid --limit still runs the query with that limit" {
  run --separate-stderr bash "$IOSH" briefs --limit 7
  [ "$status" -eq 0 ]
  [ "$(requests)" -eq 1 ]
  grep -q 'limit=7' "$CURL_LOG"
}

@test "#28: valid on/off values still build the PATCH body" {
  run --separate-stderr bash "$IOSH" prefs set --digest off --nudges on
  [ "$status" -eq 0 ]
  grep -q '"digest":{"on":false},"nudges":true' "$CURL_LOG"
}

@test "#28: no validator runs inside a command substitution" {
  # exit inside $(...) only ends the subshell; io.sh has no set -e, so it would carry on.
  run grep -nE '\$\((limit_of|onoff|usage|die|needjq|isotime|allow)\b' "$IOSH"
  [ "$status" -eq 1 ] || { echo "$output"; false; }
}

# #40: an unknown flag is reported as unknown even with nothing after it; a known flag with no
# value still needs a value. Neither sends a request.
@test "#40: an unknown flag with no value is an unknown flag, not a missing value" {
  for c in briefs me topics 'topics list' 'breaking recent' 'prefs set'; do
    : > "$CURL_LOG"
    # shellcheck disable=SC2086
    run --separate-stderr bash "$IOSH" $c --bogus
    [ "$status" -eq 2 ] || { echo "$c --bogus: exit $status"; false; }
    [ -z "$output" ] || { echo "$c --bogus: stdout: $output"; false; }
    [[ $stderr == *'unknown flag --bogus for '* ]] || { echo "$c --bogus: $stderr"; false; }
    [[ $stderr != *'needs a value'* ]]
    [ "$(requests)" -eq 0 ] || { echo "$c --bogus: a request went out"; false; }
  done
}

@test "#40: a known flag with no value still needs a value" {
  for f in --limit --q --api --token; do
    : > "$CURL_LOG"
    run --separate-stderr bash "$IOSH" briefs "$f"
    [ "$status" -eq 2 ] || { echo "briefs $f: exit $status"; false; }
    [[ $stderr == *"\"$f needs a value\""* ]] || { echo "briefs $f: $stderr"; false; }
    [ "$(requests)" -eq 0 ]
  done
}

@test "#40: an unknown flag is named first even when a known flag lacks its value" {
  run --separate-stderr bash "$IOSH" briefs --limit --bogus
  [ "$status" -eq 2 ]
  [[ $stderr == *'unknown flag --bogus for \"briefs\"'* ]]
}

#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
shopt -s nullglob globstar
files=()
not_executable=()
for file in .factory/scripts/* demo/**/.factory/scripts/*; do
  if [[ -f "$file" && ! -x "$file" ]]; then
    not_executable+=("$file")
  fi
  if [[ -f "$file" && "$(head -n 1 "$file")" =~ ^#!(/usr/bin/env[[:space:]]+)?(/bin/|/usr/bin/)?(ba|da|k)?sh([[:space:]]|$) ]]; then
    files+=("$file")
  fi
done

if [[ ${#not_executable[@]} -gt 0 ]]; then
  echo "scripts without the executable bit: ${not_executable[*]}" >&2
  exit 1
fi
if ! command -v shellcheck >/dev/null; then
  echo "shellcheck is not installed: install it to lint the shell scripts" >&2
  exit 1
fi
if [[ ${#files[@]} -gt 0 ]]; then
  shellcheck "${files[@]}"
fi
shellcheck -S warning scripts/**/*.sh demo/scripts/**/*.sh .githooks/*

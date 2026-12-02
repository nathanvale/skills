#!/bin/sh
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 1
bun packages/skills-cli/src/cli.ts stop-gate "$@"
code=$?
if [ "$code" -eq 3 ]; then exit 2; fi
exit "$code"

#!/bin/zsh
# Double-click this file to start Job Quest.
cd "$(dirname "$0")" || exit 1
exec python3 serve.py

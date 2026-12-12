#!/bin/bash
# usage: reset.sh <tag-of-save-to-keep>
cd "$(dirname "$0")"
P=$(grep '^server' out/pids.txt | tail -1 | cut -d' ' -f2)
taskkill //PID $P //F >/dev/null 2>&1; sleep 2
mv srv/save srv/save-after-$1; mkdir srv/save
node scripts/start.mjs server; sleep 6
node scripts/s1.mjs >/dev/null 2>&1; node scripts/s2.mjs >/dev/null 2>&1; node scripts/s3.mjs 2>&1 | tail -3

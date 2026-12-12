#!/bin/bash
# usage: exportbin.sh <outfile-name> <shot-tag>
cd "$(dirname "$0")"
node scripts/nav.mjs $2-nav Menu Settings "Backup & Files" "Save Backup Locally" 2>&1 | tail -n +1 | head -4 | cut -c1-60
for i in 1 2 3 4 5 6; do node scripts/yes.mjs $2-y$i YES 2>&1 | tail -1; done
timeout 500 powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dlg.ps1 -AppPid 0 -Path "C:\Users\yor42\AppData\Local\Temp\risu-deskbatch\d3out\$1" -Act 2>&1 | tail -1

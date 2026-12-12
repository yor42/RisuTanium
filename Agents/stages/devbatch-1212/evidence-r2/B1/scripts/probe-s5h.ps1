param([string]$Run,[string]$Serial,[int]$Port)
$script:Run=$Run
. (Join-Path $PSScriptRoot 'common.ps1')
$script:Serial=$Serial; $script:Port=$Port; $script:Scripts=$PSScriptRoot
New-Item -ItemType Directory -Force $Run | Out-Null
Net | Out-Host
EnsureApp
WaitReady "$PSScriptRoot\ready.js" 120
Set-Content "$Run\probe.js" -Encoding utf8 @"
JSON.stringify({vis:document.visibilityState, btns:[...document.querySelectorAll('button,input,[role=radio],label')].filter(e=>e.getClientRects().length).slice(0,40).map(e=>e.tagName+':'+(e.type||'')+':'+(e.textContent||'').trim().slice(0,30)+':'+(e.checked??'')), title:document.title})
"@
Cdp 10000 "$Run\probe.js"
Shot 'probe'

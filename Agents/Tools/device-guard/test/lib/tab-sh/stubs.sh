# Stand-ins for the device tools, put in front of every script the guard sends. Readings come from files under $FX that the fake device
# writes before each command; a command with an effect only records itself in $FX/effects, and the fake device applies it afterwards.
dumpsys() { s=dumpsys; for a in "$@"; do s="${s}_$a"; done; [ -f "$FX/$s" ] && cat "$FX/$s"; return 0; }
cmd() {
  case "$1 $2" in
    'lock_settings get-disabled') cat "$FX/lock_disabled" ;;
    'package resolve-activity') cat "$FX/home" ;;
    'activity stack') cat "$FX/stacks" ;;
  esac
}
settings() { if [ "$1" = get ]; then cat "$FX/settings_$2_$3" 2>/dev/null || echo null; fi; }
pidof() { cat "$FX/pidof" 2>/dev/null; }
getprop() { cat "$FX/model"; }
date() { echo 20261225; }
pm() {
  case $1 in
    path) cat "$FX/pm" 2>/dev/null ;;
    *) echo "pm $*" >> "$FX/effects"; echo Success ;;
  esac
}
am() { echo "am $*" >> "$FX/effects"; }
input() { echo "input $*" >> "$FX/effects"; }
uiautomator() { echo "uiautomator $*" >> "$FX/effects"; sed -e "s/@MARKER@/$(cat "$FX/marker")/g" -e "s/@ROW@/$(cat "$FX/row")/g" "$FX/dump.xml" > "$2"; }
sha256sum() { case $1 in /data/app/*) echo "$(cat "$FX/apkhash")  $1" ;; *) command sha256sum "$@" ;; esac; }

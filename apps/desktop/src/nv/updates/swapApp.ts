// oxlint-disable effecttsgo/node-builtin-import -- The swap outlives the process that starts it, which effect/process cannot do.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import * as Schema from "effect/Schema";

/** What the last update replaced, written by the script in `<baseDir>/update/installed.json`. */
export const InstalledUpdate = Schema.fromJsonString(
  Schema.Struct({
    fromVersion: Schema.String,
    toVersion: Schema.String,
    /** The merge `nv-code` moves to once this version runs. Empty when there is none. */
    commit: Schema.String,
    /** The folder in `<baseDir>/backups` with the database the previous version left. */
    backup: Schema.String,
    installedAt: Schema.String,
  }),
);

/**
 * Installs an app or goes back to the previous one, after NV-CODE closed. An older version cannot
 * open a database a newer one upgraded, so the app and its database always move together.
 * Exported for its test.
 */
export const APP_SWAP_SCRIPT = String.raw`
set -u
umask 077
previous="$NV_BASE/previous/NV-CODE.app"
record="$NV_BASE/update/installed.json"
started="$NV_BASE/update/started"
pattern="^$(printf %s "$NV_APP" | sed 's/[][\.^$*+?(){}|]/\\&/g')/Contents/MacOS/"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }
plist() { plutil -extract "$2" raw -o - "$1/Contents/Info.plist" 2>/dev/null; }
# Without -a, pgrep leaves out its own ancestors, and NV-CODE can be one of them.
app_runs() { pgrep -a -f "$pattern" >/dev/null; }
main_runs() { [ "$NV_PID" != 0 ] && kill -0 "$NV_PID" 2>/dev/null; }
# Only NV-CODE itself runs without arguments. Its server and the tools of agents have some.
reopened() { pgrep -a -f "$pattern[^ ]*$" >/dev/null; }
open_app() {
  [ "$NV_REOPEN" = 1 ] || return 0
  if [ -n "$NV_HOME" ]; then open --env "T3CODE_HOME=$NV_HOME" "$NV_APP"; else open "$NV_APP"; fi
}
give_up() { log "$1"; open_app; exit 1; }

# Two swaps at once would move each other's files. The system drops this lock when the script ends,
# however it ends, so the file stays. shlock would keep the lock of a process that is gone.
take_lock() {
  exec 9>>"$NV_BASE/update/swap.lock"
  /usr/bin/lockf -s -t 0 9
  # 75 is a lock someone holds. Without lockf itself, a swap still has to work.
  [ $? -ne 75 ] || { log "another swap is at work; nothing changed"; exit 1; }
}
unlock() { exec 9>&-; }

save_data() {
  mkdir -p "$1" || return 1
  for file in "$NV_DATA"/state*.sqlite "$NV_DATA"/state*.sqlite-wal; do
    [ ! -f "$file" ] || cp -c "$file" "$1/" || return 1
  done
  # Reading every page took 11 seconds for 1.4 GB, long enough to open NV-CODE again. A clone is as
  # good as its original, so it only has to open.
  for file in "$1"/state*.sqlite; do
    [ ! -f "$file" ] || sqlite3 "$file" 'SELECT count(*) FROM sqlite_schema' >/dev/null 2>&1 || return 1
  done
}

# The database in use moves to a folder of its own, so going back deletes no work.
restore_data() {
  copy="$NV_DATA/restore"
  rm -rf "$copy"
  mkdir "$copy" && mkdir -p "$2" || return 1
  for file in "$1"/state*.sqlite "$1"/state*.sqlite-wal; do
    [ ! -f "$file" ] || cp -c "$file" "$copy/" || return 1
  done
  for file in "$NV_DATA"/state*.sqlite "$NV_DATA"/state*.sqlite-wal "$NV_DATA"/state*.sqlite-shm; do
    [ ! -f "$file" ] || mv "$file" "$2/" || return 1
  done
  for file in "$copy"/state*; do
    [ ! -f "$file" ] || mv "$file" "$NV_DATA/" || return 1
  done
  rmdir "$copy"
}

go_back() {
  from=$(plist "$previous" CFBundleShortVersionString)
  to=$(plist "$NV_APP" CFBundleShortVersionString)
  replaced="$NV_BASE/update/replaced.app"
  [ -n "$from" ] || give_up "the previous app is gone; nothing changed"
  [ -d "$1" ] || give_up "the saved database is gone; nothing changed"
  ! reopened || give_up "NV-CODE was opened again; nothing changed"
  # The data goes first: a newer app upgrades old data again, but an old app refuses newer data.
  restore_data "$1" "$NV_BASE/backups/update-$(date +%Y%m%d-%H%M%S)-$to" ||
    give_up "could not restore the saved database"
  rm -rf "$replaced"
  mv "$NV_APP" "$replaced" || give_up "could not move $to away"
  if ! mv "$previous" "$NV_APP"; then
    mv "$replaced" "$NV_APP"
    give_up "could not put $from back"
  fi
  rm -rf "$replaced" "$record"
  printf %s "$to" > "$NV_BASE/update/went-back"
  log "went back from $to to $from"
  open_app
}

log "$NV_MODE: waiting for NV-CODE to close"
if [ "$NV_PID" = 0 ] && app_runs; then
  osascript -e "tell application id \"$(plist "$NV_APP" CFBundleIdentifier)\" to quit" >/dev/null 2>&1
fi
waited=0
while main_runs || { [ "$NV_PID" = 0 ] && app_runs; }; do
  if [ "$waited" -ge 120 ]; then
    log "NV-CODE did not close; nothing changed"
    exit 1
  fi
  sleep 1
  waited=$((waited + 1))
done
# The server closed before the app did. A tool an agent left open can keep running from the old copy.
waited=0
while app_runs && ! reopened && [ "$waited" -lt 15 ]; do
  sleep 1
  waited=$((waited + 1))
done
take_lock

if [ "$NV_MODE" = back ]; then
  go_back "$NV_BASE/backups/$NV_BACKUP"
  exit 0
fi

from=$(plist "$NV_APP" CFBundleShortVersionString)
to=$(plist "$NV_NEW" CFBundleShortVersionString)
# An install that ran before this one has taken it, and going on would delete the previous app.
[ -n "$to" ] || give_up "there is no new app; nothing changed"
backup="update-$(date +%Y%m%d-%H%M%S)-$from"
if ! save_data "$NV_BASE/backups/$backup"; then
  rm -rf "$NV_BASE/backups/$backup"
  give_up "could not save the database; nothing changed"
fi
# An open app would keep running from the folder it moves to, beside the version that replaced it.
if reopened; then
  rm -rf "$NV_BASE/backups/$backup"
  give_up "NV-CODE was opened again; nothing changed"
fi
rm -rf "$previous"
mkdir -p "$NV_BASE/previous"
if [ -d "$NV_APP" ] && ! mv "$NV_APP" "$previous"; then
  give_up "could not move $from away; nothing changed"
fi
if ! mv "$NV_NEW" "$NV_APP"; then
  rm -rf "$NV_APP"
  [ ! -d "$previous" ] || mv "$previous" "$NV_APP"
  give_up "could not put $to in place; nothing changed"
fi
xattr -dr com.apple.quarantine "$NV_APP" 2>/dev/null
rm -f "$started"
if [ -n "$from" ]; then
  printf '{"fromVersion":"%s","toVersion":"%s","commit":"%s","backup":"%s","installedAt":"%s"}' \
    "$from" "$to" "$NV_COMMIT" "$backup" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$record"
fi
log "installed $to; the previous app and its database are saved"
# Going back must stay possible while this watches whether the new app starts.
unlock
open_app
[ "$NV_REOPEN" = 1 ] || exit 0

waited=0
closed=0
while [ "$waited" -lt 600 ] && [ "$closed" -lt "$NV_PATIENCE" ]; do
  if [ -f "$started" ]; then
    log "$to started"
    ls -1d "$NV_BASE"/backups/update-* | sort -r | tail -n +3 | while IFS= read -r old; do
      rm -rf "$old"
    done
    exit 0
  fi
  if app_runs; then closed=0; else closed=$((closed + 1)); fi
  sleep 1
  waited=$((waited + 1))
done
if [ "$closed" -lt "$NV_PATIENCE" ]; then
  log "$to is still starting; leaving it open"
  exit 0
fi
log "$to closed before it was ready"
[ -n "$from" ] || exit 1
take_lock
go_back "$NV_BASE/backups/$backup"
`;

/** macOS can take a while to check a new app before it opens it. */
const SECONDS_BEFORE_CLOSED_MEANS_BROKEN = 60;

export interface AppSwap {
  /** The installed app. */
  readonly app: string;
  readonly baseDir: string;
  readonly stateDir: string;
  /** NV-CODE's main process, or 0 to ask a running app to quit. */
  readonly pid: number;
  readonly reopen: boolean;
  readonly action:
    | { readonly mode: "install"; readonly app: string; readonly commit: string }
    | { readonly mode: "back"; readonly backup: string };
}

/** Starts the swap, which waits for NV-CODE to close. Its log is `<baseDir>/install.log`. */
export function startAppSwap(swap: AppSwap, env: NodeJS.ProcessEnv): void {
  NodeFS.mkdirSync(NodePath.join(swap.baseDir, "update"), { recursive: true });
  const log = NodeFS.openSync(NodePath.join(swap.baseDir, "install.log"), "a");
  try {
    NodeChildProcess.spawn("/bin/sh", ["-c", APP_SWAP_SCRIPT, "nv-code-swap"], {
      detached: true,
      stdio: ["ignore", log, log],
      env: {
        HOME: env.HOME,
        PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
        NV_MODE: swap.action.mode,
        NV_APP: swap.app,
        NV_BASE: swap.baseDir,
        NV_DATA: swap.stateDir,
        NV_PID: String(swap.pid),
        NV_REOPEN: swap.reopen ? "1" : "0",
        NV_HOME: env.T3CODE_HOME ?? "",
        NV_NEW: swap.action.mode === "install" ? swap.action.app : "",
        NV_COMMIT: swap.action.mode === "install" ? swap.action.commit : "",
        NV_BACKUP: swap.action.mode === "back" ? swap.action.backup : "",
        NV_PATIENCE: String(SECONDS_BEFORE_CLOSED_MEANS_BROKEN),
      },
    }).unref();
  } finally {
    NodeFS.closeSync(log);
  }
}

// oxlint-disable effecttsgo/node-builtin-import -- Runs the shell script against real files and a real SQLite database.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { describe, expect, it, onTestFinished } from "vite-plus/test";

import { APP_SWAP_SCRIPT } from "./swapApp.ts";

const OLD = "0.1.18-nightly.20261226.1";
const NEW = "0.1.19-nightly.20261227.2";

const plist = (version: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`;

function makeInstall() {
  const root = NodeFS.realpathSync(
    NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "nv-code-swap-")),
  );
  onTestFinished(() => NodeFS.rmSync(root, { recursive: true, force: true }));
  const paths = {
    app: NodePath.join(root, "Applications/NV-CODE.app"),
    ready: NodePath.join(root, "base/update/ready/NV-CODE.app"),
    base: NodePath.join(root, "base"),
    backups: NodePath.join(root, "base/backups"),
    data: NodePath.join(root, "base/userdata"),
    bin: NodePath.join(root, "bin"),
  };
  for (const [app, version] of [
    [paths.app, OLD],
    [paths.ready, NEW],
  ] as const) {
    NodeFS.mkdirSync(NodePath.join(app, "Contents"), { recursive: true });
    NodeFS.writeFileSync(NodePath.join(app, "Contents/Info.plist"), plist(version));
  }
  for (const folder of [paths.data, paths.bin, paths.backups]) {
    NodeFS.mkdirSync(folder, { recursive: true });
  }
  const database = NodePath.join(paths.data, "statev2.sqlite");
  const sqlite = (file: string, sql: string) =>
    NodeChildProcess.execFileSync("/usr/bin/sqlite3", [file], {
      encoding: "utf8",
      // Work still in the write-ahead log must survive a swap too.
      input: `.dbconfig no_ckpt_on_close on\n${sql}`,
    })
      .split("\n")
      .slice(1)
      .join("\n")
      .trim();
  return {
    ...paths,
    root,
    database,
    sqlite,
    version: () =>
      NodeFS.readFileSync(NodePath.join(paths.app, "Contents/Info.plist"), "utf8").match(
        /<string>(.*?)<\/string>/,
      )?.[1],
    /** Runs the script. `open` is a shell line that stands in for starting the app. */
    swap: (env: Record<string, string>, open: string, under: ReadonlyArray<string> = []) => {
      const opener = NodePath.join(paths.bin, "open");
      NodeFS.writeFileSync(opener, `#!/bin/sh\n${open}\n`, { mode: 0o755 });
      // `env` runs the rest as it is, so the script can also start under another command.
      const args = [...under, "/bin/sh", "-c", APP_SWAP_SCRIPT];
      const result = NodeChildProcess.spawnSync("/usr/bin/env", args, {
        encoding: "utf8",
        env: {
          PATH: `${paths.bin}:/usr/bin:/bin:/usr/sbin:/sbin`,
          NV_APP: paths.app,
          NV_BASE: paths.base,
          NV_DATA: paths.data,
          NV_PID: "0",
          NV_REOPEN: "1",
          NV_HOME: "",
          NV_NEW: paths.ready,
          NV_COMMIT: "abc123",
          NV_BACKUP: "",
          NV_PATIENCE: "1",
          ...env,
        },
      });
      return `${result.stdout}${result.stderr}`;
    },
  };
}

// The script uses macOS commands and folders that only a Mac has.
describe.skipIf(!NodeFS.existsSync("/usr/bin/plutil"))("app swap", () => {
  it("installs an update, keeps two saved databases and goes back without deleting work", () => {
    const install = makeInstall();
    const { sqlite, database, backups } = install;
    sqlite(
      database,
      "PRAGMA journal_mode=wal; CREATE TABLE work(name); INSERT INTO work VALUES('before');",
    );
    for (const folder of ["update-20250101-000000-a", "update-20250102-000000-b", "pre-merge"]) {
      NodeFS.mkdirSync(NodePath.join(backups, folder));
    }

    install.swap({ NV_MODE: "install" }, `touch "$NV_BASE/update/started"`);

    expect(install.version()).toBe(NEW);
    const record = JSON.parse(
      NodeFS.readFileSync(NodePath.join(install.base, "update/installed.json"), "utf8"),
    );
    expect(record).toMatchObject({ fromVersion: OLD, toVersion: NEW, commit: "abc123" });
    expect(NodeFS.readdirSync(backups).sort()).toEqual([
      "pre-merge",
      "update-20250102-000000-b",
      record.backup,
    ]);

    sqlite(database, "INSERT INTO work VALUES('since');");
    install.swap({ NV_MODE: "back", NV_BACKUP: record.backup }, "exit 0");

    expect(install.version()).toBe(OLD);
    expect(sqlite(database, "SELECT group_concat(name) FROM work;")).toBe("before");
    const newer = NodeFS.readdirSync(backups).find((folder) => folder.endsWith(NEW));
    expect(
      sqlite(
        NodePath.join(backups, newer ?? "missing", "statev2.sqlite"),
        "SELECT group_concat(name) FROM work;",
      ),
    ).toBe("before,since");
    expect(NodeFS.readFileSync(NodePath.join(install.base, "update/went-back"), "utf8")).toBe(NEW);
  });

  it("puts the old version and its data back when the new one closes before it is ready", () => {
    const install = makeInstall();
    install.sqlite(install.database, "CREATE TABLE work(name); INSERT INTO work VALUES('before');");

    install.swap(
      { NV_MODE: "install" },
      `[ -f "$NV_BASE/tried" ] || sqlite3 "$NV_DATA/statev2.sqlite" 'DROP TABLE work'; touch "$NV_BASE/tried"`,
    );

    expect(install.version()).toBe(OLD);
    expect(install.sqlite(install.database, "SELECT name FROM work;")).toBe("before");
  });

  it("goes back only when no other swap is at work", () => {
    const install = makeInstall();
    install.sqlite(install.database, "CREATE TABLE work(name);");
    install.swap({ NV_MODE: "install" }, `touch "$NV_BASE/update/started"`);
    const [backup = "missing"] = NodeFS.readdirSync(install.backups);
    const lock = NodePath.join(install.base, "update/swap.lock");
    const goBack = (under: ReadonlyArray<string>) =>
      install.swap({ NV_MODE: "back", NV_BACKUP: backup }, "exit 0", under);

    // Holds the lock while the script runs, as another swap would.
    goBack(["/usr/bin/lockf", "-k", lock]);

    expect(install.version()).toBe(NEW);
    expect(NodeFS.readdirSync(install.backups)).toEqual([backup]);

    // The file stays behind, and no longer counts.
    goBack([]);

    expect(install.version()).toBe(OLD);
  });

  describe("when NV-CODE was opened again after it closed", () => {
    /** Keeps a process with the app's command line, and returns the pid of one that has ended. */
    const reopen = (app: string) => {
      const reopened = NodeChildProcess.spawn("/bin/cat", {
        argv0: NodePath.join(app, "Contents/MacOS/NV-CODE"),
        stdio: ["pipe", "ignore", "ignore"],
      });
      onTestFinished(() => void reopened.kill());
      return String(NodeChildProcess.spawnSync("/usr/bin/true").pid);
    };

    it("installs nothing", () => {
      const install = makeInstall();
      install.sqlite(install.database, "CREATE TABLE work(name);");

      install.swap(
        { NV_MODE: "install", NV_PID: reopen(install.app) },
        `touch "$NV_BASE/update/started"`,
      );

      expect(install.version()).toBe(OLD);
      expect(NodeFS.readdirSync(install.backups)).toEqual([]);
      expect(NodeFS.existsSync(install.ready)).toBe(true);
    });

    it("does not go back", () => {
      const install = makeInstall();
      install.sqlite(install.database, "CREATE TABLE work(name);");
      install.swap({ NV_MODE: "install" }, `touch "$NV_BASE/update/started"`);
      const [backup = "missing"] = NodeFS.readdirSync(install.backups);
      install.sqlite(install.database, "INSERT INTO work VALUES('since');");

      install.swap({ NV_MODE: "back", NV_BACKUP: backup, NV_PID: reopen(install.app) }, "exit 0");

      expect(install.version()).toBe(NEW);
      expect(install.sqlite(install.database, "SELECT name FROM work;")).toBe("since");
    });
  });

  it("changes nothing when the database cannot be saved", () => {
    const install = makeInstall();
    NodeFS.writeFileSync(install.database, "damaged");

    install.swap({ NV_MODE: "install" }, "exit 0");

    expect(install.version()).toBe(OLD);
    expect(NodeFS.readdirSync(install.backups)).toEqual([]);
    expect(NodeFS.existsSync(install.ready)).toBe(true);
  });
});

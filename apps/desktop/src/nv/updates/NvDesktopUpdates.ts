/**
 * T3 Code's updater with NV-CODE's own source behind it: "download" merges and builds the next
 * nightly on this Mac, "install" swaps the app. T3's states, button, retries and recovery stay as
 * they are, and `nv` on the update state adds what they have no words for.
 */
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import type { NvSourceUpdate } from "@t3tools/contracts/nv/sourceUpdate";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as DesktopObservability from "../../app/DesktopObservability.ts";
import * as DesktopState from "../../app/DesktopState.ts";
import * as DesktopAlwaysOn from "../../backend/DesktopAlwaysOn.ts";
import * as ElectronApp from "../../electron/ElectronApp.ts";
import * as ElectronUpdater from "../../electron/ElectronUpdater.ts";
import * as ElectronWindow from "../../electron/ElectronWindow.ts";
import * as IpcChannels from "../../ipc/channels.ts";
import * as DesktopAppSettings from "../../settings/DesktopAppSettings.ts";
import * as DesktopUpdatePolicy from "../../updates/DesktopUpdatePolicy.ts";
import * as DesktopUpdates from "../../updates/DesktopUpdates.ts";
import { NvUpdates } from "./NvUpdates.ts";
import { makeSourceUpdate, SourceUpdateError, UPDATE_BRANCH } from "./sourceUpdate.ts";
import { InstalledUpdate, startAppSwap, type AppSwap } from "./swapApp.ts";

const channel = "nightly";
const BLOCKED_MERGE_POLL = "15 seconds";

const { logInfo, logWarning } = DesktopObservability.makeComponentLogger("nv-source-updates");
const decodeInstalled = Schema.decodeEffect(InstalledUpdate);
const encodeInstalled = Schema.encodeEffect(InstalledUpdate);

/** `nv:update install` leaves its checkout's path here. A downloaded release has none. */
const findCheckout = Effect.gen(function* () {
  const { path, baseDir, isPackaged, platform } = yield* DesktopEnvironment.DesktopEnvironment;
  const { message } = yield* DesktopUpdatePolicy.DesktopUpdatePolicy;
  if (platform !== "darwin" || !isPackaged || message !== null) return null;
  const fileSystem = yield* FileSystem.FileSystem;
  const saved = yield* fileSystem.readFileString(path.join(baseDir, "update", "source"));
  const checkout = saved.trim();
  return (yield* fileSystem.exists(path.join(checkout, ".git"))) ? checkout : null;
}).pipe(Effect.orElseSucceed(() => null));

const make = Effect.gen(function* () {
  const checkout = yield* findCheckout;
  if (checkout === null) {
    return Context.make(DesktopUpdates.DesktopUpdates, yield* DesktopUpdates.make);
  }
  const { path, baseDir, stateDir, appVersion } = yield* DesktopEnvironment.DesktopEnvironment;
  const fileSystem = yield* FileSystem.FileSystem;
  const electronApp = yield* ElectronApp.ElectronApp;
  const electronWindow = yield* ElectronWindow.ElectronWindow;
  const desktopState = yield* DesktopState.DesktopState;
  const desktopSettings = yield* DesktopAppSettings.DesktopAppSettings;
  const env = yield* HostProcess.Environment;
  const executable = yield* HostProcess.ExecutablePath;
  const home = path.join(baseDir, "update");
  const installedFile = path.join(home, "installed.json");
  const source = yield* makeSourceUpdate({ source: checkout, home, env });

  const startSwap = Effect.fn("NvDesktopUpdates.startSwap")(function* (action: AppSwap["action"]) {
    const app = path.resolve(executable, "../../..");
    yield* Effect.try({
      try: () =>
        startAppSwap({ app, baseDir, stateDir, pid: process.pid, reopen: true, action }, env),
      catch: (cause) => new SourceUpdateError({ reason: String(cause) }),
    });
  });

  const readInstalled = fileSystem.readFileString(installedFile).pipe(
    Effect.flatMap(decodeInstalled),
    Effect.map((record) => (record.toVersion === appVersion ? record : null)),
    Effect.orElseSucceed(() => null),
  );
  const findPrevious = Effect.gen(function* () {
    const record = yield* readInstalled;
    if (record === null) return null;
    const kept =
      (yield* fileSystem.exists(path.join(baseDir, "previous", "NV-CODE.app"))) &&
      (yield* fileSystem.exists(path.join(baseDir, "backups", record.backup)));
    return kept ? record : null;
  }).pipe(Effect.orElseSucceed(() => null));
  const previousVersion = findPrevious.pipe(
    Effect.map((record) =>
      record === null ? null : { version: record.fromVersion, savedAt: record.installedAt },
    ),
  );
  const goBack = Effect.gen(function* () {
    const previous = yield* findPrevious;
    if (previous === null) return "The previous version is no longer on this Mac.";
    yield* logInfo("going back to the previous version", { version: previous.fromVersion });
    yield* startSwap({ mode: "back", backup: previous.backup });
    yield* Ref.set(desktopState.quitting, true);
    yield* electronApp.quit;
    return null;
  }).pipe(Effect.catch((error) => Effect.succeed(error.message)));

  const extraRef = yield* Ref.make<NvSourceUpdate>({
    step: null,
    blocked: null,
    failure: null,
    project: checkout,
    worktree: source.worktree,
    branch: UPDATE_BRANCH,
    asksForPassword: false,
    previous: null,
    branchNotice: null,
  });
  const addExtra = <Result extends { readonly state: DesktopUpdateState }>(result: Result) =>
    Effect.map(Ref.get(extraRef), (nv) => ({ ...result, state: { ...result.state, nv } }));
  let latest: DesktopUpdateState | null = null;
  const send = Effect.gen(function* () {
    if (latest === null) return;
    const { state } = yield* addExtra({ state: latest });
    yield* electronWindow.sendAll(IpcChannels.UPDATE_STATE_CHANNEL, state);
  });
  const report = (change: Partial<NvSourceUpdate>) =>
    Ref.update(extraRef, (extra) => ({ ...extra, ...change })).pipe(Effect.andThen(send));

  const listeners = new Map<string, Set<(...args: Array<unknown>) => void>>();
  const emit = (event: string, detail?: unknown) =>
    Effect.sync(() => {
      for (const listener of listeners.get(event) ?? []) listener(detail);
    });

  let offered: string | null = null;
  const checkForUpdates = Effect.fn("NvDesktopUpdates.checkForUpdates")(
    function* () {
      yield* emit("checking-for-update");
      const offer = yield* source.findOffer(appVersion);
      const version = offer?.version ?? null;
      if (version !== offered) yield* report({ failure: null });
      offered = version;
      // `nv-code` moved on since a build finished, so that build no longer counts.
      if (!offer?.ready) yield* emit("update-lost");
      if (offer === null) return yield* emit("update-not-available");
      yield* emit("update-available", { version: offer.version });
      if (!offer.ready) return;
      const ready = yield* source.readReady;
      yield* report({ asksForPassword: ready?.unsigned ?? false });
      yield* emit("update-downloaded", { version: offer.version, downloadedFile: source.app });
    },
    Effect.mapError(
      (cause) => new ElectronUpdater.ElectronUpdaterCheckForUpdatesError({ channel, cause }),
    ),
  );

  const downloadUpdate = Effect.gen(function* () {
    if (offered === null) return;
    yield* report({ step: "merge", blocked: null, failure: null });
    const prepared = yield* source
      .prepare(offered, (step, percent) =>
        report({ step }).pipe(Effect.andThen(emit("download-progress", { percent }))),
      )
      .pipe(Effect.tapError((error) => report({ failure: error.reason })));
    if (prepared._tag === "Blocked") {
      yield* report({ blocked: prepared.blocked });
      return yield* new SourceUpdateError({ reason: "The merge needs someone to finish it." });
    }
    yield* report({ asksForPassword: prepared.unsigned });
    yield* emit("update-downloaded", { version: prepared.version, downloadedFile: source.app });
  }).pipe(
    Effect.mapError(
      (cause) => new ElectronUpdater.ElectronUpdaterDownloadUpdateError({ channel, cause }),
    ),
    Effect.ensuring(report({ step: null })),
  );

  const quitAndInstall = Effect.fn("NvDesktopUpdates.quitAndInstall")(function* (options: {
    readonly isSilent: boolean;
    readonly isForceRunAfter: boolean;
  }) {
    const ready = yield* source.readReady;
    // T3 stopped the servers before this, and starts them again if it fails.
    yield* startSwap({ mode: "install", app: source.app, commit: ready?.commit ?? "" }).pipe(
      Effect.mapError(
        (cause) =>
          new ElectronUpdater.ElectronUpdaterQuitAndInstallError({ channel, ...options, cause }),
      ),
    );
    yield* electronApp.quit;
  });

  const ignore = () => Effect.void;
  const updater = ElectronUpdater.ElectronUpdater.of({
    setFeedURL: ignore,
    setAutoDownload: ignore,
    setAutoInstallOnAppQuit: ignore,
    setChannel: ignore,
    setAllowPrerelease: ignore,
    allowDowngrade: Effect.succeed(false),
    setAllowDowngrade: ignore,
    setFullChangelog: ignore,
    setDisableDifferentialDownload: ignore,
    checkForUpdates,
    downloadUpdate,
    prepareInstall: Effect.void,
    quitAndInstall,
    on: Effect.fn("NvDesktopUpdates.on")(function (event, listener) {
      const added = listener as unknown as (...args: Array<unknown>) => void;
      return Effect.acquireRelease(
        Effect.sync(
          () => void listeners.set(event, (listeners.get(event) ?? new Set()).add(added)),
        ),
        () => Effect.sync(() => listeners.get(event)?.delete(added)),
      );
    }),
  });

  const updates = yield* DesktopUpdates.make.pipe(
    Effect.provideService(ElectronUpdater.ElectronUpdater, updater),
    Effect.provideService(ElectronWindow.ElectronWindow, {
      ...electronWindow,
      sendAll: (sentTo, ...args) => {
        if (sentTo !== IpcChannels.UPDATE_STATE_CHANNEL) {
          return electronWindow.sendAll(sentTo, ...args);
        }
        latest = args[0] as DesktopUpdateState;
        return send;
      },
    }),
    // Counts as a configured feed. The updater above never opens it.
    Effect.provideService(DesktopUpdatePolicy.DesktopUpdatePolicy, {
      ...DesktopUpdatePolicy.unmanagedUpdatePolicy,
      feedUrl: "nv-code://source",
    }),
    // A merge and a build only start when the user asks for them.
    Effect.provideService(DesktopAlwaysOn.DesktopAlwaysOn, {
      isAlwaysOn: () => Effect.succeed(false),
    }),
  );

  /** T3 looks for a newer version before it starts, so this shows at once that the click worked. */
  const showingStart = Effect.fn("NvDesktopUpdates.showingStart")(function* (
    start: typeof updates.download,
  ) {
    if ((yield* Ref.get(extraRef)).step !== null) return yield* start;
    yield* report({ step: "merge" });
    return yield* start.pipe(Effect.ensuring(report({ step: null })));
  });
  const download = showingStart(updates.download);

  const confirmStart = Effect.gen(function* () {
    if ((yield* desktopSettings.get).localEnvironmentEnabled) {
      yield* SubscriptionRef.changes(desktopState.primaryBackendStartup).pipe(
        Stream.filter(({ _tag }) => _tag === "Ready"),
        Stream.take(1),
        Stream.runDrain,
      );
    }
    // The swap waits for this file, and puts the old version back if the app closes without it.
    yield* fileSystem.writeFileString(path.join(home, "started"), appVersion);
    const record = yield* readInstalled;
    if (record === null || record.commit === "") return;
    const refusal = yield* source.adopt(record.commit);
    if (refusal !== null) {
      yield* logWarning("the local branch did not move to this update", { refusal });
      return yield* report({ branchNotice: refusal });
    }
    const followed = yield* encodeInstalled({ ...record, commit: "" });
    yield* fileSystem.writeFileString(installedFile, followed);
  }).pipe(
    Effect.catch((error) => logWarning("could not confirm the update", { reason: error.message })),
  );

  /** Builds on once the merge that waited for someone is committed. */
  const followBlockedMerge = Effect.gen(function* () {
    if ((yield* Ref.get(extraRef)).blocked === null) return;
    const merge = yield* source.blockedMerge;
    if (merge?.status === "waiting") return;
    yield* report({ blocked: null });
    // Without a commit, someone gave the merge up or built the update from a terminal.
    yield* merge?.status === "finished" ? download : updates.check("merge-ended");
  }).pipe(
    Effect.catch((error) => logWarning("could not read the merge", { reason: error.message })),
    Effect.repeat(Schedule.spaced(BLOCKED_MERGE_POLL)),
  );

  const configure = Effect.gen(function* () {
    const merge = yield* source.blockedMerge.pipe(Effect.orElseSucceed(() => null));
    yield* report({
      previous: yield* previousVersion,
      blocked: merge?.status === "waiting" ? merge.blocked : null,
    });
    yield* updates.configure;
    yield* Effect.forkScoped(confirmStart);
    yield* Effect.forkScoped(followBlockedMerge);
  });

  const getState = updates.getState.pipe(
    Effect.flatMap((state) => addExtra({ state })),
    Effect.map(({ state }) => state),
  );
  /** Can come hours after the build finished, so the build has to pass one more check. */
  const isInstallable = updates
    .check("install")
    .pipe(Effect.map(({ state }) => state.status === "downloaded"));

  return Context.make(
    DesktopUpdates.DesktopUpdates,
    DesktopUpdates.DesktopUpdates.of({
      ...updates,
      configure,
      getState,
      // Every version comes from the nightlies.
      setChannel: Effect.fn("NvDesktopUpdates.setChannel")(() => getState),
      check: Effect.fn("NvDesktopUpdates.check")(function* (reason, options) {
        return yield* addExtra(yield* updates.check(reason, options));
      }),
      download: download.pipe(Effect.flatMap(addExtra)),
      downloadAccepted: Effect.fn("NvDesktopUpdates.downloadAccepted")(function* (accepts) {
        return yield* addExtra(yield* showingStart(updates.downloadAccepted(accepts)));
      }),
      install: Effect.gen(function* () {
        if (yield* isInstallable) return yield* addExtra(yield* updates.install);
        return { accepted: false, completed: false, state: yield* getState };
      }),
      installPrepared: Effect.fn("NvDesktopUpdates.installPrepared")(function* (version) {
        if (yield* isInstallable) return yield* addExtra(yield* updates.installPrepared(version));
        return { accepted: false, completed: false, failed: false, state: yield* getState };
      }),
    }),
  ).pipe(Context.add(NvUpdates, { previousVersion, goBack }));
});

export const layer = Layer.effectContext(
  Effect.map(make, (context): Context.Context<DesktopUpdates.DesktopUpdates> => context),
);

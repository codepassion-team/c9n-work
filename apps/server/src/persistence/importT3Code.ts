// C9N Work's first start on a Mac that has T3 Code begins with T3 Code's projects, threads and
// attachments. T3 Code's own files are only read, so both apps keep working side by side.
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

/** T3 Code's database, when `dbPath` is C9N Work's own; dev, tests and `--base-dir` start empty. */
export const t3CodeImportSource = Effect.fn("t3CodeImportSource")(function* (dbPath: string) {
  const path = yield* Path.Path;
  const home = yield* HostProcess.HomeDirectory;
  const ownDatabase = path.join(home, ".c9n-work", "userdata", "statev2.sqlite");
  if (path.resolve(dbPath) !== ownDatabase) return undefined;
  return path.join(home, ".t3", "userdata", "statev2.sqlite");
});

/** Copies the attachments that imported threads refer to. A failure only loses images. */
export const importT3CodeAttachments = Effect.fn("importT3CodeAttachments")(
  function* (t3CodeDatabase: string, attachmentsDir: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const source = path.join(path.dirname(t3CodeDatabase), "attachments");
    if (!(yield* fs.exists(source))) return;
    if (
      (yield* fs.exists(attachmentsDir)) &&
      (yield* fs.readDirectory(attachmentsDir)).length > 0
    ) {
      return;
    }
    yield* fs.copy(source, attachmentsDir, { overwrite: false });
    yield* Effect.logInfo("Imported T3 Code attachments", { source, attachmentsDir });
  },
  Effect.ignore({ log: true }),
);

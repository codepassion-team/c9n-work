// oxlint-disable effecttsgo/node-builtin-import -- builds a T3 Code home (SQLite state, attachments) on disk synchronously and reads both homes back
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import * as SqlitePersistence from "./Sqlite.ts";
import { t3CodeImportSource } from "./importT3Code.ts";

const t3CodeHome = (home: string) => NodePath.join(home, ".t3", "userdata");
const ownUserdata = (home: string) => NodePath.join(home, ".c9n-work", "userdata");

/** A T3 Code install with one thread and one attachment. */
const writeT3Code = (home: string) => {
  NodeFS.mkdirSync(NodePath.join(t3CodeHome(home), "attachments"), { recursive: true });
  const database = new NodeSqlite.DatabaseSync(NodePath.join(t3CodeHome(home), "statev2.sqlite"));
  // Like a real T3 Code database: already incremental, which a read-only copy must not rewrite.
  database.exec("PRAGMA auto_vacuum = INCREMENTAL; VACUUM");
  database.exec(
    "CREATE TABLE t3_code_work (text TEXT); INSERT INTO t3_code_work VALUES ('T3 thread')",
  );
  database.close();
  NodeFS.writeFileSync(NodePath.join(t3CodeHome(home), "attachments", "image.png"), "png");
};

const readWork = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  return (yield* sql<{ text: string }>`SELECT text FROM t3_code_work`).map((row) => row.text);
});

const startServerDatabase = (home: string) =>
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    return yield* readWork.pipe(
      Effect.provide(
        SqlitePersistence.layerConfig.pipe(
          Layer.provide(
            ServerConfig.layer({
              ...config,
              dbPath: NodePath.join(ownUserdata(home), "statev2.sqlite"),
              attachmentsDir: NodePath.join(ownUserdata(home), "attachments"),
            }),
          ),
        ),
      ),
    );
  }).pipe(Effect.provideService(HostProcess.HomeDirectory, home));

it.effect("imports only into C9N Work's own database, never into dev or test homes", () =>
  Effect.gen(function* () {
    const source = (dbPath: string) =>
      t3CodeImportSource(dbPath).pipe(Effect.provideService(HostProcess.HomeDirectory, "/Users/a"));
    assert.equal(
      yield* source("/Users/a/.c9n-work/userdata/statev2.sqlite"),
      "/Users/a/.t3/userdata/statev2.sqlite",
    );
    assert.isUndefined(yield* source("/Users/a/.c9n-work/dev/statev2.sqlite"));
    assert.isUndefined(yield* source("/tmp/base/userdata/statev2.sqlite"));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "starts with T3 Code's threads and attachments, once, and leaves T3 Code as it was",
  () => {
    const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "c9n-t3-import-"));
    return Effect.gen(function* () {
      writeT3Code(home);
      const before = NodeFS.readFileSync(NodePath.join(t3CodeHome(home), "statev2.sqlite"));

      assert.deepEqual(yield* startServerDatabase(home), ["T3 thread"]);
      assert.equal(
        NodeFS.readFileSync(NodePath.join(ownUserdata(home), "attachments", "image.png"), "utf8"),
        "png",
      );
      assert.isTrue(
        before.equals(NodeFS.readFileSync(NodePath.join(t3CodeHome(home), "statev2.sqlite"))),
      );

      // Later T3 Code work never replaces C9N Work's own.
      const t3 = new NodeSqlite.DatabaseSync(NodePath.join(t3CodeHome(home), "statev2.sqlite"));
      t3.exec("INSERT INTO t3_code_work VALUES ('later T3 thread')");
      t3.close();
      assert.deepEqual(yield* startServerDatabase(home), ["T3 thread"]);
    }).pipe(
      Effect.provide(
        ServerConfig.layerTest(home, home).pipe(Layer.provideMerge(NodeServices.layer)),
      ),
      Effect.ensuring(Effect.sync(() => NodeFS.rmSync(home, { recursive: true, force: true }))),
    );
  },
);

it.effect("starts empty without T3 Code", () => {
  const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "c9n-no-t3-"));
  return Effect.gen(function* () {
    yield* Effect.flip(startServerDatabase(home));
    const database = new NodeSqlite.DatabaseSync(
      NodePath.join(ownUserdata(home), "statev2.sqlite"),
    );
    const imported = database
      .prepare("SELECT name FROM sqlite_master WHERE name = 't3_code_work'")
      .all();
    database.close();
    assert.deepEqual(imported, []);
    assert.isFalse(NodeFS.existsSync(NodePath.join(ownUserdata(home), "attachments", "image.png")));
  }).pipe(
    Effect.provide(ServerConfig.layerTest(home, home).pipe(Layer.provideMerge(NodeServices.layer))),
    Effect.ensuring(Effect.sync(() => NodeFS.rmSync(home, { recursive: true, force: true }))),
  );
});

/**
 * 청약 수집 저장소 테스트용 D1 어댑터.
 * node:sqlite 인메모리 DB에 실제 마이그레이션 0006을 적용하고,
 * D1 인터페이스(prepare/bind/first/all/run/batch)로 감싼다.
 * 마이그레이션 SQL 자체가 깨지면 테스트가 바로 실패한다.
 * stats로 batch/run 호출 수를 세어 무료 한도 설계를 검증한다.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

export function createApplyhomeTestDb() {
  const sqlite = new DatabaseSync(":memory:");
  const migration = readFileSync(
    new URL("../migrations/0006_applyhome_store.sql", import.meta.url),
    "utf8",
  );
  sqlite.exec(migration);
  const stats = { batchCalls: 0, batchStatements: 0, runCalls: 0 };
  return {
    sqlite,
    stats,
    prepare(sql) {
      let params = [];
      const statement = {
        bind(...values) {
          params = values;
          return statement;
        },
        async first() {
          const row = sqlite.prepare(sql).get(...params);
          return row ?? null;
        },
        async all() {
          return { results: sqlite.prepare(sql).all(...params) };
        },
        async run() {
          stats.runCalls += 1;
          sqlite.prepare(sql).run(...params);
          return {};
        },
        // batch() 실행용 내부 훅. 실제 D1 문장에는 없는 메서드다.
        runSync() {
          sqlite.prepare(sql).run(...params);
        },
      };
      return statement;
    },
    async batch(statements) {
      stats.batchCalls += 1;
      stats.batchStatements += statements.length;
      sqlite.exec("BEGIN");
      try {
        for (const statement of statements) statement.runSync();
        sqlite.exec("COMMIT");
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
      return statements.map(() => ({}));
    },
  };
}

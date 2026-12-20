/**
 * 청약 수집 저장소 테스트용 D1 어댑터.
 * node:sqlite 인메모리 DB에 실제 마이그레이션 0006을 적용하고,
 * D1 인터페이스(prepare/bind/first/all/run)로 감싼다.
 * 마이그레이션 SQL 자체가 깨지면 테스트가 바로 실패한다.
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
  return {
    sqlite,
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
          sqlite.prepare(sql).run(...params);
          return {};
        },
      };
      return statement;
    },
  };
}

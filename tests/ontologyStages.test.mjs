// 정보 연결층 ⑦: 단계 통합 매핑과 홈 진행바 순수 함수.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CANDIDATE_STAGE_MAP,
  GUIDE_STAGE_KEYS,
  HOME_PROGRESS_STAGES,
  STAGE_LABEL,
  INTEGRATED_STAGES,
  LOAN_SCHEDULE_STAGE_MAP,
  OLD_GUIDE_STAGE_MAP,
  TERMINAL_CANDIDATE_STATES,
  TIMELINE_STAGE_MAP,
  homeProgress,
} from '../src/ontology/stages.ts';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const KEYS = INTEGRATED_STAGES.map((s) => s.key);

test('⑦ 통합 단계는 여섯 칸이고 id가 stage: 접두사다', () => {
  assert.deepEqual(KEYS, ['money', 'loan', 'choose', 'contract', 'closing', 'living']);
  for (const s of INTEGRATED_STAGES) assert.equal(s.id, `stage:${s.key}`);
  assert.deepEqual(GUIDE_STAGE_KEYS, KEYS);
  // 살면서는 진행바에 없다.
  assert.deepEqual(HOME_PROGRESS_STAGES.map((s) => s.key), KEYS.slice(0, 5));
});

test('⑦ 기존 단계 값이 빠짐없이 통합 단계 하나로 간다', () => {
  // 가이드 옛 단계 4개
  assert.deepEqual(Object.keys(OLD_GUIDE_STAGE_MAP).sort(), ['contract', 'home', 'living', 'money']);
  // 후보 진행 5개 + 포기(종착)
  assert.deepEqual(Object.keys(CANDIDATE_STAGE_MAP).sort(), [
    'contract-done', 'contract-review', 'reviewing', 'visit-done', 'visit-planned',
  ]);
  assert.deepEqual([...TERMINAL_CANDIDATE_STATES], ['given-up']);
  assert.equal(CANDIDATE_STAGE_MAP['given-up'], undefined);
  // 타임라인 카드 6개, 대출 잔금 일정 7개
  assert.deepEqual(new Set(Object.keys(TIMELINE_STAGE_MAP)), new Set(['계약', '사전심사', '임장', '잔금·실행', '저축', '지금']));
  assert.deepEqual(new Set(Object.keys(LOAN_SCHEDULE_STAGE_MAP)), new Set([
    '계약 전 사전심사', '승인', '심사', '실행', '전입', '정식 신청', '접수',
  ]));
  for (const map of [OLD_GUIDE_STAGE_MAP, CANDIDATE_STAGE_MAP, TIMELINE_STAGE_MAP, LOAN_SCHEDULE_STAGE_MAP]) {
    for (const [from, to] of Object.entries(map)) {
      assert.ok(KEYS.includes(to), `${from} -> ${to}`);
    }
  }
  // DB 열거형은 매핑 주석만 있고 코드로 되살리지 않는다.
  const stages = read('src/ontology/stages.ts');
  assert.match(stages, /visit_planned → stage:choose/);
  assert.doesNotMatch(stages, /visit_planned:/);
});

test('⑦ 모든 가이드 카드에 통합 단계가 있고 집 단계가 남지 않았다', () => {
  const guide = read('src/guide.tsx');
  const cards = [...guide.matchAll(/\["([a-z0-9-]+)", "[^"]*", "[^"]*", "[^"]*",\s*\[[^\]]*\], "([a-z]+)"/g)];
  assert.equal(cards.length, 52);
  for (const [, id, stage] of cards) {
    assert.ok(KEYS.includes(stage), `${id} 단계 ${stage}`);
    assert.notEqual(stage, 'home', id);
  }
  const byId = Object.fromEntries(cards.map(([, id, stage]) => [id, stage]));
  // 내용대로 재배치: 청약 해제·옵션→계약, 입주→잔금·입주, 하자보수→살면서,
  // 현실 체크 3장→집 고르기, 등기·부대비용→잔금·입주.
  assert.equal(byId['cheongyak-cancel'], 'contract');
  assert.equal(byId['cheongyak-option'], 'contract');
  assert.equal(byId['cheongyak-move-in'], 'closing');
  assert.equal(byId['cheongyak-inspection'], 'living');
  for (const id of ['four-eok', 'jeonse-33', 'apt-jeonse']) assert.equal(byId[id], 'choose', id);
  assert.equal(byId['closing-costs'], 'closing');
  // 여섯 칸 모두 카드가 있다.
  assert.deepEqual([...new Set(Object.values(byId))].sort(), [...KEYS].sort());
  // 청약은 경로 칩으로 남는다.
  assert.match(guide, /cheongyak: "청약"/);
});

test('⑦ 홈 진행바: 후보 상태 조합마다 가장 앞선 단계', () => {
  const p = (candidateStages, hasOwnValues = true) => homeProgress({ candidateStages, hasOwnValues });
  // 후보 없음: 예시 값이면 자금+예시, 내 값이면 대출.
  assert.deepEqual(p([], false), { key: 'money', step: 1, isExample: true });
  assert.deepEqual(p([], true), { key: 'loan', step: 2, isExample: false });
  // 포기만 있으면 후보 없는 것과 같다.
  assert.equal(p(['given-up'], true).key, 'loan');
  assert.equal(p(['given-up', 'given-up'], false).key, 'money');
  // 검토·임장 → 집 고르기
  for (const s of ['reviewing', 'visit-planned', 'visit-done']) {
    assert.deepEqual(p([s]), { key: 'choose', step: 3, isExample: false }, s);
  }
  // 계약 검토 → 계약, 계약 완료 → 잔금·입주
  assert.equal(p(['contract-review']).step, 4);
  assert.equal(p(['contract-done']).step, 5);
  // 섞이면 가장 앞선 쪽, 포기는 무시
  assert.equal(p(['reviewing', 'contract-review', 'given-up']).key, 'contract');
  assert.equal(p(['visit-done', 'contract-done', 'reviewing']).key, 'closing');
  assert.equal(p(['given-up', 'reviewing']).key, 'choose');
  // 모르는 값은 지어내지 않고 후보 없음 규칙으로
  assert.equal(p(['unknown-stage'], true).key, 'loan');
  // 예시 값이어도 후보가 있으면 그 단계 + 예시 표시
  assert.deepEqual(p(['contract-review'], false), { key: 'contract', step: 4, isExample: true });
});

test('⑧ 단계 이름은 한 벌: 진행바와 가이드 묶음이 같은 이름을 쓴다', () => {
  assert.deepEqual(
    GUIDE_STAGE_KEYS.map((key) => STAGE_LABEL[key]),
    ['자금', '대출', '집 고르기', '계약', '잔금·입주', '살면서'],
  );
  assert.deepEqual(
    HOME_PROGRESS_STAGES.map((s) => s.label),
    GUIDE_STAGE_KEYS.slice(0, 5).map((key) => STAGE_LABEL[key]),
  );
  // 390px 한 줄을 위한 짧은 이름: 다섯 칸 합쳐 16자 이내(390px 한 줄 실측은 스크린샷으로 확인).
  const total = HOME_PROGRESS_STAGES.reduce((n, s) => n + s.label.length, 0);
  assert.ok(total <= 16, `진행바 이름 합계 ${total}자`);
});

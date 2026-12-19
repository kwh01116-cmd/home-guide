// 홈 결론 지역 기준: 부산을 고르면 서울 관악 예시 후보를 쓰지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEED_CANDIDATES } from '../src/data.ts';
import { selectHomeFocus, candidateInChosenRegion } from '../src/homeFocus.ts';

const prefs = (sido, districts = []) => ({
  sido,
  districts,
  budgetMan: 0,
  rooms: 0,
  walkMin: 0,
  avoids: [],
  housingTypes: [],
});

test('부산 전역을 고르면 홈 결론 후보가 비고 예시 제외로 표시된다', () => {
  const focus = selectHomeFocus(SEED_CANDIDATES, prefs('busan'));
  assert.equal(focus.candidates.length, 0);
  assert.equal(focus.exampleExcludedByRegion, true);
  assert.ok(!focus.candidates.some((c) => c.name.includes('신동아')));
});

test('부산 해운대구를 골라도 관악 예시 후보를 쓰지 않는다', () => {
  const focus = selectHomeFocus(SEED_CANDIDATES, prefs('busan', ['해운대구']));
  assert.equal(focus.candidates.length, 0);
});

test('서울 전역이면 예시 후보가 결론 기준이 된다', () => {
  const focus = selectHomeFocus(SEED_CANDIDATES, prefs('seoul'));
  assert.equal(focus.kind, '예시 후보');
  assert.equal(focus.candidates.length, SEED_CANDIDATES.length);
});

test('서울 강남구만 고르면 관악 예시 후보는 결론에서 빠진다', () => {
  const focus = selectHomeFocus(SEED_CANDIDATES, prefs('seoul', ['강남구']));
  assert.equal(focus.candidates.length, 0);
  assert.equal(focus.exampleExcludedByRegion, true);
});

test('내 후보도 고른 지역 밖이면 결론 기준에서 빠진다', () => {
  const mine = {
    ...SEED_CANDIDATES[0],
    id: 'custom-1',
    name: '내가 넣은 서울 집',
    address: '서울특별시 관악구 봉천동',
  };
  const busanMine = {
    ...SEED_CANDIDATES[0],
    id: 'custom-2',
    name: '내가 넣은 부산 집',
    address: '부산광역시 해운대구 우동',
  };
  const focus = selectHomeFocus(
    [...SEED_CANDIDATES, mine, busanMine],
    prefs('busan'),
  );
  assert.equal(focus.kind, '내 후보');
  assert.deepEqual(focus.candidates.map((c) => c.id), ['custom-2']);
});

test('주소가 없어 지역을 확인할 수 없는 후보는 결론에 넣지 않는다', () => {
  const noAddress = { ...SEED_CANDIDATES[0], id: 'custom-3', address: '' };
  assert.equal(candidateInChosenRegion(noAddress, prefs('seoul')), false);
});

test('기본 검색 조건은 지역만 걸린다', async () => {
  const { CONDITION_CHIPS } = await import('../src/data.ts');
  const { prefsFromChips } = await import('../src/find.ts');
  const p = prefsFromChips([...CONDITION_CHIPS]);
  assert.equal(p.budgetMan, 0);
  assert.equal(p.rooms, 0);
  assert.equal(p.walkMin, 0);
  assert.deepEqual(p.avoids, []);
});

test('예시 후보 판정: 시드만 예시, 직접 담은 후보는 아니다', async () => {
  const { isExampleCandidateId } = await import('../src/data.ts');
  assert.ok(SEED_CANDIDATES.every((c) => isExampleCandidateId(c.id)));
  assert.equal(isExampleCandidateId('custom-123'), false);
  assert.equal(isExampleCandidateId('custom-discover-1-ab'), false);
});

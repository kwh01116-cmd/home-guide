// 정보 연결층 ⑧: 고민 연결·검색.
// 고민 300개(파트별 100개)에 개념 태그와 답할 곳이 있고, 검수 대상
// 상위 90개는 모두 답할 곳·'⑨로'·'범위 밖' 중 하나를 가지며, 답할
// 곳의 카드 id·주소가 실제로 있는지 본다. 검색은 별칭·고민 문장으로
// 찾고, 준비 중·범위 밖 항목을 카드와 구분해 낸다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONCEPTS } from '../src/ontology/concepts.ts';
import { PAINS, PLANNED_CARDS, REVIEWED_PAINS } from '../src/ontology/pains.ts';
import { searchGuide } from '../src/ontology/guideSearch.ts';
import { parseRoute } from '../src/route.ts';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

// 가이드 카드 데이터는 guide.tsx RAW에서 읽는다(제목·결론·핵심 숫자·경로).
// 본문(detail)은 검색 점수 보조라 여기서는 비워 둔다.
const guideSource = read('src/guide.tsx');
const CARDS = [
  ...guideSource.matchAll(
    /\["([a-z0-9-]+)", "([^"]*)", "([^"]*)", "([^"]*)",\s*\[([^\]]*)\], "([a-z]+)"/g,
  ),
].map((m) => ({
  id: m[1],
  title: m[2],
  verdict: m[3],
  key: m[4],
  detail: [],
  paths: [...m[5].matchAll(/"([a-z]+)"/g)].map((x) => x[1]),
}));
const CARD_IDS = new Set(CARDS.map((c) => c.id));

function assertRouteExists(route, context) {
  const parsed = parseRoute(route);
  const parts = route.replace(/^#\//, '').split('/');
  assert.equal(parsed.tab, parts[0], `${context} 주소 탭: ${route}`);
  if (parts[0] === 'ways' && parts[1]) {
    assert.equal(parsed.waysPath, parts[1], `${context} 경로: ${route}`);
  }
  if (parts[0] === 'find' && parts[1]) {
    // 보기 주소(map·jeonse)는 예약어라 후보 id로 읽히면 안 된다.
    if (['map', 'jeonse'].includes(parts[1])) {
      assert.equal(parsed.findView, parts[1], `${context} 집 찾기 보기: ${route}`);
      assert.equal(parsed.candidateId, null, `${context} 후보 id 아님: ${route}`);
    } else {
      assert.equal(parsed.candidateId, parts[1], `${context} 후보: ${route}`);
    }
  }
  if (parts[0] === 'me' && parts[1]) {
    assert.equal(parsed.meSheet, parts[1], `${context} 시트: ${route}`);
    if (parts[2]) {
      assert.equal(parsed.meField, parts[2], `${context} 필드: ${route}`);
    }
  }
}

test('⑧ 고민 300개: 파트별 100개, id 중복 없음, 개념 태그 실재', () => {
  assert.equal(PAINS.length, 300);
  assert.equal(new Set(PAINS.map((p) => p.id)).size, 300);
  for (const part of ['a', 'b', 'c']) {
    const rows = PAINS.filter((p) => p.part === part);
    assert.equal(rows.length, 100, `파트 ${part}`);
    assert.deepEqual(
      rows.map((p) => p.rank).sort((x, y) => x - y),
      Array.from({ length: 100 }, (_, i) => i + 1),
      `파트 ${part} 순위 1~100`,
    );
  }
  for (const pain of PAINS) {
    assert.ok(pain.text.length > 0, pain.id);
    assert.ok(pain.concepts.length >= 1, `${pain.id} 개념 태그 없음`);
    for (const conceptId of pain.concepts) {
      assert.ok(CONCEPTS[conceptId], `${pain.id} 없는 개념 ${conceptId}`);
    }
  }
});

test('⑧ 상위 90개 모두 답할 곳·⑨로·범위 밖 중 하나를 갖는다', () => {
  assert.equal(REVIEWED_PAINS.length, 90);
  for (const part of ['a', 'b', 'c']) {
    assert.equal(
      REVIEWED_PAINS.filter((p) => p.part === part).length,
      30,
      `파트 ${part} 상위 30개`,
    );
  }
  const plannedLabels = new Set(PLANNED_CARDS.map((p) => p.label));
  for (const pain of PAINS) {
    const answer = pain.answer;
    assert.ok(
      ['card', 'route', 'next-step', 'out-of-scope'].includes(answer.kind),
      `${pain.id} 답할 곳 종류`,
    );
    if (answer.kind === 'card') {
      assert.ok(CARD_IDS.has(answer.cardId), `${pain.id} 없는 카드 ${answer.cardId}`);
    }
    if (answer.kind === 'route') assertRouteExists(answer.route, pain.id);
    if (answer.kind === 'next-step') {
      assert.ok(plannedLabels.has(answer.planned), `${pain.id} ⑨ 목록에 없음`);
    }
  }
  // 준비 중 카드의 관련 화면도 실제로 있어야 한다.
  for (const planned of PLANNED_CARDS) {
    if (planned.related.kind === 'card') {
      assert.ok(CARD_IDS.has(planned.related.target), planned.label);
    } else {
      assertRouteExists(planned.related.target, planned.label);
    }
  }
});

test('⑧ 대표 검색어 10개: 기대한 카드·항목이 맨 위에 온다', () => {
  const topCard = (query) => searchGuide(query, CARDS, 'all').cards[0];
  const topPain = (query) => searchGuide(query, CARDS, 'all').pains[0];

  // 별칭 일치: 최우선변제금 = 방공제 대표 카드
  assert.equal(topCard('최우선변제금').cardId, 'mci');
  assert.match(topCard('최우선변제금').reason, /별칭 일치/);
  // 고민 일치: LTV만 보고 계산했는데 → 대출 한도 네 항 카드(⑨ 검수 수정)
  assert.equal(topCard('LTV만 보고 계산했는데').cardId, 'loan-four-caps');
  assert.match(topCard('LTV만 보고 계산했는데').reason, /고민 일치/);
  // 혼인신고 시점 카드(⑨)
  assert.equal(topCard('혼인신고').cardId, 'marriage-timing');
  // 범위 밖: 집값 전망은 카드로 보내지 않는다
  assert.equal(topPain('집값 전망').kind, 'out-of-scope');
  assert.match(topPain('집값 전망').reason, /범위 밖/);
  assert.equal(searchGuide('집값 전망', CARDS, 'all').cards.length, 0);
  // 월 원리금 감당 카드(⑨)
  assert.equal(topCard('월 원리금').cardId, 'monthly-repayment');
  // 별칭 일치: 장충금 = 장기수선충당금
  assert.equal(topCard('장충금').cardId, 'repair-fund');
  // 별칭·제목 일치: 줍줍 = 무순위
  assert.equal(topCard('줍줍').cardId, 'cheongyak-no-rank');
  // 전세사기 → HUG 반환보증
  assert.equal(topCard('전세사기').cardId, 'hug');
  // 부모 지원 카드(⑨)
  assert.equal(topCard('부모 증여').cardId, 'parent-support');
  // 가점 → 청약 가점 카드
  assert.equal(topCard('가점').cardId, 'cheongyak-points');
});

test('⑧ 검색: 결과마다 이유 한 줄, 경로 칩은 카드에만 적용', () => {
  const all = searchGuide('방공제', CARDS, 'all');
  assert.equal(all.cards[0].cardId, 'mci');
  for (const result of all.cards) assert.ok(result.reason.length > 0);

  // 지금 사기 경로에서 버팀목을 찾으면 전세 카드도 다른 경로로 보인다(⑨).
  const now = searchGuide('버팀목', CARDS, 'now');
  const jeonseAlt = now.cards.find((r) => r.cardId === 'jeonse-alt');
  assert.ok(jeonseAlt, '다른 경로 카드도 결과에 있다');
  assert.equal(jeonseAlt.inCurrentPath, false);
  assert.deepEqual(jeonseAlt.paths, ['jeonse']);
  const marriage = searchGuide('혼인신고', CARDS, 'now');
  assert.equal(marriage.cards[0].cardId, 'marriage-timing');

  // 실거래 괴리 카드(⑨)가 개념 이름으로 바로 뜬다.
  const gap = searchGuide('실거래 괴리', CARDS, 'all');
  assert.equal(gap.cards[0].cardId, 'transaction-gap');
});

test('⑨ 검색 범위: 지금 경로 먼저, 다른 경로 카드는 표시 달아 아래', () => {
  // '지금 사기'에서 전세사기를 찾아도 0개가 아니다.
  const now = searchGuide('전세사기', CARDS, 'now');
  const hug = now.cards.find((r) => r.cardId === 'hug');
  assert.ok(hug, '전세·월세 경로 카드가 보인다');
  assert.equal(hug.inCurrentPath, false);
  assert.deepEqual(hug.paths, ['jeonse']);
  // 지금 경로 카드가 다른 경로 카드보다 앞에 온다.
  const firstOther = now.cards.findIndex((r) => !r.inCurrentPath);
  assert.ok(
    now.cards.slice(firstOther).every((r) => !r.inCurrentPath),
    '다른 경로 카드는 뒤에 모인다',
  );
  // 전세·월세 경로에서는 같은 카드가 지금 경로 결과다.
  const jeonse = searchGuide('전세사기', CARDS, 'jeonse');
  assert.equal(jeonse.cards[0].cardId, 'hug');
  assert.equal(jeonse.cards[0].inCurrentPath, true);
});

test('⑨ 별칭 보강: 시댁·갭투자·깡통전세·역전세', () => {
  // 시댁은 부모 지원 카드와 거리(부모 근처) 카드 둘 다 뜬다.
  const inLaw = searchGuide('시댁', CARDS, 'all');
  assert.deepEqual(
    inLaw.cards.slice(0, 2).map((r) => r.cardId).sort(),
    ['parent-support', 'work-parent-distance'],
  );
  for (const q of ['시가', '시부모']) {
    const found = searchGuide(q, CARDS, 'all');
    assert.equal(found.cards[0].cardId, 'parent-support', q);
    assert.ok(
      found.cards.some((r) => r.cardId === 'work-parent-distance'),
      q,
    );
  }
  // 갭투자 → 토지거래허가구역 카드.
  assert.equal(searchGuide('갭투자', CARDS, 'all').cards[0].cardId, 'land-permit');
  // 깡통전세·역전세 → HUG 반환보증 카드.
  assert.equal(searchGuide('깡통전세', CARDS, 'all').cards[0].cardId, 'hug');
  assert.equal(searchGuide('역전세', CARDS, 'all').cards[0].cardId, 'hug');
});

test('⑨ 부분일치 오탐 반대 사례 셋', () => {
  // 짧은 토큰이 긴 개념 이름 안에 있다는 것만으로 걸리지 않는다.
  const noJeonse = searchGuide('전세 매물 없어', CARDS, 'all');
  assert.ok(
    !noJeonse.pains.some((p) => p.title === '전세대출 보유자 취득 제한'),
    '전세 매물 없어 → 전세대출 보유자 취득 제한 아님',
  );
  const work = searchGuide('직장 거리', CARDS, 'all');
  assert.ok(
    !work.cards.some((r) => ['four-eok', 'apt-jeonse'].includes(r.cardId)),
    '직장 거리 → 역 도보 거리 카드 아님',
  );
  assert.equal(
    work.cards[0].cardId,
    'work-parent-distance',
    '직장 거리 → 거리 카드',
  );
  const registry = searchGuide('등기 비용', CARDS, 'all');
  assert.equal(registry.cards[0].cardId, 'closing-costs');
  assert.ok(
    !registry.cards.some((r) => r.cardId === 'joint-name'),
    '등기 비용 → 공동명의(등기부) 아님',
  );
});

test('⑨ 검수표 수정: A1·B5·B14·C26·C18·C30 답할 곳', () => {
  const byId = Object.fromEntries(PAINS.map((p) => [p.id, p]));
  assert.deepEqual(byId['pain:a-001'].answer, { kind: 'card', cardId: 'loan-four-caps' });
  assert.deepEqual(byId['pain:b-005'].answer, { kind: 'card', cardId: 'monthly-repayment' });
  assert.deepEqual(byId['pain:b-014'].answer, {
    kind: 'route',
    route: '#/find/jeonse',
    label: '전세 단지 찾기',
  });
  // b-008은 비용을 묻는 고민이라 전세·월세 경로 그대로다.
  assert.equal(byId['pain:b-008'].answer.route, '#/ways/jeonse');
  assert.deepEqual(byId['pain:c-026'].answer, { kind: 'card', cardId: 'joint-name' });
  for (const id of ['pain:c-018', 'pain:c-030']) {
    assert.deepEqual(byId[id].answer, {
      kind: 'card',
      cardId: 'work-parent-distance',
    });
  }
  // 옛 거리 카드 이름은 남지 않는다.
  assert.ok(
    !PLANNED_CARDS.some((p) =>
      ['두 직장 거리 읽는 법', '부모 근처·육아 거리'].includes(p.label),
    ),
  );
});

test('⑨ 완료: 준비 중 고민 0개, 카드 없는 개념은 전부 처분이 있다', () => {
  assert.deepEqual(PLANNED_CARDS, []);
  assert.equal(
    PAINS.filter((p) => p.answer.kind === 'next-step').length,
    0,
    "'⑨로' 고민이 남지 않는다",
  );
  // 수요 상위 개념 중 카드 없는 개념이 처분 없이 남지 않는다.
  for (const concept of Object.values(CONCEPTS)) {
    if (concept.card) continue;
    assert.ok(concept.gap, `${concept.id} gap`);
    assert.match(
      concept.gap,
      /연결|범위 밖/,
      `${concept.id} 처분: ${concept.gap}`,
    );
  }
});

test('step9-fix: 전세 공급 별칭은 집 찾기 전세 보기로 잇는다', () => {
  for (const q of ['전세 매물', '전세 물량', '매물 없음', '전세 매물 없어']) {
    const found = searchGuide(q, CARDS, 'all');
    const route = found.pains.find((r) => r.kind === 'route');
    assert.ok(route, q);
    assert.equal(route.title, '전세 공급', q);
    assert.deepEqual(route.related, {
      kind: 'route',
      target: '#/find/jeonse',
      label: '전세 단지 찾기',
    }, q);
    assert.match(route.reason, /별칭 일치/, q);
  }
});

// 둘이 같이 보기: 결론과 담은 집을 링크 하나에 싣고 푸는 규칙.
//
// 내용은 주소의 # 뒤에만 들어가서 서버로 가지 않고, 저장하는 곳도 없다.
// 현금·소득·대출·모자란 금액은 싣지 않는다. 홈 결론 아래 설명 문장에는 가진
// 현금이 그대로 적혀 있어서, 문장 대신 결론의 종류만 싣고 받는 쪽이 금액 없는
// 문장으로 다시 적는다. 살 수 있는 상한은 보내는 사람이 켰을 때만 싣는다.
//
// 링크는 누구나 만들 수 있으므로 받은 값은 전부 형식과 범위를 확인하고, 결론
// 자리에는 앱이 아는 문장만 나온다.

import type { AffordabilityVerdict, Conditions } from "./calc.ts";
import type { Candidate } from "./data.ts";
import { discoverShortfallCapMan } from "./discoverRange.ts";
import type { ConclusionCode } from "./fit.ts";

const VERSION = 1;
/** 링크가 메신저에서 잘리지 않을 길이로 막는다. */
export const TOGETHER_MAX_HOMES = 10;
const MAX_LENGTH = 6_000;
const MAX_NAME = 40;
const MAX_PLACE = 30;
const MAX_MAN = 10_000_000;

const CODES: ConclusionCode[] = [
  "now",
  "save",
  "jeonse",
  "cheongyak",
  "check",
  "short",
  "none",
];

/** 집마다 붙는 말. 모자란 금액 없이 어느 쪽인지만 말한다. */
export type TogetherVerdict = "ok" | "check" | "save" | "far";
const VERDICTS: TogetherVerdict[] = ["ok", "check", "save", "far"];

export const TOGETHER_VERDICT_TEXT: Record<TogetherVerdict, string> = {
  ok: "살 수 있어요",
  check: "확인 필요",
  save: "저축하면 닿아요",
  far: "지금은 부족해요",
};

/** 결론 아래 한 줄. 금액을 쓰지 않는다. */
export const TOGETHER_REASON: Record<ConclusionCode, string> = {
  now: "가진 돈과 대출로 닿는 집이 있어요.",
  save: "지금 바로 사기보다 돈을 더 모은 뒤에 사는 쪽이에요.",
  jeonse: "전세로 살면서 집 살 돈을 모으는 쪽이에요.",
  cheongyak: "집을 찾으면서 청약도 같이 넣는 쪽이에요.",
  check:
    "돈은 닿는데 은행 확인이 남았어요. 대출이 다 나오면 지금 사기, 덜 나오면 저축 후 사기예요.",
  short: "돈을 더 모은 뒤에 다시 계산해 보면 돼요.",
  none: "숫자를 더 넣으면 한 가지로 좁힐 수 있어요.",
};

export interface TogetherHome {
  name: string;
  /** 구·동까지만. 번지와 도로명은 싣지 않는다. */
  place: string;
  areaSqm: number;
  /** 모르면 0 */
  builtYear: number;
  priceMan: number;
  verdict: TogetherVerdict;
}

export interface TogetherShare {
  /** 보낸 날 (YYYY-MM-DD) */
  date: string;
  code: ConclusionCode;
  /** 보내는 사람이 켰을 때만 있다. */
  ceilingMan: number | null;
  homes: TogetherHome[];
}

/** "관악구 신림동 산28-9" → "관악구 신림동". 번지·도로명부터는 버린다. */
export function placeOf(address: string): string {
  const kept: string[] = [];
  for (const token of address.trim().split(/\s+/)) {
    if (!token || /^산?\d/.test(token) || /(로|길)$/.test(token)) break;
    kept.push(token);
    if (/(동|가|리)$/.test(token)) break;
  }
  return kept.join(" ").slice(0, MAX_PLACE);
}

/** 가까운 집부터(살 수 있는 순, 같으면 싼 순) 정해진 수만큼 고른다. */
export function togetherHomes(
  entries: {
    candidate: Candidate;
    eval: { verdict: AffordabilityVerdict; shortfallMan: number };
  }[],
  conditions: Conditions,
): TogetherHome[] {
  const reachMan = discoverShortfallCapMan(conditions);
  return entries
    .map(({ candidate, eval: ev }) => ({
      name: candidate.name.trim().slice(0, MAX_NAME),
      place: placeOf(candidate.address),
      areaSqm: candidate.areaSqm,
      builtYear: candidate.builtYear,
      priceMan: Math.round(candidate.priceMan),
      verdict: (ev.verdict === "affordable"
        ? "ok"
        : ev.verdict === "borderline"
          ? "check"
          : ev.shortfallMan <= reachMan
            ? "save"
            : "far") as TogetherVerdict,
    }))
    .sort(
      (a, b) =>
        VERDICTS.indexOf(a.verdict) - VERDICTS.indexOf(b.verdict) ||
        a.priceMan - b.priceMan,
    )
    .slice(0, TOGETHER_MAX_HOMES);
}

function toBase64Url(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text))
    binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): string {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Uint8Array.from(binary, (c) => c.charCodeAt(0)),
  );
}

export function togetherHash(share: TogetherShare): string {
  const payload = [
    VERSION,
    share.date,
    share.code,
    share.ceilingMan ?? 0,
    share.homes.map((h) => [
      h.name,
      h.place,
      h.areaSqm,
      h.builtYear,
      h.priceMan,
      VERDICTS.indexOf(h.verdict),
    ]),
  ];
  return `#/together/${toBase64Url(JSON.stringify(payload))}`;
}

const amount = (value: unknown, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max;
const words = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length <= max;

function readHome(value: unknown): TogetherHome | null {
  if (!Array.isArray(value)) return null;
  const [name, place, areaSqm, builtYear, priceMan, at] = value as unknown[];
  const verdict = VERDICTS[at as number];
  return words(name, MAX_NAME) &&
    name.trim() !== "" &&
    words(place, MAX_PLACE) &&
    amount(areaSqm, 10_000) &&
    amount(builtYear, 2_200) &&
    amount(priceMan, MAX_MAN) &&
    verdict
    ? { name, place, areaSqm, builtYear, priceMan, verdict }
    : null;
}

/** 받은 주소를 푼다. 잘렸거나 형식이 다르면 null. */
export function parseTogetherHash(hash: string): TogetherShare | null {
  // 메신저가 주소 뒤에 글자를 붙여도 앞의 내용만 읽는다.
  const body = hash.match(/^#\/?together\/([A-Za-z0-9_-]+)/)?.[1];
  if (!body || body.length > MAX_LENGTH) return null;
  try {
    const payload: unknown = JSON.parse(fromBase64Url(body));
    if (!Array.isArray(payload) || payload[0] !== VERSION) return null;
    const [, date, code, ceilingMan, rawHomes] = payload as unknown[];
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    if (!Number.isFinite(Date.parse(date))) return null;
    if (!CODES.includes(code as ConclusionCode)) return null;
    if (!amount(ceilingMan, MAX_MAN)) return null;
    if (!Array.isArray(rawHomes) || rawHomes.length > TOGETHER_MAX_HOMES) return null;
    const homes = rawHomes.map(readHome);
    if (homes.some((h) => h === null)) return null;
    return {
      date,
      code: code as ConclusionCode,
      ceilingMan: ceilingMan > 0 ? ceilingMan : null,
      homes: homes as TogetherHome[],
    };
  } catch {
    return null;
  }
}

/** 기기 시간 기준 오늘 (YYYY-MM-DD) */
export function localDate(now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** 보낸 지 며칠 지났나. 앞선 날짜면 0 */
export function daysSince(date: string, now: Date): number {
  return Math.max(
    0,
    Math.round((Date.parse(localDate(now)) - Date.parse(date)) / 86_400_000),
  );
}

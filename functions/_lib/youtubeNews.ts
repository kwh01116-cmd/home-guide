// 유튜브 독립 블록 핸들러 (블록 ⑤, 2026-12-24).
// 공식 소식과 섞지 않는 독립 블록으로, 화이트리스트 공식 채널의
// 주거 관련 최신 영상 제목·채널·링크만 보여준다(썸네일 없음).
// YouTube Data API v3 개발자 정책: 검색 결과 혼합 금지(독립 블록으로
// 분리), 비인가 데이터 저장 최대 30일(여기서는 6시간 메모리 캐시만),
// 개인정보처리방침에 API 사용 명시 필요(키 등록 시 Kim 단계).
// YOUTUBE_API_KEY Secret이 없으면 status="key_not_set"으로 블록이
// 조용히 숨는다. 키 값은 응답·오류 어디에도 노출하지 않는다.

export interface YoutubeVideo {
  title: string;
  channel: string;
  publishedAt: string | null;
  url: string;
}

export interface YoutubeNewsResult {
  ok: boolean;
  status: "ok" | "key_not_set" | "error";
  items: YoutubeVideo[];
  fetchedAt: string | null;
}

/** 화이트리스트 공식 채널 핸들(공식 보도자료로 확인, 2026-12-24). */
const CHANNEL_HANDLES = ["@korealand", "@mohw_kr"];
const VIDEO_KEYWORDS = [
  "신혼", "주택", "주거", "전세", "월세", "청약", "분양", "대출",
  "금리", "부동산", "출산", "양육", "임대",
];
const FETCH_TIMEOUT_MS = 8000;
const CACHE_MS = 6 * 60 * 60 * 1000;
let memoryCache: { at: number; payload: YoutubeNewsResult } | null = null;

function json(payload: YoutubeNewsResult): Response {
  return new Response(JSON.stringify(payload), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

async function apiGet(
  path: string,
  params: Record<string, string>,
  key: string,
  signal: AbortSignal,
): Promise<Record<string, unknown> | null> {
  const query = new URLSearchParams({ ...params, key });
  const res = await fetch(
    `https://www.googleapis.com/youtube/v3/${path}?${query}`,
    { signal },
  );
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
}

/** playlistItems 응답 행 → 영상. 제목·채널·링크만 뽑는다. */
export function parsePlaylistItem(
  item: Record<string, unknown>,
): YoutubeVideo | null {
  const snippet = item.snippet as Record<string, unknown> | undefined;
  const resource = snippet?.resourceId as
    | Record<string, unknown>
    | undefined;
  const videoId = resource?.videoId;
  const title = snippet?.title;
  if (typeof videoId !== "string" || typeof title !== "string") return null;
  if (title === "Private video" || title === "Deleted video") return null;
  const publishedAt =
    typeof snippet?.publishedAt === "string"
      ? snippet.publishedAt.slice(0, 10)
      : null;
  return {
    title: title.slice(0, 140),
    channel:
      typeof snippet?.channelTitle === "string" ? snippet.channelTitle : "",
    publishedAt,
    url: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

export function filterHousingVideos(
  items: YoutubeVideo[],
  limit = 3,
): YoutubeVideo[] {
  return items
    .filter((item) => VIDEO_KEYWORDS.some((k) => item.title.includes(k)))
    .sort((a, b) =>
      (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""),
    )
    .slice(0, limit);
}

export async function handleYoutubeNews(
  _request: Request,
  env: { YOUTUBE_API_KEY?: string },
): Promise<Response> {
  if (memoryCache && Date.now() - memoryCache.at < CACHE_MS) {
    return json(memoryCache.payload);
  }
  const key = env.YOUTUBE_API_KEY?.trim();
  if (!key) {
    return json({ ok: false, status: "key_not_set", items: [], fetchedAt: null });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const videos: YoutubeVideo[] = [];
    for (const handle of CHANNEL_HANDLES) {
      const channel = await apiGet(
        "channels",
        { part: "contentDetails", forHandle: handle },
        key,
        controller.signal,
      );
      const items = channel?.items as Array<Record<string, unknown>> | undefined;
      const uploads = (
        items?.[0]?.contentDetails as Record<string, unknown> | undefined
      )?.relatedPlaylists as Record<string, unknown> | undefined;
      const playlistId = uploads?.uploads;
      if (typeof playlistId !== "string") continue;
      const playlist = await apiGet(
        "playlistItems",
        { part: "snippet", playlistId, maxResults: "20" },
        key,
        controller.signal,
      );
      const rows = playlist?.items as Array<Record<string, unknown>> | undefined;
      for (const row of rows ?? []) {
        const video = parsePlaylistItem(row);
        if (video) videos.push(video);
      }
    }
    const payload: YoutubeNewsResult = {
      ok: true,
      status: "ok",
      items: filterHousingVideos(videos),
      fetchedAt: new Date().toISOString(),
    };
    memoryCache = { at: Date.now(), payload };
    return json(payload);
  } catch {
    return json({ ok: false, status: "error", items: [], fetchedAt: null });
  } finally {
    clearTimeout(timer);
  }
}

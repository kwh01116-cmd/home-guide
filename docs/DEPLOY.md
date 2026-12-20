# 배포 절차 — GitHub → Cloudflare Pages

우리살집(`home-guide`)을 GitHub 공개 레포에서 Cloudflare Pages로
자동 배포하는 절차입니다. 정적 자산은 `dist/`, `/api/*`는 Pages Functions
(`functions/`)가 처리하고, 데이터는 D1에 저장됩니다. 자체 세션 인증이
있어 로그인한 사용자만 자기 상태(프로필·후보·체크)를 동기화합니다.
로컬 실행과 프로젝트 소개는 [`../README.md`](../README.md),
API 계약은 [`../functions/README.md`](../functions/README.md)를 보세요.

## 0. 전제

- GitHub 레포: **`home-guide` (public)** — 개인 재무값을 코드에 넣지 않습니다. 기본값은 예시값입니다.
- Cloudflare 계정과 Pages 사용 활성화.
- 로컬에서 `npm install`, `npm run build`, `npm test`가 통과하는 상태.
- 비밀값은 코드·문서·커밋에 넣지 않습니다. 필요한 경우 `wrangler pages secret` 또는
  GitHub Secrets로만 관리합니다 (아래 "환경변수" 참고).

## 1. D1 데이터베이스 준비 (최초 1회)

자동 배포를 연결하기 전에 원격 D1을 먼저 만듭니다.

```bash
npx wrangler login                 # 브라우저에서 승인
npx wrangler d1 create home-guide  # 출력의 database_id 복사
```

- `wrangler.toml`의 D1 바인딩에서 `database_id = "REPLACE_WITH_D1_ID"`를
  복사한 값으로 교체하고, 바인딩 이름이 `DB`인지 확인한 뒤 커밋합니다.
  (`functions/_lib/api.ts`가 `env.DB`로 참조합니다.)
  (`database_id` 자체는 비밀값이 아니지만, 계정 토큰 등 인증 정보는 절대 커밋 금지)
- 마이그레이션을 원격 DB에 적용합니다.

  ```bash
  npx wrangler d1 migrations apply home-guide --remote
  ```

- 마이그레이션은 `0001`(후보·프로필·체크) → `0002`(시드) →
  `0003`(`users`/`sessions`/`user_state`, 세션 인증) →
  `0004`(`trade_cache`, 실거래 조회 캐시) →
  `0005`(상태 동기화 버전) →
  `0006`(`applyhome_*`, 청약 수집 저장소) 순으로 적용됩니다.
  `0004`가 아직 적용되지 않아도 실거래 조회는 캐시 없이 동작하지만,
  공공데이터 호출 한도(일 10,000건)를 아끼려면 적용하는 쪽이 좋습니다.
- 이후 스키마가 바뀌는 커밋을 배포할 때는, 배포 전후 중 마이그레이션과 코드의
  호환 순서(구 코드가 새 스키마에서 동작하는지)를 확인하고 위 명령을 다시 실행합니다.
  Pages 빌드는 마이그레이션을 자동으로 적용하지 않습니다.

## 2. Cloudflare Pages에 GitHub 레포 연결

1. Cloudflare 대시보드 → **Workers & Pages** → **Create** → **Pages** →
   **Connect to Git**.
2. GitHub 계정을 연결하고 레포 **`home-guide`** 를 선택합니다.
   권한 요청 시 이 레포에만 접근하도록 범위를 제한합니다.
3. 빌드 설정을 아래와 같이 입력합니다.

   | 항목 | 값 |
   | --- | --- |
   | Production branch | `main` (기본 브랜치가 다르면 그 브랜치) |
   | Root directory | `/` (레포 루트) |
   | Build command | `npm run build` |
   | Build output directory | `dist` (`wrangler.toml`의 `pages_build_output_dir`와 동일) |
   | Node.js version | `22` (대시보드 변수 `NODE_VERSION=22`로 지정 가능) |

   `functions/` 디렉터리는 Pages가 자동으로 감지해 `/api/*` Functions로
   배포합니다. 별도 Deploy command는 없습니다. (로컬에서 직접 올릴 때는
   `npm run deploy` = 빌드 + `wrangler pages deploy`.)

   - `package.json`의 스크립트 이름이 위와 다르면 실제 스크립트에 맞춰 조정하고,
     이 문서를 함께 고칩니다.
   - 테스트를 배포 게이트로 쓰려면 Build command를
     `npm test && npm run build`로 바꿉니다. 테스트가 실패하면 배포되지 않습니다.

4. **D1 바인딩 연결 (필수)**: 프로젝트 생성 후 **Settings → Functions →
   D1 database bindings**에서 Production 환경에 변수 이름 `DB`로
   1번에서 만든 `home-guide` 데이터베이스를 연결합니다. 바인딩이 없으면
   API가 `503 DB_NOT_BOUND`를 반환합니다(프론트는 로컬 모드로 동작).
   Preview 환경은 개인 데이터가 섞이지 않도록 별도 DB를 연결하거나
   비워 두는 쪽을 권장합니다.
5. 저장하면 첫 빌드가 시작됩니다. 빌드 로그에서 install → build가
   성공했는지, Functions가 함께 배포됐는지 확인합니다.

이후에는 production branch에 push할 때마다 자동으로 빌드·배포됩니다.
다른 브랜치/PR은 미리보기(preview) 배포로 확인할 수 있게 설정할 수 있으며,
미리보기 주소에 개인 데이터를 넣지 마세요.

## 3. 환경변수와 실거래 조회 키

- 필수 환경변수는 없습니다. (Node 버전을 고정할 때의 `NODE_VERSION=22` 같은
  비밀이 아닌 값은 일반 변수로 둬도 됩니다.)
- **공공데이터 조회**(실거래·전월세·단지 정보·청약 분양정보)만
  공공데이터포털 인증키 `MOLIT_SERVICE_KEY`가 필요합니다. 키가 없으면
  해당 기능만 꺼지고 화면은 수동 입력·안내로 동작합니다.
  나머지 기능에는 영향이 없습니다.
- 인증키는 하나를 재사용하지만 **활용신청은 API별로 따로**입니다.
  미신청 API는 화면에 신청 안내 링크가 뜨고, 신청이 끝나면 바로 동작합니다.
  신청 목록:
  - [아파트 매매 실거래가 상세](https://www.data.go.kr/data/15126468/openapi.do) (`/api/trades`, `/api/discover`)
  - [아파트 전월세 실거래가](https://www.data.go.kr/data/15126474/openapi.do) (`/api/rents`)
  - [청약홈 분양정보 조회](https://www.data.go.kr/data/15098547/openapi.do) (청약 수집 Worker가 사용, 아래 8번)
  - 건축물대장·공동주택 기본정보 (`/api/complex-info`, `functions/README.md` 참고)

### 실거래 키 발급·등록 (최초 1회, 무료)

1. [공공데이터포털](https://www.data.go.kr)에 가입하고 로그인합니다.
2. [국토교통부_아파트 매매 실거래가 상세 자료](https://www.data.go.kr/data/15126468/openapi.do)
   페이지에서 **활용신청**을 합니다. 자동승인이라 신청 즉시 쓸 수 있고,
   무료·일 10,000건 한도입니다. (조회 결과는 D1에 24시간 캐시되므로
   한도에 닿을 일은 거의 없습니다.)
3. 포털 **마이페이지 → 데이터활용 → OpenAPI → 개발계정**에서
   일반 인증키를 확인합니다. Encoding/Decoding 중 어느 형태를 넣어도
   서버가 처리합니다.
4. Cloudflare 대시보드 → Pages 프로젝트 → **Settings → Variables and
   Secrets**에서 Production 환경에 이름 `MOLIT_SERVICE_KEY`, 값은 위
   인증키로 **Secret**으로 등록합니다. 또는 로컬에서:

   ```bash
   npx wrangler pages secret put MOLIT_SERVICE_KEY
   ```

   일반 텍스트 변수에 넣지 말고 반드시 Secret으로 등록하세요.
5. **재배포**합니다. secret 등록만으로는 이미 배포된 Functions에 반영되지
   않을 수 있으니, 대시보드에서 최신 배포를 다시 배포(Retry deployment)
   하거나 새 커밋을 push합니다.
6. 확인: 배포 주소에서 후보 추가 화면의 **실거래 자동 조회**를 눌러
   결과가 나오는지 봅니다. "키가 아직 등록되지 않았어요"가 계속 나오면
   4~5번(환경이 Production인지, 재배포했는지)을 다시 확인하세요.

- **인증키를 채팅·이슈·커밋·문서에 붙여넣지 마세요.** 키는 포털
  마이페이지에서 본인만 확인해 Cloudflare Secret에만 넣습니다.
  키가 노출됐으면 포털에서 재발급하고 Secret을 교체한 뒤 재배포합니다.
- 다른 비밀값이 필요해져도 같은 원칙입니다: Pages Functions 런타임용은
  Secret으로, CI용은 GitHub Secrets에만 등록하고, `.env` 파일이나 토큰은
  커밋하지 않습니다 (`.gitignore`로 제외됨).

## 4. D1 바인딩 확인

- `wrangler pages deploy`(로컬 직접 배포)는 `wrangler.toml`의 바인딩 선언을
  사용하고, Git 연동 배포는 대시보드 **Settings → Functions → D1 database
  bindings** 설정을 사용합니다. 두 곳 모두 변수 이름 `DB` → `home-guide`
  DB로 일치시켜 두세요.
- 배포 후 `https://<배포주소>/api/health`를 열어
  `{"ok":true,"db":"bound",...}`가 나오는지 확인합니다. `503`이면
  바인딩이 빠진 것입니다.
- 로컬 개발용 DB(`--local`)와 원격 DB는 별개입니다. 로컬에서 넣은 데이터가
  배포 환경에 보이지 않는 것은 정상입니다.

## 5. 도메인 연결

기본 제공 주소(`<project-name>.pages.dev`)만으로도 사용할 수
있습니다. 개인 도메인을 연결하려면:

1. 도메인의 DNS가 Cloudflare에 등록돼 있어야 합니다 (같은 계정 권장).
2. Pages 프로젝트 → **Custom domains** → **Set up a custom domain**에서
   사용할 도메인/서브도메인을 입력합니다. DNS 레코드는 자동으로 생성됩니다.
3. 인증서 발급이 끝날 때까지 기다린 뒤, `https://` 주소로 직접 접속해 확인합니다.
4. API에는 자체 세션 인증이 있습니다(로그인해야 `/api/state` 접근 가능).
   다만 로그인 시도 횟수 제한은 코드에 없으니, 공개 후에는 대시보드
   **Security → WAF → Rate limiting rules**에서 `/api/auth/*` 경로에
   분당 시도 제한 규칙을 거는 것을 권장합니다.

## 6. 배포 후 확인 (매번)

빌드 성공 표시만으로 완료로 보지 않고, 배포된 주소를 직접 열어 확인합니다.

- [ ] 탭 4개(오늘 · 지도 · 후보 · 내 조건)가 정상 표시된다.
- [ ] 후보 5곳이 보이고, 출처·확인일이 표기돼 있다.
- [ ] 계산값이 `npm test` 검산과 일치한다 (예시값 기준 7억 → 필요 자기자본 4.462억).
- [ ] 외부 링크(예: 네이버부동산)가 실제 검색 결과 화면으로 착지한다.
      링크에 검색어가 들어 있는 것만으로는 확인이 아닙니다.
- [ ] 모바일 화면에서도 깨지지 않는다.
- [ ] `/api/health`가 `db: "bound"`를 반환한다.
- [ ] 가입 → 로그인 → 상태 저장 후 다른 브라우저에서 로그인해 같은 상태가
      보이는지, 로그아웃 후에는 상태가 보이지 않는지 확인한다.
- [ ] (실거래 키를 등록한 경우) 후보 추가·상세에서 실거래 자동 조회가
      결과를 보여준다. 키가 없으면 수동 입력 안내가 뜨는 것이 정상이다.

## 7. 롤백

문제가 생기면 새 배포를 고치기 전에 이전 버전으로 되돌릴 수 있습니다.

- **대시보드 롤백**: Pages 프로젝트 → **Deployments**에서 직전 정상 배포의
  **Rollback to this deployment**를 선택합니다.
- **Git 롤백**: 문제가 된 커밋을 `git revert`해 push하면 자동 배포로
  이전 상태가 다시 배포됩니다. 히스토리를 지우는 force-push는 피합니다.
- **주의 — D1 마이그레이션은 코드 롤백으로 되돌아가지 않습니다.**
  스키마 변경이 포함된 배포였다면, 구 코드가 새 스키마에서 동작하는지 먼저
  확인하고, 필요하면 되돌리는 마이그레이션을 별도로 작성·적용합니다.
  데이터 손실이 우려되면 롤백 전에 D1 백업/내보내기를 먼저 합니다.

  ```bash
  npx wrangler d1 export home-guide --remote --output backup.sql
  ```

- 롤백 후에도 6번 체크리스트로 실제 화면을 다시 확인합니다.

## 8. 청약 수집 Worker 켜기 (대시보드 출시판)

청약 대시보드는 앱이 공공 API를 직접 부르지 않고, 별도 수집 Worker가
30분마다 모아 둔 D1 저장소를 읽습니다. 켜는 순서는 아래와 같습니다.
전부 Cloudflare 대시보드에서 할 수 있고, 비밀값은 Secret으로만 넣습니다.

1. **마이그레이션 0006 적용**: 위 1번 명령
   (`npx wrangler d1 migrations apply home-guide --remote`)을 다시 실행해
   `applyhome_notices`·`applyhome_changes`·`applyhome_runs` 테이블을
   만듭니다. 적용 전에는 청약 탭에 "아직 수집된 공고가 없어요"만 뜹니다.
2. **Pages에 운영자 토큰 등록**: Pages 프로젝트 → **Settings →
   Variables and Secrets** → Production 환경에 이름 `ADMIN_TOKEN`,
   값은 직접 정한 긴 무작위 문자열을 **Secret**으로 등록하고 재배포합니다.
   이 토큰이 `#/ops` 운영자 확인 화면의 열쇠입니다. 채팅·커밋·문서에
   적지 마세요. 등록하지 않으면 운영자 API는 전부 401이라 바뀐 필드를
   확인할 수 없습니다.
3. **수집 Worker 배포**: Workers & Pages → **Create** → **Workers**에서
   `workers/applyhome-collector/`를 배포합니다. Git 연동을 쓰면
   Root directory를 `workers/applyhome-collector`로 잡고, 아니면 로컬에서
   해당 폴더의 `wrangler.toml`로 배포합니다. 설정 파일에 이미 들어 있는 것:
   - Cron Trigger `*/30 * * * *` (30분마다 수집)
   - D1 바인딩 `DB` → `home-guide` (앱과 같은 데이터베이스)
4. **Worker에 수집 키 등록**: Worker → **Settings → Variables and
   Secrets**에 이름 `MOLIT_SERVICE_KEY`, 값은 공공데이터포털 일반
   인증키를 **Secret**으로 등록합니다. 청약홈 분양정보 활용신청이
   끝나 있어야 수집이 됩니다.
5. **확인**: 30분 안에 첫 수집이 돕니다. 청약 탭에 "마지막 수집
   MM.DD HH:mm"이 찍히고 공고가 보이면 성공입니다. `#/ops`에
   `ADMIN_TOKEN`을 넣으면 최근 실행 상태·공공 API 호출 수·실패 작업이
   보입니다. 수집이 2시간 넘게 멈추면 화면이 "갱신 지연"을 크게
   알리고, 24시간을 넘으면 목록 대신 청약홈 링크만 보여줍니다.
6. **끄기**: Worker의 Cron Trigger를 지우거나 Worker를 삭제하면 수집만
   멈춥니다. 앱과 저장된 공고는 그대로 남습니다.

- 수집 1회 공공 API 호출 수는 보통 목록 3~6회 + 신규·변경 공고의
  주택형 조회뿐입니다(첫 수집만 주택형 조회 상한 60회). 실제 호출 수는
  `applyhome_runs.api_calls`와 `#/ops`에서 확인할 수 있습니다.

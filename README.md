# 우리살집 (home-guide)

우리 상황에 맞는 집, 결론 하나로. 신혼부부가 상황에 맞는 집을 구하도록 돕는 웹앱입니다. 본인 조건에 맞춰 후보를 비교하고,
대출·자기자본 계산과 다음 행동을 한곳에서 확인하기 위한 도구입니다.
현재 후보 데이터는 서울 관악·동작권 예시이며, 전국(지방 포함)으로
확장하는 것을 전제로 합니다. 기본 재무값은 공개용 예시값
(현금 5,000만 · 소득 6,000만 · 기존대출 0)이므로 본인 값으로 바꿔 쓰세요.

- 후보: 현재 5곳을 기준으로 검토합니다. 후보가 바뀌면 데이터와 출처·확인일을 함께 갱신합니다.
- 탭: 4개 — **홈 · 집 찾기 · 방법 · 내 정보**
  - 홈: 결론, 현재 상한, 병목, 다음 행동
  - 집 찾기: 후보·단지 탐색과 지도, 후보별 비교·실거래와의 차이·점검 항목
  - 방법: 지금 사기·저축 후·전세·월세·청약 경로별 가이드 카드
  - 내 정보: 대출·자기자본 계산에 쓰는 개인 조건 설정
- 호스팅: Cloudflare Workers + D1 (이전 대상). 자세한 배포 절차는
  [`docs/DEPLOY.md`](docs/DEPLOY.md)를 보세요.

> 레포는 공개(public)입니다. 개인 재무값을 코드·시드에 넣지 마세요.
> 기본값은 예시값이며, 실제 값은 앱 안에서만 입력합니다.

## 구조

```text
home-guide/
├── src/            # 프론트엔드 소스 (계산 로직 포함 예정: src/calc.ts)
├── functions/      # Pages Functions API (인증·동기화)
├── tests/          # node:test 기반 테스트 (계산·지역·가이드·온톨로지 등 30여 파일)
├── docs/
│   └── DEPLOY.md   # GitHub → Cloudflare 배포 절차
├── package.json    # 스크립트: dev / build / test / deploy
├── wrangler.toml   # (또는 wrangler.jsonc) Worker·D1 바인딩 설정
└── README.md
```

`src/`, `functions/`, `package.json`, wrangler 설정 파일의 실제 이름·스크립트는
레포의 현재 상태를 기준으로 확인하세요. 이 README의 명령은 그 스크립트 이름
(`dev`, `build`, `test`, `deploy`)이 정의돼 있다는 전제입니다.

## 로컬 실행

사전 준비: Node.js LTS (22 권장), npm.

```bash
npm install     # 의존성 설치
npm run dev     # 로컬 개발 서버 실행 (안내되는 localhost 주소로 접속)
npm run build   # 프로덕션 빌드 (dist/ 등 빌드 산출물 생성)
npm test        # 전체 테스트 (node:test, tests/*.test.mjs — package.json test 스크립트 목록)
```

- `npm test`는 네트워크·DB 없이 단독 실행됩니다. 계산 규칙이 바뀌면
  관련 테스트 기대값도 함께 바꾸고, 변경 이유를 커밋 메시지에 남기세요.
  새 테스트 파일을 만들면 `package.json`의 test 스크립트 목록에도 넣으세요.
- 로컬에서 D1이 필요한 기능을 확인할 때는 wrangler의 로컬 모드를 씁니다.
  원격 DB를 건드리는 명령(`--remote`)은 배포 절차에서만 실행합니다.

## 리서치 데이터

신혼 집 고민 커뮤니티 실사례 데이터는 [`docs/research/`](docs/research/README.md)에
정리돼 있습니다 (수요 비중 300, 신혼 1000, 전방위 1000, 분석 보고서).

## Cloudflare 배포 절차 (요약)

전체 절차와 롤백은 [`docs/DEPLOY.md`](docs/DEPLOY.md)에 있습니다. 요약하면:

1. **Cloudflare 계정 생성** — cloudflare.com에서 가입하고 Workers 사용을 활성화합니다.
2. **wrangler 로그인**

   ```bash
   npx wrangler login
   ```

   브라우저에서 승인하면 로컬에 인증이 저장됩니다. 토큰을 코드나 문서에 붙여넣지 마세요.

3. **D1 데이터베이스 생성**

   ```bash
   npx wrangler d1 create <DB_NAME>
   ```

   출력에 나오는 `database_id`를 복사합니다. (`<DB_NAME>`은 실제 사용할 DB 이름으로 교체)

4. **`database_id` 교체** — wrangler 설정 파일(`wrangler.toml` 또는 `wrangler.jsonc`)의
   D1 바인딩 항목에서 `database_id` 값을 3단계에서 받은 값으로 바꿉니다.
   바인딩 이름(예: `DB`)은 `functions/` 코드가 참조하는 이름과 일치해야 합니다.

5. **마이그레이션 적용**

   ```bash
   # 로컬 확인용
   npx wrangler d1 migrations apply <DB_NAME> --local
   # 실제 배포 DB
   npx wrangler d1 migrations apply <DB_NAME> --remote
   ```

6. **배포** — 둘 중 하나를 선택합니다.

   ```bash
   npm run deploy   # 로컬에서 직접 배포
   ```

   또는 GitHub 레포를 Cloudflare Workers Builds에 연결해 push 시 자동 배포합니다
   (절차: [`docs/DEPLOY.md`](docs/DEPLOY.md)).

7. **배포 후 확인** — 배포된 주소에 직접 접속해 탭 4개가 뜨는지, 후보 5곳이
   보이는지, 계산값이 `npm test`의 검산과 일치하는지 확인합니다.
   빌드 성공 메시지만으로 완료로 보지 않습니다.

## 법적 경계

- **매물 출처 표기**: 후보 정보에는 출처(어느 플랫폼/중개사 매물인지)와 확인일을
  함께 표기합니다. 출처 없는 수치를 사실처럼 표시하지 않습니다.
- **대량 수집 금지**: 부동산 플랫폼의 매물을 자동화 도구로 대량 수집(스크래핑)하지
  않습니다. 후보는 사람이 확인한 범위에서 수동으로 등록·갱신합니다.
- **플랫폼 데이터 무단 수집 금지**: 플랫폼 약관과 저작권을 존중하며, 동의 없이
  플랫폼 데이터를 수집·재배포하지 않습니다. 사진·설명문 등 타인의 콘텐츠를
  그대로 복제해 싣지 않습니다.
- **개인정보 금지**: 개인 재무값·신상 정보를 코드, 시드, 문서에 넣지 않습니다.
  기본값은 예시값으로 유지합니다.
- **계산은 추정치**: 대출 한도·필요 자기자본 계산은 입력 조건에 따른 추정치이며,
  실제 대출 가능 여부와 한도는 금융기관 심사와 실행 시점 조건에 따라 달라집니다.
  계약 전에는 반드시 금융기관·중개사를 통해 확인하세요.

## 비밀값 관리

- 비밀값(API 키, 토큰, 비밀번호 등)은 **코드에 하드코딩하지 않습니다.**
- Worker 런타임 비밀값은 `wrangler secret`으로만 등록합니다.

  ```bash
  npx wrangler secret put <SECRET_NAME>
  ```

- CI/자동 배포에 필요한 값은 **GitHub Secrets**(레포 Settings → Secrets and
  variables → Actions) 또는 Cloudflare 대시보드의 암호화된 변수로만 관리합니다.
- `.env*` 파일은 로컬 전용이며 `.gitignore`로 제외돼 있습니다. 실수로 커밋했다면
  해당 비밀값을 즉시 폐기·재발급하세요. 히스토리에서 지우는 것만으로는 부족합니다.
- 현재 이 프로젝트는 별도 환경변수가 필요하지 않은 구성을 지향합니다.
  (`docs/DEPLOY.md` 참고) 새 비밀값이 필요해지면 위 경로로만 추가하세요.

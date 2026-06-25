# 메모리 마켓 라이브

메모리(DRAM·NAND·HBM) **가격·뉴스를 매일 자동 크롤링**해 보여주는 한국어 실시간 대시보드입니다. 의존성 없는 정적 사이트로, GitHub Actions가 데이터를 크롤링하고 GitHub Pages로 자동 배포합니다.

## 무엇을 크롤링하나

| 데이터 | 출처 | 주기 |
|--------|------|------|
| 메모리 3사 주가 (삼성전자·SK하이닉스·Micron) | Yahoo Finance v8 chart API | 매일 + push 시 |
| 카테고리별 뉴스 (DRAM/NAND/HBM/공급/AI수요/제조사) | Google News RSS | 매일 + push 시 |
| 트렌딩 키워드 | 수집 뉴스 제목 빈도 분석 | 매일 + push 시 |
| 뉴스 통계 (24h/7d/30d) | 수집 뉴스 집계 | 매일 + push 시 |

배경 수치(원가 비중 7%, 전가 공식 등)는 무료 실시간 API가 없어 **명시된 출처 기준 배경 가정값**으로만 두고, 시뮬레이터에서 직접 조절할 수 있게 했습니다. 그 외 화면 콘텐츠는 전부 크롤링된 라이브 데이터입니다.

## 구성

| 경로 | 설명 |
|------|------|
| `index.html` | 단일 페이지 |
| `assets/css/styles.css` | 스타일 (Samsung Blue 테마) |
| `assets/js/app.js` | 렌더링·인터랙션 (vanilla JS) |
| `data/baseline.json` | 배경 가정값 + 시뮬레이터 설정 (고정) |
| `data/live.json` | 크롤러가 생성하는 라이브 데이터 |
| `scripts/crawl.mjs` | Node 크롤러 (의존성 없음) |
| `.github/workflows/pages.yml` | 매일 크롤링 + Pages 자동 배포 |

`live.json`이 비어 있어도 대시보드는 정상 동작하며, 라이브 섹션만 "대기 중" 상태로 표시됩니다.

## 로컬 실행

`file://`로 열면 `fetch`가 막히므로 **http 서버로** 띄우세요.

```bash
npx serve .            # 또는
python -m http.server 8000
```

크롤러 실행:

```bash
node scripts/crawl.mjs
```

- 주가: 브라우저 User-Agent로 Yahoo Finance 호출, query2 → query1 폴백.
- 뉴스: 카테고리별 Google News RSS, 중복 제거 후 카테고리당 12건 / 전체 40건.
- 결과는 `data/live.json`(UTF-8, BOM 없음). 단계별 성공/실패는 `health[]`에 기록.

### 사내망 / 프록시

```bash
NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://<proxy>:<port> node scripts/crawl.mjs
```

Node `fetch`는 기본적으로 환경변수 프록시를 무시합니다. 차단 시 해당 항목만 `null`로 graceful 처리됩니다.

## 배포 (GitHub Pages)

`pages.yml` 워크플로가 **크롤링 → 아티팩트 업로드 → 배포**를 한 번에 수행하며, `actions/configure-pages`의 `enablement: true`로 **Pages를 자동 활성화**합니다. push(main 또는 작업 브랜치)·매일 스케줄·수동 실행(`workflow_dispatch`) 시 동작합니다.

배포 URL은 워크플로 실행 로그의 `deploy` 단계 `page_url`에 출력되며, 일반적으로:

```
https://bizdevelopment1-max.github.io/newbiz/
```

> 조직 정책 등으로 자동 활성화가 막히면 Settings → Pages → Source를 **GitHub Actions**로 한 번 설정해 주세요.

## 면책

주가·뉴스는 자동 크롤링되며, 배경 수치는 명시된 출처 기준 값입니다. 정보 제공용이며 투자 조언이 아닙니다.

# 메모리 원가 전가 대시보드

메모리(DRAM·NAND) 가격 폭등이 PC·스마트폰 소비자 가격으로 전가되는 과정을 보여주는 한국어 인터랙티브 대시보드입니다. 의존성 없는 순수 정적 사이트로, GitHub Pages 호스팅 + GitHub Actions 자동 크롤링을 포함합니다.

## 핵심 메커니즘

```
단말 원가 중 메모리 비중(≈7%)  ×  메모리 단가 인상(~350%)  ×  전가율(100%)  =  소매가 최소 +24%
                                                                        (정확히 +24.5%)
```

출처: **J.P. Morgan North America Economic Research (2026-06-18)**

## 구성

| 경로 | 설명 |
|------|------|
| `index.html` | 단일 페이지 마크업 |
| `assets/css/styles.css` | 스타일 (Samsung Blue 테마) |
| `assets/js/app.js` | 렌더링·인터랙션 (vanilla JS) |
| `data/baseline.json` | 출처가 명시된 큐레이션 수치 (고정값) |
| `data/live.json` | 크롤러가 생성하는 라이브 데이터 (주가·뉴스) |
| `scripts/crawl.mjs` | Node 크롤러 (의존성 없음) |
| `.github/workflows/crawl.yml` | 매일 자동 크롤링 + 커밋 |

큐레이션 수치(원가 비중, 분기 계약가 등)는 무료 실시간 API가 없어 **출처를 단 고정값**입니다. 자동 갱신되는 것은 **주가·뉴스뿐**이며, `live.json`이 없거나 비어 있어도 대시보드는 정상 동작합니다(라이브 섹션만 빈 상태로 표시).

## 로컬 실행

`file://`로 직접 열면 `fetch`가 차단되므로 **반드시 http 서버로** 서빙하세요.

```bash
# 둘 중 아무거나
npx serve .
# 또는
python -m http.server 8000
```

브라우저에서 `http://localhost:8000` 접속.

## 크롤러 실행

```bash
node scripts/crawl.mjs
```

- **주가**: Yahoo Finance v8 chart API (삼성전자 `005930.KS`, SK하이닉스 `000660.KS`, Micron `MU`). 브라우저 User-Agent로 호출, query2 → query1 폴백.
- **뉴스**: Google News RSS (`DRAM 가격`, `메모리 반도체`, `HBM`, `낸드플래시`, `메모리 슈퍼사이클`), 중복 제거 후 최신 30건.
- 결과는 `data/live.json`에 저장(UTF-8, BOM 없음). `health[]`로 단계별 성공/실패를 기록합니다.

### 사내망 / 프록시 환경 주의

Node `fetch`는 환경변수 프록시를 기본으로 무시합니다. 사내 프록시 뒤에서는:

```bash
NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://<proxy-host>:<port> node scripts/crawl.mjs
```

그래도 Yahoo Finance가 차단될 수 있습니다. self-hosted runner를 쓰거나, 차단 시 뉴스만 수집되고 주가는 `null`로 graceful 처리됩니다.

## 배포 (GitHub Pages)

1. 이 저장소를 GitHub에 푸시.
2. **Settings → Pages → Build and deployment → Deploy from a branch**, 브랜치 `main` / `(root)` 선택.
3. `.nojekyll`이 있어 Jekyll 처리를 건너뜁니다.

`crawl.yml` 워크플로가 매일 08:30 KST(23:30 UTC) 및 수동 실행(`workflow_dispatch`) 시 `live.json`을 갱신하고, 변경이 있으면 자동 커밋·푸시합니다(`permissions: contents: write`).

## 검증 체크리스트

- [ ] http 서버로 띄웠을 때 콘솔 오류 0
- [ ] KPI 스크롤 시 카운트업
- [ ] 도넛 세그먼트/범례 호버 시 강조 + 툴팁
- [ ] 시뮬레이터 슬라이더 실시간 계산 (기본 +24.5%)
- [ ] 가격 막대·타임라인 호버 인터랙션
- [ ] 라이브 섹션이 `live.json` 반영 (없으면 빈 상태)
- [ ] `node scripts/crawl.mjs` 후 주가 3종 + 뉴스, `health` 오류 0

## 면책

본 대시보드는 정보 제공용이며 투자 조언이 아닙니다. 큐레이션 수치는 명시된 출처 기준이며 시점에 따라 달라질 수 있습니다.

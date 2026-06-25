#!/usr/bin/env node
/**
 * 메모리 대시보드 라이브 크롤러 (Node 18+, 의존성 없음)
 *
 * 대시보드를 "전면 동적화"하기 위해 가능한 한 많은 콘텐츠를 실시간 수집합니다.
 *  - 메모리 3사 주가: Yahoo Finance v8 chart API
 *  - 카테고리별 메모리 뉴스: Google News RSS (DRAM/NAND/HBM/공급/AI수요/제조사)
 *  - 트렌딩 키워드: 수집된 뉴스 제목에서 빈도 추출
 *  - 뉴스 통계: 24h / 7d / 30d 건수
 * 출력: data/live.json (UTF-8, BOM 없음)
 *
 * 사내 프록시 환경: NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://... node scripts/crawl.mjs
 * (그래도 Yahoo는 차단될 수 있으며, 실패 시 graceful 처리됩니다.)
 */
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname, "..", "data", "live.json");

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TICKERS = [
  { id: "samsung", label: "삼성전자", symbol: "005930.KS" },
  { id: "skhynix", label: "SK하이닉스", symbol: "000660.KS" },
  { id: "micron", label: "Micron", symbol: "MU" },
];

const CATEGORIES = [
  { id: "dram", label: "DRAM 가격", queries: ["DRAM 가격", "D램 가격 인상"] },
  { id: "nand", label: "낸드플래시", queries: ["낸드플래시 가격", "NAND 가격"] },
  { id: "hbm", label: "HBM", queries: ["HBM", "HBM3E"] },
  { id: "supply", label: "공급·슈퍼사이클", queries: ["메모리 공급 부족", "메모리 슈퍼사이클", "메모리 감산"] },
  { id: "aidemand", label: "AI 수요", queries: ["AI 메모리 수요", "데이터센터 메모리"] },
  { id: "makers", label: "제조사", queries: ["삼성전자 메모리 반도체", "SK하이닉스 HBM", "마이크론 메모리"] },
];

const STOPWORDS = new Set([
  "메모리", "반도체", "가격", "기자", "단독", "속보", "종합", "영상", "사진", "포토",
  "전망", "관련", "위해", "오늘", "내년", "올해", "지난", "최근", "역대", "사상",
  "the", "and", "for", "with", "from", "that", "this", "are", "will", "has",
  "내용", "공개", "발표", "이유", "분석", "이번", "최대", "역시", "다시",
]);

const health = [];
function note(step, ok, msg) {
  health.push({ step, ok, msg: msg || "" });
  console.log(`${ok ? "✓" : "✗"} ${step}${msg ? " — " + msg : ""}`);
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": BROWSER_UA,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "ko,en;q=0.9",
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/* ---------- 주가 ---------- */
async function fetchStock(symbol) {
  const path = `/v8/finance/chart/${encodeURIComponent(symbol)}?range=1mo&interval=1d`;
  const hosts = ["query2.finance.yahoo.com", "query1.finance.yahoo.com"];
  let lastErr;
  for (const host of hosts) {
    try {
      const txt = await fetchText(`https://${host}${path}`);
      const json = JSON.parse(txt);
      const result = json?.chart?.result?.[0];
      if (!result) throw new Error("빈 결과");
      const closes = (result.indicators?.quote?.[0]?.close || []).filter((v) => v != null);
      if (closes.length < 2) throw new Error("종가 부족");
      const latestClose = closes[closes.length - 1];
      const prevClose = closes[closes.length - 2];
      const changePct = ((latestClose - prevClose) / prevClose) * 100;
      const points = closes.slice(-22).map((v) => Number(v.toFixed(2)));
      return {
        symbol,
        latestClose: Number(latestClose.toFixed(2)),
        prevClose: Number(prevClose.toFixed(2)),
        changePct: Number(changePct.toFixed(2)),
        points,
        currency: result.meta?.currency || null,
      };
    } catch (e) {
      lastErr = e;
    }
    await sleep(400);
  }
  throw lastErr || new Error("주가 조회 실패");
}

async function collectStocks() {
  const stocks = {};
  for (const t of TICKERS) {
    try {
      stocks[t.id] = { ...(await fetchStock(t.symbol)), label: t.label };
      note(`주가:${t.label}`, true, `${stocks[t.id].latestClose} (${stocks[t.id].changePct}%)`);
    } catch (e) {
      stocks[t.id] = null;
      note(`주가:${t.label}`, false, e.message);
    }
    await sleep(400);
  }
  return stocks;
}

/* ---------- 뉴스 ---------- */
function decodeEntities(s) {
  return String(s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/<[^>]+>/g, "")
    .trim();
}

function parseRSS(xml) {
  const items = [];
  const re = /<item>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const block = m[1];
    const pick = (tag) => {
      const mm = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`).exec(block);
      return mm ? mm[1] : "";
    };
    const title = decodeEntities(pick("title"));
    if (!title) continue;
    items.push({
      title,
      link: decodeEntities(pick("link")),
      pubDate: pick("pubDate").trim(),
      source: decodeEntities(pick("source")),
    });
  }
  return items;
}

function ymd(dateStr) {
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

async function fetchCategory(cat, seen) {
  const items = [];
  for (const q of cat.queries) {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q + " when:30d")}&hl=ko&gl=KR&ceid=KR:ko`;
    try {
      const xml = await fetchText(url);
      for (const it of parseRSS(xml)) {
        const key = it.title.replace(/\s+/g, " ").toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({
          title: it.title,
          link: it.link,
          source: it.source,
          date: ymd(it.pubDate),
          ts: new Date(it.pubDate).getTime() || 0,
          category: cat.id,
        });
      }
    } catch (e) {
      note(`뉴스:${cat.label}/${q}`, false, e.message);
    }
    await sleep(400);
  }
  items.sort((a, b) => b.ts - a.ts);
  note(`뉴스:${cat.label}`, items.length > 0, `${items.length}건`);
  return items;
}

function extractTrending(allNews) {
  const counts = new Map();
  for (const n of allNews) {
    const tokens = n.title
      .replace(/[^가-힣a-zA-Z0-9 ]/g, " ")
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => {
        if (!t) return false;
        const lower = t.toLowerCase();
        if (STOPWORDS.has(lower)) return false;
        const isHangul = /[가-힣]/.test(t);
        return isHangul ? t.length >= 2 : t.length >= 3;
      });
    const uniq = new Set(tokens.map((t) => t.toLowerCase()));
    for (const u of uniq) {
      const display = tokens.find((t) => t.toLowerCase() === u) || u;
      const cur = counts.get(u) || { term: display, count: 0 };
      cur.count += 1;
      counts.set(u, cur);
    }
  }
  return [...counts.values()]
    .filter((c) => c.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 14);
}

async function collectNews() {
  const seen = new Set();
  const categories = [];
  let all = [];
  for (const cat of CATEGORIES) {
    const items = await fetchCategory(cat, seen);
    all = all.concat(items);
    categories.push({
      id: cat.id,
      label: cat.label,
      count: items.length,
      items: items.slice(0, 12).map(({ ts, category, ...rest }) => rest),
    });
  }

  all.sort((a, b) => b.ts - a.ts);
  const now = Date.now();
  const within = (ms) => all.filter((n) => n.ts && now - n.ts <= ms).length;
  const newsStats = {
    total: all.length,
    total24h: within(24 * 3600e3),
    "7d": within(7 * 24 * 3600e3),
    "30d": within(30 * 24 * 3600e3),
  };

  const trending = extractTrending(all);
  const news = all.slice(0, 40).map(({ ts, ...rest }) => rest);
  return { categories, news, trending, newsStats };
}

/* ---------- 메인 ---------- */
async function main() {
  const stocks = await collectStocks();
  const { categories, news, trending, newsStats } = await collectNews();

  const okCount = health.filter((h) => h.ok).length;
  console.log(`\n수집 완료: ${okCount}/${health.length} 단계 성공, 뉴스 ${news.length}건, 트렌딩 ${trending.length}개`);

  const payload = {
    updatedAt: new Date().toISOString(),
    timezone: "Asia/Seoul",
    stocks,
    categories,
    news,
    trending,
    newsStats,
    health,
  };

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(payload, null, 2) + "\n", { encoding: "utf8" });
  console.log(`저장: ${OUT}`);
}

main().catch((e) => {
  console.error("크롤러 치명적 오류:", e);
  process.exit(1);
});

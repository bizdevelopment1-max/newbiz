#!/usr/bin/env node
/**
 * 메모리 대시보드 라이브 데이터 크롤러 (Node 18+, 의존성 없음)
 *
 * 수집:
 *  - 메모리 3사 주가: Yahoo Finance v8 chart API
 *  - 메모리 뉴스: Google News RSS
 * 출력: data/live.json (UTF-8, BOM 없음)
 *
 * 사내 프록시 환경에서는 Node fetch가 환경변수 프록시를 무시하므로
 *   NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://... node scripts/crawl.mjs
 * 가 필요할 수 있습니다(그래도 Yahoo는 차단될 수 있음).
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

const NEWS_QUERIES = ["DRAM 가격", "메모리 반도체", "HBM", "낸드플래시", "메모리 슈퍼사이클"];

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
      stocks[t.id] = await fetchStock(t.symbol);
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
    const rawTitle = pick("title");
    const title = decodeEntities(rawTitle);
    if (!title) continue;
    const link = decodeEntities(pick("link"));
    const pubDate = pick("pubDate").trim();
    const source = decodeEntities(pick("source"));
    items.push({ title, link, pubDate, source });
  }
  return items;
}

function ymd(dateStr) {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

async function collectNews() {
  const seen = new Set();
  const all = [];
  for (const q of NEWS_QUERIES) {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q + " when:30d")}&hl=ko&gl=KR&ceid=KR:ko`;
    try {
      const xml = await fetchText(url);
      const items = parseRSS(xml);
      let added = 0;
      for (const it of items) {
        const key = it.title.replace(/\s+/g, " ").toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        all.push({
          title: it.title,
          link: it.link,
          source: it.source,
          date: ymd(it.pubDate),
          ts: new Date(it.pubDate).getTime() || 0,
          query: q,
        });
        added++;
      }
      note(`뉴스:${q}`, true, `${added}건 추가`);
    } catch (e) {
      note(`뉴스:${q}`, false, e.message);
    }
    await sleep(400);
  }

  all.sort((a, b) => b.ts - a.ts);

  const now = Date.now();
  const within = (ms) => all.filter((n) => n.ts && now - n.ts <= ms).length;
  const newsStats = {
    total24h: within(24 * 3600e3),
    "7d": within(7 * 24 * 3600e3),
    "30d": within(30 * 24 * 3600e3),
  };

  const news = all.slice(0, 30).map(({ ts, query, ...rest }) => rest);
  return { news, newsStats };
}

/* ---------- 메인 ---------- */
async function main() {
  const stocks = await collectStocks();
  const { news, newsStats } = await collectNews();

  const okCount = health.filter((h) => h.ok).length;
  console.log(`\n수집 완료: ${okCount}/${health.length} 성공, 뉴스 ${news.length}건`);

  const payload = {
    updatedAt: new Date().toISOString(),
    timezone: "Asia/Seoul",
    stocks,
    news,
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

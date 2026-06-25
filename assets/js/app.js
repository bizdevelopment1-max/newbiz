/* 메모리 마켓 라이브 — 크롤링 데이터 중심 대시보드 (vanilla JS, 의존성 없음) */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const el = (tag, cls, html) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (html != null) node.innerHTML = html;
    return node;
  };
  const fmtKRW = (n) => "₩" + Math.round(n).toLocaleString("ko-KR");
  const fmtNum = (n, d = 0) => Number(n).toLocaleString("ko-KR", { minimumFractionDigits: d, maximumFractionDigits: d });

  let BASE = null;
  let LIVE = null;
  let activeCategory = "all";
  let searchTerm = "";

  async function loadJSON(path, fallback) {
    try {
      const res = await fetch(path, { cache: "no-store" });
      if (!res.ok) throw new Error(res.status);
      return await res.json();
    } catch (e) {
      console.warn(`[load] ${path} 실패 → 폴백`, e.message);
      return fallback;
    }
  }

  async function init() {
    [BASE, LIVE] = await Promise.all([
      loadJSON("data/baseline.json", null),
      loadJSON("data/live.json", { stocks: {}, categories: [], news: [], trending: [], newsStats: {}, updatedAt: null }),
    ]);
    if (!BASE) {
      document.body.innerHTML = '<p style="padding:40px;font-family:sans-serif">baseline.json을 불러올 수 없습니다. http 서버로 실행했는지 확인하세요.</p>';
      return;
    }
    renderHero();
    renderKPIs();
    renderStocks();
    renderTrending();
    renderNews();
    renderBackground();
    renderSources();
    setupScroll();
  }

  /* ---------- 히어로 요약 ---------- */
  function renderHero() {
    const ns = (LIVE && LIVE.newsStats) || {};
    const stocks = (LIVE && LIVE.stocks) || {};
    const stockVals = Object.values(stocks).filter((s) => s && s.changePct != null);
    const avg = stockVals.length
      ? stockVals.reduce((a, s) => a + s.changePct, 0) / stockVals.length
      : null;
    const upd = LIVE && LIVE.updatedAt ? formatUpdated(LIVE.updatedAt) : "아직 자동 갱신 전";

    let summary;
    if (LIVE && LIVE.updatedAt) {
      const avgTxt = avg != null ? `3사 평균 ${avg >= 0 ? "+" : ""}${avg.toFixed(2)}%` : "주가 수집 대기";
      summary = `📡 최근 30일 메모리 뉴스 <b>${ns["30d"] || 0}건</b> 수집 · ${avgTxt} · 마지막 갱신 ${upd}`;
    } else {
      summary = "📡 첫 크롤링을 기다리는 중입니다. GitHub Actions 실행 후 라이브 데이터가 채워집니다.";
    }
    $("#heroSummary").innerHTML = summary;
    $("#headerUpdatedAt").textContent = "갱신: " + upd;
  }

  /* ---------- 라이브 KPI ---------- */
  function renderKPIs() {
    const grid = $("#kpiGrid");
    grid.innerHTML = "";
    const stocks = (LIVE && LIVE.stocks) || {};
    const ns = (LIVE && LIVE.newsStats) || {};

    const cards = [];
    ["samsung", "skhynix", "micron"].forEach((id) => {
      const s = stocks[id];
      if (s && s.latestClose != null) {
        const cur = s.currency === "USD" || id === "micron" ? "$" + fmtNum(s.latestClose, 2) : "₩" + fmtNum(s.latestClose, 0);
        const up = (s.changePct || 0) >= 0;
        cards.push({
          value: cur,
          cls: up ? "" : "neg",
          label: (s.label || id) + " 종가",
          detail: `전일 대비 ${up ? "+" : ""}${fmtNum(s.changePct, 2)}% · 심볼 ${s.symbol}`,
        });
      }
    });
    cards.push({ value: (ns["30d"] || 0) + "건", label: "30일 뉴스 수집량", detail: `24시간 ${ns.total24h || 0}건 · 7일 ${ns["7d"] || 0}건` });
    cards.push({ value: (ns.total24h || 0) + "건", label: "24시간 신규 뉴스", detail: "최근 하루 동안 수집된 메모리 관련 기사 수" });
    const catCount = (LIVE && LIVE.categories ? LIVE.categories.length : 0);
    cards.push({ value: catCount + "개", label: "추적 카테고리", detail: "DRAM·NAND·HBM·공급·AI수요·제조사" });

    cards.slice(0, 6).forEach((c) => {
      const card = el("div", "kpi-card reveal");
      card.appendChild(el("div", "kpi-value" + (c.cls ? " " + c.cls : ""), c.value));
      card.appendChild(el("div", "kpi-label", c.label));
      card.appendChild(el("div", "kpi-detail", c.detail));
      grid.appendChild(card);
    });

    if (cards.length === 0) {
      grid.appendChild(el("div", "empty-state", "라이브 데이터 대기 중 — 크롤러 실행 후 표시됩니다."));
    }
  }

  /* ---------- 주가 ---------- */
  function renderStocks() {
    const grid = $("#stockGrid");
    grid.innerHTML = "";
    const stocks = (LIVE && LIVE.stocks) || {};
    const order = [["samsung", "삼성전자", "005930.KS"], ["skhynix", "SK하이닉스", "000660.KS"], ["micron", "Micron", "MU"]];
    order.forEach(([id, label, symbol]) => {
      const s = stocks[id];
      const card = el("div", "stock-card");
      card.appendChild(el("div", "stock-name", (s && s.label) || label));
      card.appendChild(el("div", "stock-symbol", (s && s.symbol) || symbol));
      if (s && s.latestClose != null) {
        const usd = s.currency === "USD" || id === "micron";
        card.appendChild(el("div", "stock-price", (usd ? "$" + fmtNum(s.latestClose, 2) : "₩" + fmtNum(s.latestClose, 0))));
        const up = (s.changePct || 0) >= 0;
        card.appendChild(el("div", "stock-change " + (up ? "up" : "down"), (up ? "▲ +" : "▼ ") + fmtNum(s.changePct, 2) + "%"));
        if (Array.isArray(s.points) && s.points.length > 1) card.appendChild(sparkline(s.points, up));
      } else {
        card.appendChild(el("div", "stock-price", "—"));
        card.appendChild(el("div", "stock-change", "데이터 대기 중"));
      }
      grid.appendChild(card);
    });
  }

  /* ---------- 트렌딩 ---------- */
  function renderTrending() {
    const cloud = $("#trendCloud");
    cloud.innerHTML = "";
    const trending = (LIVE && LIVE.trending) || [];
    if (trending.length === 0) {
      cloud.appendChild(el("div", "empty-state", "트렌딩 키워드 대기 중 — 뉴스 수집 후 표시됩니다."));
      return;
    }
    const max = Math.max(...trending.map((t) => t.count));
    trending.forEach((t) => {
      const scale = 0.85 + (t.count / max) * 0.9;
      const chip = el("button", "trend-chip");
      chip.style.fontSize = scale.toFixed(2) + "rem";
      chip.innerHTML = `${escapeHTML(t.term)} <span class="trend-count">${t.count}</span>`;
      chip.addEventListener("click", () => {
        searchTerm = t.term.toLowerCase();
        $("#newsSearch").value = t.term;
        activeCategory = "all";
        syncTabs();
        renderNewsList();
        $("#newsSection").scrollIntoView({ behavior: "smooth" });
      });
      cloud.appendChild(chip);
    });
  }

  /* ---------- 뉴스 ---------- */
  function allNews() {
    return (LIVE && LIVE.news) || [];
  }
  function categoryLabel(id) {
    const c = (LIVE && LIVE.categories || []).find((x) => x.id === id);
    return c ? c.label : id;
  }

  function renderNews() {
    const ns = (LIVE && LIVE.newsStats) || {};
    if (ns.total != null) {
      $("#newsStats").textContent = `· 총 ${ns.total || 0} · 24h ${ns.total24h || 0} · 7d ${ns["7d"] || 0} · 30d ${ns["30d"] || 0}`;
    }

    const tabs = $("#newsTabs");
    tabs.innerHTML = "";
    const cats = [{ id: "all", label: "전체", count: allNews().length }].concat((LIVE && LIVE.categories) || []);
    cats.forEach((c) => {
      const btn = el("button", "tab-btn" + (c.id === activeCategory ? " active" : ""), `${c.label} <span class="tab-count">${c.count || 0}</span>`);
      btn.dataset.cat = c.id;
      btn.addEventListener("click", () => {
        activeCategory = c.id;
        syncTabs();
        renderNewsList();
      });
      tabs.appendChild(btn);
    });

    const search = $("#newsSearch");
    search.addEventListener("input", () => {
      searchTerm = search.value.trim().toLowerCase();
      renderNewsList();
    });

    renderNewsList();
  }

  function syncTabs() {
    $$("#newsTabs .tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.cat === activeCategory));
  }

  function renderNewsList() {
    const list = $("#newsList");
    list.innerHTML = "";
    let items = allNews();
    if (activeCategory !== "all") items = items.filter((n) => n.category === activeCategory);
    if (searchTerm) items = items.filter((n) => n.title.toLowerCase().includes(searchTerm));

    if (items.length === 0) {
      list.appendChild(el("li", null, '<span class="empty-state">조건에 맞는 뉴스가 없습니다.</span>'));
      return;
    }
    items.slice(0, 40).forEach((n) => {
      const li = el("li");
      const a = el("a");
      a.href = n.link || "#";
      a.target = "_blank"; a.rel = "noopener";
      a.innerHTML = `<span class="news-main"><span class="news-cat">${escapeHTML(categoryLabel(n.category))}</span><span class="news-title">${escapeHTML(n.title)}</span></span><span class="news-meta">${escapeHTML(n.source || "")} ${n.date || ""}</span>`;
      li.appendChild(a);
      list.appendChild(li);
    });
  }

  /* ---------- 배경 + 시뮬레이터 ---------- */
  function renderBackground() {
    const bg = BASE.background;
    $("#bgTitle").textContent = bg.title;
    $("#bgDesc").textContent = bg.desc;

    const f = bg.formula;
    const terms = [
      { num: f.costSharePct + "%", lbl: "원가 비중" },
      { op: "×" },
      { num: "~" + f.priceIncreasePct + "%", lbl: "메모리 단가" },
      { op: "×" },
      { num: f.passThroughPct + "%", lbl: "전가율" },
      { op: "=" },
      { num: "최소 +" + Math.floor(f.retailIncreasePct) + "%", lbl: "소매가 인상", result: true },
    ];
    const wrap = $("#bgFormula");
    terms.forEach((t) => {
      if (t.op) wrap.appendChild(el("span", "formula-op", t.op));
      else {
        const term = el("div", "formula-term" + (t.result ? " formula-result" : ""));
        term.appendChild(el("span", "num", t.num));
        term.appendChild(el("span", "lbl", t.lbl));
        wrap.appendChild(term);
      }
    });
    const src = el("div", "formula-source", `출처: ${f.source} (${f.sourceDate})`);
    wrap.parentElement.insertBefore(src, wrap.nextSibling);

    renderSimulator();
  }

  function renderSimulator() {
    const s = BASE.simulator;
    const fields = [
      { key: "costSharePct", label: "메모리 원가 비중", suffix: "%" },
      { key: "priceIncreasePct", label: "메모리 단가 인상", suffix: "%" },
      { key: "passThroughPct", label: "전가율", suffix: "%" },
    ];
    const controls = $("#simControls");
    const state = { ...s.defaults };

    fields.forEach((f) => {
      const range = s.ranges[f.key];
      const field = el("div", "sim-field");
      const label = el("label");
      label.innerHTML = `<span>${f.label}</span><span class="val" id="val-${f.key}">${state[f.key]}${f.suffix}</span>`;
      const input = el("input");
      input.type = "range";
      input.min = range.min; input.max = range.max; input.step = range.step; input.value = state[f.key];
      input.addEventListener("input", () => {
        state[f.key] = parseFloat(input.value);
        $(`#val-${f.key}`).textContent = state[f.key] + f.suffix;
        update();
      });
      field.appendChild(label);
      field.appendChild(input);
      controls.appendChild(field);
    });

    const devicesWrap = $("#simDevices");
    s.devices.forEach((dev) => {
      const row = el("div", "sim-device");
      row.innerHTML = `<span class="dev-label">${dev.label}</span>
        <span class="dev-prices"><span class="dev-base">${fmtKRW(dev.basePrice)}</span><br>
        <span class="dev-new" id="dev-${dev.id}"></span></span>`;
      devicesWrap.appendChild(row);
    });

    function update() {
      const inc = (state.costSharePct / 100) * (state.priceIncreasePct / 100) * (state.passThroughPct / 100) * 100;
      $("#simResult").textContent = "+" + inc.toFixed(1) + "%";
      $("#simFormula").textContent = `${state.costSharePct}% × ${state.priceIncreasePct}% × ${state.passThroughPct}% = +${inc.toFixed(1)}%`;
      s.devices.forEach((dev) => { $(`#dev-${dev.id}`).textContent = fmtKRW(dev.basePrice * (1 + inc / 100)); });
    }
    update();
  }

  /* ---------- 출처 ---------- */
  function renderSources() {
    const list = $("#sourceList");
    BASE.sources.forEach((s) => list.appendChild(el("li", null, s)));
    $("#disclaimer").textContent = BASE.disclaimer || "";
  }

  /* ---------- 유틸 ---------- */
  function sparkline(points, up) {
    const vals = points.filter((v) => v != null);
    if (vals.length < 2) return el("div");
    const min = Math.min(...vals), max = Math.max(...vals), range = max - min || 1;
    const w = 100, h = 40, step = w / (vals.length - 1);
    const d = vals.map((v, i) => `${i === 0 ? "M" : "L"}${(i * step).toFixed(1)},${(h - ((v - min) / range) * h).toFixed(1)}`).join(" ");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.setAttribute("class", "stock-spark");
    svg.setAttribute("preserveAspectRatio", "none");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", up ? "#dc2626" : "#2563eb");
    path.setAttribute("stroke-width", "2");
    path.setAttribute("stroke-linejoin", "round");
    path.setAttribute("stroke-linecap", "round");
    svg.appendChild(path);
    return svg;
  }
  function escapeHTML(str) {
    const d = document.createElement("div");
    d.textContent = str == null ? "" : String(str);
    return d.innerHTML;
  }
  function formatUpdated(iso) {
    try {
      const dt = new Date(iso);
      if (isNaN(dt.getTime())) return iso;
      return dt.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }) + " KST";
    } catch (e) { return iso; }
  }
  function setupScroll() {
    const header = $("#siteHeader");
    window.addEventListener("scroll", () => header.classList.toggle("scrolled", window.scrollY > 8), { passive: true });
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
    }, { threshold: 0.2 });
    $$(".reveal").forEach((n) => io.observe(n));
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

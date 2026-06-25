/* 메모리 원가 전가 대시보드 — vanilla JS, 의존성 없음 */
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

  /* ---------- 데이터 로드 ---------- */
  async function loadJSON(path, fallback) {
    try {
      const res = await fetch(path, { cache: "no-store" });
      if (!res.ok) throw new Error(res.status);
      return await res.json();
    } catch (e) {
      console.warn(`[load] ${path} 실패 → 폴백 사용`, e.message);
      return fallback;
    }
  }

  async function init() {
    [BASE, LIVE] = await Promise.all([
      loadJSON("data/baseline.json", null),
      loadJSON("data/live.json", { stocks: {}, news: [], newsStats: {}, updatedAt: null }),
    ]);
    if (!BASE) {
      document.body.innerHTML = '<p style="padding:40px;font-family:sans-serif">baseline.json을 불러올 수 없습니다. http 서버로 실행했는지 확인하세요.</p>';
      return;
    }
    renderHero();
    renderKPIs();
    renderDonut();
    renderSimulator();
    renderSurge();
    renderCauses();
    renderDeviceImpact();
    renderTimeline();
    renderMarket();
    renderLive();
    renderSources();
    setupScroll();
  }

  /* ---------- 히어로 ---------- */
  function renderHero() {
    const h = BASE.hero;
    $("#heroEyebrow").textContent = `${BASE.meta.primarySource} · ${BASE.meta.primarySourceDate}`;
    const terms = [
      { num: h.costSharePct + "%", lbl: "원가 비중" },
      { op: "×" },
      { num: "~" + h.memoryPriceIncreasePct + "%", lbl: "메모리 단가" },
      { op: "×" },
      { num: h.passThroughPct + "%", lbl: "전가율" },
      { op: "=" },
      { num: "최소 +" + Math.floor(h.retailIncreasePct) + "%", lbl: "소매가 인상", result: true },
    ];
    const wrap = $("#heroFormula");
    terms.forEach((t) => {
      if (t.op) {
        wrap.appendChild(el("span", "formula-op", t.op));
      } else {
        const term = el("div", "formula-term" + (t.result ? " formula-result" : ""));
        term.appendChild(el("span", "num", t.num));
        term.appendChild(el("span", "lbl", t.lbl));
        wrap.appendChild(term);
      }
    });
  }

  /* ---------- KPI (스크롤 카운트업) ---------- */
  function renderKPIs() {
    const grid = $("#kpiGrid");
    BASE.kpis.forEach((k) => {
      const card = el("div", "kpi-card reveal");
      const neg = k.value < 0;
      const val = el("div", "kpi-value" + (neg ? " neg" : ""));
      val.dataset.target = k.value;
      val.dataset.prefix = k.prefix || "";
      val.dataset.suffix = k.suffix || "";
      val.textContent = (k.prefix || "") + "0" + (k.suffix || "");
      card.appendChild(val);
      card.appendChild(el("div", "kpi-label", k.label));
      const detail = el("div", "kpi-detail", k.detail);
      detail.appendChild(el("span", "kpi-source", "출처: " + k.source));
      card.appendChild(detail);
      grid.appendChild(card);
    });
  }

  function countUp(node) {
    const target = parseFloat(node.dataset.target);
    const prefix = node.dataset.prefix || "";
    const suffix = node.dataset.suffix || "";
    const decimals = target % 1 !== 0 ? 1 : 0;
    const dur = 1100;
    let start = null;
    const step = (ts) => {
      if (!start) start = ts;
      const p = Math.min((ts - start) / dur, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      const cur = target * eased;
      node.textContent = prefix + fmtNum(cur, decimals) + suffix;
      if (p < 1) requestAnimationFrame(step);
      else node.textContent = prefix + fmtNum(target, decimals) + suffix;
    };
    requestAnimationFrame(step);
  }

  /* ---------- 도넛 ---------- */
  function renderDonut() {
    const d = BASE.costDonut;
    const svg = $("#donutSvg");
    const tooltip = $("#donutTooltip");
    const wrap = svg.parentElement;
    const cx = 110, cy = 110, r = 80, circ = 2 * Math.PI * r;
    const total = d.segments.reduce((s, x) => s + x.value, 0);
    let offset = 0;
    const segNodes = [];

    d.segments.forEach((seg, i) => {
      const len = (seg.value / total) * circ;
      const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      c.setAttribute("cx", cx); c.setAttribute("cy", cy); c.setAttribute("r", r);
      c.setAttribute("fill", "none");
      c.setAttribute("stroke", seg.color);
      c.setAttribute("stroke-width", 30);
      c.setAttribute("stroke-dasharray", `${len} ${circ - len}`);
      c.setAttribute("stroke-dashoffset", -offset);
      c.classList.add("donut-seg");
      svg.appendChild(c);
      segNodes.push(c);
      offset += len;

      const onEnter = (ev) => {
        segNodes.forEach((n, j) => n.classList.toggle("dim", j !== i));
        c.setAttribute("stroke-width", 36);
        tooltip.textContent = `${seg.label}: ${seg.value}%`;
        tooltip.classList.add("show");
        moveTip(ev);
      };
      const onLeave = () => {
        segNodes.forEach((n) => n.classList.remove("dim"));
        c.setAttribute("stroke-width", 30);
        tooltip.classList.remove("show");
      };
      const moveTip = (ev) => {
        const rect = wrap.getBoundingClientRect();
        tooltip.style.left = (ev.clientX - rect.left + 12) + "px";
        tooltip.style.top = (ev.clientY - rect.top - 8) + "px";
      };
      c.addEventListener("mouseenter", onEnter);
      c.addEventListener("mousemove", moveTip);
      c.addEventListener("mouseleave", onLeave);
      seg._enter = onEnter; seg._leave = onLeave;
    });

    const legend = $("#donutLegend");
    d.segments.forEach((seg, i) => {
      const li = el("li");
      const sw = el("span", "legend-swatch");
      sw.style.background = seg.color;
      li.appendChild(sw);
      li.appendChild(el("span", "legend-label", seg.label));
      li.appendChild(el("span", "legend-val", seg.value + "%"));
      li.addEventListener("mouseenter", () => {
        segNodes.forEach((n, j) => n.classList.toggle("dim", j !== i));
        segNodes[i].setAttribute("stroke-width", 36);
      });
      li.addEventListener("mouseleave", () => {
        segNodes.forEach((n) => n.classList.remove("dim"));
        segNodes[i].setAttribute("stroke-width", 30);
      });
      legend.appendChild(li);
    });
    $("#donutNote").textContent = d.note;
  }

  /* ---------- 시뮬레이터 ---------- */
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
      input.min = range.min; input.max = range.max; input.step = range.step;
      input.value = state[f.key];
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
      row.dataset.id = dev.id;
      row.innerHTML = `<span class="dev-label">${dev.label}</span>
        <span class="dev-prices"><span class="dev-base">${fmtKRW(dev.basePrice)}</span><br>
        <span class="dev-new" id="dev-${dev.id}"></span></span>`;
      devicesWrap.appendChild(row);
    });

    function update() {
      const inc = (state.costSharePct / 100) * (state.priceIncreasePct / 100) * (state.passThroughPct / 100) * 100;
      $("#simResult").textContent = "+" + inc.toFixed(1) + "%";
      $("#simFormula").textContent = `${state.costSharePct}% × ${state.priceIncreasePct}% × ${state.passThroughPct}% = +${inc.toFixed(1)}%`;
      s.devices.forEach((dev) => {
        const np = dev.basePrice * (1 + inc / 100);
        $(`#dev-${dev.id}`).textContent = fmtKRW(np);
      });
    }
    update();
  }

  /* ---------- 가격 폭등 (탭) ---------- */
  function renderSurge() {
    const sg = BASE.priceSurge;
    const tabs = $("#surgeTabs");
    const chart = $("#surgeChart");

    function drawQuarter(q) {
      chart.innerHTML = "";
      const max = Math.max(...q.bars.map((b) => b.value));
      q.bars.forEach((b, i) => {
        const row = el("div", "bar-row" + (b.note ? " record" : ""));
        row.appendChild(el("div", "bar-label", b.label));
        const track = el("div", "bar-track");
        const fill = el("div", "bar-fill");
        fill.title = `${b.label}: +${b.value}%${b.note ? " (" + b.note + ")" : ""}`;
        track.appendChild(fill);
        row.appendChild(track);
        row.appendChild(el("div", "bar-val", "+" + b.value + "%"));
        chart.appendChild(row);
        requestAnimationFrame(() => setTimeout(() => { fill.style.width = (b.value / max) * 100 + "%"; }, 60 * i));
      });
    }

    sg.quarters.forEach((q, i) => {
      const btn = el("button", "tab-btn" + (i === 0 ? " active" : ""), q.label);
      btn.addEventListener("click", () => {
        $$(".tab-btn", tabs).forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        drawQuarter(q);
      });
      tabs.appendChild(btn);
    });
    drawQuarter(sg.quarters[0]);

    // DDR5 현물
    const spot = sg.ddr5Spot;
    const box = $("#ddr5Spot");
    box.appendChild(el("div", "spot-title", spot.label));
    const pts = el("div", "spot-points");
    const max = Math.max(...spot.points.map((p) => p.value));
    spot.points.forEach((p, i) => {
      const col = el("div", "spot-point");
      const bar = el("div", "spot-bar");
      bar.style.height = "8px";
      col.appendChild(bar);
      col.appendChild(el("div", "spot-val", "$" + p.value.toFixed(2)));
      col.appendChild(el("div", "spot-lbl", p.label));
      pts.appendChild(col);
      requestAnimationFrame(() => setTimeout(() => { bar.style.height = Math.max((p.value / max) * 120, 8) + "px"; }, 80 * i));
    });
    box.appendChild(pts);
    box.appendChild(el("div", "spot-note", "▲ " + spot.note));
  }

  /* ---------- 원인 ---------- */
  function renderCauses() {
    $("#causeTitle").textContent = BASE.causes.title;
    const grid = $("#causeGrid");
    BASE.causes.items.forEach((c) => {
      const card = el("div", "cause-card reveal");
      card.appendChild(el("div", "cause-val", c.value));
      card.appendChild(el("div", "cause-lbl", c.label));
      if (c.note) card.appendChild(el("span", "cause-note", c.note));
      grid.appendChild(card);
    });
  }

  /* ---------- 단말 충격 ---------- */
  function renderDeviceImpact() {
    const di = BASE.deviceImpact;
    const build = (data) => {
      const card = $(data.target);
      card.innerHTML = `<h3>${data.obj.title}</h3>`;
      const ul = el("ul");
      data.obj.points.forEach((p) => ul.appendChild(el("li", null, p)));
      card.appendChild(ul);
    };
    build({ target: "#phoneCard", obj: di.phone });
    build({ target: "#pcCard", obj: di.pc });
  }

  /* ---------- 타임라인 ---------- */
  function renderTimeline() {
    const tl = $("#timeline");
    BASE.timeline.forEach((t) => {
      const node = el("div", "tl-node");
      node.appendChild(el("div", "tl-period", t.period));
      node.appendChild(el("div", "tl-title", t.title));
      node.appendChild(el("div", "tl-detail", t.detail));
      node.addEventListener("click", () => node.classList.toggle("open"));
      tl.appendChild(node);
    });
  }

  /* ---------- 시장 규모 ---------- */
  function renderMarket() {
    const m = BASE.marketSize;
    const chart = $("#marketChart");
    const max = Math.max(...m.bars.map((b) => b.value));
    m.bars.forEach((b, i) => {
      const row = el("div", "bar-row");
      row.appendChild(el("div", "bar-label", b.label + (b.note ? ` (${b.note})` : "")));
      const track = el("div", "bar-track");
      const fill = el("div", "bar-fill");
      fill.title = `${b.label}: $${b.value}B`;
      track.appendChild(fill);
      row.appendChild(track);
      row.appendChild(el("div", "bar-val", "$" + b.value));
      chart.appendChild(row);
      requestAnimationFrame(() => setTimeout(() => { fill.style.width = (b.value / max) * 100 + "%"; }, 70 * i));
    });
    const extras = $("#marketExtras");
    m.extras.forEach((e) => {
      const chip = el("div", "extra-chip");
      chip.appendChild(el("div", "extra-val", e.value));
      chip.appendChild(el("div", "extra-lbl", e.label));
      extras.appendChild(chip);
    });
  }

  /* ---------- 라이브 ---------- */
  function renderLive() {
    const tickers = BASE.stocks.tickers;
    const grid = $("#stockGrid");
    const stocks = (LIVE && LIVE.stocks) || {};

    tickers.forEach((t) => {
      const s = stocks[t.id];
      const card = el("div", "stock-card");
      card.appendChild(el("div", "stock-name", t.label));
      card.appendChild(el("div", "stock-symbol", t.symbol));
      if (s && s.latestClose != null) {
        const cur = t.currency === "USD" ? "$" + fmtNum(s.latestClose, 2) : "₩" + fmtNum(s.latestClose, 0);
        card.appendChild(el("div", "stock-price", cur));
        const up = (s.changePct || 0) >= 0;
        const chg = el("div", "stock-change " + (up ? "up" : "down"),
          (up ? "▲ +" : "▼ ") + fmtNum(s.changePct, 2) + "%");
        card.appendChild(chg);
        if (Array.isArray(s.points) && s.points.length > 1) card.appendChild(sparkline(s.points, up));
      } else {
        card.appendChild(el("div", "stock-price", "—"));
        card.appendChild(el("div", "stock-change", "데이터 대기 중"));
      }
      grid.appendChild(card);
    });

    // 뉴스
    const list = $("#newsList");
    const news = (LIVE && LIVE.news) || [];
    if (news.length === 0) {
      list.appendChild(el("li", null, '<span class="empty-state">아직 수집된 뉴스가 없습니다. 크롤러 실행 후 표시됩니다.</span>'));
    } else {
      news.slice(0, 30).forEach((n) => {
        const li = el("li");
        const a = el("a");
        a.href = n.link || "#";
        a.target = "_blank"; a.rel = "noopener";
        a.innerHTML = `<span class="news-title">${escapeHTML(n.title)}</span><span class="news-meta">${n.source || ""} ${n.date || ""}</span>`;
        li.appendChild(a);
        list.appendChild(li);
      });
    }

    const ns = (LIVE && LIVE.newsStats) || {};
    if (ns.total24h != null) {
      $("#newsStats").textContent = `· 24h ${ns.total24h || 0} / 7d ${ns["7d"] || 0} / 30d ${ns["30d"] || 0}`;
    }

    // 갱신 시각
    const upd = LIVE && LIVE.updatedAt ? formatUpdated(LIVE.updatedAt) : "아직 자동 갱신 전";
    $("#headerUpdatedAt").textContent = "갱신: " + upd;
    $("#liveUpdatedAt").textContent = "(마지막 갱신: " + upd + ")";
  }

  function sparkline(points, up) {
    const vals = points.map((p) => (typeof p === "number" ? p : p.close)).filter((v) => v != null);
    if (vals.length < 2) return el("div");
    const min = Math.min(...vals), max = Math.max(...vals), range = max - min || 1;
    const w = 100, h = 40;
    const step = w / (vals.length - 1);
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

  /* ---------- 출처 ---------- */
  function renderSources() {
    const list = $("#sourceList");
    BASE.sources.forEach((s) => list.appendChild(el("li", null, s)));
  }

  /* ---------- 유틸 ---------- */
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
    } catch (e) {
      return iso;
    }
  }

  /* ---------- 스크롤 효과 ---------- */
  function setupScroll() {
    const header = $("#siteHeader");
    window.addEventListener("scroll", () => {
      header.classList.toggle("scrolled", window.scrollY > 8);
    }, { passive: true });

    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          const v = e.target.querySelector(".kpi-value[data-target]");
          if (v && !v.dataset.done) { v.dataset.done = "1"; countUp(v); }
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.25 });
    $$(".reveal").forEach((n) => io.observe(n));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

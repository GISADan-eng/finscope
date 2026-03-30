/* ─── FinScope — Main Application JS ─────────────────────────────────────── */

// ── Config ───────────────────────────────────────────────────────────────────
const API_BASE = window.location.origin + "/api";

// Default watchlist tickers
const DEFAULT_WATCHLIST = ["AAPL", "MSFT", "GOOGL", "NVDA"];

// ── State ────────────────────────────────────────────────────────────────────
let state = {
  watchlist: JSON.parse(localStorage.getItem("watchlist") || "null") || [...DEFAULT_WATCHLIST],
  cryptoList: [],
  cryptoSort: "rank",
  cryptoFilter: "",
  newsCategory: "general",
  chartInstance: null,
  cryptoDetailChart: null,
};

// ── Utility Helpers ───────────────────────────────────────────────────────────
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

function sanitize(str) {
  const d = document.createElement("div");
  d.textContent = str;
  return d.innerHTML;
}

function fmtPrice(n) {
  if (n == null || isNaN(n)) return "—";
  if (n >= 1e12) return "$" + (n / 1e12).toFixed(2) + "T";
  if (n >= 1e9)  return "$" + (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6)  return "$" + (n / 1e6).toFixed(2) + "M";
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtPct(n) {
  if (n == null || isNaN(n)) return "—";
  const sign = n >= 0 ? "+" : "";
  return sign + n.toFixed(2) + "%";
}

function fmtDate(unix) {
  if (!unix) return "";
  return new Date(unix * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function changeClass(n) { return n >= 0 ? "up" : "dn"; }

// ── Toast Notifications ────────────────────────────────────────────────────────
function toast(msg, type = "") {
  const el = $("#toast");
  el.textContent = msg;
  el.className = `toast show ${type}`;
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.className = "toast"; }, 3000);
}

// ── Clock ─────────────────────────────────────────────────────────────────────
function startClock() {
  const el = $("#clock");
  const tick = () => {
    el.textContent = new Date().toLocaleTimeString("en-US", { hour12: false });
  };
  tick();
  setInterval(tick, 1000);
}

// ── Tab Navigation ─────────────────────────────────────────────────────────────
function initTabs() {
  $$(".nav-tab").forEach(btn => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab;
      $$(".nav-tab").forEach(b => b.classList.remove("active"));
      $$(".tab-panel").forEach(p => p.classList.remove("active"));
      btn.classList.add("active");
      $(`#tab-${tab}`).classList.add("active");

      // Lazy load tab content
      if (tab === "overview") loadOverview();
      if (tab === "crypto") loadCryptoTab();
      if (tab === "news") loadNews(state.newsCategory);
    });
  });
}

// ── API Wrapper (with error handling) ─────────────────────────────────────────
async function apiFetch(endpoint) {
  const res = await fetch(API_BASE + endpoint);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

// ── OVERVIEW TAB ─────────────────────────────────────────────────────────────
function initOverview() {
  const input = $("#watchlist-input");
  const btn   = $("#watchlist-add-btn");

  const add = () => {
    const raw = input.value.trim();
    const sym = raw.toUpperCase().replace(/[^A-Z0-9.\-]/g, "").slice(0, 10);
    if (!sym) return toast("Enter a valid ticker symbol.", "err");
    if (state.watchlist.includes(sym)) return toast(`${sym} is already in your watchlist.`, "err");
    state.watchlist.push(sym);
    saveWatchlist();
    input.value = "";
    renderChips();
    loadOverviewCard(sym);
  };

  btn.addEventListener("click", add);
  input.addEventListener("keydown", e => { if (e.key === "Enter") add(); });

  // Initial load
  loadOverview();
}

function saveWatchlist() {
  localStorage.setItem("watchlist", JSON.stringify(state.watchlist));
}

function removeFromWatchlist(sym) {
  state.watchlist = state.watchlist.filter(s => s !== sym);
  saveWatchlist();
  renderChips();
  $(`[data-card="${sym}"]`)?.remove();
  if (!$$(".stock-card").length) {
    const grid = $("#overview-cards");
    grid.innerHTML = `<div class="empty-state" id="overview-empty"><span class="empty-icon">◎</span><p>Add tickers above to build your watchlist</p></div>`;
  }
}

function renderChips() {
  const container = $("#watchlist-chips");
  container.innerHTML = state.watchlist.map(sym => `
    <span class="watchlist-chip">
      ${sanitize(sym)}
      <button class="watchlist-chip-remove" data-remove="${sanitize(sym)}" title="Remove">✕</button>
    </span>
  `).join("");
  container.querySelectorAll(".watchlist-chip-remove").forEach(btn => {
    btn.addEventListener("click", () => removeFromWatchlist(btn.dataset.remove));
  });
}

async function loadOverviewCard(sym) {
  const grid = $("#overview-cards");
  // Remove empty state
  $("#overview-empty")?.remove();

  // Skeleton
  const skeleton = document.createElement("div");
  skeleton.className = "stock-card";
  skeleton.dataset.card = sym;
  skeleton.innerHTML = `<div class="card-symbol">${sanitize(sym)}</div><div class="card-name" style="color:var(--text-muted)">Loading…</div><div class="card-price">—</div>`;
  grid.appendChild(skeleton);

  try {
    const data = await apiFetch(`/stock/${encodeURIComponent(sym)}`);
    skeleton.innerHTML = `
      <button class="card-remove" data-remove="${sanitize(sym)}" title="Remove">✕</button>
      <div class="card-symbol">${sanitize(data.symbol)}</div>
      <div class="card-name">${sanitize(data.name)}</div>
      <div class="card-price">${fmtPrice(data.price)}</div>
      <div class="card-change ${changeClass(data.change)}">
        ${fmtPct(data.changePct)} (${data.change >= 0 ? "+" : ""}${fmtPrice(data.change).replace("$", "")})
      </div>
      ${data.cached ? '<span class="card-cached">⚡ cached</span>' : ""}
    `;
    skeleton.addEventListener("click", (e) => {
      if (e.target.classList.contains("card-remove")) return;
      openStockModal(data);
    });
    skeleton.querySelector(".card-remove").addEventListener("click", e => {
      e.stopPropagation();
      removeFromWatchlist(sym);
    });
  } catch (err) {
    skeleton.innerHTML = `
      <button class="card-remove" data-remove="${sanitize(sym)}" title="Remove">✕</button>
      <div class="card-symbol">${sanitize(sym)}</div>
      <div class="card-name" style="color:var(--red)">${sanitize(err.message)}</div>
    `;
    skeleton.querySelector(".card-remove").addEventListener("click", () => removeFromWatchlist(sym));
  }
}

function loadOverview() {
  renderChips();
  // Clear and reload all cards
  const grid = $("#overview-cards");
  grid.innerHTML = "";
  if (!state.watchlist.length) {
    grid.innerHTML = `<div class="empty-state" id="overview-empty"><span class="empty-icon">◎</span><p>Add tickers above to build your watchlist</p></div>`;
  } else {
    state.watchlist.forEach(loadOverviewCard);
  }
  loadCryptoStrip();
}

async function loadCryptoStrip() {
  const strip = $("#crypto-strip");
  strip.innerHTML = `<div class="loader-inline">Loading crypto…</div>`;
  try {
    const { data } = await apiFetch("/crypto-list");
    state.cryptoList = data;
    strip.innerHTML = data.slice(0, 8).map(c => `
      <div class="crypto-pill" data-id="${sanitize(c.id)}">
        <img src="${sanitize(c.image)}" alt="${sanitize(c.symbol)}" onerror="this.style.display='none'" />
        <div>
          <div class="cp-name">${sanitize(c.symbol)}</div>
          <div class="cp-price">${fmtPrice(c.price)}</div>
          <div class="cp-change ${changeClass(c.change24h)}">${fmtPct(c.change24h)}</div>
        </div>
      </div>
    `).join("");

    strip.querySelectorAll(".crypto-pill").forEach(pill => {
      pill.addEventListener("click", () => {
        switchToTab("crypto");
        setTimeout(() => openCryptoDetail(pill.dataset.id), 100);
      });
    });
  } catch (err) {
    strip.innerHTML = `<div class="loader-inline" style="color:var(--red)">${sanitize(err.message)}</div>`;
  }
}

$("#refresh-crypto-btn")?.addEventListener("click", loadCryptoStrip);

// ── STOCKS TAB ────────────────────────────────────────────────────────────────
function initStockTab() {
  const input = $("#stock-search-input");
  const btn   = $("#stock-search-btn");

  const search = () => {
    const sym = input.value.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, "").slice(0, 10);
    if (!sym) return toast("Enter a ticker symbol.", "err");
    loadStockDetail(sym);
  };

  btn.addEventListener("click", search);
  input.addEventListener("keydown", e => { if (e.key === "Enter") search(); });

  $$(".quick-chip[data-sym]").forEach(chip => {
    chip.addEventListener("click", () => {
      input.value = chip.dataset.sym;
      loadStockDetail(chip.dataset.sym);
    });
  });
}

async function loadStockDetail(sym) {
  const area = $("#stock-result");
  area.innerHTML = `<div class="loader-card"><div class="loader-spin"></div> Fetching ${sanitize(sym)}…</div>`;

  try {
    // Fetch quote first — candles may fail on free tier, that's OK
    const quote = await apiFetch(`/stock/${encodeURIComponent(sym)}`);

    let candles = null;
    try {
      candles = await apiFetch(`/stock/${encodeURIComponent(sym)}/candles`);
    } catch (_) {
      // Chart data not available on free tier — silently skip
    }

    area.innerHTML = buildStockDetailHTML(quote, !!candles);
    if (candles) renderStockChart("stock-chart", candles, quote);
  } catch (err) {
    area.innerHTML = `<div class="loader-card" style="color:var(--red)">⚠ ${sanitize(err.message)}</div>`;
  }
}

function buildStockDetailHTML(d, hasChart = false) {
  const logoHTML = d.logo
    ? `<img class="sdc-logo" src="${sanitize(d.logo)}" alt="${sanitize(d.name)}" onerror="this.style.display='none'" />`
    : `<div class="sdc-logo-placeholder">${sanitize(d.symbol.slice(0,3))}</div>`;

  const chartHTML = hasChart ? `
      <div class="sdc-chart-wrap">
        <div class="sdc-chart-title">30-Day Price History</div>
        <div class="chart-canvas-wrap">
          <canvas id="stock-chart"></canvas>
        </div>
      </div>` : `
      <div class="sdc-chart-wrap">
        <div class="sdc-chart-title" style="color:var(--text-muted)">
           Chart data not available on free API tier
        </div>
      </div>`;

  return `
    <div class="stock-detail-card">
      <div class="sdc-header">
        ${logoHTML}
        <div class="sdc-title-group">
          <div class="sdc-name">${sanitize(d.name)}</div>
          <div class="sdc-meta">${sanitize(d.symbol)} · ${sanitize(d.exchange)} · ${sanitize(d.industry)}</div>
        </div>
        <div class="sdc-price-group">
          <div class="sdc-price">${fmtPrice(d.price)}</div>
          <span class="sdc-change-badge ${changeClass(d.change)}">
            ${d.change >= 0 ? "▲" : "▼"} ${fmtPct(d.changePct)} (${d.change >= 0 ? "+" : ""}${fmtPrice(Math.abs(d.change)).replace("$","")})
          </span>
          ${d.cached ? '<div style="font-size:0.65rem;color:var(--text-muted);margin-top:0.25rem">⚡ cached response</div>' : ""}
        </div>
      </div>
      <div class="sdc-stats">
        <div class="stat-item"><div class="stat-label">Open</div><div class="stat-value">${fmtPrice(d.open)}</div></div>
        <div class="stat-item"><div class="stat-label">High</div><div class="stat-value up">${fmtPrice(d.high)}</div></div>
        <div class="stat-item"><div class="stat-label">Low</div><div class="stat-value dn">${fmtPrice(d.low)}</div></div>
        <div class="stat-item"><div class="stat-label">Prev Close</div><div class="stat-value">${fmtPrice(d.prevClose)}</div></div>
      </div>
      ${chartHTML}
    </div>
  `;
}

function renderStockChart(canvasId, candles, quote) {
  const canvas = document.getElementById(canvasId);
  if (!canvas || !candles.timestamps) return;

  if (state.chartInstance) state.chartInstance.destroy();

  const labels = candles.timestamps.map(t =>
    new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" })
  );
  const prices = candles.close;
  const isUp = prices[prices.length - 1] >= prices[0];
  const color = isUp ? getComputedStyle(document.documentElement).getPropertyValue("--green").trim()
                     : getComputedStyle(document.documentElement).getPropertyValue("--red").trim();

  state.chartInstance = new Chart(canvas, {
    type: "line",
    data: {
      labels,
      datasets: [{
        data: prices,
        borderColor: color,
        borderWidth: 2,
        fill: true,
        backgroundColor: (ctx) => {
          const grad = ctx.chart.ctx.createLinearGradient(0, 0, 0, 200);
          grad.addColorStop(0, color + "33");
          grad.addColorStop(1, color + "00");
          return grad;
        },
        tension: 0.3,
        pointRadius: 0,
        pointHoverRadius: 5,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: {
        mode: "index", intersect: false,
        callbacks: { label: ctx => " $" + ctx.parsed.y.toFixed(2) },
      }},
      scales: {
        x: { ticks: { color: "#6b7a8d", font: { family: "DM Mono", size: 10 }, maxTicksLimit: 8 }, grid: { color: "rgba(255,255,255,0.04)" } },
        y: { ticks: { color: "#6b7a8d", font: { family: "DM Mono", size: 10 }, callback: v => "$" + v.toFixed(0) }, grid: { color: "rgba(255,255,255,0.04)" } },
      },
    },
  });
}

// ── CRYPTO TAB ────────────────────────────────────────────────────────────────
function initCryptoTab() {
  // Search filter
  $("#crypto-search-input").addEventListener("input", e => {
    state.cryptoFilter = e.target.value.toLowerCase();
    renderCryptoTable();
  });

  // Sort buttons
  $$(".sort-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      $$(".sort-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.cryptoSort = btn.dataset.sort;
      renderCryptoTable();
    });
  });

  // Detail lookup
  const detailInput = $("#crypto-detail-input");
  $("#crypto-detail-btn").addEventListener("click", () => {
    const id = detailInput.value.trim().toLowerCase().replace(/[^a-z0-9\-]/g, "");
    if (!id) return toast("Enter a CoinGecko coin ID.", "err");
    openCryptoDetail(id);
  });
  detailInput.addEventListener("keydown", e => {
    if (e.key === "Enter") $("#crypto-detail-btn").click();
  });

  $$(".quick-chip[data-coin]").forEach(chip => {
    chip.addEventListener("click", () => {
      detailInput.value = chip.dataset.coin;
      openCryptoDetail(chip.dataset.coin);
    });
  });
}

async function loadCryptoTab() {
  if (state.cryptoList.length) {
    renderCryptoTable();
    return;
  }
  try {
    const { data } = await apiFetch("/crypto-list");
    state.cryptoList = data;
    renderCryptoTable();
  } catch (err) {
    $("#crypto-table-body").innerHTML = `<tr><td colspan="5" class="table-loader" style="color:var(--red)">${sanitize(err.message)}</td></tr>`;
  }
}

function renderCryptoTable() {
  let list = [...state.cryptoList];

  // Filter
  if (state.cryptoFilter) {
    list = list.filter(c =>
      c.name.toLowerCase().includes(state.cryptoFilter) ||
      c.symbol.toLowerCase().includes(state.cryptoFilter)
    );
  }

  // Sort
  const sortKey = state.cryptoSort;
  list.sort((a, b) => {
    if (sortKey === "rank") return a.rank - b.rank;
    if (sortKey === "change24h") return b.change24h - a.change24h;
    return b[sortKey] - a[sortKey];
  });

  const tbody = $("#crypto-table-body");
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="table-loader">No results match your search.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map(c => `
    <tr data-id="${sanitize(c.id)}">
      <td class="ct-rank">${c.rank}</td>
      <td>
        <div class="ct-coin">
          <img src="${sanitize(c.image)}" alt="${sanitize(c.symbol)}" width="24" height="24" onerror="this.style.display='none'" />
          <div>
            <div class="ct-coin-name">${sanitize(c.name)}</div>
            <div class="ct-coin-sym">${sanitize(c.symbol)}</div>
          </div>
        </div>
      </td>
      <td>${fmtPrice(c.price)}</td>
      <td class="${changeClass(c.change24h)}">${fmtPct(c.change24h)}</td>
      <td>${fmtPrice(c.marketCap)}</td>
    </tr>
  `).join("");

  tbody.querySelectorAll("tr").forEach(row => {
    row.addEventListener("click", () => openCryptoDetail(row.dataset.id));
  });
}

async function openCryptoDetail(id) {
  const area = $("#crypto-detail-result");
  area.innerHTML = `<div class="loader-card"><div class="loader-spin"></div> Fetching ${sanitize(id)}…</div>`;

  // scroll to detail
  area.scrollIntoView({ behavior: "smooth", block: "start" });

  try {
    const d = await apiFetch(`/crypto/${encodeURIComponent(id)}`);
    const logoHTML = d.image
      ? `<img class="sdc-logo" src="${sanitize(d.image)}" alt="${sanitize(d.name)}" />`
      : `<div class="sdc-logo-placeholder">${sanitize(d.symbol.slice(0,3))}</div>`;

    area.innerHTML = `
      <div class="stock-detail-card">
        <div class="sdc-header">
          ${logoHTML}
          <div class="sdc-title-group">
            <div class="sdc-name">${sanitize(d.name)}</div>
            <div class="sdc-meta">${sanitize(d.symbol)} · Rank #${d.rank}</div>
          </div>
          <div class="sdc-price-group">
            <div class="sdc-price">${fmtPrice(d.price)}</div>
            <span class="sdc-change-badge ${changeClass(d.change24h)}">
              ${d.change24h >= 0 ? "▲" : "▼"} ${fmtPct(d.change24h)} (24h)
            </span>
            ${d.cached ? '<div style="font-size:0.65rem;color:var(--text-muted);margin-top:0.25rem">⚡ cached</div>' : ""}
          </div>
        </div>
        <div class="sdc-stats">
          <div class="stat-item"><div class="stat-label">24h High</div><div class="stat-value up">${fmtPrice(d.high24h)}</div></div>
          <div class="stat-item"><div class="stat-label">24h Low</div><div class="stat-value dn">${fmtPrice(d.low24h)}</div></div>
          <div class="stat-item"><div class="stat-label">7d Change</div><div class="stat-value ${changeClass(d.change7d)}">${fmtPct(d.change7d)}</div></div>
          <div class="stat-item"><div class="stat-label">Market Cap</div><div class="stat-value">${fmtPrice(d.marketCap)}</div></div>
          <div class="stat-item"><div class="stat-label">Volume 24h</div><div class="stat-value">${fmtPrice(d.volume24h)}</div></div>
        </div>
      </div>
    `;
  } catch (err) {
    area.innerHTML = `<div class="loader-card" style="color:var(--red)">⚠ ${sanitize(err.message)}</div>`;
  }
}

// ── NEWS TAB ──────────────────────────────────────────────────────────────────
function initNewsTab() {
  $$(".news-filter-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      $$(".news-filter-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.newsCategory = btn.dataset.cat;
      loadNews(state.newsCategory);
    });
  });
}

async function loadNews(category) {
  const grid = $("#news-grid");
  grid.innerHTML = `<div class="loader-inline">Loading ${category} news…</div>`;

  try {
    const { articles, cached } = await apiFetch(`/news?category=${encodeURIComponent(category)}`);
    if (!articles.length) {
      grid.innerHTML = `<div class="loader-inline">No news available for this category.</div>`;
      return;
    }
    grid.innerHTML = articles.map(a => {
      const imgHTML = a.image
        ? `<img class="news-img" src="${sanitize(a.image)}" alt="" loading="lazy" onerror="this.outerHTML='<div class=news-img-placeholder></div>'" />`
        : `<div class="news-img-placeholder"></div>`;

      return `
        <a class="news-card" href="${sanitize(a.url)}" target="_blank" rel="noopener noreferrer">
          ${imgHTML}
          <div class="news-body">
            <div class="news-source">${sanitize(a.source)}${cached ? " · ⚡ cached" : ""}</div>
            <div class="news-headline">${sanitize(a.headline)}</div>
            <div class="news-summary">${sanitize(a.summary)}</div>
            <div class="news-time">${fmtDate(a.datetime)}</div>
          </div>
        </a>
      `;
    }).join("");
  } catch (err) {
    grid.innerHTML = `<div class="loader-inline" style="color:var(--red)">⚠ ${sanitize(err.message)}</div>`;
  }
}

// ── Stock Modal (from watchlist card click) ───────────────────────────────────
function openStockModal(data) {
  const overlay = $("#modal-overlay");
  const content = $("#modal-content");

  content.innerHTML = `
    <div class="sdc-header" style="padding:0;border:none;background:none;margin-bottom:1.25rem">
      <div>
        <div class="sdc-name" style="font-size:1.3rem">${sanitize(data.name)} <span style="color:var(--text-muted);font-size:0.9rem">${sanitize(data.symbol)}</span></div>
        <div class="sdc-meta">${sanitize(data.exchange)} · ${sanitize(data.industry)}</div>
      </div>
      <div class="sdc-price-group">
        <div class="sdc-price">${fmtPrice(data.price)}</div>
        <span class="sdc-change-badge ${changeClass(data.change)}">${fmtPct(data.changePct)}</span>
      </div>
    </div>
    <div class="sdc-stats" style="border:1px solid var(--border);border-radius:var(--radius);overflow:hidden;margin-bottom:1rem">
      <div class="stat-item"><div class="stat-label">Open</div><div class="stat-value">${fmtPrice(data.open)}</div></div>
      <div class="stat-item"><div class="stat-label">High</div><div class="stat-value up">${fmtPrice(data.high)}</div></div>
      <div class="stat-item"><div class="stat-label">Low</div><div class="stat-value dn">${fmtPrice(data.low)}</div></div>
      <div class="stat-item"><div class="stat-label">Prev Close</div><div class="stat-value">${fmtPrice(data.prevClose)}</div></div>
    </div>
    <button class="btn-primary" style="width:100%" onclick="switchToTab('stocks');document.getElementById('stock-search-input').value='${sanitize(data.symbol)}';loadStockDetail('${sanitize(data.symbol)}');closeModal()">
      View Full Chart →
    </button>
  `;

  overlay.classList.add("open");
}

function closeModal() {
  $("#modal-overlay").classList.remove("open");
}

$("#modal-close").addEventListener("click", closeModal);
$("#modal-overlay").addEventListener("click", e => { if (e.target === e.currentTarget) closeModal(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });

// ── Switch tab programmatically ────────────────────────────────────────────────
function switchToTab(name) {
  const btn = $(`.nav-tab[data-tab="${name}"]`);
  if (btn) btn.click();
}

// Expose to inline onclick
window.switchToTab = switchToTab;
window.loadStockDetail = loadStockDetail;
window.closeModal = closeModal;

// ── Init ─────────────────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  startClock();
  initTabs();
  initOverview();
  initStockTab();
  initCryptoTab();
  initNewsTab();
});
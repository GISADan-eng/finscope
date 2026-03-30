require("dotenv").config();
const express = require("express");
const axios = require("axios");
const cors = require("cors");
const NodeCache = require("node-cache");
const rateLimit = require("express-rate-limit");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

// ─── Cache Setup ────────────────────────────────────────────────
// Stock quotes cached for 60s, crypto for 30s, news for 300s
const stockCache = new NodeCache({ stdTTL: 60 });
const cryptoCache = new NodeCache({ stdTTL: 30 });
const newsCache = new NodeCache({ stdTTL: 300 });

// ─── Middleware ──────────────────────────────────────────────────
app.use(cors());
app.use(express.json());

// Serve static files — works whether you run from project root or server/ dir
const publicPath = path.resolve(__dirname, "../public");
console.log(`Serving static files from: ${publicPath}`);
app.use(express.static(publicPath));

// Rate limiter: max 100 requests per 15 minutes per IP
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please try again later." },
});
app.use("/api", limiter);

// ─── Input Sanitization Helper ───────────────────────────────────
function sanitizeTicker(input) {
  // Only allow alphanumeric and dash/dot — prevent injection
  return String(input)
    .toUpperCase()
    .replace(/[^A-Z0-9.\-]/g, "")
    .slice(0, 10);
}

// ─── Health Check ────────────────────────────────────────────────
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// ─── Stock Quote Endpoint ─────────────────────────────────────────
// Uses Finnhub free tier: https://finnhub.io/docs/api
app.get("/api/stock/:symbol", async (req, res) => {
  const symbol = sanitizeTicker(req.params.symbol);
  if (!symbol) return res.status(400).json({ error: "Invalid symbol" });

  const cacheKey = `stock_${symbol}`;
  const cached = stockCache.get(cacheKey);
  if (cached) {
    return res.json({ ...cached, cached: true });
  }

  try {
    const apiKey = process.env.FINNHUB_API_KEY;
    const [quoteRes, profileRes] = await Promise.all([
      axios.get(`https://finnhub.io/api/v1/quote?symbol=${symbol}&token=${apiKey}`),
      axios.get(`https://finnhub.io/api/v1/stock/profile2?symbol=${symbol}&token=${apiKey}`),
    ]);

    const q = quoteRes.data;
    const p = profileRes.data;

    if (!q.c || q.c === 0) {
      return res.status(404).json({ error: `Symbol "${symbol}" not found.` });
    }

    const data = {
      symbol,
      name: p.name || symbol,
      logo: p.logo || null,
      exchange: p.exchange || "N/A",
      industry: p.finnhubIndustry || "N/A",
      price: q.c,
      open: q.o,
      high: q.h,
      low: q.l,
      prevClose: q.pc,
      change: +(q.c - q.pc).toFixed(2),
      changePct: +(((q.c - q.pc) / q.pc) * 100).toFixed(2),
      timestamp: new Date().toISOString(),
      cached: false,
    };

    stockCache.set(cacheKey, data);
    res.json(data);
  } catch (err) {
    console.error("Stock API error:", err.message);
    res.status(502).json({ error: "Failed to fetch stock data. Check your API key or try again." });
  }
});

// ─── Stock Candles / Chart Data ───────────────────────────────────
app.get("/api/stock/:symbol/candles", async (req, res) => {
  const symbol = sanitizeTicker(req.params.symbol);
  const resolution = req.query.resolution || "D"; // D = daily
  const from = Math.floor(Date.now() / 1000) - 30 * 24 * 60 * 60; // 30 days ago
  const to = Math.floor(Date.now() / 1000);

  const cacheKey = `candles_${symbol}_${resolution}`;
  const cached = stockCache.get(cacheKey);
  if (cached) return res.json({ ...cached, cached: true });

  try {
    const apiKey = process.env.FINNHUB_API_KEY;
    const { data } = await axios.get(
      `https://finnhub.io/api/v1/stock/candle?symbol=${symbol}&resolution=${resolution}&from=${from}&to=${to}&token=${apiKey}`
    );

    if (data.s !== "ok") {
      return res.status(404).json({ error: "No candle data available for this symbol." });
    }

    const result = {
      symbol,
      timestamps: data.t,
      open: data.o,
      high: data.h,
      low: data.l,
      close: data.c,
      volume: data.v,
      cached: false,
    };

    stockCache.set(cacheKey, result, 300); // cache candles for 5 min
    res.json(result);
  } catch (err) {
    console.error("Candle API error:", err.message);
    res.status(502).json({ error: "Failed to fetch chart data." });
  }
});

// ─── Crypto Price Endpoint ────────────────────────────────────────
// Uses CoinGecko free API: https://www.coingecko.com/en/api/documentation
app.get("/api/crypto/:id", async (req, res) => {
  const id = String(req.params.id)
    .toLowerCase()
    .replace(/[^a-z0-9\-]/g, "")
    .slice(0, 30);

  if (!id) return res.status(400).json({ error: "Invalid crypto ID" });

  const cacheKey = `crypto_${id}`;
  const cached = cryptoCache.get(cacheKey);
  if (cached) return res.json({ ...cached, cached: true });

  try {
    const { data } = await axios.get(
      `https://api.coingecko.com/api/v3/coins/${id}?localization=false&tickers=false&community_data=false&developer_data=false`,
      { headers: { "x-cg-demo-api-key": process.env.COINGECKO_API_KEY || "" } }
    );

    const result = {
      id: data.id,
      symbol: data.symbol.toUpperCase(),
      name: data.name,
      image: data.image?.small || null,
      price: data.market_data.current_price.usd,
      change24h: +data.market_data.price_change_percentage_24h.toFixed(2),
      change7d: +data.market_data.price_change_percentage_7d.toFixed(2),
      marketCap: data.market_data.market_cap.usd,
      volume24h: data.market_data.total_volume.usd,
      high24h: data.market_data.high_24h.usd,
      low24h: data.market_data.low_24h.usd,
      rank: data.market_cap_rank,
      timestamp: new Date().toISOString(),
      cached: false,
    };

    cryptoCache.set(cacheKey, result);
    res.json(result);
  } catch (err) {
    const status = err.response?.status;
    if (status === 404) return res.status(404).json({ error: `Crypto "${id}" not found.` });
    console.error("Crypto API error:", err.message);
    res.status(502).json({ error: "Failed to fetch crypto data." });
  }
});

// ─── Top Crypto List ──────────────────────────────────────────────
app.get("/api/crypto-list", async (req, res) => {
  const cacheKey = "crypto_top10";
  const cached = cryptoCache.get(cacheKey);
  if (cached) return res.json({ data: cached, cached: true });

  try {
    const { data } = await axios.get(
      "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=10&page=1&sparkline=false",
      { headers: { "x-cg-demo-api-key": process.env.COINGECKO_API_KEY || "" } }
    );

    const result = data.map((c) => ({
      id: c.id,
      symbol: c.symbol.toUpperCase(),
      name: c.name,
      image: c.image,
      price: c.current_price,
      change24h: +c.price_change_percentage_24h?.toFixed(2),
      marketCap: c.market_cap,
      rank: c.market_cap_rank,
    }));

    cryptoCache.set(cacheKey, result, 60);
    res.json({ data: result, cached: false });
  } catch (err) {
    console.error("Crypto list error:", err.message);
    res.status(502).json({ error: "Failed to fetch crypto list." });
  }
});

// ─── Financial News Endpoint ──────────────────────────────────────
// Uses Finnhub market news: https://finnhub.io/docs/api/market-news
app.get("/api/news", async (req, res) => {
  const category = req.query.category || "general";
  const allowed = ["general", "forex", "crypto", "merger"];
  if (!allowed.includes(category)) {
    return res.status(400).json({ error: "Invalid news category." });
  }

  const cacheKey = `news_${category}`;
  const cached = newsCache.get(cacheKey);
  if (cached) return res.json({ articles: cached, cached: true });

  try {
    const apiKey = process.env.FINNHUB_API_KEY;
    const { data } = await axios.get(
      `https://finnhub.io/api/v1/news?category=${category}&token=${apiKey}`
    );

    const articles = data.slice(0, 12).map((a) => ({
      id: a.id,
      headline: a.headline,
      summary: a.summary,
      source: a.source,
      url: a.url,
      image: a.image || null,
      datetime: a.datetime,
    }));

    newsCache.set(cacheKey, articles);
    res.json({ articles, cached: false });
  } catch (err) {
    console.error("News API error:", err.message);
    res.status(502).json({ error: "Failed to fetch news." });
  }
});

// ─── Cache Stats (debug endpoint) ────────────────────────────────
app.get("/api/cache-stats", (req, res) => {
  res.json({
    stock: stockCache.getStats(),
    crypto: cryptoCache.getStats(),
    news: newsCache.getStats(),
  });
});

// ─── SPA Fallback ─────────────────────────────────────────────────
app.get("*", (req, res) => {
  res.sendFile(path.resolve(__dirname, "../public/index.html"));
});

// ─── Start Server ─────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🚀 Finance Dashboard running at http://localhost:${PORT}`);
  console.log(`   Environment: ${process.env.NODE_ENV || "development"}`);
  console.log(`   Cache TTL — Stocks: 60s | Crypto: 30s | News: 300s\n`);
});
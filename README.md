# ◈ FinScope — Personal Finance Dashboard

> A real-time personal finance dashboard for tracking stocks, cryptocurrencies, and financial news — with a Node.js/Express backend, intelligent API caching, Docker support, and Nginx load balancing across two web servers.

---

## Table of Contents

1. [What it does](#what-it-does)
2. [Tech Stack](#tech-stack)
3. [APIs Used](#apis-used)
4. [Local Setup](#local-setup)
5. [Running with Docker](#running-with-docker)
6. [Deployment Guide](#deployment-guide)
7. [Load Balancer Configuration](#load-balancer-configuration)
8. [Features](#features)
9. [Caching Strategy](#caching-strategy)
10. [Security](#security)
11. [Challenges & Solutions](#challenges--solutions)
12. [Credits](#credits)

---

## What it does

FinScope is a personal finance dashboard that solves a genuine problem: getting real-time financial data from multiple sources (stocks, crypto, news) in one clean interface. Users can:

- Build a **custom stock watchlist** that persists between sessions
- **Look up any stock** ticker for price, stats, and a 30-day price chart
- **Browse and sort** the top 10 cryptocurrencies by rank, price, 24h change, or market cap
- **Search crypto** by name or symbol with live filtering
- **Read categorized financial news** (General, Forex, Crypto, M&A) from Finnhub

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js 20, Express 4 |
| Caching | node-cache (in-memory, TTL-based) |
| Rate Limiting | express-rate-limit |
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| Charts | Chart.js 4 |
| Fonts | Syne (display), DM Mono (body) |
| Container | Docker, Docker Compose |
| Reverse Proxy | Nginx |

---

## APIs Used

### 1. Finnhub — Stock Market Data
- **Documentation:** https://finnhub.io/docs/api
- **Free tier:** 60 API calls/minute
- **Used for:** Stock quotes, company profiles, 30-day candle data, financial news
- **Get a key:** https://finnhub.io/register (free, no credit card required)

### 2. CoinGecko — Cryptocurrency Data
- **Documentation:** https://www.coingecko.com/en/api/documentation
- **Free tier:** 10–30 calls/minute (demo key increases this)
- **Used for:** Crypto prices, market data, top 10 list
- **Get a key:** https://www.coingecko.com/en/api/pricing (free demo key available)

> Both APIs are credited fully. No API keys are stored in this repository.

---

## Local Setup

### Prerequisites
- Node.js 18+ (https://nodejs.org)
- npm 9+

### Steps

```bash
# 1. Clone the repository
git clone https://github.com/YOUR_USERNAME/finscope.git
cd finscope

# 2. Install dependencies
npm install

# 3. Set up environment variables
cp .env.example .env
# Open .env and fill in your API keys:
#   FINNHUB_API_KEY=your_key_here
#   COINGECKO_API_KEY=your_key_here  (optional but recommended)

# 4. Start the server
npm start
# Development mode (auto-restart on changes):
# npm run dev

# 5. Open your browser
# http://localhost:3000
```

The app will be available at **http://localhost:3000**.

---

## Running with Docker

Docker is the recommended way to run FinScope consistently across environments.

```bash
# 1. Make sure Docker and Docker Compose are installed
docker --version
docker compose version

# 2. Copy and fill in your .env file
cp .env.example .env
# Edit .env with your API keys

# 3. Build and start the container
docker compose up -d --build

# 4. Check it's running
docker compose ps
docker compose logs -f app

# 5. Open in browser
# http://localhost:3000

# 6. Stop the container
docker compose down
```

### Manual Docker (without Compose)

```bash
docker build -t finscope:latest .

docker run -d \
  --name finscope \
  -p 3000:3000 \
  -e FINNHUB_API_KEY=your_key \
  -e COINGECKO_API_KEY=your_key \
  --restart unless-stopped \
  finscope:latest
```

---

## Deployment Guide

### Overview

The application is deployed to **two web servers (Web01 and Web02)** with a **load balancer (Lb01)** distributing traffic between them.

```
Internet → Lb01 (Nginx, port 80) → Web01:3000
                                 → Web02:3000
```

---

### Step 1 — Deploy to Web01 and Web02

Run these commands on **both** Web01 and Web02 via SSH:

```bash
# SSH into the server
ssh user@WEB01_IP   # repeat for WEB02_IP

# Install Docker (Ubuntu/Debian)
sudo apt update && sudo apt install -y docker.io docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker $USER
newgrp docker

# Clone the repository
git clone https://github.com/YOUR_USERNAME/finscope.git
cd finscope

# Set up environment variables
cp .env.example .env
nano .env   # Add your API keys

# Build and start
docker compose up -d --build

# Verify it's running
curl http://localhost:3000/api/health
# Expected: {"status":"ok","timestamp":"..."}
```

> The app binds to port 3000. Make sure your firewall allows TCP 3000 from the load balancer's IP.

```bash
# On each web server — allow port 3000 from Lb01
sudo ufw allow from LB01_IP to any port 3000
```

---

### Step 2 — Configure the Load Balancer (Lb01)

SSH into Lb01:

```bash
ssh user@LB01_IP

# Install Nginx
sudo apt update && sudo apt install -y nginx
sudo systemctl enable --now nginx
```

Copy the Nginx config:

```bash
# Copy the config from this repo, or paste its contents
sudo nano /etc/nginx/sites-available/finscope
```

Paste the contents of `nginx/finscope.conf` (from this repo), replacing:
- `WEB01_IP` with the actual IP address of Web01
- `WEB02_IP` with the actual IP address of Web02

Enable the site and reload:

```bash
# Disable default site
sudo rm -f /etc/nginx/sites-enabled/default

# Enable finscope
sudo ln -s /etc/nginx/sites-available/finscope /etc/nginx/sites-enabled/finscope

# Test config syntax
sudo nginx -t

# Reload Nginx
sudo systemctl reload nginx
```

The app is now accessible at **http://LB01_IP**.

---

## Load Balancer Configuration

The Nginx load balancer uses **round-robin** distribution (default), sending alternate requests to Web01 and Web02.

Key configuration details:

- **Algorithm:** Round-robin with `weight=1` on each backend
- **Health checks:** `max_fails=3 fail_timeout=30s` — if a server fails 3 requests within 30 seconds, it's marked down temporarily and all traffic reroutes to the healthy server
- **Keepalive:** 16 persistent connections to backends for performance
- **Forwarded headers:** `X-Real-IP` and `X-Forwarded-For` are set so the app sees real client IPs
- **Static asset caching:** CSS/JS/images get a 7-day `Cache-Control` header at the proxy level

### Verify load balancing is working

From your local machine:

```bash
# Hit the app multiple times and watch server logs
curl http://LB01_IP/api/health

# On Web01 — watch logs
docker compose logs -f app | grep "GET /api/health"

# On Web02 — watch logs (in another terminal)
docker compose logs -f app | grep "GET /api/health"
```

You should see requests alternating between Web01 and Web02.

---

## Features

### Overview Tab
- Custom **stock watchlist** — add/remove tickers, persists in localStorage
- Each card shows price, change %, and opens a detail modal on click
- **Top 10 cryptocurrencies** horizontal strip with live prices

### Stocks Tab
- Search any valid stock ticker
- Displays: price, daily change %, open/high/low/prev close
- **30-day price chart** rendered with Chart.js
- Quick-access chips: AAPL, GOOGL, MSFT, AMZN, NVDA, TSLA

### Crypto Tab
- Top 10 crypto table with **real-time sorting** (rank, price, 24h change, market cap)
- **Live search/filter** by name or symbol (client-side, instant)
- Detailed crypto lookup by CoinGecko ID (bitcoin, ethereum, solana, etc.)

### News Tab
- Latest financial news from Finnhub
- **Filter by category:** General, Forex, Crypto, M&A
- Opens article in new tab with full security attributes

---

## Caching Strategy

All API responses are cached server-side using `node-cache` to reduce latency and respect API rate limits:

| Data Type | Cache TTL | Reason |
|---|---|---|
| Stock quotes | 60 seconds | Prices change frequently but not every second |
| Stock candles | 300 seconds | Historical data doesn't change often |
| Crypto prices | 30 seconds | Slightly more volatile |
| Top 10 crypto list | 60 seconds | Balanced freshness vs. rate limits |
| News articles | 300 seconds | News is slower moving |

Cached responses are flagged in the UI with a `⚡ cached` indicator. This means:
- Faster response times for repeated requests
- Fewer API calls = stays within free tier limits
- The backend gracefully handles API downtime for cached data

---

## Security

The following security measures are implemented:

1. **API key isolation** — Keys live only in `.env` (server-side), never exposed to the browser
2. **Input sanitization** — All ticker/coin inputs are validated via regex before being used in API requests (`/[^A-Z0-9.\-]/g` for stocks, `/[^a-z0-9\-]/g` for crypto)
3. **XSS prevention** — All user-supplied and API-supplied data rendered to the DOM uses a `sanitize()` function that converts strings to text nodes (no `innerHTML` with raw user input)
4. **Rate limiting** — express-rate-limit caps requests at 100 per 15 minutes per IP, preventing abuse
5. **Non-root Docker user** — The container runs as a non-root `appuser` for least-privilege execution
6. **Security headers via Nginx** — `X-Frame-Options`, `X-XSS-Protection`, `X-Content-Type-Options`, `Referrer-Policy` set on all responses
7. **`.gitignore`** — `.env` is excluded from version control

---

## Challenges & Solutions

**Challenge 1: CoinGecko rate limits on the free tier**
The CoinGecko public API has strict rate limits (10–30 calls/min). Solution: aggressive caching (60s for list, 30s for individual coins) and using a free demo API key which provides a higher allowance.

**Challenge 2: Finnhub candle data returning `s: "no_data"`**
Some tickers don't have candle history on the free tier. Solution: the `/candles` endpoint returns a proper 404 JSON error, and the frontend gracefully shows the detail card without the chart rather than crashing.

**Challenge 3: CORS during local development**
When testing frontend independently of the backend, CORS blocked requests. Solution: the express `cors()` middleware is enabled, and in production, the Nginx proxy ensures requests come from the same origin.

**Challenge 4: Load balancer session consistency**
Since node-cache is in-memory per server, a user hitting Web01 then Web02 would miss cache. Solution: TTLs are short enough that this is acceptable, and the `⚡ cached` indicator is per-server. A Redis cache layer would solve this fully (future improvement).

---

## Credits

- **[Finnhub](https://finnhub.io)** — Stock market data API (quotes, profiles, candles, news). Free tier, excellent documentation.
- **[CoinGecko](https://www.coingecko.com)** — Cryptocurrency market data API. Industry standard, well-maintained free tier.
- **[Chart.js](https://www.chartjs.org)** — Open-source charting library (MIT license)
- **[Syne](https://fonts.google.com/specimen/Syne)** and **[DM Mono](https://fonts.google.com/specimen/DM+Mono)** — Google Fonts (Open Font License)
- **[Express](https://expressjs.com)** — Node.js web framework (MIT)
- **[node-cache](https://github.com/node-cache/node-cache)** — In-memory caching (MIT)

---

## License

MIT — see [LICENSE](LICENSE) for details.

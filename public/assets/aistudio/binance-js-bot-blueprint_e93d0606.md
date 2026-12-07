# Binance Trading Bot (JavaScript/TypeScript) — Blueprint untuk Google AI Studio

> Versi: v1 · Tanggal riset: 27 Nov 2026
> Tujuan: bot trading Binance 24/7, Spot + USDⓈ-M Futures (bisa switch mode), WebSocket-first, REST sebagai fallback, dengan UI web.

---

## 0. Cara memakai file ini di Google AI Studio

1. Tempel **Bagian 1 (Konteks & Aturan Global)** sebagai *System Instructions*.
2. Jalankan milestone **M0 → M7 satu per satu**. Setiap milestone punya blok `PROMPT` yang tinggal disalin.
3. Jangan lanjut ke milestone berikutnya sebelum **Acceptance Criteria** milestone sebelumnya lolos.
4. AI Studio adalah generator kode, bukan tempat menyimpan secret. API key tidak pernah ditempel ke chat atau kode.
5. Catatan penting: lingkungan Build di AI Studio sebaiknya dicek apakah mendukung proses server Node yang berjalan terus. Jika tidak, ekspor kode (GitHub/ZIP) dan jalankan bot-core di mesin/VPS sendiri; AI Studio dipakai untuk generate dan review kode saja.
6. Clone repo (lihat Bagian 2) dilakukan **secara lokal**, lalu isi/struktur yang relevan ditempel atau diunggah ke AI Studio.

---

## 1. Konteks & Aturan Global (System Instructions)

```
Kamu adalah senior TypeScript/Node.js engineer yang membangun bot trading Binance.

STACK
- Node.js >= 20 LTS, TypeScript strict, ESM.
- Connector: paket resmi @binance/spot dan @binance/derivatives-trading-usds-futures
  (+ @binance/common), dari repo binance/binance-connector-js.
  Verifikasi nama paket persis di README repo sebelum install.
- Server: Fastify atau Express. UI: React + Vite (dashboard web). DB: SQLite (better-sqlite3) untuk trade log & state.
- Validasi config: zod. Logger: pino. Test: vitest.

ATURAN KERAS
1. Default selalu TESTNET. Mode live hanya aktif jika ENV `TRADING_ENV=live` DAN `LIVE_CONFIRM=I_UNDERSTAND`.
2. API key/secret hanya dibaca dari environment variable di sisi server. Jangan pernah dikirim ke browser, di-log, atau di-commit.
   Sertakan `.env.example` dan `.gitignore` yang menutup `.env`.
3. Browser tidak pernah memanggil Binance langsung (masalah CORS + kebocoran key). UI hanya bicara ke server bot.
4. WebSocket (WS API + WS Stream) sebagai jalur utama; REST hanya fallback/rekonsiliasi.
5. Semua order melewati satu modul RiskGuard. Tidak ada jalur order yang melewatinya.
6. Handle: reconnect + backoff, rate limit (weight), clock drift (timeSync), idempotency (newClientOrderId),
   filter simbol (tickSize, stepSize, minNotional), dan rekonsiliasi posisi saat start.
7. Kill switch: tombol/endpoint yang membatalkan semua order terbuka dan menghentikan strategi.
8. Kerjakan HANYA milestone yang diminta. Setiap milestone: tampilkan struktur file, kode lengkap, cara run, dan tes.
9. Jangan mengklaim profit. Strategi hanya diuji lewat backtest + testnet dulu.
```

---

## 2. Hasil riset repo (data per 27 Nov 2026)

Angka stars/forks diambil dari halaman GitHub atau agregator (ecosyste.ms, daftar best-of); bisa bergeser sedikit.

### A. Connector / SDK JavaScript

| Repo | Stars | Forks | Status & penilaian |
|---|---|---|---|
| **binance/binance-connector-js** | ~755 | ~227 | Resmi Binance, TypeScript, modular per produk (Spot, USDS-M, COIN-M, dll). Update terakhir 18 Nov 2026. **Paling andal sebagai fondasi.** |
| **tiagosiebler/binance** (pindah ke org `sieblyio`) | ~920 | ~270 | Non-resmi tapi sangat matang: REST + WebSocket, reconnect pintar, e2e test dengan panggilan API nyata. Alternatif kuat. |
| jaggedsoft/node-binance-api | ~1.6–1.7K | ~620–770 | Paling populer secara angka, tetapi menurut indeks ecosyste.ms proyek ini **tidak dipelihara lagi**; issue terbuka ratusan. **Hindari untuk proyek baru.** |
| binance/binance-connector-node | ~623 | ~180 | Connector lama (monolitik `@binance/connector`), digantikan versi modular. Legacy. |
| binance/binance-futures-connector-node | ~39 | ~7 | **Deprecated** — README mengarahkan ke binance-connector-js. |

### B. Bot JavaScript (sebagai referensi arsitektur, bukan fondasi)

| Repo | Stars | Forks | Catatan |
|---|---|---|---|
| chrisleekr/binance-trading-bot | ~5.5K | n/a | Node.js, dashboard, Docker, strategi trailing/momentum/rebalance. README menyatakan *under active development & not recommended for real funds*. Bagus untuk ide UI, job scheduler, dan struktur strategi. |
| Haehnchen/crypto-trading-bot | ~3.3K | ~1.0K | JS multi-exchange (ccxt), sqlite, Telegram, backtest. Aktivitas commit melambat (push terakhir terindeks ~10 bulan lalu). Referensi bagus untuk modul strategi & backtest. |
| zenbot | ~8.3K | n/a | Populer tapi terindeks sebagai tidak aktif. Jangan dijadikan basis. |

---

## 3. Keputusan: repo mana yang di-clone pertama

**Clone pertama: `https://github.com/binance/binance-connector-js`**

Alasan:
- Resmi dan masih aktif (update 18 Nov 2026), jadi perubahan API Binance (WS API, filter baru) paling cepat terakomodasi.
- Modular: cukup install `spot` + `usds-futures`, sesuai kebutuhan switch Spot ↔ Futures.
- TypeScript dan typed response, sehingga kode hasil AI Studio lebih mudah divalidasi compiler.
- Folder `examples/` dipakai sebagai acuan nyata untuk prompt ke AI Studio.

**Clone kedua (opsional, hanya baca):** `chrisleekr/binance-trading-bot` untuk referensi UI dan scheduler. Jangan ambil kodenya mentah untuk uang live.

**Cadangan:** jika WebSocket di connector resmi kurang nyaman (reconnect, subscription cache), ganti lapisan transport ke `tiagosiebler/binance` di balik interface `ExchangeGateway` (lihat M1) tanpa mengubah strategi.

```bash
# Clone sebagai referensi (lokal)
git clone https://github.com/binance/binance-connector-js.git ref/binance-connector-js
git clone https://github.com/chrisleekr/binance-trading-bot.git ref/chrisleekr-bot   # opsional, baca saja

# Proyek bot sendiri (dependency lewat npm, bukan menyalin kode connector)
mkdir binance-bot && cd binance-bot && npm init -y
npm i @binance/spot @binance/derivatives-trading-usds-futures @binance/common
```

---

## 4. Arsitektur

```
binance-bot/
├─ src/
│  ├─ config/        # zod schema, load env, mode (spot|futures) & env (testnet|live)
│  ├─ gateway/       # ExchangeGateway interface + SpotGateway + UsdmGateway (membungkus connector)
│  ├─ marketdata/    # WS stream: kline, bookTicker, depth; cache + reconnect
│  ├─ account/       # user data stream, balance/posisi, rekonsiliasi saat start
│  ├─ strategy/      # interface Strategy + implementasi (mis. momentum/gainers)
│  ├─ risk/          # RiskGuard: ukuran posisi, max loss harian, max exposure, leverage cap
│  ├─ execution/     # order manager: idempotency, retry, filter simbol, OCO/SL/TP
│  ├─ backtest/      # replay kline historis, fee + slippage model
│  ├─ storage/       # sqlite: trades, orders, equity, event log
│  ├─ server/        # REST+WS API untuk UI, auth sederhana, kill switch
│  └─ main.ts
├─ web/              # React + Vite dashboard
├─ test/
├─ .env.example
└─ README.md
```

Prinsip: strategi hanya menghasilkan *signal*; eksekusi dan risiko tidak bisa dilewati. Switch Spot ↔ Futures hanya mengganti implementasi `ExchangeGateway`, bukan strategi.

---

## 5. Milestone & Prompt

### M0 — Scaffold & config
```
PROMPT: Buat scaffold proyek sesuai struktur di Bagian 4 (TypeScript strict, ESM, vitest, pino).
Buat config zod: TRADING_ENV (testnet|live, default testnet), MARKET_MODE (spot|futures), SYMBOLS, kunci API terpisah
untuk testnet dan live. Tolak start live tanpa LIVE_CONFIRM. Buat .env.example dan .gitignore.
```
**Acceptance:** `npm run build` & `npm test` lolos; start tanpa env gagal dengan pesan jelas; default testnet.

### M1 — Exchange Gateway
```
PROMPT: Buat interface ExchangeGateway (getExchangeInfo, placeOrder, cancelOrder, cancelAll, getAccount, getPositions,
subscribeKline, subscribeBookTicker, subscribeUserData). Implementasikan SpotGateway dengan @binance/spot dan
UsdmGateway dengan paket USDS-M futures. Gunakan WS API/Stream sebagai jalur utama, REST fallback.
Tambahkan timeSync dan penanganan rate limit.
```
**Acceptance:** di testnet bisa ambil exchangeInfo, subscribe kline, dan kirim order kecil lalu batalkan, untuk kedua mode.

### M2 — Market data & reconnect
```
PROMPT: Buat modul marketdata: cache kline/bookTicker, auto-reconnect dengan exponential backoff + jitter,
deteksi stale stream (tidak ada pesan N detik → resubscribe), dan event emitter untuk strategi.
```
**Acceptance:** putuskan jaringan 30 detik → stream pulih sendiri, tanpa duplikasi/lompatan data tak terdeteksi.

### M3 — Account, user-data stream, rekonsiliasi
```
PROMPT: Buat modul account: user data stream (order update, balance/posisi), rekonsiliasi saat start
(bandingkan state DB dengan state exchange), dan perbaikan otomatis untuk order yatim.
```
**Acceptance:** restart bot di tengah order terbuka → state konsisten dengan exchange.

### M4 — Execution + RiskGuard
```
PROMPT: Buat order manager (newClientOrderId unik, retry aman, validasi tickSize/stepSize/minNotional) dan RiskGuard:
risiko per trade (% equity), max loss harian, max posisi terbuka, leverage cap (futures), blokir order jika data stale.
Tambahkan kill switch.
```
**Acceptance:** unit test: order melanggar batas ditolak; kill switch membatalkan semua order.

### M5 — Strategy interface + backtest
```
PROMPT: Buat interface Strategy (onCandle/onTick → Signal) dan satu strategi contoh momentum (pair dengan momentum/gainers).
Buat backtester dengan fee + slippage, output: equity curve, max drawdown, win rate, jumlah trade.
```
**Acceptance:** backtest reproducible (seed/data sama → hasil sama); laporan metrik tersimpan.

### M6 — Server & UI web
```
PROMPT: Buat server REST+WS (auth token sederhana) dan dashboard React: status koneksi, mode (spot/futures, testnet/live),
posisi, order, PnL, log event, tombol start/stop strategi dan KILL SWITCH. Secret tidak pernah dikirim ke UI.
```
**Acceptance:** UI menampilkan data real-time dari testnet; kill switch bekerja dari UI.

### M7 — Hardening & paper-run
```
PROMPT: Tambahkan alerting (Telegram/webhook), health endpoint, graceful shutdown, Dockerfile, dan runbook README.
Susun checklist go-live.
```
**Acceptance:** paper-run di testnet minimal 7 hari tanpa order yatim/crash tak terpulihkan.

---

## 6. Checklist sebelum uang sungguhan

- [ ] Semua milestone lolos di testnet, kedua mode.
- [ ] API key live: izin **trading saja**, **withdrawal dimatikan**, IP whitelist aktif.
- [ ] Mulai dengan modal kecil dan batas rugi harian rendah.
- [ ] Backtest + paper-run konsisten; tidak ada klaim profit tanpa bukti.
- [ ] Secret tidak ada di git history, log, atau chat AI Studio.
- [ ] Kill switch diuji.

> Peringatan: trading kripto berisiko tinggi, terutama futures dengan leverage. Blueprint ini bukan saran keuangan.

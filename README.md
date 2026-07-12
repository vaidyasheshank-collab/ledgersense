# LedgerSense

AI-powered expense anomaly detection for small business finance teams. Built as
the second application for IWU Cloud Computing Workshop 5.3, based on the use
case and technical plan developed in Workshop 5.2.

## What it does

LedgerSense scans a business's transaction history for patterns a busy
bookkeeper is likely to miss: duplicate vendor payments, unusual spend spikes
within a category, and large first-time payments to new vendors. Each flag
comes with a plain-language explanation instead of a raw risk score, so a
non-technical finance user can act on it with confidence.

## Tech stack

- **Frontend**: React + Vite
- **Backend**: Node.js, using only built-in modules (`http`, `crypto`) — no
  Express, no external dependencies required. This was a deliberate choice so
  the project runs anywhere Node is installed with zero `npm install` risk on
  the backend.
- **Database**: In-memory data store (seeded with realistic sample
  transactions). See "Notes on the database" below for how this maps to the
  PostgreSQL plan from Workshop 5.2.
- **AI integration**: Claude API for anomaly explanations, with an automatic
  fallback to a deterministic rule-based mock when no API key is present, so
  the app is always demoable without a live key.
- **Auth**: Custom lightweight JWT-style token auth (HMAC-signed, built on
  Node's `crypto` module) with a single demo user.

## Project structure

```
ledgersense/
├── backend/
│   ├── server.js          # HTTP server and all API routes
│   ├── db.js               # In-memory data store + seed data
│   ├── anomalyService.js   # Anomaly detection logic + Claude API integration
│   ├── auth.js              # Password hashing, token signing/verification
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── App.jsx          # Login screen + dashboard (all UI)
│   │   ├── main.jsx         # React entry point
│   │   └── index.css        # Styles
│   ├── index.html
│   ├── vite.config.js
│   ├── package.json
│   └── .env.example
└── README.md
```

## Running locally

### 1. Backend

```bash
cd backend
node server.js
```

No `npm install` needed — the backend uses only Node's built-in modules. It
starts on `http://localhost:4000` by default.

Optional: to use the real Claude API instead of the mock anomaly explanations,
copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY`. Then run with:

```bash
node --env-file=.env server.js
```

### 2. Frontend

In a separate terminal:

```bash
cd frontend
npm install
npm run dev
```

This starts the Vite dev server at `http://localhost:5173`. Open that URL in
your browser.

### 3. Log in

Use the demo account:

- **Email**: `dana@northgatebooks.com`
- **Password**: `password123`

Once logged in, click **Run anomaly scan** to score the seeded transactions.
You should see 3 flags: a duplicate payment, and two large first-time vendor
payments.

## Notes on the database

The Workshop 5.2 technical plan specified PostgreSQL. For local development
and demo purposes, this build uses an in-memory JavaScript data store instead,
seeded with realistic sample data so the app is fully functional without
requiring a database server to be installed and configured. The data model
(transactions belong to vendors, vendors belong to businesses, flags reference
transactions) mirrors what the PostgreSQL schema would look like, and swapping
in a real Postgres connection would mean replacing the functions in `db.js`
with actual queries — the rest of the application (routes, anomaly logic, UI)
would not need to change.

## Notes on the AI integration

`anomalyService.js` contains two code paths:

1. **Real Claude API** (`claudeExplanation`) — used automatically if
   `ANTHROPIC_API_KEY` is set. Sends transaction details to Claude and asks
   for a plain-language explanation and risk level.
2. **Rule-based mock** (`mockExplanation`) — used by default. Produces the
   same shape of output using deterministic templates, so the app is fully
   functional and demoable without any API key or network dependency on an AI
   provider.

The active mode is shown in the app's sidebar ("AI mode: mock" or "AI mode:
claude-api") and returned by the `/api/health` endpoint.

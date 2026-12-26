# Folio

A local document review workspace for invoices and receipts. FastAPI serves a React dashboard and stores originals, extracted fields, corrections and benchmark runs in PostgreSQL.

![Folio dashboard with synthetic invoices](dashboard.png)

## Run locally

Install Docker Desktop or Docker Engine with Compose v2. From the project root run

```sh
docker compose up --build
```

Open http://localhost:3000 and select **Load sample documents** on an empty dashboard. Open **Review queue**, compare Forma Studio with its original, enter `FS-1048` in Number and approve. Search or filter Documents to find the saved result. Stop with `docker compose down`. The database volume survives restarts.

### Extraction modes

- Without a key, upload UTF-8 TXT files using the labels in `samples/NW-803.txt`. The local parser reads one label and value per line. Sample loading always uses this parser and never incurs charges.
- For Gemini, copy `.env.example` to `.env` if needed and set `GEMINI_API_KEY`. Run `docker compose up --build -d`. Gemini takes priority when both keys are set. The sidebar shows the configured model. Upload `samples/NW-803.txt` to verify access. Change `GEMINI_MODEL` to a supported Flash model if needed. Gemini receives the complete file. Use synthetic data for free-tier testing. Quotas vary by account. Gemini cost defaults to zero for free-tier testing. For paid usage configure both Gemini rates in the example file.
- For OpenAI extraction, copy `.env.example` to `.env`, set `OPENAI_API_KEY` there and run `docker compose up -d`. Check that the sidebar shows **gpt-4.1-mini**. Upload one PDF, PNG, JPEG or TXT per request, up to 8 MB. Images are limited to 20 megapixels. The server sends the whole file to OpenAI with response storage disabled. API charges apply. Use synthetic or authorized data only.

Gemini generateContent and the OpenAI Responses API return a strict Pydantic schema with seven fields and uncertainty flags. Missing values, invalid dates, unknown currency codes and inconsistent amounts enter review. Approval requires valid fields. The original extraction remains available in the dashboard API. A validated record can still contain factual errors.

The amount rule assumes a nonnegative subtotal plus tax equals total, with up to two decimal places. Documents with separate fees, tips, credits or multiple taxes may require manual reconciliation.

## Demo uploads

With Gemini or OpenAI configured, upload [AL-2048.pdf](demo/AL-2048.pdf) for a valid invoice, then [AL-2049.pdf](demo/AL-2049.pdf) to demonstrate a total mismatch. The [answer sheet](demo/Expected-results.csv) covers all 14 synthetic uploads. Four contain intentionally incorrect totals.

## Evaluate

Open **Benchmarks** and select **Run benchmark**. In live mode this sends eight separate text requests. The last ten completed runs are selectable. Download JSON for per-document values, missed fields, token counts and timings. The answer key in `samples/labels.csv` stays on the server.

| Metric | Method |
|---|---|
| Field accuracy | Correct fields divided by 56. Amounts use decimal equality. Other strings are trimmed and case-folded. |
| Mean latency | Wall time per extraction including validation and provider retries, excluding browser transfer and persistence. |
| Estimated cost | Input and output tokens times configurable USD rates per million. Verify rates against current OpenAI pricing. Excludes caching discounts and failed requests. |

The local baseline matches 53/56 fields. The fixtures deliberately vary a number label, a tax label and a date. These eight synthetic text examples are a smoke test. For a résumé claim about model quality, run the live benchmark and identify the sample size and input format. Evaluate scans separately. A failed run saves no partial report and may still incur charges.

## Development

Use Python 3.12 and Node 22. For a lightweight development loop the API defaults to SQLite when DATABASE_URL is unset. Export environment variables in your shell when running outside Compose.

```sh
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt pytest
python -m pytest -q
uvicorn app.main:app --reload --port 3001
```

In a second terminal run `cd web && npm ci && npm run dev`. Vite proxies API requests to port 3001. Use `npm run build` for the production bundle. API documentation is available at /docs on the FastAPI port.

This is a single-user local app. Keep it bound to localhost. It has no authentication, tenant isolation, automatic retention policy or background job queue. Uploads and runs are synchronous. PostgreSQL stores raw files in the local volume.

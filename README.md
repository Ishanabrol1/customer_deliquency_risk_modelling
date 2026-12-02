# Aurelia Commerce AI — Content Workflow & Automated Brand QA Studio

> **Repository Note**: Hosted under `Ishanabrol1/customer_deliquency_risk_modelling`; the application and API service are branded **Aurelia Commerce AI** (brand rules targeting *Aurelia Atelier*).

A deployable full-stack AI content pipeline and interactive glassmorphic web dashboard that transforms structured product specifications into compliant marketing deliverables (descriptions, social captions, ad concepts, and photography prompts) validated by an automated **8-point quality assurance engine**, backed by SQLite persistence, customer AI assistance (`Ctrl+I`), an enquiry chatbot, and a modular Plugins Hub.

---

## 🌟 Highlights

- **Full-Stack Web App & API (`server.py`)**: FastAPI + Uvicorn server serving the interactive dashboard (`index.html`, `style.css`, `app.js`) and REST endpoints (`/api/health`, `/api/products`, `/api/generate`, `/api/check`, `/api/chat`, `/api/ai-assist`, `/api/plugins`, `/api/audit`, `/api/rules`).
- **Persistent SQLite Storage (`workflow/storage.py`)**: Stores products, generated copy/QA history, plugin states, and an inspectable audit trail in `data/aurelia.db` (with automatic `:memory:` fallback on read-only serverless hosts).
- **Security Hardening (`workflow/security.py`)**: Per-IP sliding-window rate limiting (`RATE_LIMIT_PER_MIN`), SSRF protection on outbound webhook alerts (`validate_webhook_url` blocking localhost/private/metadata IPs), optional `ADMIN_API_KEY` guard (`X-API-Key`), configurable `CORS_ORIGINS`, and HTTP security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`).
- **Ctrl+I Customer AI Assistant & Enquiry Bot (`workflow/assistant.py`)**: Command-palette assistant (`Ctrl+I`) plus customer enquiry chat and material search/filter controls.
- **Modular Plugins Hub (`workflow/plugins.py`)**: Toggleable extensions for Schema.org JSON-LD SEO, Shopify bulk CSV export, Flesch readability audit, local Ollama probing, and compliance webhook alerts.
- **Multi-Provider LLM Pipeline (`workflow/llm.py`)**: Supports **Anthropic** (`claude-sonnet-4-5`), **OpenAI** (`gpt-4o-mini` + `gpt-image-1`), **local Ollama** (`OLLAMA_BASE_URL`), or deterministic fact-grounded **`--dry-run`** mode with exponential-backoff retry on transient failures and structured latency logging.
- **8-Point Automated QA Matrix (`workflow/quality_check.py`)**: Real-time verification of JSON structure, description word limits, caption limits, banned hype phrases, trademark watchlists, material accuracy, factual number consistency, and image-prompt text restrictions.

---

## 🔍 8-Point Quality Checks Matrix

| Check | What It Validates |
|---|---|
| `structure` | All required fields (`description`, `captions`, `ad_concepts`, `image_prompt`) present |
| `description_length` | Description within allowed word range (40–90 words) |
| `caption_limits` | Character limit (≤ 220), max hashtags (≤ 5), max exclamations (≤ 1) |
| `banned_phrases` | Blocks hype claims (*"guaranteed"*, *"100%"*, *"life-changing"*, etc.) |
| `trademark_risk` | Flags unauthorized third-party brand mentions from watchlist |
| `material_accuracy` | Ensures cited materials exist in the product's factual specs |
| `numbers_match_facts` | Verifies every numeric claim matches the product specification |
| `image_prompt_no_text` | Rejects prompts asking for embedded text/logos inside images |

---

## 🚀 Local Setup & Verification

### 1. Clone & Install Dependencies
```bash
git clone https://github.com/Ishanabrol1/customer_deliquency_risk_modelling.git
cd customer_deliquency_risk_modelling
python -m venv .venv

# Windows:
.venv\Scripts\activate
# macOS / Linux:
source .venv/bin/activate

pip install -r requirements.txt
```

### 2. Run Linting & Automated Tests
```bash
ruff check .
pytest -v
```

*(GitHub Actions runs `ruff check .`, `pytest -v`, `python run.py --dry-run`, and `node --check app.js` on every push and pull request via `.github/workflows/ci.yml`.)*

### 3. Run the CLI Pipeline
```bash
# Dry-run mode (no API key needed)
python run.py --dry-run

# Live LLM generation (configure .env from .env.example first)
python run.py

# Target a single product or include image generation
python run.py --product tote-001 --images
```

### 4. Launch the Web Dashboard & API Server
```bash
uvicorn server:app --host 0.0.0.0 --port 8000
```
Open `http://localhost:8000` in your browser (`http://localhost:8000/docs` for Swagger API docs).

---

## ☁️ Deployment Options

Ready-to-use deployment manifests are included for all major platforms:

- **Render (`render.yaml`)**: Connect the repository on Render; it auto-detects `render.yaml`, installs `requirements.txt`, starts `uvicorn server:app --host 0.0.0.0 --port $PORT`, and monitors `/api/health`.
- **Railway / Heroku (`Procfile`)**: Uses `web: uvicorn server:app --host 0.0.0.0 --port ${PORT:-8000}`.
- **Docker (`Dockerfile`)**:
  ```bash
  docker build -t aurelia-commerce-ai .
  docker run -p 8000:8000 aurelia-commerce-ai
  ```
- **Vercel (`vercel.json` + `api/index.py`)**: Serves static assets directly and routes `/api/*` to the FastAPI ASGI serverless function.

---

## 📂 Project Structure

```text
├── .github/workflows/ci.yml     # CI pipeline (ruff, pytest, dry-run CLI, JS check)
├── api/index.py                 # Vercel Python ASGI entrypoint
├── data/
│   ├── products.json            # Product catalog & factual specifications
│   └── brand_rules.json         # Compliance limits, banned phrases, watchlists
├── docs/EXPERIMENTS.md          # Dry-run vs. local Ollama benchmark & notes
├── images/                      # Studio product photography assets
├── outputs/                     # Generated JSON records & run summaries
├── prompts/                     # System & product content prompt templates
├── tests/test_pipeline.py       # Pytest suite (pipeline, QA, SQLite, security & API)
├── workflow/                    # Core Python pipeline modules
│   ├── assistant.py             # Customer AI assist (Ctrl+I) & enquiry chatbot
│   ├── generate.py              # Prompt formatting & resilient JSON parser
│   ├── image_gen.py             # Optional OpenAI image generator
│   ├── llm.py                   # Multi-provider LLM wrapper + transient retry
│   ├── plugins.py               # Modular Plugins Hub (SEO, CSV, readability, Ollama, webhook)
│   ├── quality_check.py         # 8-point rule & snippet evaluation engine
│   ├── security.py              # SSRF validation, rate limiter & ADMIN_API_KEY guard
│   └── storage.py               # SQLite persistence layer with memory fallback
├── app.js                       # Interactive dashboard & client-side QA mirror
├── Dockerfile                   # Container image definition
├── index.html                   # Glassmorphism web dashboard
├── Procfile                     # Railway / Heroku process definition
├── pyproject.toml               # Pytest & Ruff configuration
├── render.yaml                  # Render Blueprint config
├── requirements.txt             # Python dependencies
├── run.py                       # CLI pipeline entrypoint with latency logging
├── server.py                    # FastAPI web & API server
├── style.css                    # Dark/Light design system
└── vercel.json                  # Vercel routing & Python runtime config
```

---

## 📄 License
MIT License.

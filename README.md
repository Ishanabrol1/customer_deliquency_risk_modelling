# Aurelia Commerce AI — Content Workflow & Automated Brand QA Studio

A deployable full-stack AI content pipeline and interactive glassmorphic web dashboard that transforms structured product specifications into compliant marketing deliverables (descriptions, social captions, ad concepts, and photography prompts) validated by an automated **8-point quality assurance engine**.

---

## 🌟 Highlights

- **Full-Stack Web App & API (`server.py`)**: FastAPI + Uvicorn server serving the interactive dashboard (`index.html`, `style.css`, `app.js`) and REST endpoints (`/api/health`, `/api/products`, `/api/generate`, `/api/check`, `/api/rules`).
- **Standalone Static Support**: Opens cleanly via `file://` or static hosts too, powered by a matching client-side 8-point QA evaluator.
- **Multi-Provider LLM Pipeline (`workflow/llm.py`)**: Supports **Anthropic** (`claude-sonnet-4-5`), **OpenAI** (`gpt-4o-mini` + `gpt-image-1`), **local Ollama** (`OLLAMA_BASE_URL`), or deterministic fact-grounded **`--dry-run`** mode with zero API keys required.
- **8-Point Automated QA Matrix (`workflow/quality_check.py`)**: Real-time verification of JSON structure, description word limits, caption limits, banned hype phrases, trademark watchlists, material accuracy, factual number consistency, and image-prompt text restrictions.
- **Interactive Dashboard Features**:
  - Live KPI metrics (`Total Products`, `Pass Rate`, `Quality Checks`, `Compliance Status`)
  - Product selector tabs, **Add Product** modal, and **Regenerate & Check** action
  - **Live Compliance Sandbox** with per-product fact checking
  - **1-Click Export QA Report (JSON)** and dark/light theme switcher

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

### 2. Run Automated Tests
```bash
pytest -v
```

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
  docker build -t demo-atelier-qa .
  docker run -p 8000:8000 demo-atelier-qa
  ```
- **Vercel (`vercel.json` + `api/index.py`)**: Serves static assets directly and routes `/api/*` to the FastAPI ASGI serverless function.

---

## 📂 Project Structure

```text
├── api/index.py                 # Vercel Python ASGI entrypoint
├── data/
│   ├── products.json            # Product catalog & factual specifications
│   └── brand_rules.json         # Compliance limits, banned phrases, watchlists
├── docs/EXPERIMENTS.md          # Prompt versioning & experiment notes
├── images/                      # Studio product photography assets
├── outputs/                     # Generated JSON records & run summaries
├── prompts/                     # System & product content prompt templates
├── tests/test_pipeline.py       # Pytest suite (pipeline, QA checks & API)
├── workflow/                    # Core Python pipeline modules
│   ├── generate.py              # Prompt formatting & resilient JSON parser
│   ├── image_gen.py             # Optional OpenAI image generator
│   ├── llm.py                   # Multi-provider LLM wrapper (Anthropic/OpenAI/Ollama/dry-run)
│   └── quality_check.py         # 8-point rule & snippet evaluation engine
├── app.js                       # Interactive dashboard & client-side QA mirror
├── Dockerfile                   # Container image definition
├── index.html                   # Glassmorphism web dashboard
├── Procfile                     # Railway / Heroku process definition
├── render.yaml                  # Render Blueprint config
├── requirements.txt             # Python dependencies
├── run.py                       # CLI pipeline entrypoint
├── server.py                    # FastAPI web & API server
├── style.css                    # Dark/Light design system
└── vercel.json                  # Vercel routing & Python runtime config
```

---

## 📄 License
MIT License.

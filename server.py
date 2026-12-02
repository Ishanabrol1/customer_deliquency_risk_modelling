"""FastAPI web server & deployment entrypoint for Demo Atelier AI Content & QA Pipeline."""
import json
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from workflow.assistant import answer_customer_enquiry, run_customer_ai_assist
from workflow.generate import generate_content, load_json
from workflow.llm import detect_provider
from workflow.plugins import execute_plugin, list_plugins, toggle_plugin
from workflow.quality_check import check_copy_snippet, run_checks, summarize

load_dotenv()

ROOT = Path(__file__).resolve().parent
IMAGES_DIR = ROOT / "images"
OUTPUTS_DIR = ROOT / "outputs"

app = FastAPI(
    title="Aurelia Commerce AI — Content Workflow & Brand QA Studio",
    description="Automated product marketing generation and 8-point brand compliance QA API",
    version="1.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory cache so serverless/read-only environments (e.g. Vercel) work seamlessly
_RUNTIME_PRODUCTS: List[Dict[str, Any]] = []
_RUNTIME_RECORDS: Dict[str, Dict[str, Any]] = {}


class GenerateRequest(BaseModel):
    product_id: Optional[str] = None
    dry_run: Optional[bool] = None


class CheckCopyRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)
    product_id: Optional[str] = None


class CreateProductRequest(BaseModel):
    id: Optional[str] = None
    name: str = Field(..., min_length=2, max_length=120)
    category: str = Field(default="accessory", min_length=2, max_length=60)
    price_usd: float = Field(..., gt=0)
    materials: List[str] = Field(default_factory=list)
    colors: List[str] = Field(default_factory=list)
    features: List[str] = Field(default_factory=list)
    dry_run: Optional[bool] = None


class CustomerChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    product_id: Optional[str] = None


class AiAssistRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=2000)
    product_id: Optional[str] = None
    mode: str = Field(default="assist")


class PluginToggleRequest(BaseModel):
    enabled: Optional[bool] = None


class PluginRunRequest(BaseModel):
    product_id: Optional[str] = None
    all_products: bool = False
    webhook_url: Optional[str] = None


def _get_rules() -> Dict[str, Any]:
    return load_json("data/brand_rules.json")


def _get_catalog() -> List[Dict[str, Any]]:
    base = load_json("data/products.json")
    existing_ids = {p["id"] for p in base}
    merged = list(base)
    for extra in _RUNTIME_PRODUCTS:
        if extra["id"] not in existing_ids:
            merged.append(extra)
            existing_ids.add(extra["id"])
    return merged


def _image_for_product(product: Dict[str, Any]) -> str:
    candidate = f"images/{product['id']}.jpg"
    if (ROOT / candidate).exists():
        return candidate
    png_candidate = f"outputs/{product['id']}.png"
    if (ROOT / png_candidate).exists():
        return png_candidate
    # Default studio fallback for newly added custom items
    return "images/tote-001.jpg"


def _load_or_build_record(product: Dict[str, Any], rules: Dict[str, Any]) -> Dict[str, Any]:
    pid = product["id"]
    if pid in _RUNTIME_RECORDS:
        return _RUNTIME_RECORDS[pid]

    out_file = OUTPUTS_DIR / f"{pid}.json"
    if out_file.exists():
        try:
            saved = json.loads(out_file.read_text(encoding="utf-8"))
            content = saved.get("content", {})
            checks = run_checks(content, product, rules)
            summary = summarize(checks)
            record = {
                **product,
                "image": product.get("image") or _image_for_product(product),
                "content": content,
                "checks": checks,
                "summary": summary,
                "provider": saved.get("provider", "dry-run"),
            }
            _RUNTIME_RECORDS[pid] = record
            return record
        except Exception:
            pass

    content = generate_content(product, rules, dry_run=True)
    checks = run_checks(content, product, rules)
    summary = summarize(checks)
    record = {
        **product,
        "image": product.get("image") or _image_for_product(product),
        "content": content,
        "checks": checks,
        "summary": summary,
        "provider": "dry-run",
    }
    _RUNTIME_RECORDS[pid] = record
    return record


def _persist_record(record: Dict[str, Any]) -> None:
    try:
        OUTPUTS_DIR.mkdir(exist_ok=True)
        payload = {
            "product": {
                k: record[k]
                for k in ("id", "name", "category", "materials", "colors", "price_usd", "features")
                if k in record
            },
            "content": record["content"],
            "checks": record["checks"],
            "summary": record["summary"],
            "provider": record.get("provider", "dry-run"),
        }
        (OUTPUTS_DIR / f"{record['id']}.json").write_text(
            json.dumps(payload, indent=2), encoding="utf-8"
        )
    except OSError:
        # Read-only filesystem in serverless deployments
        pass


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "service": "aurelia-commerce-ai",
        "active_provider": detect_provider(),
    }


@app.get("/api/rules")
def get_rules():
    return _get_rules()


@app.get("/api/products")
def list_products(q: Optional[str] = None, material: Optional[str] = None):
    rules = _get_rules()
    catalog = _get_catalog()
    all_records = [_load_or_build_record(p, rules) for p in catalog]

    available_materials = sorted(
        {m.strip().lower() for r in all_records for m in r.get("materials", []) if m.strip()}
    )

    records = all_records
    if material and material.strip().lower() != "all":
        mat_q = material.strip().lower()
        records = [
            r
            for r in records
            if any(mat_q in m.lower() for m in r.get("materials", []))
        ]

    if q and q.strip():
        needle = q.strip().lower()
        records = [
            r
            for r in records
            if needle
            in " ".join(
                [
                    str(r.get("id", "")),
                    str(r.get("name", "")),
                    str(r.get("category", "")),
                    " ".join(r.get("materials", [])),
                    " ".join(r.get("colors", [])),
                    " ".join(r.get("features", [])),
                ]
            ).lower()
        ]

    total_checks = sum(r["summary"]["total"] for r in records)
    passed_checks = sum(r["summary"]["passed"] for r in records)
    return {
        "active_provider": detect_provider(),
        "available_materials": available_materials,
        "metrics": {
            "total_products": len(records),
            "total_checks": total_checks,
            "passed_checks": passed_checks,
            "pass_rate": round((passed_checks / total_checks) * 100, 1) if total_checks else 100.0,
            "ready_count": sum(1 for r in records if not r["summary"]["needs_review"]),
        },
        "products": records,
    }


@app.post("/api/chat")
def customer_chat_endpoint(req: CustomerChatRequest):
    rules = _get_rules()
    catalog = _get_catalog()
    return answer_customer_enquiry(req.message, catalog, rules, current_product_id=req.product_id)


@app.post("/api/ai-assist")
def ai_assist_endpoint(req: AiAssistRequest):
    rules = _get_rules()
    catalog = _get_catalog()
    return run_customer_ai_assist(
        req.prompt,
        catalog,
        rules,
        product_id=req.product_id,
        mode=req.mode,
    )


@app.get("/api/plugins")
def get_plugins():
    return {"plugins": list_plugins()}


@app.post("/api/plugins/{plugin_id}/toggle")
def toggle_plugin_endpoint(plugin_id: str, req: PluginToggleRequest):
    try:
        updated = toggle_plugin(plugin_id, enabled=req.enabled)
        return {"plugin": updated, "plugins": list_plugins()}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.post("/api/plugins/{plugin_id}/run")
def run_plugin_endpoint(plugin_id: str, req: PluginRunRequest):
    rules = _get_rules()
    catalog = _get_catalog()
    all_records = [_load_or_build_record(p, rules) for p in catalog]
    if not all_records:
        raise HTTPException(status_code=404, detail="No products available in catalog")

    target = (
        next((r for r in all_records if r["id"] == req.product_id), None)
        if req.product_id
        else all_records[0]
    )
    if req.product_id and target is None:
        raise HTTPException(status_code=404, detail=f"Product '{req.product_id}' not found")

    try:
        return execute_plugin(
            plugin_id,
            target,
            all_records,
            rules,
            options={
                "all_products": req.all_products,
                "webhook_url": req.webhook_url,
            },
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/generate")
def generate_endpoint(req: GenerateRequest):
    rules = _get_rules()
    catalog = _get_catalog()
    targets = (
        [p for p in catalog if p["id"] == req.product_id]
        if req.product_id
        else catalog
    )
    if not targets:
        raise HTTPException(status_code=404, detail=f"Product '{req.product_id}' not found")

    provider = detect_provider()
    use_dry_run = True if req.dry_run is True else (provider == "dry-run" if req.dry_run is None else False)
    active_mode = "dry-run" if use_dry_run else provider

    updated = []
    for prod in targets:
        try:
            content = generate_content(prod, rules, dry_run=use_dry_run)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"LLM generation failed: {exc}")

        checks = run_checks(content, prod, rules)
        summary = summarize(checks)
        record = {
            **prod,
            "image": prod.get("image") or _image_for_product(prod),
            "content": content,
            "checks": checks,
            "summary": summary,
            "provider": active_mode,
        }
        _RUNTIME_RECORDS[prod["id"]] = record
        _persist_record(record)
        updated.append(record)

    return {
        "provider": active_mode,
        "updated_count": len(updated),
        "products": updated,
    }


@app.post("/api/check")
def check_copy_endpoint(req: CheckCopyRequest):
    rules = _get_rules()
    catalog = _get_catalog()
    product = (
        next((p for p in catalog if p["id"] == req.product_id), None)
        if req.product_id
        else (catalog[0] if catalog else {})
    )
    if req.product_id and product is None:
        raise HTTPException(status_code=404, detail=f"Product '{req.product_id}' not found")
    return check_copy_snippet(req.text, product or {}, rules)


@app.post("/api/products")
def create_product(req: CreateProductRequest):
    rules = _get_rules()
    catalog = _get_catalog()

    raw_id = req.id or re.sub(r"[^a-z0-9]+", "-", req.name.lower()).strip("-")[:24]
    pid = raw_id or f"item-{len(catalog) + 1:03d}"
    if any(p["id"] == pid for p in catalog):
        pid = f"{pid}-{len(catalog) + 1}"

    new_prod = {
        "id": pid,
        "name": req.name.strip(),
        "category": req.category.strip().lower(),
        "price_usd": int(req.price_usd) if req.price_usd.is_integer() else req.price_usd,
        "materials": [m.strip().lower() for m in req.materials if m.strip()],
        "colors": [c.strip().lower() for c in req.colors if c.strip()],
        "features": [f.strip() for f in req.features if f.strip()],
    }
    _RUNTIME_PRODUCTS.append(new_prod)

    provider = detect_provider()
    use_dry_run = True if req.dry_run is not False and provider == "dry-run" else bool(req.dry_run)
    content = generate_content(new_prod, rules, dry_run=use_dry_run)
    checks = run_checks(content, new_prod, rules)
    summary = summarize(checks)
    record = {
        **new_prod,
        "image": _image_for_product(new_prod),
        "content": content,
        "checks": checks,
        "summary": summary,
        "provider": "dry-run" if use_dry_run else provider,
    }
    _RUNTIME_RECORDS[pid] = record
    _persist_record(record)
    return {"product": record}


# Static file routes for standalone / full-stack single-port deployment
if IMAGES_DIR.exists():
    app.mount("/images", StaticFiles(directory=str(IMAGES_DIR)), name="images")
if OUTPUTS_DIR.exists():
    app.mount("/outputs", StaticFiles(directory=str(OUTPUTS_DIR)), name="outputs")


@app.get("/")
def serve_index():
    return FileResponse(ROOT / "index.html")


@app.get("/style.css")
def serve_css():
    return FileResponse(ROOT / "style.css", media_type="text/css")


@app.get("/app.js")
def serve_js():
    return FileResponse(ROOT / "app.js", media_type="application/javascript")


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("server:app", host="0.0.0.0", port=port, reload=False)

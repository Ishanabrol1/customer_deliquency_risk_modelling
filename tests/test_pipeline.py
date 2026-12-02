"""Automated test suite for Aurelia Commerce AI workflow, security, storage & FastAPI server."""
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import server
from run import run_pipeline
from server import app
from workflow.generate import load_json, parse_json
from workflow.llm import _with_retry
from workflow.quality_check import check_copy_snippet, run_checks, summarize
from workflow.security import SlidingWindowRateLimiter, validate_webhook_url
from workflow.storage import AppStorage


@pytest.fixture(autouse=True)
def _isolated_server_storage(tmp_path, monkeypatch):
    """Ensure API tests run against isolated per-test SQLite DB and outputs directory."""
    test_storage = AppStorage(db_path=tmp_path / "test_aurelia.db")
    monkeypatch.setattr(server, "storage", test_storage)
    monkeypatch.setattr(server, "OUTPUTS_DIR", tmp_path / "outputs")
    server._bootstrap_storage()
    yield


def test_parse_json_handles_fences_and_stray_text():
    raw = 'Here is your output:\n```json\n{"description": "Hello", "captions": ["A"], "ad_concepts": ["B"], "image_prompt": "Photo",}\n```'
    parsed = parse_json(raw)
    assert parsed["description"] == "Hello"
    assert parsed["captions"] == ["A"]
    assert parsed["ad_concepts"] == ["B"]
    assert parsed["image_prompt"] == "Photo"


def test_dry_run_pipeline_passes_all_8_checks():
    res = run_pipeline(dry_run=True)
    assert res["provider"] == "dry-run"
    assert len(res["records"]) == 3
    for rec in res["records"]:
        assert rec["summary"]["passed"] == 8, f"Failed checks for {rec['product']['id']}: {rec['checks']}"
        assert rec["summary"]["failed"] == 0


def test_quality_checks_flag_banned_trademark_material_and_numbers():
    rules = load_json("data/brand_rules.json")
    scarf = next(p for p in load_json("data/products.json") if p["id"] == "scarf-003")

    bad_content = {
        "description": "100% guaranteed Gucci silk and leather scarf for $999 in under 15 seconds.",
        "captions": ["Too short! #1 #2 #3 #4 #5 #6 !!"],
        "ad_concepts": ["Luxury ad concept."],
        "image_prompt": "Studio shot with the words SALE NOW.",
    }
    results = {r["check"]: r for r in run_checks(bad_content, scarf, rules)}
    assert results["description_length"]["passed"] is False
    assert results["caption_limits"]["passed"] is False
    assert results["banned_phrases"]["passed"] is False
    assert results["trademark_risk"]["passed"] is False
    assert results["material_accuracy"]["passed"] is False
    assert results["numbers_match_facts"]["passed"] is False
    assert results["image_prompt_no_text"]["passed"] is False
    assert summarize(list(results.values()))["needs_review"] is True


def test_check_copy_snippet_detects_hallucinated_materials_and_numbers():
    rules = load_json("data/brand_rules.json")
    tote = next(p for p in load_json("data/products.json") if p["id"] == "tote-001")
    res = check_copy_snippet("This tote uses pure silk and costs $999.", tote, rules)
    assert res["passed"] is False
    assert "silk" in res["invented_materials"]
    assert "999" in res["unverified_numbers"]


def test_fastapi_endpoints():
    client = TestClient(app)

    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    rules = client.get("/api/rules")
    assert rules.status_code == 200
    assert rules.json()["brand_name"] == "Aurelia Atelier"

    products = client.get("/api/products")
    assert products.status_code == 200
    data = products.json()
    assert data["metrics"]["total_products"] >= 3
    assert data["metrics"]["pass_rate"] == 100.0

    gen = client.post("/api/generate", json={"product_id": "tote-001", "dry_run": True})
    assert gen.status_code == 200
    assert gen.json()["products"][0]["summary"]["passed"] == 8

    chk = client.post(
        "/api/check",
        json={"product_id": "scarf-003", "text": "100% guaranteed Gucci leather scarf"},
    )
    assert chk.status_code == 200
    chk_data = chk.json()
    assert chk_data["passed"] is False
    assert "100%" in chk_data["banned_hits"]
    assert "gucci" in chk_data["trademark_hits"]
    assert "leather" in chk_data["invented_materials"]

    created = client.post(
        "/api/products",
        json={
            "name": "Wool Travel Wrap",
            "category": "accessory",
            "price_usd": 95,
            "materials": ["wool"],
            "colors": ["camel"],
            "features": ["generous drape", "soft fringe"],
            "dry_run": True,
        },
    )
    assert created.status_code == 200
    assert created.json()["product"]["summary"]["passed"] == 8

    html = client.get("/")
    assert html.status_code == 200
    assert "Aurelia Commerce AI" in html.text

    # Material search & query filtering
    silk_res = client.get("/api/products?material=silk")
    assert silk_res.status_code == 200
    assert len(silk_res.json()["products"]) == 1
    assert silk_res.json()["products"][0]["id"] == "scarf-003"

    q_res = client.get("/api/products?q=laptop")
    assert q_res.status_code == 200
    assert any(p["id"] == "tote-001" for p in q_res.json()["products"])

    # Customer Enquiry Bot endpoint
    chat_res = client.post("/api/chat", json={"message": "Which products use silk?", "product_id": "tote-001"})
    assert chat_res.status_code == 200
    assert "Aria Printed Silk Scarf" in chat_res.json()["reply"]

    # Ctrl+I Customer AI Assistant endpoint
    assist_res = client.post(
        "/api/ai-assist",
        json={"prompt": "Draft compliant copy", "product_id": "tote-001", "mode": "draft"},
    )
    assert assist_res.status_code == 200
    assert assist_res.json()["qa"]["passed"] is True

    # Plugins Hub endpoints
    plugins_res = client.get("/api/plugins")
    assert plugins_res.status_code == 200
    plugin_ids = {pl["id"] for pl in plugins_res.json()["plugins"]}
    assert {"seo_schema", "shopify_csv", "readability_audit", "local_ollama", "webhook_alert"} <= plugin_ids

    seo_res = client.post("/api/plugins/seo_schema/run", json={"product_id": "tote-001"})
    assert seo_res.status_code == 200
    assert seo_res.json()["output"]["json_ld"]["@type"] == "Product"

    csv_res = client.post("/api/plugins/shopify_csv/run", json={"product_id": "tote-001", "all_products": True})
    assert csv_res.status_code == 200
    assert csv_res.json()["output"]["row_count"] >= 3
    assert "Handle,Title,Body (HTML)" in csv_res.json()["output"]["csv_content"]

    read_res = client.post("/api/plugins/readability_audit/run", json={"product_id": "tote-001"})
    assert read_res.status_code == 200
    assert read_res.json()["output"]["flesch_reading_ease"] > 0

    tog_off = client.post("/api/plugins/webhook_alert/toggle", json={"enabled": False})
    assert tog_off.status_code == 200
    assert tog_off.json()["plugin"]["enabled"] is False
    tog_on = client.post("/api/plugins/webhook_alert/toggle", json={"enabled": True})
    assert tog_on.status_code == 200
    assert tog_on.json()["plugin"]["enabled"] is True

    # Security headers & audit log endpoint
    assert html.headers.get("X-Content-Type-Options") == "nosniff"
    assert html.headers.get("X-Frame-Options") == "DENY"
    audit_res = client.get("/api/audit?limit=10")
    assert audit_res.status_code == 200
    assert isinstance(audit_res.json()["events"], list)

    # SSRF protection rejects localhost/metadata webhook targets with 400
    ssrf_res = client.post(
        "/api/plugins/webhook_alert/run",
        json={"product_id": "tote-001", "webhook_url": "http://127.0.0.1:8000/api/health"},
    )
    assert ssrf_res.status_code == 400


def test_sqlite_storage_persists_across_restarts(tmp_path):
    db_file = tmp_path / "aurelia_test.db"
    store1 = AppStorage(db_path=db_file)
    store1.upsert_product(
        {
            "id": "watch-999",
            "name": "Solstice Dress Watch",
            "category": "Accessories",
            "price_usd": 240,
            "materials": ["brushed steel", "sapphire crystal"],
            "colors": ["silver"],
            "features": ["quartz movement"],
        }
    )
    store1.save_generation(
        product_id="watch-999",
        provider="dry-run",
        content={"description": "Test", "captions": ["One"], "ad_concepts": ["Concept"], "image_prompt": "Studio"},
        checks=[{"check": "test", "passed": True, "detail": "ok"}],
        summary={"passed": 1, "failed": 0},
        latency_ms=12,
    )
    store1.save_plugin_state("webhook_alert", False)
    store1.log_event(action="generate", status="OK", target_id="watch-999", provider="dry-run", latency_ms=12)

    store2 = AppStorage(db_path=db_file)
    ids = {p["id"] for p in store2.list_products()}
    assert "watch-999" in ids
    latest = store2.get_latest_generation("watch-999")
    assert latest is not None and latest["content"]["description"] == "Test"
    assert store2.get_plugin_states()["webhook_alert"] is False
    logs = store2.list_audit_logs(limit=5)
    assert any(row["target_id"] == "watch-999" for row in logs)


def test_ssrf_webhook_validation():
    for bad_url in [
        "http://hooks.example.com/abc",
        "https://localhost/hook",
        "https://127.0.0.1/hook",
        "https://169.254.169.254/latest/meta-data",
        "https://10.0.0.5/internal",
        "https://metadata.google.internal/computeMetadata/v1/",
    ]:
        try:
            validate_webhook_url(bad_url)
            raise AssertionError(f"Expected ValueError for {bad_url}")
        except ValueError:
            pass


def test_rate_limiter_enforces_limit():
    limiter = SlidingWindowRateLimiter(limit_per_minute=2)
    limiter.check("192.0.2.10")
    limiter.check("192.0.2.10")
    try:
        limiter.check("192.0.2.10")
        raise AssertionError("Expected HTTPException 429")
    except HTTPException as exc:
        assert exc.status_code == 429


def test_admin_api_key_enforcement(monkeypatch):
    client = TestClient(app)
    monkeypatch.setenv("ADMIN_API_KEY", "super-secret-key")
    unauth = client.post("/api/generate", json={"product_id": "tote-001", "dry_run": True})
    assert unauth.status_code == 401

    auth = client.post(
        "/api/generate",
        json={"product_id": "tote-001", "dry_run": True},
        headers={"X-API-Key": "super-secret-key"},
    )
    assert auth.status_code == 200


def test_llm_with_retry_recovers_on_transient_error():
    attempts = {"count": 0}

    def flaky():
        attempts["count"] += 1
        if attempts["count"] < 2:
            raise TimeoutError("transient timeout")
        return "recovered"

    assert _with_retry(flaky, max_retries=2) == "recovered"
    assert attempts["count"] == 2

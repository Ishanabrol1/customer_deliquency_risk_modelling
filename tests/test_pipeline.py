"""Automated test suite for Demo Atelier AI Content Workflow & FastAPI server."""
from fastapi.testclient import TestClient

from run import run_pipeline
from server import app
from workflow.generate import load_json, parse_json
from workflow.quality_check import check_copy_snippet, run_checks, summarize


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

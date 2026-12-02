"""Extensible Plugin Registry for Aurelia Commerce AI.

Provides real, actionable merchandising & developer plugins:
1. seo_schema        - Schema.org Product JSON-LD & SEO Meta generator
2. shopify_csv       - Shopify Admin-ready CSV exporter
3. readability_audit - Flesch Reading Ease & editorial tone analyzer
4. local_ollama      - On-premise Ollama model probe & local inference check
5. webhook_alert     - Slack/HTTP compliance sign-off webhook formatter
"""
import csv
import io
import json
import os
import re
import urllib.request
from typing import Any, Dict, List, Optional

from .security import validate_webhook_url

PLUGIN_REGISTRY: Dict[str, Dict[str, Any]] = {
    "seo_schema": {
        "id": "seo_schema",
        "name": "Schema.org JSON-LD & SEO",
        "category": "SEO & Discovery",
        "version": "1.2.0",
        "enabled": True,
        "description": "Generates valid Google Rich Results JSON-LD Product markup and meta tags from verified catalog facts.",
    },
    "shopify_csv": {
        "id": "shopify_csv",
        "name": "Shopify Catalog Exporter",
        "category": "Storefront Sync",
        "version": "1.1.0",
        "enabled": True,
        "description": "Produces RFC-4180 Shopify Admin import CSV rows with HTML body, tags, pricing, and SEO metadata.",
    },
    "readability_audit": {
        "id": "readability_audit",
        "name": "Editorial Readability Scorer",
        "category": "Quality Assurance",
        "version": "1.0.4",
        "enabled": True,
        "description": "Computes Flesch Reading Ease, sentence cadence, and editorial clarity metrics on product copy.",
    },
    "local_ollama": {
        "id": "local_ollama",
        "name": "Local Ollama Inference",
        "category": "Model Runtime",
        "version": "1.0.0",
        "enabled": True,
        "description": "Connects to on-premise Ollama (127.0.0.1:11434) for zero-egress private copy generation.",
    },
    "webhook_alert": {
        "id": "webhook_alert",
        "name": "Compliance Webhook Notifier",
        "category": "Operations",
        "version": "1.0.2",
        "enabled": True,
        "description": "Formats and dispatches Slack/HTTP compliance sign-off payloads when QA completes.",
    },
}


def list_plugins() -> List[Dict[str, Any]]:
    return [dict(meta) for meta in PLUGIN_REGISTRY.values()]


def toggle_plugin(plugin_id: str, enabled: Optional[bool] = None) -> Dict[str, Any]:
    if plugin_id not in PLUGIN_REGISTRY:
        raise KeyError(f"Unknown plugin: {plugin_id}")
    current = PLUGIN_REGISTRY[plugin_id]["enabled"]
    PLUGIN_REGISTRY[plugin_id]["enabled"] = (not current) if enabled is None else bool(enabled)
    return dict(PLUGIN_REGISTRY[plugin_id])


def _count_syllables(word: str) -> int:
    w = re.sub(r"[^a-z]", "", word.lower())
    if not w:
        return 0
    if len(w) <= 3:
        return 1
    w = re.sub(r"(?:[^laeiouy]es|ed|[^laeiouy]e)$", "", w)
    w = re.sub(r"^y", "", w)
    groups = re.findall(r"[aeiouy]{1,2}", w)
    return max(1, len(groups))


def _run_readability(record: Dict[str, Any]) -> Dict[str, Any]:
    desc = str(record.get("content", {}).get("description", "")).strip()
    words = re.findall(r"[A-Za-z0-9'-]+", desc)
    sentences = [s.strip() for s in re.split(r"[.!?]+", desc) if s.strip()]
    word_count = max(1, len(words))
    sentence_count = max(1, len(sentences))
    syllable_count = sum(_count_syllables(w) for w in words)

    flesch = 206.835 - 1.015 * (word_count / sentence_count) - 84.6 * (syllable_count / word_count)
    flesch = round(max(0.0, min(100.0, flesch)), 1)
    avg_sentence_len = round(word_count / sentence_count, 1)

    if flesch >= 70:
        grade = "Easy & Conversational"
    elif flesch >= 50:
        grade = "Clear Editorial Standard"
    else:
        grade = "Dense / Technical"

    return {
        "flesch_reading_ease": flesch,
        "readability_grade": grade,
        "word_count": len(words),
        "sentence_count": len(sentences),
        "avg_words_per_sentence": avg_sentence_len,
        "syllable_count": syllable_count,
    }


def _run_seo_schema(record: Dict[str, Any], brand_name: str) -> Dict[str, Any]:
    desc = str(record.get("content", {}).get("description", "")).strip()
    meta_desc = desc[:152].rstrip() + ("..." if len(desc) > 155 else "")
    json_ld = {
        "@context": "https://schema.org",
        "@type": "Product",
        "sku": record.get("id"),
        "name": record.get("name"),
        "category": record.get("category"),
        "brand": {"@type": "Brand", "name": brand_name},
        "material": ", ".join(record.get("materials", [])),
        "color": ", ".join(record.get("colors", [])),
        "description": desc,
        "offers": {
            "@type": "Offer",
            "priceCurrency": "USD",
            "price": str(record.get("price_usd", "")),
            "availability": "https://schema.org/InStock",
        },
    }
    return {
        "seo_title": f"{record.get('name')} | {brand_name}",
        "meta_description": meta_desc,
        "json_ld": json_ld,
        "script_tag": f'<script type="application/ld+json">\n{json.dumps(json_ld, indent=2)}\n</script>',
    }


def _run_shopify_csv(records: List[Dict[str, Any]], brand_name: str) -> Dict[str, Any]:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Handle",
            "Title",
            "Body (HTML)",
            "Vendor",
            "Type",
            "Tags",
            "Published",
            "Variant Price",
            "Image Src",
            "SEO Title",
            "SEO Description",
        ]
    )
    for rec in records:
        desc = str(rec.get("content", {}).get("description", "")).strip()
        tags = ", ".join(
            [rec.get("category", "")] + rec.get("materials", []) + rec.get("colors", [])
        )
        writer.writerow(
            [
                rec.get("id"),
                rec.get("name"),
                f"<p>{desc}</p>",
                brand_name,
                rec.get("category", ""),
                tags,
                "TRUE" if not rec.get("summary", {}).get("needs_review") else "FALSE",
                rec.get("price_usd", ""),
                rec.get("image", ""),
                f"{rec.get('name')} | {brand_name}",
                desc[:155],
            ]
        )
    return {
        "filename": "aurelia-shopify-catalog.csv",
        "row_count": len(records),
        "csv_content": buf.getvalue(),
    }


def _run_local_ollama_probe() -> Dict[str, Any]:
    base = (os.getenv("OLLAMA_BASE_URL") or "http://127.0.0.1:11434").rstrip("/")
    try:
        req = urllib.request.Request(f"{base}/api/tags", method="GET")
        is_loopback = any(h in base for h in ("127.0.0.1", "localhost", "[::1]"))
        opener = (
            urllib.request.build_opener(urllib.request.ProxyHandler({}))
            if is_loopback
            else urllib.request.build_opener()
        )
        with opener.open(req, timeout=2) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        models = [m.get("name") for m in data.get("models", []) if m.get("name")]
        return {
            "reachable": True,
            "endpoint": base,
            "models": models,
            "recommended_env": f"OLLAMA_BASE_URL={base}",
        }
    except Exception as exc:
        return {
            "reachable": False,
            "endpoint": base,
            "models": [],
            "note": f"Local Ollama not reachable ({exc}). Start Ollama to run on-prem inference.",
        }


def _run_webhook_alert(record: Dict[str, Any], brand_name: str, webhook_url: Optional[str] = None) -> Dict[str, Any]:
    summary = record.get("summary", {})
    passed = summary.get("passed", 0)
    total = summary.get("total", 8)
    status_label = "READY_TO_PUBLISH" if not summary.get("needs_review") else "NEEDS_REVIEW"
    payload = {
        "event": "qa_compliance_evaluated",
        "brand": brand_name,
        "product_id": record.get("id"),
        "product_name": record.get("name"),
        "status": status_label,
        "score": f"{passed}/{total}",
        "failed_checks": [c["check"] for c in record.get("checks", []) if not c.get("passed")],
    }

    dispatched = False
    dispatch_status = "preview_only"
    if webhook_url and webhook_url.strip():
        try:
            safe_url = validate_webhook_url(webhook_url)
            req = urllib.request.Request(
                safe_url,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=4) as resp:
                dispatched = 200 <= resp.status < 300
                dispatch_status = f"HTTP {resp.status}"
        except ValueError as exc:
            raise ValueError(f"SECURITY_POLICY_VIOLATION: {exc}")
        except Exception as exc:
            dispatch_status = f"failed: {exc}"

    return {
        "dispatched": dispatched,
        "dispatch_status": dispatch_status,
        "payload": payload,
    }


def execute_plugin(
    plugin_id: str,
    record: Dict[str, Any],
    all_records: List[Dict[str, Any]],
    rules: Dict[str, Any],
    options: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    if plugin_id not in PLUGIN_REGISTRY:
        raise KeyError(f"Unknown plugin: {plugin_id}")
    meta = PLUGIN_REGISTRY[plugin_id]
    if not meta["enabled"]:
        raise RuntimeError(f"Plugin '{meta['name']}' is currently disabled")

    brand_name = rules.get("brand_name", "Aurelia Atelier")
    opts = options or {}

    if plugin_id == "seo_schema":
        output = _run_seo_schema(record, brand_name)
    elif plugin_id == "shopify_csv":
        targets = all_records if opts.get("all_products") else [record]
        output = _run_shopify_csv(targets, brand_name)
    elif plugin_id == "readability_audit":
        output = _run_readability(record)
    elif plugin_id == "local_ollama":
        output = _run_local_ollama_probe()
    elif plugin_id == "webhook_alert":
        output = _run_webhook_alert(record, brand_name, webhook_url=opts.get("webhook_url"))
    else:
        raise KeyError(f"Unsupported plugin: {plugin_id}")

    return {
        "plugin": dict(meta),
        "product_id": record.get("id"),
        "output": output,
    }

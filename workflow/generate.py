"""Builds prompts from templates + product data and parses the model's JSON output."""
import json
import re
from pathlib import Path
from typing import Any, Dict

from .llm import complete

ROOT = Path(__file__).resolve().parent.parent


def load_json(path: str):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


def parse_json(text: str) -> Dict[str, Any]:
    """Parse JSON even if the model wrapped it in code fences or added stray text."""
    cleaned = text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start != -1 and end > start:
            candidate = re.sub(r",\s*([}\]])", r"\1", cleaned[start : end + 1])
            parsed = json.loads(candidate)
        else:
            raise

    if not isinstance(parsed, dict):
        raise ValueError("Model output JSON must be an object")

    # Normalize expected fields defensively
    return {
        "description": str(parsed.get("description") or "").strip(),
        "captions": [str(c).strip() for c in (parsed.get("captions") or []) if str(c).strip()],
        "ad_concepts": [str(a).strip() for a in (parsed.get("ad_concepts") or []) if str(a).strip()],
        "image_prompt": str(parsed.get("image_prompt") or "").strip(),
    }


def generate_content(product: dict, rules: dict, dry_run: bool = False) -> dict:
    system = (ROOT / "prompts" / "system.md").read_text(encoding="utf-8")
    template = (ROOT / "prompts" / "product_content.md").read_text(encoding="utf-8")
    lim = rules["limits"]
    user = template.format(
        brand_rules=json.dumps(
            {
                "brand": rules["brand_name"],
                "tone": rules["tone"],
                "banned_phrases": rules["banned_phrases"],
            },
            indent=2,
        ),
        product=json.dumps(product, indent=2),
        min_words=lim["description_words"][0],
        max_words=lim["description_words"][1],
        caption_chars=lim["caption_chars"],
        max_hashtags=lim["max_hashtags"],
    )
    raw = complete(system, user, product=product, product_name=product["name"], dry_run=dry_run)
    return parse_json(raw)

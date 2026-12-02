"""Rule-based quality checks on generated content.

These checks catch common issues (missing JSON fields, out-of-range word counts,
caption limits, banned hype phrases, trademark mentions, hallucinated materials,
unverified numerical claims, and text-in-image prompts).
"""
import re
from typing import Any, Dict, List


def _all_text(content: Dict[str, Any]) -> str:
    parts = [str(content.get("description", ""))]
    parts += [str(c) for c in content.get("captions", [])]
    parts += [str(a) for a in content.get("ad_concepts", [])]
    return " ".join(parts)


def _check(name: str, passed: bool, detail: str = "") -> Dict[str, Any]:
    return {"check": name, "passed": bool(passed), "detail": detail}


def _phrase_matches(phrase: str, lowered_text: str) -> bool:
    p = phrase.lower().strip()
    if not p:
        return False
    # Use word boundaries when the phrase starts & ends with alphanumeric chars
    if re.match(r"^[a-z0-9]", p) and re.search(r"[a-z0-9]$", p):
        return bool(re.search(rf"\b{re.escape(p)}\b", lowered_text))
    return p in lowered_text


def _product_fact_text(product: Dict[str, Any]) -> str:
    # Exclude product["id"] so IDs like tote-001 or scarf-003 do not leak into facts
    parts: List[str] = [
        str(product.get("name", "")),
        str(product.get("category", "")),
        str(product.get("price_usd", "")),
    ]
    for key in ("materials", "colors", "features"):
        val = product.get(key, [])
        if isinstance(val, list):
            parts.extend(str(item) for item in val)
        elif val is not None:
            parts.append(str(val))
    return " ".join(parts)


def run_checks(content: Dict[str, Any], product: Dict[str, Any], rules: Dict[str, Any]) -> List[Dict[str, Any]]:
    lim = rules["limits"]
    results: List[Dict[str, Any]] = []
    text = _all_text(content)
    lowered = text.lower()

    # 1. Structure
    missing = [
        k
        for k in ("description", "captions", "ad_concepts", "image_prompt")
        if not content.get(k)
    ]
    results.append(
        _check(
            "structure",
            not missing,
            f"missing: {missing}" if missing else "All required fields present",
        )
    )

    # 2. Description length
    desc = str(content.get("description", "")).strip()
    words = len(desc.split()) if desc else 0
    lo, hi = lim["description_words"]
    results.append(
        _check(
            "description_length",
            lo <= words <= hi,
            f"{words} words (allowed {lo}-{hi})",
        )
    )

    # 3. Caption limits
    bad = []
    for i, cap in enumerate(content.get("captions", []), 1):
        cap_str = str(cap)
        if len(cap_str) > lim["caption_chars"]:
            bad.append(f"caption {i}: {len(cap_str)}/{lim['caption_chars']} chars")
        if cap_str.count("#") > lim["max_hashtags"]:
            bad.append(f"caption {i}: {cap_str.count('#')}/{lim['max_hashtags']} hashtags")
        if cap_str.count("!") > lim["max_exclamations_per_caption"]:
            bad.append(
                f"caption {i}: {cap_str.count('!')}/{lim['max_exclamations_per_caption']} exclamations"
            )
    results.append(
        _check(
            "caption_limits",
            not bad,
            "; ".join(bad) if bad else "Length, hashtag & exclamation limits respected",
        )
    )

    # 4. Banned phrases
    hits = [p for p in rules["banned_phrases"] if _phrase_matches(p, lowered)]
    results.append(
        _check(
            "banned_phrases",
            not hits,
            f"flagged: {', '.join(hits)}" if hits else "No hype or banned phrases detected",
        )
    )

    # 5. Trademark / copyright risk
    marks = [
        m
        for m in rules["trademark_watchlist"]
        if re.search(rf"\b{re.escape(m.lower())}\b", lowered)
    ]
    results.append(
        _check(
            "trademark_risk",
            not marks,
            f"flagged: {', '.join(marks)}" if marks else "No trademark conflicts detected",
        )
    )

    # 6. Material accuracy: material words in output must be backed by product facts
    facts_lower = _product_fact_text(product).lower()
    invented = [
        m
        for m in rules["materials_vocab"]
        if re.search(rf"\b{re.escape(m.lower())}\b", lowered)
        and not re.search(rf"\b{re.escape(m.lower())}\b", facts_lower)
    ]
    results.append(
        _check(
            "material_accuracy",
            not invented,
            f"not in product facts: {invented}" if invented else "All cited materials verified against specs",
        )
    )

    # 7. Numbers match facts: every numeric token in copy must appear in product facts
    fact_blob = _product_fact_text(product)
    fact_numbers = set(re.findall(r"\d+(?:\.\d+)?", fact_blob))
    out_numbers = set(re.findall(r"\d+(?:\.\d+)?", text))
    extra = sorted(out_numbers - fact_numbers)
    results.append(
        _check(
            "numbers_match_facts",
            not extra,
            f"numbers not in facts: {extra}" if extra else "Numerical claims match product facts",
        )
    )

    # 8. Image prompt shouldn't ask for embedded text
    ip = str(content.get("image_prompt", "")).lower()
    text_match = re.search(r"\b(caption|logo text|with the words|slogan)\b", ip)
    results.append(
        _check(
            "image_prompt_no_text",
            not text_match,
            f"forbidden phrase: '{text_match.group(1)}'" if text_match else "No embedded text instructions detected",
        )
    )

    return results


def check_copy_snippet(text: str, product: Dict[str, Any], rules: Dict[str, Any]) -> Dict[str, Any]:
    """Evaluate a single custom copy snippet against brand rules and optional product facts."""
    lim = rules["limits"]
    stripped = text.strip()
    words = len(stripped.split()) if stripped else 0
    lowered = stripped.lower()
    lo, hi = lim["description_words"]

    banned_hits = [p for p in rules["banned_phrases"] if _phrase_matches(p, lowered)]
    trademark_hits = [
        m
        for m in rules["trademark_watchlist"]
        if re.search(rf"\b{re.escape(m.lower())}\b", lowered)
    ]

    facts_lower = _product_fact_text(product).lower()
    invented_materials = [
        m
        for m in rules["materials_vocab"]
        if re.search(rf"\b{re.escape(m.lower())}\b", lowered)
        and not re.search(rf"\b{re.escape(m.lower())}\b", facts_lower)
    ]

    fact_numbers = set(re.findall(r"\d+(?:\.\d+)?", _product_fact_text(product)))
    out_numbers = set(re.findall(r"\d+(?:\.\d+)?", stripped))
    unverified_numbers = sorted(out_numbers - fact_numbers)

    hashtag_count = stripped.count("#")
    exclamation_count = stripped.count("!")

    length_ok = lo <= words <= hi
    passed = (
        length_ok
        and not banned_hits
        and not trademark_hits
        and not invented_materials
        and not unverified_numbers
    )

    return {
        "passed": passed,
        "word_count": words,
        "allowed_words": [lo, hi],
        "length_ok": length_ok,
        "char_count": len(stripped),
        "caption_char_limit": lim["caption_chars"],
        "hashtag_count": hashtag_count,
        "max_hashtags": lim["max_hashtags"],
        "exclamation_count": exclamation_count,
        "max_exclamations": lim["max_exclamations_per_caption"],
        "banned_hits": banned_hits,
        "trademark_hits": trademark_hits,
        "invented_materials": invented_materials,
        "unverified_numbers": unverified_numbers,
    }


def summarize(results: List[Dict[str, Any]]) -> Dict[str, Any]:
    failed = [r for r in results if not r["passed"]]
    return {
        "passed": len(results) - len(failed),
        "failed": len(failed),
        "total": len(results),
        "needs_review": bool(failed),
    }

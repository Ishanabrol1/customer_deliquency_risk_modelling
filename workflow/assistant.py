"""Customer AI Assistant (Ctrl+I) & Customer Enquiry Concierge Bot."""
import json
import re
from typing import Any, Dict, List, Optional

from .llm import complete, detect_provider
from .quality_check import check_copy_snippet


def _product_summary(p: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": p.get("id"),
        "name": p.get("name"),
        "category": p.get("category"),
        "price_usd": p.get("price_usd"),
        "materials": p.get("materials", []),
        "colors": p.get("colors", []),
        "features": p.get("features", []),
    }


def _find_matching_products(
    query: str,
    catalog: List[Dict[str, Any]],
    current_product_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    q = query.lower()
    scored: List[tuple[int, Dict[str, Any]]] = []

    price_cap_match = re.search(r"(?:under|below|less than|<)\s*\$?\s*(\d+)", q)
    price_cap = float(price_cap_match.group(1)) if price_cap_match else None

    tokens = [t for t in re.findall(r"[a-z0-9]+", q) if len(t) >= 3]
    for prod in catalog:
        score = 0
        if price_cap is not None and float(prod.get("price_usd", 9999)) <= price_cap:
            score += 4
        blob = " ".join(
            [
                str(prod.get("id", "")),
                str(prod.get("name", "")),
                str(prod.get("category", "")),
                " ".join(prod.get("materials", [])),
                " ".join(prod.get("colors", [])),
                " ".join(prod.get("features", [])),
            ]
        ).lower()
        for tok in tokens:
            if tok in blob:
                score += 2
        if prod.get("name", "").lower() in q or prod.get("id", "").lower() in q:
            score += 6
        if current_product_id and prod.get("id") == current_product_id:
            score += 1
        if score > 0:
            scored.append((score, prod))

    scored.sort(key=lambda item: item[0], reverse=True)
    return [item[1] for item in scored[:3]]


def _deterministic_enquiry_reply(
    message: str,
    catalog: List[Dict[str, Any]],
    rules: Dict[str, Any],
    current_product_id: Optional[str] = None,
) -> Dict[str, Any]:
    q = message.lower().strip()
    matched = _find_matching_products(q, catalog, current_product_id)
    active = (
        next((p for p in catalog if p["id"] == current_product_id), None)
        or (matched[0] if matched else (catalog[0] if catalog else None))
    )

    # 1. Budget / price query
    price_cap_match = re.search(r"(?:under|below|less than|<)\s*\$?\s*(\d+)", q)
    if price_cap_match:
        cap = float(price_cap_match.group(1))
        under = [p for p in catalog if float(p.get("price_usd", 9999)) <= cap]
        if under:
            items_txt = "; ".join(
                f"{p['name']} (${p['price_usd']} — {', '.join(p.get('materials', []))})"
                for p in under
            )
            return {
                "reply": f"Here are our items at or under ${int(cap)}: {items_txt}. Click any item below to view full specs.",
                "matched_products": [_product_summary(p) for p in under],
                "suggested_prompts": [
                    f"What colors does {under[0]['name']} come in?",
                    "Tell me about care & materials",
                    "What is your return & quality policy?",
                ],
                "provider": "catalog-concierge",
            }
        return {
            "reply": f"None of our current catalog items are under ${int(cap)}. Our prices currently start at ${min(p['price_usd'] for p in catalog)}.",
            "matched_products": [],
            "suggested_prompts": ["Show all products", "What is the most affordable item?"],
            "provider": "catalog-concierge",
        }

    # 2. Material enquiry
    known_mats = set(rules.get("materials_vocab", []))
    mentioned_mats = [m for m in known_mats if re.search(rf"\b{re.escape(m)}\b", q)]
    if mentioned_mats or any(k in q for k in ("material", "fabric", "made of", "vegan", "care")):
        if mentioned_mats:
            mat_matches = [
                p
                for p in catalog
                if any(
                    re.search(rf"\b{re.escape(m)}\b", " ".join(p.get("materials", [])).lower())
                    for m in mentioned_mats
                )
            ]
            if mat_matches:
                details = "; ".join(
                    f"{p['name']} (${p['price_usd']}, materials: {', '.join(p['materials'])})"
                    for p in mat_matches
                )
                return {
                    "reply": f"Products featuring {' / '.join(mentioned_mats)}: {details}. All materials are verified against our Aurelia Atelier product specifications.",
                    "matched_products": [_product_summary(p) for p in mat_matches],
                    "suggested_prompts": [
                        f"What features does {mat_matches[0]['name']} have?",
                        "Show items under $100",
                    ],
                    "provider": "catalog-concierge",
                }
            return {
                "reply": f"We do not currently carry products made with {', '.join(mentioned_mats)}. Our current catalog uses: {', '.join(sorted({m for p in catalog for m in p.get('materials', [])}))}.",
                "matched_products": [],
                "suggested_prompts": ["Show leather products", "Show silk products", "Show suede products"],
                "provider": "catalog-concierge",
            }
        if active:
            return {
                "reply": f"{active['name']} is crafted from {', '.join(active.get('materials', []))}. Across our full catalog we use: {', '.join(sorted({m for p in catalog for m in p.get('materials', [])}))}.",
                "matched_products": [_product_summary(active)],
                "suggested_prompts": ["Search by leather", "Search by silk", "Does the tote fit a 13-inch laptop?"],
                "provider": "catalog-concierge",
            }

    # 3. Shipping / Returns / Policy / Compliance enquiry
    if any(k in q for k in ("return", "refund", "shipping", "delivery", "warranty", "exchange", "policy", "compliance")):
        return {
            "reply": (
                f"Aurelia Atelier verifies every product listing through an 8-point compliance check "
                f"(material accuracy, factual numbers, and zero misleading hype). "
                f"For order enquiries on any item in our catalog, share the product ID (e.g. #{active['id'] if active else 'tote-001'}) "
                f"or ask about sizing, materials, and colorways directly here."
            ),
            "matched_products": [_product_summary(active)] if active else [],
            "suggested_prompts": [
                "Does the tote fit a 13-inch laptop?",
                "What size is the silk scarf?",
                "What heel height is the Isla sandal?",
            ],
            "provider": "catalog-concierge",
        }

    # 4. Feature / Product-specific enquiry
    if active and (matched or any(k in q for k in ("price", "cost", "color", "colour", "size", "fit", "laptop", "heel", "feature", "detail", "spec"))):
        return {
            "reply": (
                f"{active['name']} (#{active['id']}) is priced at ${active['price_usd']}. "
                f"Materials: {', '.join(active.get('materials', []))}. "
                f"Colors: {', '.join(active.get('colors', []))}. "
                f"Key specs: {', '.join(active.get('features', []))}."
            ),
            "matched_products": [_product_summary(active)],
            "suggested_prompts": [
                "Show items under $100",
                "Which products use silk?",
                "What colors are available?",
            ],
            "provider": "catalog-concierge",
        }

    # 5. General greeting / catalog overview
    overview = "; ".join(f"{p['name']} (${p['price_usd']})" for p in catalog)
    return {
        "reply": (
            f"Welcome to Aurelia Atelier Support! I can answer questions about our products, "
            f"materials, sizing, colors, and pricing. Current catalog: {overview}. "
            f"Ask me anything or click a quick enquiry below."
        ),
        "matched_products": [_product_summary(p) for p in catalog[:3]],
        "suggested_prompts": [
            "Does the tote fit a 13-inch laptop?",
            "Which products use silk or suede?",
            "Show items under $100",
        ],
        "provider": "catalog-concierge",
    }


def answer_customer_enquiry(
    message: str,
    catalog: List[Dict[str, Any]],
    rules: Dict[str, Any],
    current_product_id: Optional[str] = None,
) -> Dict[str, Any]:
    provider = detect_provider()
    if provider != "dry-run":
        try:
            system = (
                "You are Aurelia Atelier's helpful customer concierge bot. "
                "Answer customer enquiries concisely using ONLY the verified catalog JSON provided. "
                "Never invent materials, dimensions, or prices. Return valid JSON: "
                '{"reply": "...", "matched_ids": ["..."], "suggested_prompts": ["..."]}.'
            )
            user = json.dumps(
                {
                    "customer_enquiry": message,
                    "active_product_id": current_product_id,
                    "catalog": [_product_summary(p) for p in catalog],
                },
                indent=2,
            )
            raw = complete(system, user, dry_run=False)
            parsed = json.loads(raw[raw.find("{") : raw.rfind("}") + 1])
            matched_ids = set(parsed.get("matched_ids") or [])
            matched = [_product_summary(p) for p in catalog if p["id"] in matched_ids]
            return {
                "reply": str(parsed.get("reply") or "").strip(),
                "matched_products": matched,
                "suggested_prompts": [str(s) for s in (parsed.get("suggested_prompts") or [])][:3],
                "provider": provider,
            }
        except Exception:
            pass

    return _deterministic_enquiry_reply(message, catalog, rules, current_product_id)


def run_customer_ai_assist(
    prompt: str,
    catalog: List[Dict[str, Any]],
    rules: Dict[str, Any],
    product_id: Optional[str] = None,
    mode: str = "assist",
) -> Dict[str, Any]:
    product = (
        next((p for p in catalog if p["id"] == product_id), None)
        or (catalog[0] if catalog else {})
    )
    provider = detect_provider()

    if mode == "draft" and product:
        mats = " and ".join(product.get("materials", [])[:2]) or "refined materials"
        cols = " and ".join(product.get("colors", [])[:2])
        feats = " and ".join(product.get("features", [])[:2])
        draft = (
            f"The {product['name']} combines {mats} in a versatile design made for daily wear. "
            f"{f'Available in {cols}, it' if cols else 'It'} offers thoughtful touches including "
            f"{feats or 'balanced proportions'} at ${product.get('price_usd', '')}. "
            f"Tailored for customers seeking dependable everyday elegance without unnecessary bulk."
        ).strip()

        if provider != "dry-run":
            try:
                system = (
                    "You are Aurelia Atelier's AI assistant. Follow brand rules strictly "
                    "(40-90 words, no banned hype phrases, no trademarks, only factual materials/numbers). "
                    "Return ONLY the revised text."
                )
                user = f"Product facts: {json.dumps(_product_summary(product))}\nInstruction: {prompt}"
                draft = complete(system, user, product=product, dry_run=False).strip()
            except Exception:
                pass

        qa = check_copy_snippet(draft, product, rules)
        return {
            "mode": "draft",
            "result_text": draft,
            "qa": qa,
            "product": _product_summary(product),
            "provider": provider,
        }

    # Default: answer customer / user prompt via concierge
    enquiry = answer_customer_enquiry(prompt, catalog, rules, current_product_id=product.get("id"))
    return {
        "mode": "enquiry",
        "result_text": enquiry["reply"],
        "matched_products": enquiry["matched_products"],
        "suggested_prompts": enquiry["suggested_prompts"],
        "provider": enquiry["provider"],
    }

"""LLM call wrapper supporting Anthropic, OpenAI, local Ollama, and dry-run mode."""
import json
import logging
import os
import time
import urllib.error
import urllib.request
from typing import Any, Callable, Dict, Optional

logger = logging.getLogger("aurelia.llm")

DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-4-5"
DEFAULT_OPENAI_MODEL = "gpt-4o-mini"
DEFAULT_OLLAMA_MODEL = "qwen2.5:3b"


def _is_real_key(val: Optional[str]) -> bool:
    if not val:
        return False
    cleaned = val.strip()
    lowered = cleaned.lower()
    return bool(cleaned) and "your_" not in lowered and "replace" not in lowered


def detect_provider() -> str:
    """Return active LLM provider ('anthropic', 'openai', 'ollama', or 'dry-run')."""
    if _is_real_key(os.getenv("ANTHROPIC_API_KEY")):
        return "anthropic"
    if _is_real_key(os.getenv("OPENAI_API_KEY")):
        return "openai"
    if os.getenv("OLLAMA_BASE_URL", "").strip():
        return "ollama"
    return "dry-run"


def _dry_run_response(product: Dict[str, Any]) -> str:
    """Generate deterministic, fact-grounded dry-run copy using the product's actual specs."""
    name = product.get("name", "Signature Piece")
    materials = product.get("materials") or []
    colors = product.get("colors") or []
    features = product.get("features") or []
    price = product.get("price_usd")

    mat_phrase = (
        " and ".join(materials[:2]) if materials else "carefully selected finishes"
    )
    color_phrase = (
        f" Available in {' and '.join(colors[:2])}," if colors else ""
    )
    feat_phrase = (
        f" Thoughtful details like {' and '.join(features[:2])} make daily use effortless."
        if features
        else ""
    )
    price_phrase = f" Priced at ${price}." if price is not None else ""

    description = (
        f"The {name} brings together {mat_phrase} in a clean, practical silhouette built for "
        f"everyday wear.{color_phrase} it pairs easily with both weekday tailoring and relaxed "
        f"weekend outfits.{feat_phrase} Designed with lasting care and understated balance, it "
        f"keeps essentials organized without unnecessary bulk.{price_phrase}"
    )

    tag = "".join(ch for ch in name.split()[0].lower() if ch.isalnum()) or "atelier"
    captions = [
        f"Meet the {name}. Crafted with {mat_phrase} for effortless daily style. #newin #{tag}",
        f"Clean lines and practical details in the {name}.{color_phrase.lower()} #everyday #atelier",
        f"Built for real routines: {name}. #{tag} #minimalstyle",
    ]
    ad_concepts = [
        f"Morning routine spotlight: picking up the {name} by the doorway, highlighting {mat_phrase}.",
        f"Close-up natural-light detail shots of the {name} showing everyday versatility.",
    ]
    image_prompt = (
        f"Studio product photograph of the {name} crafted from {mat_phrase} on a neutral linen "
        "background, soft directional window light, minimal styling, crisp focus, no text."
    )

    return json.dumps(
        {
            "description": description,
            "captions": captions,
            "ad_concepts": ad_concepts,
            "image_prompt": image_prompt,
        }
    )


def _call_anthropic(system: str, user: str) -> str:
    from anthropic import Anthropic  # imported lazily so --dry-run needs no SDK

    client = Anthropic(api_key=os.getenv("ANTHROPIC_API_KEY", "").strip())
    model = os.getenv("LLM_MODEL", DEFAULT_ANTHROPIC_MODEL).strip() or DEFAULT_ANTHROPIC_MODEL
    resp = client.messages.create(
        model=model,
        max_tokens=1200,
        system=system,
        messages=[{"role": "user", "content": user}],
    )
    return "".join(block.text for block in resp.content if block.type == "text")


def _call_openai(system: str, user: str) -> str:
    from openai import OpenAI

    client = OpenAI(api_key=os.getenv("OPENAI_API_KEY", "").strip())
    env_model = os.getenv("LLM_MODEL", "").strip()
    model = (
        env_model
        if env_model and not env_model.startswith("claude")
        else DEFAULT_OPENAI_MODEL
    )
    resp = client.chat.completions.create(
        model=model,
        max_tokens=1200,
        messages=[
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
    )
    return resp.choices[0].message.content or ""


def _call_ollama(system: str, user: str) -> str:
    base = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
    model = os.getenv("OLLAMA_MODEL", DEFAULT_OLLAMA_MODEL).strip() or DEFAULT_OLLAMA_MODEL
    payload = json.dumps(
        {
            "model": model,
            "stream": False,
            "format": "json",
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        f"{base}/api/chat",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    is_loopback = any(h in base for h in ("127.0.0.1", "localhost", "[::1]"))
    opener = (
        urllib.request.build_opener(urllib.request.ProxyHandler({}))
        if is_loopback
        else urllib.request.build_opener()
    )
    with opener.open(req, timeout=120) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data.get("message", {}).get("content", "")


def _with_retry(fn: Callable[[], str], max_retries: int = 2) -> str:
    last_exc: Optional[Exception] = None
    for attempt in range(max_retries + 1):
        try:
            return fn()
        except urllib.error.HTTPError as exc:
            last_exc = exc
            if exc.code not in (429, 500, 502, 503, 504) or attempt == max_retries:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
            last_exc = exc
            if attempt == max_retries:
                raise
        except Exception as exc:
            status = getattr(exc, "status_code", None)
            last_exc = exc
            if status not in (429, 500, 502, 503, 504) or attempt == max_retries:
                raise
        delay = 0.5 * (2**attempt)
        logger.warning("Transient LLM error (%s); retrying in %.1fs", last_exc, delay)
        time.sleep(delay)
    raise last_exc  # pragma: no cover


def complete(
    system: str,
    user: str,
    product: Optional[Dict[str, Any]] = None,
    product_name: str = "",
    dry_run: bool = False,
) -> str:
    if dry_run:
        return _dry_run_response(product or {"name": product_name or "Product"})

    provider = detect_provider()
    if provider == "anthropic":
        return _with_retry(lambda: _call_anthropic(system, user))
    if provider == "openai":
        return _with_retry(lambda: _call_openai(system, user))
    if provider == "ollama":
        return _with_retry(lambda: _call_ollama(system, user))

    raise RuntimeError(
        "No valid LLM provider configured. Set ANTHROPIC_API_KEY, OPENAI_API_KEY, "
        "or OLLAMA_BASE_URL in .env, or use --dry-run."
    )

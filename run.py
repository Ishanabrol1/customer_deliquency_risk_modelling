"""CLI: generate content for each product, run quality checks, save outputs.

Examples:
    python run.py --dry-run                 # no API keys needed
    python run.py                           # real LLM calls (Anthropic / OpenAI / Ollama)
    python run.py --images                  # also generate images
    python run.py --product tote-001
"""
import argparse
import json
from pathlib import Path

from dotenv import load_dotenv

from workflow.generate import generate_content, load_json
from workflow.image_gen import generate_image
from workflow.llm import detect_provider
from workflow.quality_check import run_checks, summarize

OUT = Path(__file__).parent / "outputs"


def run_pipeline(dry_run: bool = False, images: bool = False, product_id: str | None = None) -> dict:
    load_dotenv()

    provider = "dry-run" if dry_run else detect_provider()
    if not dry_run and provider == "dry-run":
        print("Note: No valid LLM API key or Ollama URL found in .env; running in --dry-run mode.\n")
        dry_run = True

    products = load_json("data/products.json")
    rules = load_json("data/brand_rules.json")
    if product_id:
        products = [p for p in products if p["id"] == product_id]
        if not products:
            raise ValueError(f"No product with id {product_id}")

    OUT.mkdir(exist_ok=True)
    rows = []
    records = []

    for p in products:
        print(f"[{p['id']}] {p['name']} ({provider})")
        try:
            content = generate_content(p, rules, dry_run=dry_run)
        except Exception as e:
            print(f"  ! generation failed: {e}")
            rows.append((p["id"], p["name"], "generation failed", str(e)))
            continue

        results = run_checks(content, p, rules)
        summary = summarize(results)
        record = {
            "product": p,
            "content": content,
            "checks": results,
            "summary": summary,
            "provider": provider,
        }
        (OUT / f"{p['id']}.json").write_text(json.dumps(record, indent=2), encoding="utf-8")
        records.append(record)

        if images and not dry_run:
            generate_image(content["image_prompt"], OUT / f"{p['id']}.png")

        failed = [r["check"] for r in results if not r["passed"]]
        status = "OK" if not failed else "REVIEW"
        print(f"  checks: {summary['passed']} passed, {summary['failed']} failed -> {status}")
        rows.append((p["id"], p["name"], status, ", ".join(failed)))

    lines = ["# Run summary", "", "| Product | Name | Status | Failed checks |", "|---|---|---|---|"]
    lines += [f"| {a} | {b} | {c} | {d or '-'} |" for a, b, c, d in rows]
    (OUT / "summary.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    (OUT / "summary.json").write_text(
        json.dumps(
            {
                "provider": provider,
                "total_products": len(records),
                "total_checks": sum(r["summary"]["passed"] + r["summary"]["failed"] for r in records),
                "passed_checks": sum(r["summary"]["passed"] for r in records),
                "results": [
                    {
                        "id": a,
                        "name": b,
                        "status": c,
                        "failed_checks": d.split(", ") if d else [],
                    }
                    for a, b, c, d in rows
                ],
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"\nSaved outputs to {OUT}/")
    return {"provider": provider, "records": records}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="use deterministic compliant stub, no API calls")
    ap.add_argument("--images", action="store_true", help="also generate images")
    ap.add_argument("--product", help="only run this product id")
    args = ap.parse_args()

    try:
        run_pipeline(dry_run=args.dry_run, images=args.images, product_id=args.product)
    except ValueError as exc:
        raise SystemExit(str(exc))


if __name__ == "__main__":
    main()

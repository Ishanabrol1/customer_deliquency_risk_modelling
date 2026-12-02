# Prompt & Provider Benchmark Log — Aurelia Commerce AI

This log tracks observed outputs, QA pass rates, latency, and engineering fixes across modes (`--dry-run` deterministic baseline vs. live local `Ollama qwen2.5:3b`).

---

## Experiment 1 — Deterministic Baseline (`python run.py --dry-run`)

- **Configuration**: Fact-grounded deterministic generator (`--dry-run`), zero external API calls.
- **Total Products**: 3 (`tote-001`, `sandal-002`, `scarf-003`)
- **Total Quality Checks**: **24 / 24 passed (100.0%)**
- **Total Pipeline Latency**: **10.7 ms**
  - `tote-001` (Marlowe Leather Tote): `8/8` (`OK`, `3.3 ms`)
  - `sandal-002` (Isla Block-Heel Sandal): `8/8` (`OK`, `1.7 ms`)
  - `scarf-003` (Aria Printed Silk Scarf): `8/8` (`OK`, `2.0 ms`)
- **Conclusion**: Establishes repeatable 100% compliant baseline copy for static/demo deployments and CI regression checks.

---

## Experiment 2 — Local On-Prem Inference (`Ollama qwen2.5:3b`, CPU)

- **Configuration**: `OLLAMA_BASE_URL=http://127.0.0.1:11434`, `OLLAMA_MODEL=qwen2.5:3b`, JSON output mode (`"format": "json"`).
- **Total Products**: 3 (`tote-001`, `sandal-002`, `scarf-003`)
- **Total Quality Checks**: **22 / 24 passed (91.7%)**
- **Total Pipeline Latency**: **166,113.5 ms** (~166.1 s total across 3 products on CPU)
  - `tote-001` (Marlowe Leather Tote): `8/8` (`OK`, `64,792.1 ms`)
  - `sandal-002` (Isla Block-Heel Sandal): `7/8` (`REVIEW`, `59,471.6 ms`) — failed `description_length` (`36 words (allowed 40-90)`)
  - `scarf-003` (Aria Printed Silk Scarf): `7/8` (`REVIEW`, `41,843.9 ms`) — failed `description_length` (`36 words (allowed 40-90)`)

---

## Provider Comparison

| Provider / Mode | Passed Checks | Ready Products | Total Latency | Observed Weaknesses |
|---|---|---|---|---|
| `--dry-run` (deterministic) | 24 / 24 (100.0%) | 3 / 3 | 10.7 ms | Fixed phrasing structure |
| `ollama` (`qwen2.5:3b`, CPU) | 22 / 24 (91.7%) | 1 / 3 (`tote-001`) | 166,113.5 ms | Compact 3B model slightly under-wrote description word floor (`36` vs `40-90` words) on 2/3 items |

---

## Real Failure Cases & Fixes Applied

1. **System HTTP Proxy Breaking Loopback Ollama Requests**:
   - **Symptom**: Initial `ollama` benchmark failed immediately with `HTTP Error 400: Direct IP access is not allowed` (~24 ms) because `urllib.request.urlopen` routed `http://127.0.0.1:11434` through the OS `HTTP_PROXY`.
   - **Fix**: Updated `workflow/llm.py` (`_call_ollama`) and `workflow/plugins.py` (`_run_local_ollama_probe`) to use `urllib.request.build_opener(urllib.request.ProxyHandler({}))` for loopback hosts (`127.0.0.1`, `localhost`, `[::1]`).
2. **Word-Count Underflow on Small Quantized Models (`qwen2.5:3b`)**:
   - **Symptom**: `sandal-002` and `scarf-003` produced clean JSON, accurate materials, zero banned phrases, and valid captions/prompts, but scored `36 words` (`4` words below the `40-90` word policy).
   - **Mitigation**: Automated 8-point QA reliably marks those records `NEEDS_REVIEW` (`REVIEW`) rather than publishing short descriptions silently, allowing one-click regeneration or manual refinement in the UI.

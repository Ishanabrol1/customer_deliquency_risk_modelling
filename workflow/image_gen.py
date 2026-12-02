"""Optional image generation using the OpenAI Images API.

Skipped cleanly if OPENAI_API_KEY is not set. Swap this file out to use any
other image tool; the rest of the pipeline only needs a prompt in and a file out.
"""
import base64
import logging
import os
from pathlib import Path

logger = logging.getLogger("aurelia.image_gen")


def generate_image(prompt: str, out_path: Path) -> bool:
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key or "your_" in api_key.lower() or "replace" in api_key.lower():
        logger.info("image skipped (OPENAI_API_KEY not configured)")
        return False

    try:
        from openai import OpenAI

        client = OpenAI(api_key=api_key)
        result = client.images.generate(
            model=os.getenv("IMAGE_MODEL", "gpt-image-1"),
            prompt=prompt,
            size="1024x1024",
        )
        out_path.write_bytes(base64.b64decode(result.data[0].b64_json))
        return True
    except Exception as exc:
        logger.warning("image generation failed (%s); skipping", exc)
        return False

#!/usr/bin/env python3
"""Generate a pool of minimalist icon candidates via an OpenAI-compatible endpoint.

Uses raw HTTP (no openai SDK dependency). Writes PNGs and appends a JSONL manifest
with unique IDs for selection.
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import json
import os
import sys
import time
import uuid
import urllib.error
import urllib.request
from pathlib import Path
from typing import Iterable, List, Optional

DEFAULT_MODEL = "zimage"
DEFAULT_SIZE = "1024x1024"
DEFAULT_QUALITY = "high"
DEFAULT_BACKGROUND = "transparent"
DEFAULT_OUTPUT_FORMAT = "png"
FAST_SIZE = "512x512"
DEFAULT_COUNT = 6
DEFAULT_OUT_DIR = "output/imagegen/icon-pool"
DEFAULT_MANIFEST = "pool.jsonl"

DEFAULT_PROMPT = (
    "Trademark-level minimalist icon: a simple, abstract privacy guardian glyph "
    "made from 2–3 bold geometric shapes. Flat vector mark, crisp edges, "
    "centered and symmetrical, thick strokes, strong silhouette, optimized for 16–128px "
    "readability, generous padding. Colorful palette: charcoal core with warm sepia "
    "plus one vivid accent (teal or amber). Transparent background. "
    "No text, no numbers, no watermark, no gradients, no shadows, no photorealism. "
    "Avoid: any eye or lens motifs, detailed robot body, human face, tiny linework, clutter."
)


def _die(message: str) -> None:
    print(f"Error: {message}", file=sys.stderr)
    raise SystemExit(1)


def _post_json(url: str, payload: dict, api_key: Optional[str]) -> dict:
    body = json.dumps(payload).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            raw = resp.read()
    except urllib.error.HTTPError as exc:
        try:
            detail = exc.read().decode("utf-8", errors="replace")
        except Exception:
            detail = str(exc)
        _die(f"HTTP {exc.code} from {url}: {detail}")
    except Exception as exc:
        _die(f"Request failed: {exc}")
    try:
        return json.loads(raw.decode("utf-8"))
    except Exception as exc:
        _die(f"Invalid JSON response: {exc}")
    return {}


def _chunked(total: int, chunk_size: int) -> Iterable[int]:
    remaining = total
    while remaining > 0:
        step = min(remaining, chunk_size)
        yield step
        remaining -= step


def _now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


def _write_manifest_line(path: Path, record: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=True) + "\n")


def _decode_and_write(image_b64: str, out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(base64.b64decode(image_b64))


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate a pool of icon candidates")
    parser.add_argument("--prompt", default=DEFAULT_PROMPT)
    parser.add_argument("--prompt-file")
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--count", type=int, default=DEFAULT_COUNT)
    parser.add_argument("--size", default=DEFAULT_SIZE)
    parser.add_argument("--quality", default=DEFAULT_QUALITY)
    parser.add_argument("--background", default=DEFAULT_BACKGROUND)
    parser.add_argument("--output-format", default=DEFAULT_OUTPUT_FORMAT)
    parser.add_argument("--out-dir", default=DEFAULT_OUT_DIR)
    parser.add_argument("--manifest", default=DEFAULT_MANIFEST)
    parser.add_argument("--base-url")
    parser.add_argument("--api-key")
    parser.add_argument(
        "--fast",
        action="store_true",
        help="Speed-optimized shortcut (sets size to 512x512 and quality=low when compat=openai).",
    )
    parser.add_argument(
        "--compat",
        choices=["simple", "openai"],
        default="simple",
        help="Payload shape: simple sends only model/prompt/n/size; openai adds quality/background/output_format.",
    )
    parser.add_argument("--sleep", type=float, default=0.0, help="Sleep between requests (seconds)")
    parser.add_argument("--dry-run", action="store_true")

    args = parser.parse_args()

    if args.count < 1:
        _die("--count must be >= 1")

    if args.fast:
        args.size = FAST_SIZE
        if args.compat == "openai":
            args.quality = "low"

    prompt = args.prompt
    if args.prompt_file:
        prompt = Path(args.prompt_file).read_text(encoding="utf-8").strip()

    base_url = args.base_url or os.getenv("OPENAI_BASE_URL") or "https://api.openai.com/v1"
    api_key = args.api_key or os.getenv("OPENAI_API_KEY")

    if args.dry_run:
        payload = {
            "model": args.model,
            "prompt": prompt,
            "n": min(args.count, 10),
            "size": args.size,
        }
        if args.compat == "openai":
            payload["quality"] = args.quality
            payload["background"] = args.background
            payload["output_format"] = args.output_format
        print(json.dumps(payload, indent=2))
        return 0

    endpoint = base_url.rstrip("/") + "/images/generations"

    out_dir = Path(args.out_dir)
    manifest_path = out_dir / args.manifest

    total_written = 0
    for batch_n in _chunked(args.count, 10):
        payload = {
            "model": args.model,
            "prompt": prompt,
            "n": batch_n,
            "size": args.size,
        }
        if args.compat == "openai":
            payload["quality"] = args.quality
            payload["background"] = args.background
            payload["output_format"] = args.output_format

        result = _post_json(endpoint, payload, api_key)
        data = result.get("data") or []
        if not isinstance(data, list) or not data:
            _die(f"No image data returned from {endpoint}")

        for item in data:
            if "b64_json" not in item:
                _die("Response items missing 'b64_json'.")
            icon_id = uuid.uuid4().hex[:10]
            filename = f"icon_{icon_id}.{args.output_format}"
            out_path = out_dir / filename
            _decode_and_write(item["b64_json"], out_path)

            record = {
                "id": icon_id,
                "file": str(out_path),
                "model": args.model,
                "size": args.size,
                "quality": args.quality,
                "background": args.background if args.compat == "openai" else None,
                "output_format": args.output_format if args.compat == "openai" else None,
                "prompt": prompt,
                "created_at": _now_iso(),
            }
            _write_manifest_line(manifest_path, record)
            total_written += 1
            print(f"Wrote {out_path} (id={icon_id})")

        if args.sleep > 0:
            time.sleep(args.sleep)

    print(f"Generated {total_written} icon(s). Manifest: {manifest_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

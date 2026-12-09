# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = [
#   "onnx==1.23.2",
#   "onnxruntime==1.23.2",
#   "sympy",
#   "packaging",
#   "coloredlogs",
#   "numpy>=2,<3",
# ]
# ///
"""Convert rembg's fp32 ISNet (general use) to fp16 for the bundled model.

Usage:
    uv run scripts/models/convert-isnet.py [--out-dir .cache/models]

Downloads rembg's `isnet-general-use.onnx` (Apache-2.0, upstream xuebinqin/DIS),
verifies its SHA-256, converts weights and activations to fp16 with onnxruntime's converter while keeping the
graph inputs/outputs float32 (`keep_io_types=True`), and prints the SHA-256 of
the result. The output is uploaded once as an asset of the `models-v1` GitHub
release; `scripts/fetch-models.ts` then downloads and verifies it.
"""

from __future__ import annotations

import argparse
import hashlib
import sys
import urllib.request
from pathlib import Path

import warnings

import onnx
from onnxruntime.transformers.float16 import convert_float_to_float16

SOURCE_URL = "https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx"
SOURCE_SHA256 = "60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a"
FP32_NAME = "isnet-general-use.onnx"
FP16_NAME = "isnet-general-use-fp16.onnx"


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch_fp32(out_dir: Path) -> Path:
    dest = out_dir / FP32_NAME
    if dest.exists() and sha256(dest) == SOURCE_SHA256:
        print(f"fp32 model cached: {dest}")
        return dest
    print(f"downloading {SOURCE_URL}")
    tmp = dest.with_suffix(".part")
    urllib.request.urlretrieve(SOURCE_URL, tmp)
    digest = sha256(tmp)
    if digest != SOURCE_SHA256:
        tmp.unlink()
        sys.exit(f"SHA-256 mismatch for fp32 model: got {digest}, expected {SOURCE_SHA256}")
    tmp.rename(dest)
    return dest


def topo_sort(graph: onnx.GraphProto) -> None:
    """Sort nodes topologically; the converter appends its input casts at the end."""
    available = {i.name for i in graph.input} | {i.name for i in graph.initializer} | {""}
    pending = list(graph.node)
    ordered: list[onnx.NodeProto] = []
    while pending:
        ready = [n for n in pending if all(i in available for i in n.input)]
        if not ready:
            sys.exit("graph has a cycle or a dangling input")
        for n in ready:
            ordered.append(n)
            available.update(n.output)
        done = {id(n) for n in ready}
        pending = [n for n in pending if id(n) not in done]
    del graph.node[:]
    graph.node.extend(ordered)


def main() -> None:
    warnings.filterwarnings("ignore")
    parser = argparse.ArgumentParser()
    parser.add_argument("--out-dir", type=Path, default=Path(".cache/models"))
    args = parser.parse_args()
    args.out_dir.mkdir(parents=True, exist_ok=True)

    src = fetch_fp32(args.out_dir)
    model = onnx.load(str(src))
    model16 = convert_float_to_float16(model, keep_io_types=True)
    topo_sort(model16.graph)
    onnx.checker.check_model(model16)
    dest = args.out_dir / FP16_NAME
    onnx.save(model16, str(dest))

    print(f"fp16 model: {dest} ({dest.stat().st_size} bytes)")
    print(f"sha256: {sha256(dest)}")


if __name__ == "__main__":
    main()

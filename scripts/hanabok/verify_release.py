"""Read-only verification of local release assets against independent tag evidence."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re
import sys
import tarfile
import zlib

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
KEYS = {"office": "office", "erp": "approval-erp", "members": "members"}
SCHEMA = json.loads((ROOT / "schemas/release-manifest.schema.json").read_text("utf8"))
VALIDATOR = Draft202012Validator(SCHEMA)


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def unique_object(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), "duplicate JSON key")
    return obj


def read_object(stream):
    raw = stream.read(1024 * 1024 + 1)
    require(len(raw) <= 1024 * 1024, "JSON too large")
    obj = json.loads(raw.decode("utf8"), object_pairs_hook=unique_object)
    require(isinstance(obj, dict), "expected JSON object")
    return obj


def contract_hash(root=ROOT):
    digest = hashlib.sha256()
    for name in ("contracts/v1/ports.ts", "contracts/v1/routes.json"):
        data = (root / name).read_bytes().replace(b"\r\n", b"\n")
        digest.update(name.encode() + b"\0" + str(len(data)).encode() + b"\0" + data)
    return digest.hexdigest()


RUNTIME = {
    "react", "react-dom", "lucide-react", "exceljs", "jszip", "crc-32", "docx",
    "dompurify", "fflate", "pdf-lib", "pptxgenjs", "saxes", "@rhwp/core", "@rhwp/editor",
    "@betteroffice/fonts", "@betteroffice/docx-i18n", "@betteroffice/docx-react",
    "@betteroffice/pptx-i18n", "@betteroffice/pptx-react", "@betteroffice/xlsx-i18n",
    "@betteroffice/xlsx-react",
}
LEGACY_OFFICE = "d5b99abcbb3739d4c92f15d6c66a9ab2653330bef796afcc20dcc8354e529b11"


def inspect_package(stream, package, version, *, legacy=False):
    seen = set()
    required = {"package/package.json", "package/dist/index.js"}
    total = 0
    with tarfile.open(fileobj=stream, mode="r|") as archive:
        for item in archive:
            name = item.name
            parts = name.split("/")
            require(item.isfile() and parts[0] == "package" and len(parts) >= 2,
                    "invalid archive entry")
            require(all(p and not p.startswith(".") and not p.endswith((" ", "."))
                        and p.lower() not in ("node_modules", "demo", "dist-demo", "functions")
                        and "\\" not in p and ":" not in p for p in parts), "unsafe path")
            require(parts[1:] in (["package.json"], ["README.md"], ["LICENSE"])
                    or (parts[1] == "dist" and len(parts) > 2), "unexpected package file")
            total += item.size
            require(0 <= item.size and total <= 256 * 1024**2 and len(seen) < 10000,
                    "package limits exceeded")
            require(name.casefold() not in seen, "duplicate file")
            seen.add(name.casefold())
            required.discard(name)
            if parts[1] == "dist":
                require(name.endswith((".js", ".d.ts", ".css", ".otf", ".wasm")),
                        "unexpected distribution file")
                if name.endswith(".js"):
                    code = archive.extractfile(item).read()
                    require(not re.search(rb"""firebaseapp\.com|firestore\.googleapis\.com|["']@?firebase[/\"']""",
                                          code, re.I), "embedded Firebase access")
                    require(legacy or not re.search(rb"(?:indexedDB|localStorage)\s*(?:\?\.|\.|\[)", code, re.I),
                            "embedded local persistence")
            if name == "package/package.json":
                meta = read_object(archive.extractfile(item))
                require(meta.get("name") == package and meta.get("version") == version,
                        "package identity mismatch")
                for group in ("dependencies", "peerDependencies", "optionalDependencies"):
                    deps = meta.get(group, {})
                    require(isinstance(deps, dict) and all(
                        key in RUNTIME and isinstance(spec, str)
                        and re.fullmatch(r"[0-9.x~^| <>=*]+", spec)
                        for key, spec in deps.items()), "unapproved runtime dependency")
                scripts = meta.get("scripts", {})
                require(isinstance(scripts, dict) and not
                        {"preinstall", "install", "postinstall"}.intersection(scripts),
                        "install hook")
    require(not required, "missing package file")


def numbers(value):
    return tuple(map(int, value.split(".")))


def verify(manifest, asset, *, product, repository, tag, commit, root=ROOT):
    error = next(VALIDATOR.iter_errors(manifest), None)
    require(error is None, "invalid manifest schema")
    require(product in KEYS and product == manifest["product"], "unknown or wrong product")
    repo = f"hanabok-{product}"
    package = f"@hanabok/{product}"
    version = manifest["version"]
    require(repository == manifest["repository"] == f"kim130727/{repo}", "wrong repository")
    require(tag == manifest["tag"] == f"v{version}", "wrong tag")
    require(commit == manifest["commit"], "wrong source commit")
    require(manifest["package"] == package, "wrong package name")
    require(asset.name == manifest["asset"] == f"{repo}-{version}.tgz", "wrong asset")
    require(manifest["contractHash"].lower() == contract_hash(root), "contract mismatch")

    with (root / "products.json").open("rb") as stream:
        products = read_object(stream)
    current = products[KEYS[product]]
    require(current["repository"] == repo and current["package"] == package
            and current["api"] == "v1" and current["source"] == "package", "host mapping")
    require(products["approval-erp"]["members"] == products["members"]["version"],
            "inconsistent host combination")
    require(numbers(version) >= numbers(current["version"]), "downgrade")
    sha = manifest["sha256"].lower()
    same = version == current["version"]
    if same:
        require(sha == current["sha256"].lower() and commit == current["commit"],
                "immutable version conflict")
    with asset.open("rb") as stream:
        digest = hashlib.sha256()
        while chunk := stream.read(1024 * 1024):
            digest.update(chunk)
        require(digest.hexdigest() == sha, "asset hash mismatch")
        stream.seek(0)
        with gzip.GzipFile(fileobj=stream) as unpacked:
            inspect_package(unpacked, package, version, legacy=same and sha == LEGACY_OFFICE)
            # Read through the gzip trailer to detect truncation and CRC failures.
            require(not unpacked.read(1024 * 1024).strip(b"\0") and not unpacked.read(1),
                    "unexpected trailing data")
    return "SKIPPED" if same else "VERIFIED_ASSET"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("asset", type=Path)
    for field in ("product", "repository", "tag", "commit"):
        parser.add_argument("--" + field, required=True)
    args = vars(parser.parse_args())
    try:
        with args.pop("manifest").open("rb") as stream:
            manifest = read_object(stream)
        print(verify(manifest, **args))
    except (ValueError, KeyError, TypeError, OSError, EOFError, tarfile.TarError,
            zlib.error, RecursionError) as error:
        reason = str(error) if type(error) is ValueError else type(error).__name__
        print("BLOCKED:", reason, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Validate synthetic product patches in a disposable host copy without publishing."""
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from scripts.hanabok.sync_products import ROOT, assemble, verify
from scripts.hanabok.verify_release import KEYS


def preview(product, work):
    source = ROOT.parent / f"hanabok-{product}"
    spec = importlib.util.spec_from_file_location(product, source / "scripts/automation/package_release.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    if product == "office":
        module.check_wasm(source)
    work.mkdir()
    for name in ("LICENSE", "README.md"):
        if (source / name).is_file():
            shutil.copyfile(source / name, work / name)
    shutil.copytree(source / "dist", work / "dist")
    meta = json.loads((source / "package.json").read_text("utf8"))
    current = json.loads((ROOT / "products.json").read_text("utf8"))[KEYS[product]]
    major, minor, patch = current["version"].split(".")
    version = f"{major}.{minor}.{int(patch) + 1}"
    meta["version"] = version
    (work / "package.json").write_text(json.dumps(meta), "utf8")
    release = work / "preview"
    module.build(work, release, "a" * 40)
    manifest = json.loads((release / "release-manifest.json").read_text("utf8"))
    asset = release / manifest["asset"]
    evidence = dict(product=product, repository=f"kim130727/hanabok-{product}",
                    tag="v" + version, commit="a" * 40)
    if verify(manifest, asset, **evidence) != "VERIFIED_ASSET":
        raise RuntimeError("Expected update")
    return manifest, asset, evidence


def main(products=tuple(KEYS)):
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder)
        releases = [preview(p, work / p) for p in products]
        candidate = work / "candidate"
        assemble(ROOT, candidate, [(m, a) for m, a, _ in releases])
        host = work / "host"
        paths = subprocess.check_output(
            ["git", "ls-files", "-z", "contracts", "frontend", "firebase.json", "firestore.rules", "firestore.indexes.json"], cwd=ROOT)
        for name in paths.decode().split("\0"):
            if name:
                (host / name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, host / name)
        runner = Path("scripts/hanabok/check_hanabok_ci.py")
        (host / runner).parent.mkdir(parents=True)
        shutil.copyfile(ROOT / runner, host / runner)
        original = work / "original"
        original.mkdir()
        shutil.copyfile(ROOT / "products.json", original / "products.json")
        (original / "frontend").mkdir()
        for name in ("package.json", "package-lock.json"):
            shutil.copyfile(host / "frontend" / name, original / "frontend" / name)
        shutil.copytree(host / "frontend/vendor", original / "frontend/vendor")
        shutil.copytree(candidate, host, dirs_exist_ok=True)
        for manifest, asset, evidence in releases:
            if verify(manifest, asset, root=host, **evidence) != "SKIPPED":
                raise RuntimeError("Expected idempotent retry")
        print("Candidate verified and replay skipped", flush=True)
        subprocess.run([sys.executable, host / runner], cwd=host, check=True)

        # Restore only the disposable host. Preserve the candidate for diagnosis.
        (host / "frontend/vendor").rename(work / "updated-vendor")
        shutil.copytree(original, host, dirs_exist_ok=True)
        print("Checking restored baseline", flush=True)
        subprocess.run([sys.executable, host / runner], cwd=host, check=True)
        print("Rollback verified")


if __name__ == "__main__":
    main()

"""Validate a synthetic Office patch in a disposable host copy without publishing."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from scripts.hanabok.sync_products import ROOT, assemble, verify


def main():
    office = ROOT.parent / "hanabok-office"
    sys.path.insert(0, str(office / "scripts/automation"))
    from package_release import build, check_wasm

    check_wasm(office)
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder)
        for name in ("LICENSE", "README.md"):
            shutil.copyfile(office / name, work / name)
        shutil.copytree(office / "dist", work / "dist")
        meta = json.loads((office / "package.json").read_text("utf8"))
        current = json.loads((ROOT / "products.json").read_text("utf8"))["office"]
        major, minor, patch = current["version"].split(".")
        version = f"{major}.{minor}.{int(patch) + 1}"
        meta["version"] = version
        (work / "package.json").write_text(json.dumps(meta), "utf8")
        release = work / "preview"
        build(work, release, "a" * 40)
        manifest = json.loads((release / "release-manifest.json").read_text("utf8"))
        asset = release / manifest["asset"]
        evidence = dict(product="office", repository="kim130727/hanabok-office",
                        tag="v" + version, commit="a" * 40)
        if verify(manifest, asset, **evidence) != "VERIFIED_ASSET":
            raise RuntimeError("Expected update")
        candidate = work / "candidate"
        assemble(ROOT, candidate, [(manifest, asset)])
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
        shutil.copytree(candidate, host, dirs_exist_ok=True)
        if verify(manifest, asset, root=host, **evidence) != "SKIPPED":
            raise RuntimeError("Expected idempotent retry")
        print("Candidate verified and replay skipped", flush=True)
        subprocess.run([sys.executable, host / runner], cwd=host, check=True)


if __name__ == "__main__":
    main()

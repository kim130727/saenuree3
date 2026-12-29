"""Verify a disposable web checkout against the local Firebase emulators."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[2]


def check_install(root):
    frontend = root / "frontend"
    products = json.loads((root / "products.json").read_text("utf8"))
    lock = json.loads((frontend / "package-lock.json").read_text("utf8"))["packages"]
    deps = json.loads((frontend / "package.json").read_text("utf8"))["dependencies"]
    if products["approval-erp"]["members"] != products["members"]["version"]:
        raise ValueError("ERP and Members combination mismatch")
    for product in ("office", "erp", "members"):
        item = products["approval-erp" if product == "erp" else product]
        package = "@hanabok/" + product
        archive = "vendor/hanabok-{}-{}.tgz".format(product, item["version"])
        installed = frontend / "node_modules" / package
        meta = json.loads((installed / "package.json").read_text("utf8"))
        entry = lock["node_modules/" + package]
        if not (item["package"] == meta["name"] == package
                and entry["version"] == meta["version"] == item["version"]
                and entry["resolved"] == deps[package] == lock[""]["dependencies"][package]
                == "file:" + archive
                and hashlib.sha256((frontend / archive).read_bytes()).hexdigest()
                == item["sha256"].lower()
                and (installed / "dist/index.js").is_file()):
            raise ValueError("Installed package mismatch: " + product)


def main():
    npm = shutil.which("npm")
    firebase = shutil.which("firebase")
    if not firebase:
        raise RuntimeError("Install firebase-tools and Java 21 for the Firebase emulators")
    env = {k: v for k, v in os.environ.items()
           if k not in ("FIREBASE_TOKEN", "GOOGLE_APPLICATION_CREDENTIALS", "GH_TOKEN", "GITHUB_TOKEN")}
    env.update(CI="true", FIREBASE_CLI_DISABLE_USAGE="true")
    frontend = ROOT / "frontend"
    subprocess.run([npm, "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
                   cwd=frontend, env=env, check=True)
    check_install(ROOT)
    subprocess.run([npm, "test"], cwd=frontend, env=env, check=True)
    subprocess.run([firebase, "emulators:exec", "--only", "auth,firestore", "--project",
                    "demo-saenuree3", "npm --prefix frontend run test:firebase"],
                   cwd=ROOT, env=env, check=True)
    subprocess.run([npm, "run", "build"], cwd=frontend, env=env, check=True)


if __name__ == "__main__":
    main()

"""Prepare an isolated candidate from public GitHub releases. Never writes the host."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.request

from scripts.hanabok.verify_release import KEYS, ROOT, numbers, read_object, require, verify

TAG = re.compile(r"v(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}")


def validate_request(product, tag, repository):
    require(product in KEYS and repository == "kim130727/hanabok-" + product,
            "Unapproved product or repository")
    require(isinstance(tag, str) and len(tag) <= 65 and TAG.fullmatch(tag), "Invalid tag")


def fetch(repo, endpoint, target=None):
    url = f"https://api.github.com/repos/{repo}/{endpoint}"
    accept = "application/octet-stream" if target else "application/vnd.github+json"
    request = urllib.request.Request(url, headers={"Accept": accept, "User-Agent": "hanabok-sync"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                if target is None:
                    return json.load(response)
                with target.open("wb") as out:
                    while chunk := response.read(1024 * 1024):
                        require(out.tell() + len(chunk) <= 128 * 1024**2, "Oversized asset")
                        out.write(chunk)
                return
        except (urllib.error.URLError, TimeoutError) as exc:
            if attempt == 2 or (isinstance(exc, urllib.error.HTTPError) and exc.code < 500):
                raise
            time.sleep(2 ** attempt)


def stable(repo, requested=None, *, latest=False):
    candidates = {}
    page = 1
    while True:
        releases = fetch(repo, f"releases?per_page=100&page={page}")
        for release in releases:
            tag = release["tag_name"]
            if not release["draft"] and not release["prerelease"] and TAG.fullmatch(tag):
                candidates[tag] = release
        if len(releases) < 100:
            break
        page += 1
    if requested:
        require(requested in candidates, "Requested stable release not found")
        if not latest:
            return candidates[requested]
    return max(candidates.values(), key=lambda r: numbers(r["tag_name"][1:]), default=None)


def download(product, release, folder, root):
    repo = "kim130727/hanabok-" + product
    tag = release["tag_name"]
    validate_request(product, tag, repo)
    ref = fetch(repo, "git/ref/tags/" + tag)["object"]
    if ref["type"] == "tag":
        require(re.fullmatch("[a-f0-9]{40}", ref["sha"]), "Invalid tag object")
        ref = fetch(repo, "git/tags/" + ref["sha"])["object"]
    require(ref["type"] == "commit" and re.fullmatch("[a-f0-9]{40}", ref["sha"]),
            "Expected commit")
    asset = folder / f"hanabok-{product}-{tag[1:]}.tgz"
    for file in (folder / "release-manifest.json", asset):
        matches = [a for a in release["assets"] if a["name"] == file.name and a["state"] == "uploaded"]
        require(len(matches) == 1 and type(matches[0]["id"]) is int, "Missing or duplicate asset")
        fetch(repo, "releases/assets/" + str(matches[0]["id"]), file)
    with (folder / "release-manifest.json").open("rb") as stream:
        manifest = read_object(stream)
    result = verify(manifest, asset, product=product, repository=repo, tag=tag,
                    commit=ref["sha"], root=root)
    print(product, tag, result)
    if result == "VERIFIED_ASSET":
        return manifest, asset


def assemble(root, output, updates):
    with (root / "products.json").open("rb") as stream:
        products = read_object(stream)
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        for name in ("package.json", "package-lock.json"):
            shutil.copyfile(root / "frontend" / name, work / name)
        shutil.copytree(root / "frontend/vendor", work / "vendor")
        paths = []
        for manifest, asset in updates:
            current = products[KEYS[manifest["product"]]]
            current.update({key: manifest[key] for key in ("version", "commit", "sha256", "api")})
            paths.append("vendor/" + asset.name)
            shutil.copyfile(asset, work / paths[-1])
        products["approval-erp"]["members"] = products["members"]["version"]
        env = {k: v for k, v in os.environ.items() if k not in ("GH_TOKEN", "GITHUB_TOKEN")}
        subprocess.run([shutil.which("npm"), "install", "--package-lock-only", "--ignore-scripts",
                        "--no-audit", "--no-fund", *("./" + p for p in paths)],
                       cwd=work, env=env, check=True)
        pkg = json.loads((work / "package.json").read_text("utf8"))
        lock = json.loads((work / "package-lock.json").read_text("utf8"))["packages"]
        for item in products.values():
            package = item["package"]
            path = "file:vendor/{}-{}.tgz".format(item["repository"], item["version"])
            entry = lock["node_modules/" + package]
            require(pkg["dependencies"][package] == lock[""]["dependencies"][package]
                    == entry["resolved"] == path and entry["version"] == item["version"],
                    "Unreproducible lockfile")
        output.mkdir(parents=True, exist_ok=False)
        (output / "frontend/vendor").mkdir(parents=True)
        for name in ("package.json", "package-lock.json", *paths):
            shutil.copyfile(work / name, output / "frontend" / name)
        (output / "products.json").write_text(json.dumps(products, indent=2, ensure_ascii=False)
                                              + "\n", encoding="utf8")


def sync(output, product=None, tag=None, repository=None, root=ROOT, *, notification=False):
    if any(value is not None for value in (product, tag, repository)):
        validate_request(product, tag, repository)
    updates = []
    with tempfile.TemporaryDirectory() as tmp:
        for key in KEYS:
            repo = "kim130727/hanabok-" + key
            release = stable(repo, tag if product == key else None, latest=notification)
            if release is None:
                print(key, "NO_STABLE_RELEASE")
                continue
            folder = Path(tmp) / key
            folder.mkdir()
            update = download(key, release, folder, root)
            if update:
                updates.append(update)
        if updates:
            assemble(root, output, updates)
        return bool(updates)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    event = os.getenv("GITHUB_EVENT_NAME")
    params = {}
    if event == "repository_dispatch":
        payload = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text("utf8"))["client_payload"]
        params = {key: payload[key] for key in ("product", "tag", "repository")}
        validate_request(**params)
    elif event == "workflow_dispatch" and (os.getenv("PRODUCT") or os.getenv("TAG")):
        product = os.environ["PRODUCT"]
        params = dict(product=product, tag=os.getenv("TAG"), repository="kim130727/hanabok-" + product)
    changed = sync(args.output, notification=event == "repository_dispatch", **params)
    print("CANDIDATE" if changed else "SKIPPED")

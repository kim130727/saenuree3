import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from scripts.hanabok import sync_products as sync


def release(tag, **flags):
    return dict({"tag_name": tag, "draft": False, "prerelease": False}, **flags)


class SyncTests(unittest.TestCase):
    def test_stable(self):
        versions = [release("v0.2.0"), release("v0.10.0"), release("v1.0.0", draft=True),
                    release("v2.0.0", prerelease=True), release("v3.0.0-alpha")]
        with patch.object(sync, "fetch", return_value=versions):
            self.assertEqual(sync.stable("repo")["tag_name"], "v0.10.0")
            self.assertEqual(sync.stable("repo", "v0.2.0")["tag_name"], "v0.2.0")
            self.assertEqual(sync.stable("repo", "v0.2.0", latest=True)["tag_name"], "v0.10.0")
            with self.assertRaises(ValueError):
                sync.stable("repo", "v1.0.0")

    def test_untrusted_event(self):
        with patch.object(sync, "fetch") as fetch:
            for product, tag, repo in [("office", "v1.0.0", "other/hanabok-office"),
                                       ("office", "v1.0.0/../../main", "kim130727/hanabok-office"),
                                       ("other", "v1.0.0", "kim130727/hanabok-other")]:
                with self.assertRaises(ValueError):
                    sync.sync(None, product, tag, repo)
            fetch.assert_not_called()

    def test_missing_asset(self):
        with patch.object(sync, "fetch", return_value={"object":{"type":"commit","sha":"c"*40}}):
            with self.assertRaisesRegex(ValueError, "Missing"):
                sync.download("office", release("v0.2.0", assets=[]), Path("."), sync.ROOT)

    def test_annotated_tag_and_noop(self):
        products = json.loads((sync.ROOT / "products.json").read_text("utf8"))
        item = products["office"]
        tag = "v" + item["version"]
        manifest = {key:item[key] for key in ("version","commit","sha256","api","package")}
        from scripts.hanabok.verify_release import contract_hash
        manifest.update(schemaVersion=1, product="office", repository="kim130727/hanabok-office",
                        tag=tag, asset="hanabok-office-" + item["version"] + ".tgz",
                        contractHash=contract_hash(), requiresHost={"contract":"v1"})
        assets = [dict(id=i, name=name, state="uploaded")
                  for i, name in enumerate(("release-manifest.json", manifest["asset"]))]
        def fake(repo, endpoint, target=None):
            if repo != manifest["repository"]:
                return []
            if endpoint.startswith("releases?"):
                return [release(tag, assets=assets)]
            if endpoint.startswith("git/ref/"):
                return {"object":{"type":"tag", "sha":"a"*40}}
            if endpoint.startswith("git/tags/"):
                return {"object":{"type":"commit", "sha":item["commit"]}}
            if endpoint.endswith("/0"):
                target.write_text(json.dumps(manifest))
            else:
                target.write_bytes((sync.ROOT / "frontend/vendor" / manifest["asset"]).read_bytes())
        with tempfile.TemporaryDirectory() as tmp, patch.object(sync, "fetch", side_effect=fake):
            out = Path(tmp) / "candidate"
            self.assertFalse(sync.sync(out))
            self.assertFalse(out.exists())

    def test_real_lockfile_update(self):
        for selected in (("office", "members"), ("erp",), ("members",)):
            with self.subTest(selected=selected):
                self.check_lockfile_update(selected)

    def check_lockfile_update(self, selected):
        import hashlib
        import tarfile
        import io
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {
                "npm_config_offline":"true", "npm_config_cache":str(Path(tmp)/"cache")}):
            tmp = Path(tmp)
            products = json.loads((sync.ROOT / "products.json").read_text("utf8"))
            updates = []
            for key in selected:
                meta = {"name":"@hanabok/"+key, "version":"0.99.0"}
                file = tmp / ("hanabok-" + key + "-0.99.0.tgz")
                with tarfile.open(file, "w:gz") as tar:
                    data = json.dumps(meta).encode()
                    info = tarfile.TarInfo("package/package.json")
                    info.size = len(data)
                    tar.addfile(info, io.BytesIO(data))
                updates.append((dict(product=key, version=meta["version"], commit="a"*40,
                                     sha256=hashlib.sha256(file.read_bytes()).hexdigest(), api="v1"), file))
            host = tmp / "host"
            front = host / "frontend"
            (front / "vendor").mkdir(parents=True)
            (host / "products.json").write_text(json.dumps(products), "utf8")
            deps = {}
            for key, item in products.items():
                name = f"{item['repository']}-{item['version']}.tgz"
                deps[item["package"]] = "file:vendor/" + name
                if item["package"].split("/")[-1] not in selected:
                    # Keep unchanged products local without registry dependencies.
                    with tarfile.open(front / "vendor" / name, "w:gz") as tar:
                        data = json.dumps({"name":item["package"],"version":item["version"]}).encode()
                        info = tarfile.TarInfo("package/package.json")
                        info.size = len(data)
                        tar.addfile(info, io.BytesIO(data))
            (front / "package.json").write_text(json.dumps({"dependencies":deps}))
            (front / "package-lock.json").write_text('{"lockfileVersion":3,"packages":{}}')
            sync.assemble(host, tmp / "out", updates)
            result = json.loads((tmp / "out/products.json").read_text("utf8"))
            self.assertEqual(result["approval-erp"]["members"], result["members"]["version"])
            for product, key in sync.KEYS.items():
                if product in selected:
                    self.assertEqual(result[key]["version"], "0.99.0")
                else:
                    expected = products[key].copy()
                    if product == "erp":
                        expected["members"] = result["members"]["version"]
                    self.assertEqual(result[key], expected)
            self.assertEqual(products, json.loads((sync.ROOT / "products.json").read_text("utf8")))

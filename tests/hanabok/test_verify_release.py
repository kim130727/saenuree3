import hashlib
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

from scripts.hanabok import verify_release as v


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.m = json.loads((Path(__file__).parent / "fixtures/office.json").read_text())
        self.evidence = {k: self.m[k] for k in ("product", "repository", "tag", "commit")}
        self.host = self.root / "host"
        contracts = self.host / "contracts/v1"
        contracts.mkdir(parents=True)
        for name in ("ports.ts", "routes.json"):
            (contracts / name).write_bytes((v.ROOT / "contracts/v1" / name).read_bytes())
        products = json.loads((v.ROOT / "products.json").read_text("utf8"))
        products["office"]["version"] = "0.1.0"
        (self.host / "products.json").write_text(json.dumps(products), encoding="utf8")
        self.pack()

    def pack(self, extra=None, code=b"export {};", **overrides):
        self.path = self.root / self.m["asset"]
        meta = {"name": self.m["package"], "version": self.m["version"], **overrides}
        with tarfile.open(self.path, "w:gz") as archive:
            for name, data in [("package/package.json", json.dumps(meta).encode()),
                               ("package/dist/index.js", code)]:
                info = tarfile.TarInfo(name)
                info.size = len(data)
                archive.addfile(info, io.BytesIO(data))
            if extra:
                archive.addfile(extra)
        self.m["sha256"] = hashlib.sha256(self.path.read_bytes()).hexdigest()

    def check(self):
        return v.verify(self.m, self.path, root=self.host, **self.evidence)

    def test_host_owns_persistence(self):
        for options in (
            dict(dependencies={"firebase": "^11"}),
            dict(optionalDependencies={"sqlite3": "5"}),
            dict(peerDependencies={"react": "npm:firebase@11"}),
            dict(extra=tarfile.TarInfo("package/dist/firebase.json")),
            dict(extra=tarfile.TarInfo("package/dist/schema.sql")),
            dict(code=b'import "firebase/auth"'),
            dict(code=b"indexedDB.open('drafts')"),
            dict(code=b"indexedDB?.open()"),
            dict(code=b"localStorage['key']=1"),
        ):
            with self.subTest(options=options), self.assertRaises(ValueError):
                self.pack(**options)
                self.check()

    def test_new(self):
        v.Draft202012Validator.check_schema(v.SCHEMA)
        self.assertEqual(self.check(), "VERIFIED_ASSET")

    def test_current_archives(self):
        products = json.loads((v.ROOT / "products.json").read_text("utf8"))
        self.host = v.ROOT
        for product, key in v.KEYS.items():
            with self.subTest(product=product):
                p = products[key]
                self.m.update(product=product, package=p["package"], version=p["version"],
                              tag="v" + p["version"], commit=p["commit"], sha256=p["sha256"],
                              repository="kim130727/" + p["repository"],
                              asset=f"{p['repository']}-{p['version']}.tgz")
                self.evidence = {k: self.m[k] for k in self.evidence}
                self.path = v.ROOT / "frontend/vendor" / self.m["asset"]
                self.assertEqual(self.check(), "SKIPPED")
                for field, value in [("sha256", "1"*64), ("commit", "2"*40)]:
                    old = self.m[field]
                    self.m[field] = value
                    self.evidence["commit"] = self.m["commit"]
                    with self.assertRaisesRegex(ValueError, "immutable"):
                        self.check()
                    self.m[field] = old

    def test_bad_manifest(self):
        for key, value in [("product","shell"), ("version","01.1.1"), ("version","0.1.1-rc"),
                           ("version","0.1.1\n"), ("schemaVersion", True), ("api","v2"),
                           ("requiresHost",{}), ("url","https://example.org"),
                           ("package","@hanabok/erp"), ("asset","../evil.tgz"),
                           ("contractHash","b"*64), ("sha256","b"*64)]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                v.verify({**self.m, key:value}, self.path, root=self.host, **self.evidence)

    def test_independent_evidence(self):
        for field, value in [("product","erp"), ("repository","other/hanabok-office"),
                             ("tag","v0.1.2"), ("commit","b"*40)]:
            with self.subTest(field=field), self.assertRaises(ValueError):
                v.verify(self.m, self.path, root=self.host, **{**self.evidence, field:value})

    def test_versions(self):
        for version in ("0.0.99", "0.10.0"):
            self.m.update(version=version, asset=f"hanabok-office-{version}.tgz", tag="v"+version)
            self.evidence["tag"] = self.m["tag"]
            self.pack()
            if version == "0.0.99":
                with self.assertRaisesRegex(ValueError, "downgrade"):
                    self.check()
            else:
                self.assertEqual(self.check(), "VERIFIED_ASSET")

    def test_package_metadata(self):
        for patch in [{"name":"other"}, {"version":"0.2.0"}, {"scripts":{"install":"x"}}]:
            self.pack(**patch)
            with self.assertRaises(ValueError):
                self.check()

    def test_forbidden_entries(self):
        for name in ("package/dist/../x", "package/demo/a", "package/dist/.env",
                     "package/dist/index.js", "package/dist/link", "package/dist/a\\b"):
            entry = tarfile.TarInfo(name)
            if name.endswith("link"):
                entry.type = tarfile.SYMTYPE
            self.pack(entry)
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.check()

    def test_duplicate_json(self):
        with self.assertRaises(ValueError):
            v.read_object(io.BytesIO(b'{"api":"v2","api":"v1"}'))

    def test_contract_normalization(self):
        folder = self.root / "contracts/v1"
        folder.mkdir(parents=True)
        for name in ("ports.ts", "routes.json"):
            data = (v.ROOT / "contracts/v1" / name).read_bytes()
            (folder / name).write_bytes(data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"))
        self.assertEqual(v.contract_hash(self.root), self.m["contractHash"])
        (folder / "ports.ts").write_bytes(b"changed")
        self.assertNotEqual(v.contract_hash(self.root), self.m["contractHash"])

    def test_truncated_archive(self):
        self.path.write_bytes(self.path.read_bytes()[:-4])
        self.m["sha256"] = hashlib.sha256(self.path.read_bytes()).hexdigest()
        with self.assertRaises(EOFError):
            self.check()

    def test_index_case(self):
        stream = io.BytesIO()
        with tarfile.open(fileobj=stream, mode="w") as archive:
            for name, data in [("package/package.json", json.dumps({
                    "name":self.m["package"], "version":self.m["version"]}).encode()),
                    ("package/dist/INDEX.js", b"x")]:
                item = tarfile.TarInfo(name)
                item.size = len(data)
                archive.addfile(item, io.BytesIO(data))
        stream.seek(0)
        with self.assertRaisesRegex(ValueError, "missing"):
            v.inspect_package(stream, self.m["package"], self.m["version"])

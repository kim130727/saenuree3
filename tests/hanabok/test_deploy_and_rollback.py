"""Unit tests for Stage 6 deployment records, approval workflow guardrails, and rollback."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

from scripts.hanabok.check_deploy_readiness import check_local
from scripts.hanabok.deploy_record import (
    build_record,
    main as deploy_record_main,
    render_summary,
    transition_record,
)
from scripts.hanabok.prepare_rollback import (
    main as rollback_main,
    prepare_rollback,
    resolve_target_commit,
)
from scripts.hanabok.verify_release import ROOT


def _make_host_repo(repo_dir, version="0.1.0", commit_char="a"):
    """Create a minimal valid host checkout inside a temporary directory."""
    (repo_dir / "contracts/v1").mkdir(parents=True, exist_ok=True)
    (repo_dir / "contracts/v1/ports.ts").write_text("export type Port = string;\n", encoding="utf8")
    (repo_dir / "contracts/v1/routes.json").write_text('{"v": 1}\n', encoding="utf8")
    (repo_dir / "firestore.rules").write_text("rules_version = '2';\n", encoding="utf8")
    (repo_dir / "wrangler.jsonc").write_text(json.dumps({
        "name": "saenuree3",
        "main": "./frontend/worker/static.mjs",
        "assets": {"directory": "./frontend/dist"},
    }), encoding="utf8")

    vendor = repo_dir / "frontend/vendor"
    vendor.mkdir(parents=True, exist_ok=True)
    products = {}
    deps = {}
    packages = {"": {"dependencies": {}}}
    for product, key in (("office", "office"), ("erp", "approval-erp"), ("members", "members")):
        pkg_name = f"@hanabok/{product}"
        archive_rel = f"vendor/hanabok-{product}-{version}.tgz"
        payload = f"{product}-{version}-{commit_char}".encode("utf8")
        (repo_dir / "frontend" / archive_rel).write_bytes(payload)
        sha = hashlib.sha256(payload).hexdigest().upper()
        entry = {
            "name": product,
            "version": version,
            "repository": f"hanabok-{product}",
            "source": "package",
            "api": "v1",
            "sha256": sha,
            "commit": commit_char * 40,
            "package": pkg_name,
        }
        if key == "approval-erp":
            entry["members"] = version
        products[key] = entry
        deps[pkg_name] = "file:" + archive_rel
        packages[""]["dependencies"][pkg_name] = "file:" + archive_rel
        packages["node_modules/" + pkg_name] = {
            "version": version,
            "resolved": "file:" + archive_rel,
        }

    (repo_dir / "products.json").write_text(json.dumps(products, indent=2) + "\n", encoding="utf8")
    (repo_dir / "frontend/package.json").write_text(
        json.dumps({"name": "church-workspace-frontend", "dependencies": deps}, indent=2) + "\n",
        encoding="utf8",
    )
    (repo_dir / "frontend/package-lock.json").write_text(
        json.dumps({"lockfileVersion": 3, "packages": packages}, indent=2) + "\n",
        encoding="utf8",
    )


def _git(repo_dir, *args):
    result = subprocess.run(
        ["git", "-C", str(repo_dir), *args],
        capture_output=True,
        text=True,
        check=True,
    )
    return result.stdout.strip()


class DeployRecordTests(unittest.TestCase):
    def test_real_host_record_lifecycle_and_summary(self):
        record = build_record(
            deployment_id="gh-100-1",
            host_commit="1" * 40,
            previous_commit="0" * 40,
            actor="admin-user",
            root=ROOT,
            run_url="https://github.com/kim130727/saenuree3/actions/runs/100",
        )
        self.assertEqual(record["status"], "PENDING")
        self.assertEqual(record["target"], "cloudflare-workers")
        self.assertEqual(record["products"]["office"]["version"], "0.1.0")
        self.assertEqual(record["products"]["approval-erp"]["members"],
                         record["products"]["members"]["version"])

        deployed = transition_record(record, status="DEPLOYED")
        self.assertEqual(deployed["status"], "DEPLOYED")
        self.assertIn("Hanabok Deployment Record (DEPLOYED)", render_summary(deployed))

        failed = transition_record(record, status="DEPLOY_FAILED", reason="Worker deploy error")
        summary = render_summary(failed)
        self.assertIn("Rollback Guidance", summary)
        self.assertIn("prepare_rollback", summary)

        rolled_back = transition_record(failed, status="ROLLED_BACK")
        self.assertEqual(rolled_back["status"], "ROLLED_BACK")

        with self.assertRaises(ValueError):
            transition_record(deployed, status="DEPLOY_FAILED")
        with self.assertRaises(ValueError):
            transition_record(record, status="ROLLED_BACK")

    def test_blocks_tampered_host_state_and_wrangler(self):
        with tempfile.TemporaryDirectory() as tmp:
            host = Path(tmp) / "host"
            _make_host_repo(host)
            # Tamper with office archive
            (host / "frontend/vendor/hanabok-office-0.1.0.tgz").write_bytes(b"tampered")
            with self.assertRaises(ValueError):
                build_record(deployment_id="d1", host_commit="a" * 40, actor="op", root=host)

        with tempfile.TemporaryDirectory() as tmp:
            host = Path(tmp) / "host"
            _make_host_repo(host)
            (host / "wrangler.jsonc").write_text(json.dumps({
                "name": "saenuree3",
                "main": "./unexpected.mjs",
                "assets": {"directory": "./frontend/dist"},
            }), encoding="utf8")
            with self.assertRaises(ValueError):
                build_record(deployment_id="d2", host_commit="a" * 40, actor="op", root=host)

    def test_cli_create_update_verify(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "record.json"
            summary = Path(tmp) / "summary.md"
            rc = deploy_record_main([
                "create", "--output", str(out), "--deployment-id", "local-1",
                "--host-commit", "2" * 40, "--actor", "tester", "--summary", str(summary),
            ])
            self.assertEqual(rc, 0)
            self.assertTrue(out.is_file() and summary.is_file())
            self.assertEqual(deploy_record_main(["verify", str(out)]), 0)
            self.assertEqual(deploy_record_main(["update", str(out), "--status", "DEPLOYED"]), 0)
            self.assertEqual(json.loads(out.read_text("utf8"))["status"], "DEPLOYED")


class RollbackTests(unittest.TestCase):
    def test_prepare_rollback_from_failed_record_and_scope_isolation(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()
            _git(repo, "init", "-q", "-b", "main")
            _git(repo, "config", "user.email", "test@example.invalid")
            _git(repo, "config", "user.name", "tester")

            _make_host_repo(repo, version="0.1.0", commit_char="a")
            _git(repo, "add", ".")
            _git(repo, "commit", "-qm", "baseline 0.1.0")
            base_sha = _git(repo, "rev-parse", "HEAD")

            shutil.rmtree(repo / "frontend/vendor")
            _make_host_repo(repo, version="0.1.1", commit_char="b")
            _git(repo, "add", "-A")
            _git(repo, "commit", "-qm", "update 0.1.1")
            head_sha = _git(repo, "rev-parse", "HEAD")

            record = build_record(
                deployment_id="gh-200-1",
                host_commit=head_sha,
                previous_commit=base_sha,
                actor="admin",
                root=repo,
            )
            failed = transition_record(record, status="DEPLOY_FAILED", reason="smoke check failed")
            record_path = Path(tmp) / "failed.json"
            record_path.write_text(json.dumps(failed), encoding="utf8")

            target, failed_id = resolve_target_commit(from_record=record_path)
            self.assertEqual(target, base_sha)
            self.assertEqual(failed_id, "gh-200-1")

            out = Path(tmp) / "rollback"
            rc = rollback_main([
                "--from-record", str(record_path),
                "--output", str(out),
                "--actor", "admin",
                "--root", str(repo),
            ])
            self.assertEqual(rc, 0)
            plan = json.loads((out / "rollback-plan.json").read_text("utf8"))
            self.assertEqual(plan["targetCommit"], base_sha)
            self.assertEqual(plan["failedDeploymentId"], "gh-200-1")
            self.assertEqual(plan["products"]["office"]["version"], "0.1.0")
            self.assertTrue((out / "frontend/vendor/hanabok-office-0.1.0.tgz").is_file())
            # AT-17: rollback candidate must never touch Firestore rules or DB config
            self.assertFalse((out / "firestore.rules").exists())
            self.assertIn("firestore.rules", plan["excludedScope"])

            # Existing output directory must be rejected
            with self.assertRaises(ValueError):
                prepare_rollback(output=out, target_commit=base_sha, root=repo)

    def test_blocks_rollback_when_contract_changed(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()
            _git(repo, "init", "-q", "-b", "main")
            _git(repo, "config", "user.email", "test@example.invalid")
            _git(repo, "config", "user.name", "tester")

            _make_host_repo(repo, version="0.1.0", commit_char="a")
            _git(repo, "add", ".")
            _git(repo, "commit", "-qm", "baseline")
            base_sha = _git(repo, "rev-parse", "HEAD")

            (repo / "contracts/v1/ports.ts").write_text("export type Port = number;\n", encoding="utf8")
            _git(repo, "add", ".")
            _git(repo, "commit", "-qm", "breaking contract change")

            with self.assertRaises(ValueError):
                prepare_rollback(output=Path(tmp) / "rb", target_commit=base_sha, root=repo)


class DeployWorkflowGuardrailTests(unittest.TestCase):
    def test_deploy_workflow_verifies_main_push_and_excludes_firebase_deploy(self):
        workflow = (ROOT / ".github/workflows/hanabok-deploy.yml").read_text("utf8")
        # Verified main push auto-deploy + manual dispatch rollback; never deploy directly from PRs
        self.assertIn("workflow_dispatch:", workflow)
        self.assertIn("\n  push:\n    branches: [main]", workflow)
        self.assertNotIn("\n  pull_request:", workflow)
        self.assertIn("needs: verify", workflow)
        self.assertIn("environment: production", workflow)
        # AT-17: never deploys Firebase rules, indexes, or DB
        self.assertNotIn("firebase deploy", workflow)
        self.assertIn("wrangler deploy --config wrangler.jsonc", workflow)

    def test_local_readiness_check_passes_for_host_and_workflows(self):
        results = {item["name"]: item["status"] for item in check_local(ROOT)}
        self.assertEqual(results["host_integrity"], "PASS")
        self.assertEqual(results["workflow_guardrails"], "PASS")
        self.assertEqual(results["cloudflare_git_autodeploy"], "MANUAL_CHECK")


if __name__ == "__main__":
    unittest.main()

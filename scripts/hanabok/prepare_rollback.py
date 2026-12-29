"""Prepare an isolated web-package rollback candidate from a verified host commit."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

from scripts.hanabok.deploy_record import sha256_file, utc_now, validate_record
from scripts.hanabok.verify_release import KEYS, ROOT, contract_hash, read_object, require

COMMIT_RE = re.compile(r"^[a-f0-9]{40}$")
ALLOWED_SINGLE_FILES = (
    "products.json",
    "frontend/package.json",
    "frontend/package-lock.json",
)


def _git_bytes(root, rev_spec):
    result = subprocess.run(
        ["git", "-C", str(root), "show", rev_spec],
        capture_output=True,
        check=False,
    )
    require(result.returncode == 0, f"Missing git object: {rev_spec}")
    return result.stdout


def _git_rev_parse(root, ref):
    result = subprocess.run(
        ["git", "-C", str(root), "rev-parse", "--verify", f"{ref}^{{commit}}"],
        capture_output=True,
        text=True,
        check=False,
    )
    require(result.returncode == 0, f"Unknown commit: {ref}")
    sha = result.stdout.strip().lower()
    require(bool(COMMIT_RE.fullmatch(sha)), f"Invalid commit SHA: {sha}")
    return sha


def _commit_contract_hash(root, commit):
    digest = hashlib.sha256()
    for name in ("contracts/v1/ports.ts", "contracts/v1/routes.json"):
        data = _git_bytes(root, f"{commit}:{name}").replace(b"\r\n", b"\n")
        digest.update(name.encode() + b"\0" + str(len(data)).encode() + b"\0" + data)
    return digest.hexdigest()


def resolve_target_commit(*, target_commit=None, from_record=None):
    require(bool(target_commit) ^ bool(from_record),
            "Specify exactly one of --target-commit or --from-record")
    failed_id = None
    if from_record:
        with from_record.open("rb") as stream:
            record = validate_record(read_object(stream))
        if record["status"] == "DEPLOY_FAILED":
            require(record["previousCommit"] is not None,
                    "Failed deployment record has no previousCommit")
            return record["previousCommit"], record["deploymentId"]
        require(record["status"] == "DEPLOYED",
                f"Cannot roll back from status {record['status']}")
        return record["hostCommit"], None
    sha = target_commit.lower()
    require(bool(COMMIT_RE.fullmatch(sha)), "Target commit must be a 40-char git SHA")
    return sha, failed_id


def prepare_rollback(
    *,
    output,
    target_commit,
    actor="operator",
    reason="Rollback to last known-good web package combination",
    failed_deployment_id=None,
    root=ROOT,
):
    require(not output.exists(), f"Output path already exists: {output}")
    resolved_target = _git_rev_parse(root, target_commit)
    current_commit = _git_rev_parse(root, "HEAD")

    current_contract = contract_hash(root)
    target_contract = _commit_contract_hash(root, resolved_target)
    require(target_contract == current_contract,
            "Contract mismatch between HEAD and rollback target")

    products_raw = _git_bytes(root, f"{resolved_target}:products.json")
    pkg_raw = _git_bytes(root, f"{resolved_target}:frontend/package.json")
    lock_raw = _git_bytes(root, f"{resolved_target}:frontend/package-lock.json")

    products = json.loads(products_raw.decode("utf8"))
    pkg = json.loads(pkg_raw.decode("utf8"))
    lock_doc = json.loads(lock_raw.decode("utf8"))

    require(products["approval-erp"]["members"] == products["members"]["version"],
            "Target commit has inconsistent ERP/Members versions")

    deps = pkg.get("dependencies") or {}
    packages = lock_doc.get("packages") or {}
    root_deps = (packages.get("") or {}).get("dependencies") or {}

    archives = {}
    summary_products = {}
    for product, key in KEYS.items():
        item = products[key]
        package = "@hanabok/" + product
        archive_rel = f"vendor/hanabok-{product}-{item['version']}.tgz"
        git_path = f"frontend/{archive_rel}"
        archive_bytes = _git_bytes(root, f"{resolved_target}:{git_path}")
        actual_sha = hashlib.sha256(archive_bytes).hexdigest()
        entry = packages.get("node_modules/" + package) or {}
        require(
            item["package"] == package
            and item["source"] == "package"
            and item["api"] == "v1"
            and deps.get(package) == "file:" + archive_rel
            and root_deps.get(package) == "file:" + archive_rel
            and entry.get("resolved") == "file:" + archive_rel
            and entry.get("version") == item["version"]
            and actual_sha == item["sha256"].lower(),
            f"Target commit package integrity mismatch: {product}",
        )
        archives[git_path] = archive_bytes
        summary = {
            "package": package,
            "version": item["version"],
            "commit": item["commit"].lower(),
            "sha256": actual_sha,
            "api": item["api"],
        }
        if key == "approval-erp":
            summary["members"] = item["members"]
        summary_products[key] = summary

    output.mkdir(parents=True, exist_ok=False)
    (output / "frontend/vendor").mkdir(parents=True)
    (output / "products.json").write_bytes(products_raw)
    (output / "frontend/package.json").write_bytes(pkg_raw)
    (output / "frontend/package-lock.json").write_bytes(lock_raw)
    for git_path, archive_bytes in archives.items():
        (output / git_path).write_bytes(archive_bytes)

    plan = {
        "schemaVersion": 1,
        "recordedAt": utc_now(),
        "actor": actor,
        "reason": reason,
        "currentCommit": current_commit,
        "targetCommit": resolved_target,
        "failedDeploymentId": failed_deployment_id,
        "contractHash": target_contract,
        "files": {
            "productsJsonSha256": sha256_file(output / "products.json"),
            "packageJsonSha256": sha256_file(output / "frontend/package.json"),
            "packageLockSha256": sha256_file(output / "frontend/package-lock.json"),
        },
        "products": summary_products,
        "restoredPaths": [*ALLOWED_SINGLE_FILES, *sorted(archives.keys())],
        "excludedScope": ["firestore.rules", "firestore.indexes.json", "production-db"],
    }
    (output / "rollback-plan.json").write_text(
        json.dumps(plan, indent=2, ensure_ascii=False) + "\n", encoding="utf8"
    )
    return plan


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--target-commit", default="")
    parser.add_argument("--from-record", type=Path)
    parser.add_argument("--actor", default="operator")
    parser.add_argument("--reason", default="Rollback to last known-good web package combination")
    parser.add_argument("--root", type=Path, default=ROOT)
    args = parser.parse_args(argv)
    try:
        target_commit, failed_id = resolve_target_commit(
            target_commit=args.target_commit or None,
            from_record=args.from_record,
        )
        plan = prepare_rollback(
            output=args.output,
            target_commit=target_commit,
            actor=args.actor,
            reason=args.reason,
            failed_deployment_id=failed_id,
            root=args.root,
        )
        print("ROLLBACK_CANDIDATE", plan["targetCommit"])
    except (ValueError, KeyError, TypeError, OSError) as error:
        reason = str(error) if type(error) is ValueError else type(error).__name__
        print("BLOCKED:", reason, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

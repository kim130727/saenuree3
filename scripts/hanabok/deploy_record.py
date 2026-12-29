"""Create, update, verify, and summarize Hanabok deployment records."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys

from jsonschema import Draft202012Validator

from scripts.hanabok.verify_release import KEYS, ROOT, contract_hash, read_object, require

SCHEMA = json.loads((ROOT / "schemas/deployment-record.schema.json").read_text("utf8"))
VALIDATOR = Draft202012Validator(SCHEMA)
TRANSITIONS = {
    "PENDING": {"DEPLOYED", "DEPLOY_FAILED"},
    "DEPLOY_FAILED": {"ROLLED_BACK"},
}


def utc_now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while chunk := stream.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def verify_host_state(root=ROOT):
    """Verify products.json, lockfile, vendor archives, and static Worker target."""
    products_path = root / "products.json"
    pkg_path = root / "frontend/package.json"
    lock_path = root / "frontend/package-lock.json"
    wrangler_path = root / "wrangler.jsonc"

    with products_path.open("rb") as stream:
        products = read_object(stream)
    with pkg_path.open("rb") as stream:
        pkg = read_object(stream)
    with lock_path.open("rb") as stream:
        lock_doc = read_object(stream)
    with wrangler_path.open("rb") as stream:
        wrangler = read_object(stream)

    require(wrangler.get("main") == "./frontend/worker/static.mjs",
            "Unexpected Worker entrypoint")
    assets = wrangler.get("assets") or {}
    require(assets.get("directory") == "./frontend/dist",
            "Unexpected Worker assets directory")

    deps = pkg.get("dependencies") or {}
    packages = lock_doc.get("packages") or {}
    root_deps = (packages.get("") or {}).get("dependencies") or {}
    require(products["approval-erp"]["members"] == products["members"]["version"],
            "ERP and Members combination mismatch")

    recorded_products = {}
    for product, key in KEYS.items():
        item = products[key]
        package = "@hanabok/" + product
        archive_rel = f"vendor/hanabok-{product}-{item['version']}.tgz"
        archive_path = root / "frontend" / archive_rel
        require(archive_path.is_file(), f"Missing vendor archive: {archive_rel}")
        entry = packages.get("node_modules/" + package) or {}
        actual_sha = sha256_file(archive_path)
        require(
            item["package"] == package
            and item["source"] == "package"
            and item["api"] == "v1"
            and deps.get(package) == "file:" + archive_rel
            and root_deps.get(package) == "file:" + archive_rel
            and entry.get("resolved") == "file:" + archive_rel
            and entry.get("version") == item["version"]
            and actual_sha == item["sha256"].lower(),
            f"Host package state mismatch: {product}",
        )
        summary = {
            "package": package,
            "version": item["version"],
            "commit": item["commit"].lower(),
            "sha256": actual_sha,
            "api": item["api"],
        }
        if key == "approval-erp":
            summary["members"] = item["members"]
        recorded_products[key] = summary

    files = {
        "productsJsonSha256": sha256_file(products_path),
        "packageJsonSha256": sha256_file(pkg_path),
        "packageLockSha256": sha256_file(lock_path),
    }
    return recorded_products, files


def validate_record(record):
    error = next(VALIDATOR.iter_errors(record), None)
    require(error is None, f"Invalid deployment record: {error.message if error else ''}")
    products = record["products"]
    require(products["approval-erp"]["members"] == products["members"]["version"],
            "ERP and Members combination mismatch")
    return record


def build_record(
    *,
    deployment_id,
    host_commit,
    actor,
    root=ROOT,
    status="PENDING",
    environment="production",
    previous_commit=None,
    reason="Approved web package deployment",
    run_url=None,
    rollback_of=None,
    recorded_at=None,
):
    products, files = verify_host_state(root)
    record = {
        "schemaVersion": 1,
        "deploymentId": deployment_id,
        "status": status,
        "environment": environment,
        "recordedAt": recorded_at or utc_now(),
        "hostCommit": host_commit.lower(),
        "previousCommit": previous_commit.lower() if previous_commit else None,
        "actor": actor,
        "reason": reason,
        "target": "cloudflare-workers",
        "contractHash": contract_hash(root),
        "files": files,
        "products": products,
        "runUrl": run_url or None,
        "rollbackOf": rollback_of or None,
    }
    return validate_record(record)


def transition_record(record, *, status, reason=None, recorded_at=None):
    validate_record(record)
    current = record["status"]
    allowed = TRANSITIONS.get(current, set())
    require(status in allowed, f"Invalid status transition: {current} -> {status}")
    updated = dict(record)
    updated["status"] = status
    updated["recordedAt"] = recorded_at or utc_now()
    if reason:
        updated["reason"] = reason
    return validate_record(updated)


def render_summary(record):
    validate_record(record)
    lines = [
        f"## Hanabok Deployment Record ({record['status']})",
        "",
        f"- **Deployment ID**: `{record['deploymentId']}`",
        f"- **Environment**: `{record['environment']}` (`{record['target']}`)",
        f"- **Host Commit**: `{record['hostCommit']}`",
        f"- **Previous Commit**: `{record['previousCommit'] or 'none'}`",
        f"- **Actor**: `{record['actor']}`",
        f"- **Recorded At**: `{record['recordedAt']}`",
        f"- **Contract Hash**: `{record['contractHash']}`",
        f"- **Reason**: {record['reason']}",
    ]
    if record["rollbackOf"]:
        lines.append(f"- **Rollback Of**: `{record['rollbackOf']}`")
    if record["runUrl"]:
        lines.append(f"- **Run**: {record['runUrl']}")
    lines.extend([
        "",
        "| Product | Package | Version | Commit | SHA-256 |",
        "|---|---|---|---|---|",
    ])
    for key in ("office", "approval-erp", "members"):
        item = record["products"][key]
        lines.append(
            f"| {key} | `{item['package']}` | `{item['version']}` "
            f"| `{item['commit'][:12]}` | `{item['sha256'][:16]}...` |"
        )
    if record["status"] == "DEPLOY_FAILED":
        lines.extend([
            "",
            "### Rollback Guidance",
            "Production deployment failed. Prepare a verified rollback candidate from the last known-good commit without touching Firestore data or rules:",
            "```bash",
            "python3 -m scripts.hanabok.prepare_rollback --from-record deploy-record.json --output rollback-candidate",
            "```",
        ])
    return "\n".join(lines) + "\n"


def _write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf8")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    create_p = sub.add_parser("create")
    create_p.add_argument("--output", type=Path, required=True)
    create_p.add_argument("--deployment-id", required=True)
    create_p.add_argument("--host-commit", required=True)
    create_p.add_argument("--actor", required=True)
    create_p.add_argument("--previous-commit", default="")
    create_p.add_argument("--environment", default="production")
    create_p.add_argument("--reason", default="Approved web package deployment")
    create_p.add_argument("--run-url", default="")
    create_p.add_argument("--rollback-of", default="")
    create_p.add_argument("--root", type=Path, default=ROOT)
    create_p.add_argument("--summary", type=Path)

    update_p = sub.add_parser("update")
    update_p.add_argument("record", type=Path)
    update_p.add_argument("--status", required=True)
    update_p.add_argument("--reason", default="")
    update_p.add_argument("--summary", type=Path)

    verify_p = sub.add_parser("verify")
    verify_p.add_argument("record", type=Path)

    args = parser.parse_args(argv)
    try:
        if args.command == "create":
            record = build_record(
                deployment_id=args.deployment_id,
                host_commit=args.host_commit,
                actor=args.actor,
                root=args.root,
                environment=args.environment,
                previous_commit=args.previous_commit or None,
                reason=args.reason,
                run_url=args.run_url or None,
                rollback_of=args.rollback_of or None,
            )
            _write_json(args.output, record)
            if args.summary:
                args.summary.write_text(render_summary(record), encoding="utf8")
            print(record["status"])
        elif args.command == "update":
            with args.record.open("rb") as stream:
                existing = read_object(stream)
            record = transition_record(existing, status=args.status, reason=args.reason or None)
            _write_json(args.record, record)
            if args.summary:
                args.summary.write_text(render_summary(record), encoding="utf8")
            print(record["status"])
        elif args.command == "verify":
            with args.record.open("rb") as stream:
                existing = read_object(stream)
            validate_record(existing)
            print(existing["status"])
    except (ValueError, KeyError, TypeError, OSError) as error:
        reason = str(error) if type(error) is ValueError else type(error).__name__
        print("BLOCKED:", reason, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

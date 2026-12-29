"""Read-only readiness check for Hanabok remote sync and approved production deploy."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys

from scripts.hanabok.deploy_record import verify_host_state
from scripts.hanabok.verify_release import ROOT

REPO = "kim130727/saenuree3"
REQUIRED_VARIABLES = (
    "HANABOK_PR_APP_ID",
    "CLOUDFLARE_ACCOUNT_ID",
    "VITE_FIREBASE_PROJECT_ID",
    "VITE_FIREBASE_APP_ID",
    "VITE_FIREBASE_API_KEY",
    "VITE_FIREBASE_AUTH_DOMAIN",
)
REQUIRED_SECRETS = (
    "HANABOK_PR_APP_PRIVATE_KEY",
    "CLOUDFLARE_API_TOKEN",
)


def _check(name, status, detail):
    return {"name": name, "status": status, "detail": detail}


def check_local(root=ROOT):
    checks = []
    try:
        verify_host_state(root)
        checks.append(_check("host_integrity", "PASS",
                             "products.json, lockfile, vendor hashes, and wrangler.jsonc match"))
    except (ValueError, OSError, KeyError) as exc:
        checks.append(_check("host_integrity", "FAIL", str(exc)))

    deploy_wf = root / ".github/workflows/hanabok-deploy.yml"
    sync_wf = root / ".github/workflows/hanabok-sync.yml"
    integ_wf = root / ".github/workflows/hanabok-integration.yml"
    if all(p.is_file() for p in (deploy_wf, sync_wf, integ_wf)):
        text = deploy_wf.read_text("utf8")
        ok = (
            "workflow_dispatch:" in text
            and "\n  push:\n    branches: [main]" in text
            and "\n  pull_request:" not in text
            and "needs: verify" in text
            and "environment: production" in text
            and "firebase deploy" not in text
        )
        checks.append(_check(
            "workflow_guardrails",
            "PASS" if ok else "FAIL",
            "hanabok-deploy.yml verifies before production deploy and excludes Firebase deploy"
            if ok else "hanabok-deploy.yml guardrail violation",
        ))
    else:
        checks.append(_check("workflow_guardrails", "FAIL", "Missing required workflow file(s)"))

    for name in ("saenuree3", "hanabok-office", "hanabok-erp", "hanabok-members"):
        repo_dir = root if name == "saenuree3" else root.parent / name
        if not (repo_dir / ".git").exists():
            checks.append(_check(f"git_sync:{name}", "WARN", "Local checkout not found"))
            continue
        status = subprocess.run(
            ["git", "-C", str(repo_dir), "status", "-sb"],
            capture_output=True, text=True, check=False,
        )
        first_line = (status.stdout.splitlines() or [""])[0]
        dirty = len(status.stdout.splitlines()) > 1
        ahead = "ahead " in first_line
        if dirty or ahead:
            checks.append(_check(f"git_sync:{name}", "WARN",
                                 f"Unpushed or uncommitted local state ({first_line})"))
        else:
            checks.append(_check(f"git_sync:{name}", "PASS", first_line))

    checks.append(_check(
        "cloudflare_git_autodeploy",
        "MANUAL_CHECK",
        "Verify in Cloudflare Dashboard that automatic Git deploy on main is disabled before cutover",
    ))
    return checks


def _gh_api_json(endpoint):
    gh = shutil.which("gh")
    if not gh:
        return None, "gh CLI not installed"
    result = subprocess.run(
        [gh, "api", endpoint],
        capture_output=True, text=True, check=False,
    )
    if result.returncode != 0:
        msg = (result.stderr or result.stdout).strip().splitlines()[:1]
        return None, msg[0] if msg else f"gh api exited {result.returncode}"
    return json.loads(result.stdout), None


def check_remote(repo=REPO):
    checks = []
    env_data, err = _gh_api_json(f"repos/{repo}/environments/production")
    if err:
        checks.append(_check("github_production_env", "ACTION_REQUIRED",
                             f"Could not verify production environment: {err}"))
    else:
        rules = env_data.get("protection_rules") or []
        has_reviewers = any(r.get("type") == "required_reviewers" for r in rules)
        checks.append(_check(
            "github_production_env",
            "PASS" if has_reviewers else "ACTION_REQUIRED",
            "production environment has required reviewers"
            if has_reviewers else "production environment exists without required reviewers",
        ))

    vars_data, err = _gh_api_json(f"repos/{repo}/actions/variables")
    if err:
        checks.append(_check("github_variables", "ACTION_REQUIRED",
                             f"Could not read repository variables: {err}"))
    else:
        names = {item["name"] for item in (vars_data.get("variables") or [])}
        missing = [v for v in REQUIRED_VARIABLES if v not in names]
        checks.append(_check(
            "github_variables",
            "PASS" if not missing else "ACTION_REQUIRED",
            "All required repository variables are present"
            if not missing else f"Missing variables: {', '.join(missing)}",
        ))

    secrets_data, err = _gh_api_json(f"repos/{repo}/actions/secrets")
    if err:
        checks.append(_check("github_secrets", "ACTION_REQUIRED",
                             f"Could not list repository secret names: {err}"))
    else:
        names = {item["name"] for item in (secrets_data.get("secrets") or [])}
        missing = [s for s in REQUIRED_SECRETS if s not in names]
        checks.append(_check(
            "github_secrets",
            "PASS" if not missing else "ACTION_REQUIRED",
            "All required repository secrets are registered"
            if not missing else f"Missing secrets: {', '.join(missing)}",
        ))
    return checks


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--remote", action="store_true",
                        help="Also inspect GitHub environment, variable names, and secret names (read-only)")
    parser.add_argument("--json", action="store_true", dest="as_json")
    parser.add_argument("--root", type=Path, default=ROOT)
    args = parser.parse_args(argv)

    checks = check_local(args.root)
    if args.remote:
        checks.extend(check_remote())

    if args.as_json:
        print(json.dumps({"checks": checks}, indent=2, ensure_ascii=False))
    else:
        for item in checks:
            print(f"[{item['status']}] {item['name']}: {item['detail']}")

    return 1 if any(c["status"] == "FAIL" for c in checks) else 0


if __name__ == "__main__":
    sys.exit(main())

"""Exercise the PR script with only a temporary Git remote and fake GitHub CLI."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


class ProposalTests(unittest.TestCase):
    def test_create_repeat_refresh_and_protect_edits(self):
        script = Path(__file__).resolve().parents[2] / "scripts/hanabok/propose.sh"
        bash = "C:/Program Files/Git/bin/bash.exe" if os.name == "nt" else "bash"
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            shutil.copyfile(script, root / "propose.sh")
            commands = r"""
set -euo pipefail
git init -q --bare remote.git
git init -q -b main work
cd work
git config user.email test@example.invalid
git config user.name tester
git remote add origin ../remote.git
mkdir -p frontend/vendor
touch frontend/vendor/base frontend/package.json frontend/package-lock.json
echo '{}' > products.json
git add .
git commit -qm base
git push -q origin main
export GITHUB_SHA=$(git rev-parse HEAD)
export GITHUB_SERVER_URL=https://example.invalid GITHUB_REPOSITORY=local/test GITHUB_RUN_ID=1 APP_SLUG=example
gh() {
  case "$1 $2" in
    "auth setup-git") ;;
    "pr list") if test -f ../opened; then echo 12; fi ;;
    "pr create") echo create >> ../opened ;;
    "api --method") echo edit >> ../opened ;;
    *) exit 8 ;;
  esac
}
jq() { echo packages; }
echo 1 > frontend/vendor/new.tgz
( source ../propose.sh )
tip=$(git rev-parse origin/automation/hanabok-packages)
( source ../propose.sh )
test "$(git rev-parse origin/automation/hanabok-packages)" = "$tip"
test "$(cat ../opened)" = create
echo 2 > frontend/vendor/new.tgz
( source ../propose.sh )
test "$(cat ../opened)" = $'create\nedit'
git merge-base --is-ancestor "$tip" origin/automation/hanabok-packages
git checkout -q -b manual origin/automation/hanabok-packages
git commit --allow-empty -qm manual
git push -q origin HEAD:refs/heads/automation/hanabok-packages
git checkout -q main
set +e
( source ../propose.sh )
status=$?
set -e
test "$status" != 0
test "$(git rev-parse manual)" = "$(git rev-parse origin/automation/hanabok-packages)"
"""
            result = subprocess.run([bash, "-c", commands], cwd=root, text=True,
                                    capture_output=True, timeout=60)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

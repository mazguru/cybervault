#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEST_DIR="$(mktemp -d)"
trap 'rm -rf "$TEST_DIR"' EXIT

git init -q --bare "$TEST_DIR/remote.git"
git init -q -b main "$TEST_DIR/source"
git -C "$TEST_DIR/source" config user.name "Deploy Test"
git -C "$TEST_DIR/source" config user.email "deploy-test@example.invalid"
git -C "$TEST_DIR/source" remote add origin "$TEST_DIR/remote.git"

mkdir -p "$TEST_DIR/bin" "$TEST_DIR/source/node_modules"
cat > "$TEST_DIR/bin/npm" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
if [ "$2" = "build:prod" ]; then
  mkdir -p dist/assets
  echo "$BUILD_VERSION" > dist/index.html
  echo "$BUILD_VERSION" > dist/server.cjs
  echo "$BUILD_VERSION" > "dist/assets/$BUILD_VERSION.js"
fi
EOF
chmod +x "$TEST_DIR/bin/npm"

cp "$SCRIPT_DIR/deploy.sh" "$TEST_DIR/source/deploy.sh"
printf '{}\n' > "$TEST_DIR/source/package.json"
printf '{}\n' > "$TEST_DIR/source/metadata.json"
printf 'example\n' > "$TEST_DIR/source/.env.example"
printf 'test\n' > "$TEST_DIR/source/README.md"
cd "$TEST_DIR/source"
export PATH="$TEST_DIR/bin:$PATH"

BUILD_VERSION=first bash deploy.sh first
FIRST="$(git --git-dir="$TEST_DIR/remote.git" rev-parse refs/heads/production)"
BUILD_VERSION=second bash deploy.sh second
SECOND="$(git --git-dir="$TEST_DIR/remote.git" rev-parse refs/heads/production)"

test "$(git --git-dir="$TEST_DIR/remote.git" rev-parse "$SECOND^")" = "$FIRST"
test "$(git --git-dir="$TEST_DIR/remote.git" show "$SECOND:dist/index.html")" = second
if git --git-dir="$TEST_DIR/remote.git" cat-file -e "$SECOND:dist/assets/first.js" 2>/dev/null; then
  echo "Asset build lama masih tersimpan di production." >&2
  exit 1
fi
echo "Deploy awal dan update fast-forward berhasil."

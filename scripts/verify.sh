#!/usr/bin/env bash
# 一键静态检查 + 单元测试 + Debug 构建。
# 用法：./scripts/verify.sh
set -euo pipefail

cd "$(dirname "$0")/.."

echo '==> tsc --noEmit'
npx tsc --noEmit

echo '==> eslint'
npx eslint App.tsx src __tests__ jest.setup.js

echo '==> jest'
npx jest --silent

echo '==> gradle JVM tests'
(cd android && ./gradlew :app:testDebugUnitTest)

echo '==> gradle assembleDebug'
(cd android && ./gradlew :app:assembleDebug)

echo 'All checks passed.'

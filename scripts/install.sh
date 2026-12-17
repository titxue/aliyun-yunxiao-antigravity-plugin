#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
TARGET_DIR="${HOME}/.gemini/config/plugins/aliyun-yunxiao"
ENV_FILE="${HOME}/.yunxiao-plugin.env"

TOKEN="${YUNXIAO_ACCESS_TOKEN:-}"
TOOLSETS="${DEVOPS_TOOLSETS:-code-management,organization-management,project-management}"
CODEUP_HOSTS_VAL="${CODEUP_HOSTS:-}"
SKIP_TOKEN_PROMPT="${SKIP_TOKEN_PROMPT:-0}"

for arg in "$@"; do
  case "${arg}" in
    --skip-token-prompt)
      SKIP_TOKEN_PROMPT=1
      ;;
  esac
done

echo "[aliyun-yunxiao] Installing plugin from ${REPO_ROOT} -> ${TARGET_DIR}"

rm -rf "${TARGET_DIR}"
mkdir -p "${TARGET_DIR}"

if [ ! -f "${REPO_ROOT}/ui/dist/workbench.html" ] || [ ! -f "${REPO_ROOT}/sidecars/workbench/dist/server.mjs" ]; then
  echo "[aliyun-yunxiao] Building MCP App workbench bundle..."
  (
    cd "${REPO_ROOT}"
    if [ ! -d "node_modules" ]; then
      npm install
    fi
    npm run build
  )
fi

for item in plugin.json mcp_config.json hooks.json package.json README.md CHANGELOG.md assets rules skills scripts sidecars ui; do
  if [ -e "${REPO_ROOT}/${item}" ]; then
    cp -R "${REPO_ROOT}/${item}" "${TARGET_DIR}/${item}"
  fi
done

chmod +x "${TARGET_DIR}/scripts/"*.sh "${TARGET_DIR}/scripts/"*.mjs \
  "${TARGET_DIR}/skills/yunxiao-codeup-context/scripts/"*.mjs 2>/dev/null || true

if [ "${SKIP_TOKEN_PROMPT}" != "1" ] && [ -z "${TOKEN}" ] && [ ! -f "${ENV_FILE}" ]; then
  echo ""
  read -r -p "请输入阿里云效个人访问令牌 YUNXIAO_ACCESS_TOKEN（留空可稍后手动写入 ${ENV_FILE}）: " INPUT_TOKEN || true
  TOKEN="${INPUT_TOKEN:-}"
fi

if [ -n "${TOKEN}" ] && [ ! -f "${ENV_FILE}" ]; then
  {
    echo "# Alibaba Cloud Yunxiao Antigravity Plugin Configuration"
    echo "YUNXIAO_ACCESS_TOKEN=${TOKEN}"
    echo "DEVOPS_TOOLSETS=${TOOLSETS}"
    if [ -n "${CODEUP_HOSTS_VAL}" ]; then
      echo "CODEUP_HOSTS=${CODEUP_HOSTS_VAL}"
    fi
  } > "${ENV_FILE}"
  chmod 600 "${ENV_FILE}"
  echo "[aliyun-yunxiao] Saved credentials to ${ENV_FILE} (mode 600)"
elif [ -f "${ENV_FILE}" ]; then
  echo "[aliyun-yunxiao] Keeping existing config file: ${ENV_FILE}"
else
  echo "[aliyun-yunxiao] Skipped token setup. Create ${ENV_FILE} before using MCP tools."
fi

echo ""
echo "[aliyun-yunxiao] Installation complete!"
echo "Open Antigravity -> Customizations / Plugins to verify 'aliyun-yunxiao' is enabled."

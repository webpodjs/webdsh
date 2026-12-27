#!/bin/sh
# Deploys WebDSH's site (README.md, "Deploy"): packs the Host tree, builds the page with the deployment's execution
# origins, stages the site (build.sh), runs its tests and deploys it with wrangler.
#
# Usage: deploy/deploy.sh [--env <environment>] [--no-deploy]   (default: wrangler.toml's top level)
#   --env production   dsh.webpod.top
#   --env staging      dsh-staging.webpod.top (and workers.dev)
#   --no-deploy        everything but wrangler deploy (to check a build)
# Environment: WEBDSH_EXEC_URL (default https://webpodexec.top/, where the page's WebPod version has its files under
# webpod/v<version>/: the Vite plugin's executionOrigin.url), WEBDSH_EXEC_SAME_SITE_URL (the execution origin on
# WebDSH's own site, default exec.webpod.top's files of that version; empty: none) and WEBDSH_EXEC_SAME_SITE (where the
# page uses it: webkit, the default, for Safari and every browser on iPhone and iPad; ios; all; none); wrangler's own
# (CLOUDFLARE_API_TOKEN, ...).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$(dirname "$here")
env=""
deploy=1
while [ $# -gt 0 ]; do
  case "$1" in
    --env) env="$2"; shift 2 ;;
    --no-deploy) deploy=""; shift ;;
    *) echo "usage: deploy/deploy.sh [--env <environment>] [--no-deploy]" >&2; exit 2 ;;
  esac
done

version=$(node -p 'require(process.argv[1]).version' "$root/web/webpod.json")
export WEBDSH_EXEC_URL="${WEBDSH_EXEC_URL:-https://webpodexec.top/}"
export WEBDSH_EXEC_SAME_SITE_URL="${WEBDSH_EXEC_SAME_SITE_URL-https://exec.webpod.top/webpod/v$version/}"
export WEBDSH_EXEC_SAME_SITE="${WEBDSH_EXEC_SAME_SITE:-webkit}"
echo "deploy: WebPod $version, execution origin $WEBDSH_EXEC_URL, on WebDSH's site ${WEBDSH_EXEC_SAME_SITE_URL:-none} ($WEBDSH_EXEC_SAME_SITE)"

node "$root/pack/pack.mjs"
(cd "$root/web" && npm ci --no-audit --no-fund && npm run build)
sh "$here/build.sh" "$root/web/dist"
(cd "$here" && npm install --no-audit --no-fund && npm test)
[ -n "$deploy" ] || exit 0
(cd "$here" && if [ -n "$env" ]; then npx wrangler deploy --env "$env"; else npx wrangler deploy; fi)

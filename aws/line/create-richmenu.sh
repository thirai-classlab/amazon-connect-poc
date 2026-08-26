#!/usr/bin/env bash
# LINE リッチメニュー(入居者メニュー)の作成・登録スクリプト。
#
# 前提: aws profile person-aws / Secrets Manager connect-poc/line に channelAccessToken 投入済み。
#       ImageMagick(magick)が必要。
# 画像: 本番は AI 生成画像(ai-image-gen / gpt-image-2)を 2500x1686 JPEG 化した richmenu-tenant.jpg。
#       LINE の画像上限は 1MB のため JPEG(q88 で ~270KB)を使う。PNG だと超過(413)する。
#       ※ SVG フォールバック版を使う場合は richmenu-tenant.svg → PNG 化して差し替える(末尾参照)。
# 使い方: aws/line/ で `./create-richmenu.sh`
#   1. richmenu-tenant.json でリッチメニュー作成
#   2. richmenu-tenant.jpg をアップロード
#   3. 全ユーザーのデフォルトに設定
# トークンは画面に出さない。
set -euo pipefail
cd "$(dirname "$0")"

: "${AWS_PROFILE:=person-aws}"
export AWS_PROFILE
SECRET_ID="${LINE_SECRET_ID:-connect-poc/line}"
IMAGE="${RICHMENU_IMAGE:-richmenu-tenant.jpg}"

echo "IMAGE: $IMAGE ($(magick identify -format '%wx%h %[size]B' "$IMAGE"))"

TOKEN=$(aws secretsmanager get-secret-value --secret-id "$SECRET_ID" --query SecretString --output text \
  | python3 -c "import sys,json;print(json.load(sys.stdin)['channelAccessToken'])")
[ -n "$TOKEN" ] || { echo "ERROR: channelAccessToken 取得失敗" >&2; exit 1; }

RID=$(curl -s -X POST https://api.line.me/v2/bot/richmenu \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d @richmenu-tenant.json | python3 -c "import sys,json;print(json.load(sys.stdin)['richMenuId'])")
echo "richMenuId=$RID"

curl -s -o /dev/null -w "upload: HTTP %{http_code}\n" -X POST \
  "https://api-data.line.me/v2/bot/richmenu/$RID/content" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: image/jpeg" \
  --data-binary @"$IMAGE"

curl -s -o /dev/null -w "set default: HTTP %{http_code}\n" -X POST \
  "https://api.line.me/v2/bot/user/all/richmenu/$RID" \
  -H "Authorization: Bearer $TOKEN"

echo "done. richMenuId=$RID"

# --- 更新/削除の参考 ---
# 一覧:   curl -s https://api.line.me/v2/bot/richmenu/list -H "Authorization: Bearer $TOKEN"
# 個別削除: curl -s -X DELETE https://api.line.me/v2/bot/richmenu/<RID> -H "Authorization: Bearer $TOKEN"

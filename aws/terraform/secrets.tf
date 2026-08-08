# Salesforce JWT Bearer フロー接続情報
#
# シークレット値を tfstate に残さないため、Terraform はコンテナ(aws_secretsmanager_secret)
# のみ管理し、aws_secretsmanager_secret_version は作成しない。
# 実値は apply 後に手動投入する:
#
#   aws secretsmanager put-secret-value \
#     --secret-id connect-poc/salesforce-jwt \
#     --secret-string '{
#       "client_id":   "<Connected App の Consumer Key>",
#       "username":    "<インテグレーションユーザー>",
#       "login_url":   "https://test.salesforce.com",
#       "private_key": "-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"
#     }'

resource "aws_secretsmanager_secret" "salesforce_jwt" {
  name        = var.salesforce_secret_name
  description = "Salesforce JWT Bearer flow credentials for Connect PoC (value is populated manually, never via Terraform)"

  # PoC: destroy 後すぐ同名で再作成できるようにする(本番では 7-30 日を推奨)
  recovery_window_in_days = 0
}

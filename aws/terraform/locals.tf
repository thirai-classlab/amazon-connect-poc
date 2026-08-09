data "aws_caller_identity" "current" {}

locals {
  account_id = data.aws_caller_identity.current.account_id

  connect_instance_alias = coalesce(
    var.connect_instance_alias,
    "${var.project_name}-${local.account_id}",
  )

  kb_bucket_name = "${var.project_name}-kb-${local.account_id}"

  # Q in Connect assistant(CLI 構築・Terraform 管理外)の ARN。
  # mcp-server Lambda の IAM(faq-search / セッション解決)で使用する
  qconnect_assistant_arn     = "arn:aws:wisdom:${var.aws_region}:${local.account_id}:assistant/${var.qconnect_assistant_id}"
  qconnect_session_arn_prefix = "arn:aws:wisdom:${var.aws_region}:${local.account_id}:session/${var.qconnect_assistant_id}"

  # チャット添付ファイル保存先。Connect の service-linked role は
  # arn:aws:s3:::amazon-connect-* のみ S3 アクセス許可を持つため、
  # バケット名は必ず amazon-connect- で始めること(project_name = amazon-connect-poc)
  attachments_bucket_name = "${var.project_name}-attachments-${local.account_id}"
  attachments_prefix      = "attachments"

  # 営業時間: 平日 9:00-18:00 JST(祝日等の定期オーバーライドは
  # 現行 AWS プロバイダに専用リソースが無いためコンソール / API で設定する — outputs.tf の注記参照)
  business_days = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"]

  business_hours_start = { hours = 9, minutes = 0 }
  business_hours_end   = { hours = 18, minutes = 0 }

  # 設計書 §3-3 有人転送表のカテゴリ別キュー 5 本
  connect_queues = {
    emergency = {
      name        = "緊急対応"
      description = "緊急対応(漏水・ガス・火災・閉じ込め)- 最優先"
    }
    repair = {
      name        = "修繕班"
      description = "修繕班(修繕・設備)"
    }
    contract = {
      name        = "契約班"
      description = "契約班(契約・更新・解約)"
    }
    accounting = {
      name        = "経理班"
      description = "経理班(家賃・引落し)"
    }
    brokerage = {
      name        = "仲介対応"
      description = "仲介対応(物確・内見)"
    }
  }
}

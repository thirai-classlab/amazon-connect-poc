# Amazon Connect インスタンス(東京)
#
# Terraform で管理できる範囲(AWS プロバイダ v6 時点):
#   instance / hours_of_operation / queue / contact_flow(+module) / routing_profile /
#   security_profile / user / quick_connect / vocabulary / phone_number(米国等のみ)/
#   lambda_function_association / bot_association / instance_storage_config
# コンソール・API 作業になるもの:
#   日本の 050 番号取得(KYC)/ AI agents(agentic self-service)/ チャット Widget /
#   Customer authentication(Cognito 連携)/ Queued callback 設定 / 営業時間の定期オーバーライド

resource "aws_connect_instance" "poc" {
  identity_management_type = "CONNECT_MANAGED"
  instance_alias           = local.connect_instance_alias
  inbound_calls_enabled    = true
  outbound_calls_enabled   = true

  contact_flow_logs_enabled = true
  contact_lens_enabled      = true
}

# 営業時間: 平日 9:00-18:00 JST
resource "aws_connect_hours_of_operation" "business_hours" {
  instance_id = aws_connect_instance.poc.id
  name        = "weekday-business-hours"
  description = "平日 9:00-18:00 JST(祝日オーバーライドはコンソール / API で追加)"
  time_zone   = "Asia/Tokyo"

  dynamic "config" {
    for_each = toset(local.business_days)
    content {
      day = config.value

      start_time {
        hours   = local.business_hours_start.hours
        minutes = local.business_hours_start.minutes
      }

      end_time {
        hours   = local.business_hours_end.hours
        minutes = local.business_hours_end.minutes
      }
    }
  }
}

# カテゴリ別キュー 5 本(設計書 §3-3: 緊急対応 / 修繕班 / 契約班 / 経理班 / 仲介対応)
resource "aws_connect_queue" "category" {
  for_each = local.connect_queues

  instance_id           = aws_connect_instance.poc.id
  name                  = each.value.name
  description           = each.value.description
  hours_of_operation_id = aws_connect_hours_of_operation.business_hours.hours_of_operation_id
}

# Connect から MCP サーバ Lambda を呼び出せるように関連付け
resource "aws_connect_lambda_function_association" "mcp_server" {
  instance_id  = aws_connect_instance.poc.id
  function_arn = aws_lambda_function.mcp_server.arn
}

# 音声入口フローから qic-session-data Lambda(発信者番号のセッションデータ登録)を呼び出せるように関連付け
resource "aws_connect_lambda_function_association" "qic_session_data" {
  instance_id  = aws_connect_instance.poc.id
  function_arn = aws_lambda_function.qic_session_data.arn
}

# チャット添付有効化(instance storage config ATTACHMENTS)
# これで CCP のエージェント側とカスタム UI(Participant API)の添付が有効になる。
# ホスト型チャット Widget の添付 ON はコンソール操作が別途必要(Widget 編集画面)
resource "aws_connect_instance_storage_config" "attachments" {
  instance_id   = aws_connect_instance.poc.id
  resource_type = "ATTACHMENTS"

  storage_config {
    storage_type = "S3"

    s3_config {
      bucket_name   = aws_s3_bucket.attachments.id
      bucket_prefix = local.attachments_prefix
    }
  }

  depends_on = [
    aws_s3_bucket_versioning.attachments,
    aws_s3_bucket_server_side_encryption_configuration.attachments,
  ]
}

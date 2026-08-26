# LINE 連携(docs/draft/line-integration-plan.md 案A を WebSocket 同期方式へ改訂):
#   LINE Messaging API → line-webhook(署名検証・即200・worker を非同期 invoke)
#     → line-relay(worker: WebSocket 同期で Connect チャット1ターン実行)→ LINE push
#
# 改訂理由(実機検証): 外部クライアントの CONNECT_CREDENTIALS のみでは Connect チャットフローが
# 進行しない(participant が WebSocket で aws/chat を subscribe して「参加」するまで
# CreateWisdomSession で停止)。そのため SNS chat streaming 方式は機能せず、chat-regression
# ハーネスと同じ WebSocket 同期方式へ変更(SNS/StartContactStreaming は撤去)。
#
# LINE の channel secret / access token は Secrets Manager(connect-poc/line)へ手動投入する。
# zip レイアウトは他 Lambda と同方針(line-shared/ 同梱・handler は "<function>/index.handler")。
# 整合は aws/lambda/line-packaging.test.mjs で担保。

locals {
  line_shared_files = {
    for f in fileset("${local.lambda_source_root}/line-shared", "*.mjs") :
    "line-shared/${f}" => "${local.lambda_source_root}/line-shared/${f}"
    if !endswith(f, ".test.mjs")
  }

  line_webhook_files = merge(local.line_shared_files, {
    for f in fileset("${local.lambda_source_root}/line-webhook", "*.mjs") :
    "line-webhook/${f}" => "${local.lambda_source_root}/line-webhook/${f}"
    if !endswith(f, ".test.mjs")
  })

  line_relay_files = merge(local.line_shared_files, {
    for f in fileset("${local.lambda_source_root}/line-relay", "*.mjs") :
    "line-relay/${f}" => "${local.lambda_source_root}/line-relay/${f}"
    if !endswith(f, ".test.mjs")
  })
}

# --- LINE 認証情報(値は手動投入。Terraform はコンテナのみ管理) ---
# 投入例:
#   aws secretsmanager put-secret-value --profile person-aws \
#     --secret-id connect-poc/line \
#     --secret-string '{"channelSecret":"<Messaging API チャネルシークレット>","channelAccessToken":"<チャネルアクセストークン>"}'
resource "aws_secretsmanager_secret" "line_credentials" {
  name        = var.line_secret_name
  description = "LINE Messaging API credentials (channelSecret / channelAccessToken) for the Connect PoC. Value is populated manually, never via Terraform"

  recovery_window_in_days = 0
}

# --- セッション対応表(lineUserId → Connect チャットのコンタクト再利用) ---
resource "aws_dynamodb_table" "line_sessions" {
  name         = "${var.project_name}-line-sessions"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "lineUserId"

  attribute {
    name = "lineUserId"
    type = "S"
  }

  # 無操作セッションの自動失効(エポック秒)
  ttl {
    attribute_name = "expiresAt"
    enabled        = true
  }

  # 保存データ暗号化(AWS managed KMS aws/dynamodb)。participantToken/connectionToken(実質
  # ベアラートークン)を格納するため明示する(監査 M4 対応)
  server_side_encryption {
    enabled = true
  }

  # 誤削除・破損時の復旧(監査 M4 対応)
  point_in_time_recovery {
    enabled = true
  }
}

# --- zip アーカイブ ---
data "archive_file" "line_webhook" {
  type        = "zip"
  output_path = "${local.lambda_build_dir}/line-webhook.zip"

  dynamic "source" {
    for_each = local.line_webhook_files
    content {
      filename = source.key
      content  = file(source.value)
    }
  }
}

data "archive_file" "line_relay" {
  type        = "zip"
  output_path = "${local.lambda_build_dir}/line-relay.zip"

  dynamic "source" {
    for_each = local.line_relay_files
    content {
      filename = source.key
      content  = file(source.value)
    }
  }
}

# --- ログ ---
resource "aws_cloudwatch_log_group" "line_webhook" {
  name              = "/aws/lambda/${var.project_name}-line-webhook"
  retention_in_days = var.lambda_log_retention_days
}

resource "aws_cloudwatch_log_group" "line_relay" {
  name              = "/aws/lambda/${var.project_name}-line-relay"
  retention_in_days = var.lambda_log_retention_days
}

# --- IAM(最小権限): line-webhook は署名検証と worker 非同期起動のみ ---
data "aws_iam_policy_document" "line_webhook" {
  statement {
    sid       = "WriteLogs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.line_webhook.arn}:*"]
  }

  # 署名検証に使う channelSecret の取得
  statement {
    sid       = "ReadLineSecret"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_secretsmanager_secret.line_credentials.arn]
  }

  # worker(line-relay)の非同期 invoke
  statement {
    sid       = "InvokeWorker"
    actions   = ["lambda:InvokeFunction"]
    resources = [aws_lambda_function.line_relay.arn]
  }
}

# --- IAM(最小権限): line-relay(worker)は Connect チャット実行と LINE push ---
data "aws_iam_policy_document" "line_relay" {
  statement {
    sid       = "WriteLogs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.line_relay.arn}:*"]
  }

  # push に使う channelAccessToken の取得
  statement {
    sid       = "ReadLineSecret"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_secretsmanager_secret.line_credentials.arn]
  }

  # セッション(lineUserId → contactId/participantToken)の読み書き + 終了時削除
  statement {
    sid       = "SessionStore"
    actions   = ["dynamodb:PutItem", "dynamodb:GetItem", "dynamodb:DeleteItem"]
    resources = [aws_dynamodb_table.line_sessions.arn]
  }

  # チャット開始: StartChatContact は contact-flow リソースに対して認可される
  statement {
    sid       = "ConnectStartChat"
    actions   = ["connect:StartChatContact"]
    resources = ["${aws_connect_instance.poc.arn}/contact-flow/*"]
  }

  # ユーザー主導の終了で使うコンタクト停止(StopContact は contact リソースに対して認可される)
  statement {
    sid       = "ConnectStopContact"
    actions   = ["connect:StopContact"]
    resources = ["${aws_connect_instance.poc.arn}/contact/*"]
  }

  # 参加者としての接続確立とメッセージ送信(ConnectParticipant はリソースレベル権限が無く * 必須)
  statement {
    sid       = "ConnectParticipant"
    actions   = ["connectparticipant:CreateParticipantConnection", "connectparticipant:SendMessage"]
    resources = ["*"]
  }

  # 多言語: Lex 未対応言語(中国語・韓国語等)の受信/応答を日本語⇔当該言語へ翻訳する
  # (Amazon Translate はリソースレベル権限が無く * 必須)
  statement {
    sid       = "TranslateMultilingual"
    actions   = ["translate:TranslateText"]
    resources = ["*"]
  }

}

resource "aws_iam_role" "line_webhook" {
  name               = "${var.project_name}-line-webhook"
  description        = "Execution role for the LINE webhook Lambda (verify signature, async-invoke worker)"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json
}

resource "aws_iam_role_policy" "line_webhook" {
  name   = "line-webhook-least-privilege"
  role   = aws_iam_role.line_webhook.id
  policy = data.aws_iam_policy_document.line_webhook.json
}

resource "aws_iam_role" "line_relay" {
  name               = "${var.project_name}-line-relay"
  description        = "Execution role for the LINE chat worker Lambda (WebSocket-synchronous Connect chat turn + LINE push)"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json
}

resource "aws_iam_role_policy" "line_relay" {
  name   = "line-relay-least-privilege"
  role   = aws_iam_role.line_relay.id
  policy = data.aws_iam_policy_document.line_relay.json
}

# --- Lambda(inbound 受付: line-webhook) ---
resource "aws_lambda_function" "line_webhook" {
  function_name = "${var.project_name}-line-webhook"
  description   = "LINE webhook receiver: verify X-Line-Signature, async-invoke the chat worker (line-relay), return 200 fast"
  role          = aws_iam_role.line_webhook.arn
  runtime       = var.lambda_runtime
  handler       = "line-webhook/index.handler"
  architectures = ["arm64"]
  timeout       = 15
  # メモリ増 = CPU 比例増。コールドスタート時の AWS SDK 動的 import が CPU 律速で、
  # LINE「検証」ボタンの短いタイムアウトを超過するため引き上げる(mcp-server と同じ方針)。
  memory_size = 1024

  # 監査 H1: 公開 Function URL(auth NONE)への攻撃で他 PoC Lambda と共有の同時実行枠を
  # 食い潰さないよう、この関数の被害を局所化する(WAF/CloudFront は本番ハードニング残)。
  reserved_concurrent_executions = 10

  filename         = data.archive_file.line_webhook.output_path
  source_code_hash = data.archive_file.line_webhook.output_base64sha256

  environment {
    variables = {
      WORKER_FUNCTION_NAME = aws_lambda_function.line_relay.function_name
      LINE_SECRET_ARN      = aws_secretsmanager_secret.line_credentials.arn
    }
  }

  depends_on = [aws_cloudwatch_log_group.line_webhook]
}

# 公開 webhook エンドポイント(Lambda Function URL・API Gateway 不要)。
# LINE サーバからの POST を受ける。CORS はサーバ間通信のため不要。
resource "aws_lambda_function_url" "line_webhook" {
  function_name      = aws_lambda_function.line_webhook.function_name
  authorization_type = "NONE" # 署名検証(X-Line-Signature)でなりすましを防ぐ
}

resource "aws_lambda_permission" "public_invoke_line_webhook" {
  statement_id           = "AllowPublicFunctionUrlInvoke"
  action                 = "lambda:InvokeFunctionUrl"
  function_name          = aws_lambda_function.line_webhook.function_name
  principal              = "*"
  function_url_auth_type = "NONE"
}

# --- Lambda(非同期 worker: line-relay) ---
# webhook から InvocationType=Event で { lineUserId, text } を受け、WebSocket 同期で
# Connect チャット1ターンを実行し AI 応答を LINE push する。AI 応答レイテンシ(数秒)を
# LINE の webhook タイムアウトから切り離すため timeout を長めにする。
resource "aws_lambda_function" "line_relay" {
  function_name = "${var.project_name}-line-relay"
  description   = "Async chat worker: runs a Connect chat turn over WebSocket (subscribe/send/collect) and pushes AI replies to LINE"
  role          = aws_iam_role.line_relay.arn
  runtime       = var.lambda_runtime
  handler       = "line-relay/index.handler"
  architectures = ["arm64"]
  # AI 応答(フィラー→ツール→回答は最大 20 秒超)+ 接続/翻訳オーバーヘッド + quiet(9s)を
  # 余裕をもって収容する(chat-turn の maxWaitMs=26s より十分大きく)。応答は届き次第 push 済み。
  timeout = 45
  # webhook より多くの SDK を import し WS/翻訳の CPU も乗るため 1024MB(memory 比例で CPU 増)。
  # デモ最適化。本番コスト最適化時は WS アイドル占有(×倍額)とのトレードオフを要再検討。
  memory_size = 1024

  filename         = data.archive_file.line_relay.output_path
  source_code_hash = data.archive_file.line_relay.output_base64sha256

  environment {
    variables = {
      CONNECT_INSTANCE_ID = aws_connect_instance.poc.id
      CONTACT_FLOW_ID     = aws_connect_contact_flow.selfservice_entry.contact_flow_id
      SESSION_TABLE_NAME  = aws_dynamodb_table.line_sessions.name
      LINE_SECRET_ARN     = aws_secretsmanager_secret.line_credentials.arn
      SESSION_TTL_SECONDS = "3600"
    }
  }

  depends_on = [aws_cloudwatch_log_group.line_relay]
}

# --- アラーム(タイムアウト/クラッシュ等の未捕捉失敗の検知) ---
# 非同期 invoke の未捕捉失敗(Lambda timeout / OOM / INIT 失敗)は handler の catch を通らず
# ユーザーに沈黙が返る。これらは Lambda の Errors メトリクスに計上されるためアラームで検知する。
# 注(本番ハードニング残): 落ちた invoke ペイロードの退避には DLQ(SQS)が望ましいが、
# terraform_user に sqs:CreateQueue 権限が無く未導入。権限付与後に SQS DLQ +
# aws_lambda_function_event_invoke_config(maximum_retry_attempts=0)を追加する。
resource "aws_cloudwatch_metric_alarm" "line_relay_errors" {
  alarm_name          = "${var.project_name}-line-relay-errors"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.line_relay.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_description   = "line-relay の未捕捉エラー(timeout/crash 等)。DLQ と併せて確認"
}

resource "aws_cloudwatch_metric_alarm" "line_webhook_errors" {
  alarm_name          = "${var.project_name}-line-webhook-errors"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.line_webhook.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_description   = "line-webhook の未捕捉エラー(受信経路の障害)"
}

# --- keep-warm(初回コールドスタート撲滅) ---
# 4 分間隔で webhook / relay を warmup ペイロードで invoke し、実行環境を温める。
# 各 handler は event.warmup===true を検知して SDK を先読みし即 return(Connect も LINE も呼ばない)。
resource "aws_cloudwatch_event_rule" "line_warm" {
  name                = "${var.project_name}-line-warm"
  description         = "Keep line-webhook / line-relay warm to avoid first-message cold start"
  schedule_expression = "rate(4 minutes)"
}

resource "aws_cloudwatch_event_target" "line_warm_webhook" {
  rule      = aws_cloudwatch_event_rule.line_warm.name
  target_id = "line-webhook-warm"
  arn       = aws_lambda_function.line_webhook.arn
  input     = jsonencode({ warmup = true })
}

resource "aws_cloudwatch_event_target" "line_warm_relay" {
  rule      = aws_cloudwatch_event_rule.line_warm.name
  target_id = "line-relay-warm"
  arn       = aws_lambda_function.line_relay.arn
  input     = jsonencode({ warmup = true })
}

resource "aws_lambda_permission" "events_invoke_line_webhook_warm" {
  statement_id  = "AllowEventBridgeWarm"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.line_webhook.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.line_warm.arn
}

resource "aws_lambda_permission" "events_invoke_line_relay_warm" {
  statement_id  = "AllowEventBridgeWarm"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.line_relay.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.line_warm.arn
}

# Lambda 関数 3 本
#   - mcp-server: Connect AI agents 用 MCP ツール実装(AgentCore Gateway の Lambda target)
#   - faq-sync:   Salesforce Faq__c → S3 KB バケット同期(1 日 1 回)
#   - qic-session-data: 音声入口フローから発信者番号を Q in Connect セッションデータへ登録
#     (UpdateSessionData / namespace=Custom。AI プロンプトの {{$.Custom.callerPhoneNumber}} が参照)
#
# zip レイアウト: 両関数とも共通モジュール aws/lambda/shared/ に依存するため、
# 関数ディレクトリ単体ではなく lambda/ のディレクトリ構造(<function>/ + shared/)のまま zip する。
# これにより実行時の相対 import(../shared/salesforce-auth.mjs)が /var/task 内で解決できる。
# handler は "<function>/index.handler"。整合は aws/lambda/packaging.test.mjs で担保。

locals {
  lambda_source_root = "${path.module}/../lambda"
  lambda_build_dir   = "${path.module}/.build"

  # 共通モジュール(*.test.mjs は除外)
  lambda_shared_files = {
    for f in fileset("${local.lambda_source_root}/shared", "*.mjs") :
    "shared/${f}" => "${local.lambda_source_root}/shared/${f}"
    if !endswith(f, ".test.mjs")
  }

  mcp_server_files = merge(local.lambda_shared_files, {
    for f in fileset("${local.lambda_source_root}/mcp-server", "*.mjs") :
    "mcp-server/${f}" => "${local.lambda_source_root}/mcp-server/${f}"
    if !endswith(f, ".test.mjs")
  })

  faq_sync_files = merge(local.lambda_shared_files, {
    for f in fileset("${local.lambda_source_root}/faq-sync", "*.mjs") :
    "faq-sync/${f}" => "${local.lambda_source_root}/faq-sync/${f}"
    if !endswith(f, ".test.mjs")
  })

  # qic-session-data は shared/(Salesforce 認証)に依存しない単体関数
  qic_session_data_files = {
    for f in fileset("${local.lambda_source_root}/qic-session-data", "*.mjs") :
    "qic-session-data/${f}" => "${local.lambda_source_root}/qic-session-data/${f}"
    if !endswith(f, ".test.mjs")
  }
}

data "archive_file" "mcp_server" {
  type        = "zip"
  output_path = "${local.lambda_build_dir}/mcp-server.zip"

  dynamic "source" {
    for_each = local.mcp_server_files
    content {
      filename = source.key
      content  = file(source.value)
    }
  }
}

data "archive_file" "faq_sync" {
  type        = "zip"
  output_path = "${local.lambda_build_dir}/faq-sync.zip"

  dynamic "source" {
    for_each = local.faq_sync_files
    content {
      filename = source.key
      content  = file(source.value)
    }
  }
}

data "archive_file" "qic_session_data" {
  type        = "zip"
  output_path = "${local.lambda_build_dir}/qic-session-data.zip"

  dynamic "source" {
    for_each = local.qic_session_data_files
    content {
      filename = source.key
      content  = file(source.value)
    }
  }
}

resource "aws_cloudwatch_log_group" "mcp_server" {
  name              = "/aws/lambda/${var.project_name}-mcp-server"
  retention_in_days = var.lambda_log_retention_days
}

resource "aws_cloudwatch_log_group" "faq_sync" {
  name              = "/aws/lambda/${var.project_name}-faq-sync"
  retention_in_days = var.lambda_log_retention_days
}

resource "aws_cloudwatch_log_group" "qic_session_data" {
  name              = "/aws/lambda/${var.project_name}-qic-session-data"
  retention_in_days = var.lambda_log_retention_days
}

resource "aws_lambda_function" "mcp_server" {
  function_name = "${var.project_name}-mcp-server"
  # メモリ増 = CPU 比例増(RSA-JWT 署名/TLS/JSON が CPU 律速のため通話レイテンシに直結)。256→1536MB
  description   = "MCP tool implementations for Connect AI agents (AgentCore Gateway Lambda target): identify / unit-availability / create-case / send-doc / rent-status / property-rule / faq-search / sms-otp"
  role          = aws_iam_role.mcp_server.arn
  runtime       = var.lambda_runtime
  handler       = "mcp-server/index.handler"
  architectures = ["arm64"]
  # 25 秒: Connect の MCP ツール 30 秒制限より先に自前のエラー応答を返す(承認済み起案 rev.4 承認事項 4)
  timeout     = 25
  memory_size = 1536

  filename         = data.archive_file.mcp_server.output_path
  source_code_hash = data.archive_file.mcp_server.output_base64sha256

  environment {
    variables = {
      SALESFORCE_SECRET_ARN = aws_secretsmanager_secret.salesforce_jwt.arn
      # faq-search(QueryAssistant)と create-case のセッション解決に使う Q in Connect assistant
      ASSISTANT_ID = var.qconnect_assistant_id
      # send-doc が資料 URL(materialUrl = <base>/u/<unitId>)を合成する Vercel 資料表示ページのベース URL
      VERCEL_BASE_URL = "https://pmc-poc-demo.vercel.app"
      # send-doc の資料リンク SES メール送信(宛先メールがある場合)の送信元アドレス。空文字は未設定 =
      # メールを送らず emailSent:false / not-configured を返す(グレースフル)。任意で SES_CONFIGURATION_SET を指定する。
      # 送信元は検証済みドメイン poc-classlab.jp(DKIM 検証済み・カスタム MAIL FROM = mail.poc-classlab.jp)
      SES_SENDER            = "no-reply@poc-classlab.jp"
      SES_CONFIGURATION_SET = ""
      # SES 本番アクセス承認済み。宛先固定は解除(空)= 顧客が指定/確認した実メールアドレスへ送信する。
      SES_SANDBOX_OVERRIDE_TO = ""
    }
  }

  depends_on = [aws_cloudwatch_log_group.mcp_server]
}

resource "aws_lambda_function" "faq_sync" {
  function_name = "${var.project_name}-faq-sync"
  description   = "Daily sync of Salesforce Faq__c records into the S3 knowledge base bucket"
  role          = aws_iam_role.faq_sync.arn
  runtime       = var.lambda_runtime
  handler       = "faq-sync/index.handler"
  architectures = ["arm64"]
  timeout       = 120
  memory_size   = 256

  filename         = data.archive_file.faq_sync.output_path
  source_code_hash = data.archive_file.faq_sync.output_base64sha256

  environment {
    variables = {
      SALESFORCE_SECRET_ARN = aws_secretsmanager_secret.salesforce_jwt.arn
      KB_BUCKET_NAME        = aws_s3_bucket.kb.bucket
    }
  }

  depends_on = [aws_cloudwatch_log_group.faq_sync]
}

# qic-session-data: 音声入口フロー(poc-voice-entry)の Invoke AWS Lambda function ブロックから
# 呼び出される。発信者番号($.CustomerEndpoint.Address)を UpdateSessionData で
# Q in Connect セッション(namespace=Custom / key=callerPhoneNumber)へ登録する。
# フローブロックの上限(8 秒)に合わせ timeout=8。環境変数は不要(ID は Session ARN から解決)
resource "aws_lambda_function" "qic_session_data" {
  function_name = "${var.project_name}-qic-session-data"
  description   = "Registers the caller phone number into the Q in Connect session data (UpdateSessionData Custom namespace) for the voice entry flow"
  role          = aws_iam_role.qic_session_data.arn
  runtime       = var.lambda_runtime
  handler       = "qic-session-data/index.handler"
  architectures = ["arm64"]
  timeout       = 8
  memory_size   = 128

  filename         = data.archive_file.qic_session_data.output_path
  source_code_hash = data.archive_file.qic_session_data.output_base64sha256

  depends_on = [aws_cloudwatch_log_group.qic_session_data]
}

# Connect フローからの Invoke を許可(関連付けは connect.tf の
# aws_connect_lambda_function_association.qic_session_data)
resource "aws_lambda_permission" "connect_invoke_qic_session_data" {
  statement_id  = "AllowConnectInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.qic_session_data.function_name
  principal     = "connect.amazonaws.com"
  source_arn    = aws_connect_instance.poc.arn
}

# NOTE: mcp-server への connect.amazonaws.com からの aws_lambda_permission は削除済み。
# 呼び出し経路が Connect 直接 → AgentCore Gateway(実行ロールの IAM)経由に変わったため
# (承認済み起案 docs/draft/mcp-agentcore-gateway-update.md §5-1。ロールは agentcore.tf)。

# faq-sync の日次スケジュール(EventBridge)
resource "aws_cloudwatch_event_rule" "faq_sync_daily" {
  name                = "${var.project_name}-faq-sync-daily"
  description         = "Trigger Faq__c to S3 sync once a day (03:00 JST)"
  schedule_expression = var.faq_sync_schedule_expression
}

resource "aws_cloudwatch_event_target" "faq_sync" {
  rule      = aws_cloudwatch_event_rule.faq_sync_daily.name
  target_id = "faq-sync-lambda"
  arn       = aws_lambda_function.faq_sync.arn
}

resource "aws_lambda_permission" "eventbridge_invoke_faq_sync" {
  statement_id  = "AllowEventBridgeInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.faq_sync.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.faq_sync_daily.arn
}

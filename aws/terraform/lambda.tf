# Lambda 関数 2 本
#   - mcp-server: Connect AI agents 用 MCP サーバの器(現段階はヘルスチェックスタブ)
#   - faq-sync:   Salesforce Faq__c → S3 KB バケット同期(1 日 1 回)

locals {
  lambda_source_root = "${path.module}/../lambda"
  lambda_build_dir   = "${path.module}/.build"
}

data "archive_file" "mcp_server" {
  type        = "zip"
  source_dir  = "${local.lambda_source_root}/mcp-server"
  output_path = "${local.lambda_build_dir}/mcp-server.zip"
  excludes    = ["*.test.mjs"]
}

data "archive_file" "faq_sync" {
  type        = "zip"
  source_dir  = "${local.lambda_source_root}/faq-sync"
  output_path = "${local.lambda_build_dir}/faq-sync.zip"
  excludes    = ["*.test.mjs"]
}

resource "aws_cloudwatch_log_group" "mcp_server" {
  name              = "/aws/lambda/${var.project_name}-mcp-server"
  retention_in_days = var.lambda_log_retention_days
}

resource "aws_cloudwatch_log_group" "faq_sync" {
  name              = "/aws/lambda/${var.project_name}-faq-sync"
  retention_in_days = var.lambda_log_retention_days
}

resource "aws_lambda_function" "mcp_server" {
  function_name = "${var.project_name}-mcp-server"
  description   = "MCP server for Connect AI agents (health-check stub until Apex REST I/F is fixed)"
  role          = aws_iam_role.mcp_server.arn
  runtime       = var.lambda_runtime
  handler       = "index.handler"
  architectures = ["arm64"]
  timeout       = 30
  memory_size   = 256

  filename         = data.archive_file.mcp_server.output_path
  source_code_hash = data.archive_file.mcp_server.output_base64sha256

  environment {
    variables = {
      SALESFORCE_SECRET_ARN = aws_secretsmanager_secret.salesforce_jwt.arn
    }
  }

  depends_on = [aws_cloudwatch_log_group.mcp_server]
}

resource "aws_lambda_function" "faq_sync" {
  function_name = "${var.project_name}-faq-sync"
  description   = "Daily sync of Salesforce Faq__c records into the S3 knowledge base bucket"
  role          = aws_iam_role.faq_sync.arn
  runtime       = var.lambda_runtime
  handler       = "index.handler"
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

# Connect インスタンスからの Lambda 呼出し許可
resource "aws_lambda_permission" "connect_invoke_mcp_server" {
  statement_id  = "AllowConnectInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.mcp_server.function_name
  principal     = "connect.amazonaws.com"
  source_arn    = aws_connect_instance.poc.arn
}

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

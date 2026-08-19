# demo-data-api: デモページ(公開・Vercel)向けの SF ライブ読み取り公開 API。
#
# Lambda(demo-data-api)が connect-poc org を固定ホワイトリスト SOQL で read-only 照会し、
# スナップショットと同一のマスクを通した非 PII JSON を返す。公開 HTTP API v2 で GET /data/{domain}。
# 完全ノーキャッシュ(Lambda 側 cache-control: no-store)。
#
# zip レイアウトは mcp-server / faq-sync と同方針: 共通モジュール aws/lambda/shared/ を同梱し、
# handler は "demo-data-api/index.handler"(実行時の ../shared/salesforce-auth.mjs 相対 import を解決)。

locals {
  demo_data_api_files = merge(local.lambda_shared_files, {
    for f in fileset("${local.lambda_source_root}/demo-data-api", "*.mjs") :
    "demo-data-api/${f}" => "${local.lambda_source_root}/demo-data-api/${f}"
    if !endswith(f, ".test.mjs")
  })

  # 公開デモページ(Vercel)のオリジン。HTTP API の CORS をこの 1 オリジンに限定する
  demo_data_api_allowed_origin = "https://pmc-poc-demo.vercel.app"
}

data "archive_file" "demo_data_api" {
  type        = "zip"
  output_path = "${local.lambda_build_dir}/demo-data-api.zip"

  dynamic "source" {
    for_each = local.demo_data_api_files
    content {
      filename = source.key
      content  = file(source.value)
    }
  }
}

resource "aws_cloudwatch_log_group" "demo_data_api" {
  name              = "/aws/lambda/${var.project_name}-demo-data-api"
  retention_in_days = var.lambda_log_retention_days
}

# 実行ロール(最小権限): CloudWatch Logs 書込み + Salesforce JWT シークレット読取りのみ
data "aws_iam_policy_document" "demo_data_api" {
  statement {
    sid = "WriteLogs"
    actions = [
      "logs:CreateLogStream",
      "logs:PutLogEvents",
    ]
    resources = ["${aws_cloudwatch_log_group.demo_data_api.arn}:*"]
  }

  statement {
    sid       = "ReadSalesforceSecret"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_secretsmanager_secret.salesforce_jwt.arn]
  }
}

resource "aws_iam_role" "demo_data_api" {
  name               = "${var.project_name}-demo-data-api"
  description        = "Execution role for the public demo-data-api Lambda (SF live read, masked non-PII)"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json
}

resource "aws_iam_role_policy" "demo_data_api" {
  name   = "demo-data-api-least-privilege"
  role   = aws_iam_role.demo_data_api.id
  policy = data.aws_iam_policy_document.demo_data_api.json
}

resource "aws_lambda_function" "demo_data_api" {
  function_name = "${var.project_name}-demo-data-api"
  description   = "Public read-only SF live API for the demo site (fixed whitelist SOQL, masked non-PII JSON, no-store)"
  role          = aws_iam_role.demo_data_api.arn
  runtime       = var.lambda_runtime
  handler       = "demo-data-api/index.handler"
  architectures = ["arm64"]
  timeout       = 15
  memory_size   = 512

  filename         = data.archive_file.demo_data_api.output_path
  source_code_hash = data.archive_file.demo_data_api.output_base64sha256

  environment {
    variables = {
      SALESFORCE_SECRET_ARN = aws_secretsmanager_secret.salesforce_jwt.arn
    }
  }

  depends_on = [aws_cloudwatch_log_group.demo_data_api]
}

# --- 公開エンドポイント(Lambda Function URL・API Gateway 不要) ---
# 注: API Gateway は terraform_user に権限が無いため Function URL を採用。
#     ハンドラは rawPath("/data/<domain>")からドメインを解決する。

resource "aws_lambda_function_url" "demo_data_api" {
  function_name      = aws_lambda_function.demo_data_api.function_name
  authorization_type = "NONE" # 公開読み取り(マスク済み・非 PII のみ返す前提)

  # CORS はデモページ(Vercel)オリジンに限定。GET のみ許可
  cors {
    allow_origins = [local.demo_data_api_allowed_origin]
    allow_methods = ["GET"]
    allow_headers = ["content-type"]
    max_age       = 300
  }
}

# 認証なし Function URL の公開呼び出しを許可
resource "aws_lambda_permission" "public_invoke_demo_data_api" {
  statement_id           = "AllowPublicFunctionUrlInvoke"
  action                 = "lambda:InvokeFunctionUrl"
  function_name          = aws_lambda_function.demo_data_api.function_name
  principal              = "*"
  function_url_auth_type = "NONE"
}

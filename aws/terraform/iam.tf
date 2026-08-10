# Lambda 実行ロール(最小権限)
#
# - mcp-server: CloudWatch Logs 書込み + Salesforce JWT シークレット読取り
# - faq-sync:   上記 + KB バケット(faq/ プレフィックス)への読み書き
# - qic-session-data: CloudWatch Logs 書込み + wisdom:UpdateSessionData(assistant のセッション限定)

data "aws_iam_policy_document" "lambda_assume_role" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

data "aws_iam_policy_document" "mcp_server" {
  statement {
    sid = "WriteLogs"
    actions = [
      "logs:CreateLogStream",
      "logs:PutLogEvents",
    ]
    resources = ["${aws_cloudwatch_log_group.mcp_server.arn}:*"]
  }

  statement {
    sid       = "ReadSalesforceSecret"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_secretsmanager_secret.salesforce_jwt.arn]
  }

  # faq-search(QueryAssistant)と create-case のセッション解決(GetSession / SearchSessions)。
  # assistant は CLI 構築のため ARN を変数から組み立てる(qconnect の IAM アクションは wisdom:*)
  # SearchSessions は assistant 配下リソース(assistant/<id>/*)を要求するためワイルドカードも許可する
  # (欠落していると AccessDeniedException → ConnectContactId__c が null になる)
  statement {
    sid = "QConnectFaqSearchAndSessionResolve"
    actions = [
      "wisdom:QueryAssistant",
      "wisdom:SearchSessions",
      "wisdom:GetSession",
    ]
    resources = [
      local.qconnect_assistant_arn,
      "${local.qconnect_assistant_arn}/*",
      "${local.qconnect_session_arn_prefix}/*",
    ]
  }
}

data "aws_iam_policy_document" "faq_sync" {
  statement {
    sid = "WriteLogs"
    actions = [
      "logs:CreateLogStream",
      "logs:PutLogEvents",
    ]
    resources = ["${aws_cloudwatch_log_group.faq_sync.arn}:*"]
  }

  statement {
    sid       = "ReadSalesforceSecret"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_secretsmanager_secret.salesforce_jwt.arn]
  }

  statement {
    sid       = "ListKbBucket"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.kb.arn]

    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values   = ["faq/*", "faq/"]
    }
  }

  statement {
    sid = "SyncKbObjects"
    actions = [
      "s3:PutObject",
      "s3:GetObject",
      "s3:DeleteObject",
    ]
    resources = ["${aws_s3_bucket.kb.arn}/faq/*"]
  }
}

resource "aws_iam_role" "mcp_server" {
  name               = "${var.project_name}-mcp-server"
  description        = "Execution role for the MCP server Lambda"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json
}

resource "aws_iam_role_policy" "mcp_server" {
  name   = "mcp-server-least-privilege"
  role   = aws_iam_role.mcp_server.id
  policy = data.aws_iam_policy_document.mcp_server.json
}

resource "aws_iam_role" "faq_sync" {
  name               = "${var.project_name}-faq-sync"
  description        = "Execution role for the Faq__c to S3 sync Lambda"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json
}

resource "aws_iam_role_policy" "faq_sync" {
  name   = "faq-sync-least-privilege"
  role   = aws_iam_role.faq_sync.id
  policy = data.aws_iam_policy_document.faq_sync.json
}

data "aws_iam_policy_document" "qic_session_data" {
  statement {
    sid = "WriteLogs"
    actions = [
      "logs:CreateLogStream",
      "logs:PutLogEvents",
    ]
    resources = ["${aws_cloudwatch_log_group.qic_session_data.arn}:*"]
  }

  # 発信者番号のセッションデータ登録(qconnect の IAM アクションは wisdom:*)
  statement {
    sid       = "QConnectUpdateSessionData"
    actions   = ["wisdom:UpdateSessionData"]
    resources = ["${local.qconnect_session_arn_prefix}/*"]
  }
}

resource "aws_iam_role" "qic_session_data" {
  name               = "${var.project_name}-qic-session-data"
  description        = "Execution role for the Q in Connect session data Lambda (voice caller number)"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json
}

resource "aws_iam_role_policy" "qic_session_data" {
  name   = "qic-session-data-least-privilege"
  role   = aws_iam_role.qic_session_data.id
  policy = data.aws_iam_policy_document.qic_session_data.json
}

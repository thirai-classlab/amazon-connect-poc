# Bedrock AgentCore Gateway(Connect AI agents の MCP 接続点)
#
# 承認済み起案: docs/draft/mcp-agentcore-gateway-update.md(rev.4)
#   - Connect AI agents → Gateway(MCP / inbound auth = Connect インスタンス自身の OIDC JWT)
#   - Gateway → mcp-server Lambda(Lambda target / outbound auth = Gateway 実行ロールの IAM)
#   - ツールスキーマは aws/lambda/mcp-server/tool-schema.json を単一の正として
#     jsondecode(file()) で読み込み、inline_payload ブロックに動的展開する
#
# 【2 段階 apply】inbound auth の allowed audiences には自身の Gateway ID を設定する仕様のため:
#   1) var.agentcore_gateway_allowed_audiences = 既定(プレースホルダ)のまま apply → Gateway 作成
#   2) output の agentcore_gateway_id を terraform.tfvars の
#      agentcore_gateway_allowed_audiences に設定して再 apply(in-place 更新)
# 以後の plan / apply は通常運用。
#
# Terraform 管理外(コンソール手動): Connect 管理画面の Add integration
# (Integration type: MCP server → 本 Gateway 選択 → インスタンス関連付け)、
# AI agent へのツール追加 + security profile 割当。

locals {
  # Connect インスタンス(CONNECT_MANAGED)自身が OIDC IdP として JWT を発行する
  connect_oidc_discovery_url = "https://${aws_connect_instance.poc.instance_alias}.my.connect.aws/.well-known/openid-configuration"

  # ツールスキーマ 8 種(identify / unit-availability / create-case / send-doc / rent-status / property-rule / faq-search / sms-otp)
  mcp_tool_schema = jsondecode(file("${local.lambda_source_root}/mcp-server/tool-schema.json"))
}

# Gateway 実行ロール: Lambda target の呼び出し(outbound auth = IAM)専用
data "aws_iam_policy_document" "agentcore_gateway_assume_role" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["bedrock-agentcore.amazonaws.com"]
    }

    # confused deputy 対策(公式ガイドの推奨条件)
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account_id]
    }

    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = ["arn:aws:bedrock-agentcore:${var.aws_region}:${local.account_id}:gateway/*"]
    }
  }
}

data "aws_iam_policy_document" "agentcore_gateway" {
  statement {
    sid       = "InvokeMcpServerLambda"
    actions   = ["lambda:InvokeFunction"]
    resources = [aws_lambda_function.mcp_server.arn]
  }
}

resource "aws_iam_role" "agentcore_gateway" {
  name               = "${var.project_name}-agentcore-gateway"
  description        = "Execution role for the AgentCore Gateway (invokes the mcp-server Lambda target)"
  assume_role_policy = data.aws_iam_policy_document.agentcore_gateway_assume_role.json
}

resource "aws_iam_role_policy" "agentcore_gateway" {
  name   = "agentcore-gateway-least-privilege"
  role   = aws_iam_role.agentcore_gateway.id
  policy = data.aws_iam_policy_document.agentcore_gateway.json
}

resource "aws_bedrockagentcore_gateway" "mcp" {
  name            = "${var.project_name}-mcp"
  description     = "MCP gateway for Connect AI agents (Lambda target: mcp-server)"
  role_arn        = aws_iam_role.agentcore_gateway.arn
  protocol_type   = "MCP"
  authorizer_type = "CUSTOM_JWT"

  authorizer_configuration {
    custom_jwt_authorizer {
      # Connect 用に必須なのは discovery URL + allowed audiences(= Gateway ID)のみ
      # (allowed clients / scopes / custom claims は不要 — 起案 §2-1)
      discovery_url    = local.connect_oidc_discovery_url
      allowed_audience = var.agentcore_gateway_allowed_audiences
    }
  }
}

resource "aws_bedrockagentcore_gateway_target" "mcp_server" {
  gateway_identifier = aws_bedrockagentcore_gateway.mcp.gateway_id
  name               = "mcp-server"
  description        = "Lambda target exposing Salesforce/Q-in-Connect-backed tools: identify / unit-availability / create-case / send-doc / rent-status / property-rule / viewing-slots / create-viewing / faq-search / sms-otp"

  # Lambda target の outbound auth は Gateway 実行ロール(SigV4 不要の IAM ロール認証)
  credential_provider_configuration {
    gateway_iam_role {}
  }

  target_configuration {
    mcp {
      lambda {
        lambda_arn = aws_lambda_function.mcp_server.arn

        tool_schema {
          dynamic "inline_payload" {
            for_each = local.mcp_tool_schema

            content {
              name        = inline_payload.value.name
              description = inline_payload.value.description

              input_schema {
                type = inline_payload.value.inputSchema.type

                dynamic "property" {
                  for_each = inline_payload.value.inputSchema.properties

                  content {
                    name        = property.key
                    type        = property.value.type
                    description = property.value.description
                    required    = contains(lookup(inline_payload.value.inputSchema, "required", []), property.key)
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}

variable "aws_region" {
  description = "AWS region for the PoC resources"
  type        = string
  default     = "ap-northeast-1"
}

variable "aws_profile" {
  description = "AWS CLI profile used for authentication (account 350655711289)"
  type        = string
  default     = "person-aws"
}

variable "project_name" {
  description = "Project identifier used for resource naming and tagging"
  type        = string
  default     = "amazon-connect-poc"
}

variable "environment" {
  description = "Environment name used for tagging"
  type        = string
  default     = "poc"
}

variable "connect_instance_alias" {
  description = "Amazon Connect instance alias (globally unique). Defaults to <project_name>-<account_id> when null"
  type        = string
  default     = null
}

variable "lambda_runtime" {
  description = "Lambda runtime for the MCP server and faq-sync functions"
  type        = string
  default     = "nodejs22.x"
}

variable "lambda_log_retention_days" {
  description = "CloudWatch Logs retention in days for Lambda log groups"
  type        = number
  default     = 30
}

variable "faq_sync_schedule_expression" {
  description = "EventBridge schedule for the Faq__c to S3 sync (UTC). Default 18:00 UTC = 03:00 JST daily"
  type        = string
  default     = "cron(0 18 * * ? *)"
}

variable "salesforce_secret_name" {
  description = "Secrets Manager secret name holding the Salesforce JWT connection settings"
  type        = string
  default     = "connect-poc/salesforce-jwt"
}

variable "agentcore_gateway_allowed_audiences" {
  description = <<-EOT
    AgentCore Gateway inbound auth (custom JWT) の allowed audiences。
    正しい値は自身の Gateway ID(Connect が送る JWT の aud クレーム)だが、
    作成前は ID が未確定のため 2 段階 apply とする:
    1 回目はこの既定値(プレースホルダ)で作成し、output の agentcore_gateway_id を
    terraform.tfvars に設定して 2 回目の apply で確定させる。
  EOT
  type        = set(string)
  default     = ["pending-gateway-id"]
}

variable "qconnect_assistant_id" {
  description = <<-EOT
    Q in Connect assistant の ID(CLI 構築のため Terraform 管理外)。
    mcp-server Lambda が faq-search(wisdom:QueryAssistant)と create-case の
    セッション解決(wisdom:GetSession / SearchSessions)に使用する。
    値は terraform.tfvars で指定する。
  EOT
  type        = string
}

variable "line_secret_name" {
  description = "Secrets Manager secret name holding the LINE Messaging API credentials (channelSecret / channelAccessToken). Populate the value manually (see line.tf)"
  type        = string
  default     = "connect-poc/line"
}

variable "kb_bucket_force_destroy" {
  description = "Allow destroying the KB bucket even when it contains objects (PoC convenience; set false for production)"
  type        = bool
  default     = true
}

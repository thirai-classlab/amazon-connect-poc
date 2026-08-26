output "connect_instance_id" {
  description = "Amazon Connect instance ID"
  value       = aws_connect_instance.poc.id
}

output "connect_instance_arn" {
  description = "Amazon Connect instance ARN"
  value       = aws_connect_instance.poc.arn
}

output "connect_instance_alias" {
  description = "Amazon Connect instance alias (access URL: https://<alias>.my.connect.aws)"
  value       = local.connect_instance_alias
}

output "connect_hours_of_operation_id" {
  description = "Business hours (weekday 9:00-18:00 JST) ID. Holiday overrides must be added via console/API"
  value       = aws_connect_hours_of_operation.business_hours.hours_of_operation_id
}

output "connect_queue_ids" {
  description = "Category queue IDs keyed by category (emergency / repair / contract / accounting / brokerage)"
  value       = { for key, queue in aws_connect_queue.category : key => queue.queue_id }
}

output "mcp_server_lambda_arn" {
  description = "MCP server Lambda function ARN"
  value       = aws_lambda_function.mcp_server.arn
}

output "faq_sync_lambda_arn" {
  description = "Faq__c to S3 sync Lambda function ARN"
  value       = aws_lambda_function.faq_sync.arn
}

output "kb_bucket_name" {
  description = "S3 bucket name for the AI knowledge base (Faq__c sync target)"
  value       = aws_s3_bucket.kb.bucket
}

output "agentcore_gateway_id" {
  description = "AgentCore Gateway ID. Set this as agentcore_gateway_allowed_audiences in terraform.tfvars (2nd-stage apply) and as the allowed audience for the Connect integration"
  value       = aws_bedrockagentcore_gateway.mcp.gateway_id
}

output "agentcore_gateway_url" {
  description = "AgentCore Gateway MCP endpoint URL (used by the Connect MCP server integration)"
  value       = aws_bedrockagentcore_gateway.mcp.gateway_url
}

output "agentcore_gateway_discovery_url" {
  description = "OIDC discovery URL configured for the gateway inbound auth (Connect instance as IdP)"
  value       = local.connect_oidc_discovery_url
}

output "salesforce_jwt_secret_arn" {
  description = "Secrets Manager ARN for the Salesforce JWT credentials (populate the value manually, see secrets.tf)"
  value       = aws_secretsmanager_secret.salesforce_jwt.arn
}

output "connect_selfservice_flow_id" {
  description = "poc-selfservice-entry contact flow ID (chat entry for Q in Connect agentic self-service)"
  value       = aws_connect_contact_flow.selfservice_entry.contact_flow_id
}

output "connect_voice_flow_id" {
  description = "poc-voice-entry contact flow ID (voice entry for agentic voice; +1 402-810-7536 is associated via API)"
  value       = aws_connect_contact_flow.voice_entry.contact_flow_id
}

output "connect_voice_broker_flow_id" {
  description = "poc-voice-broker-entry contact flow ID (broker-only property-check voice entry; dedicated US DID is associated via API)"
  value       = aws_connect_contact_flow.voice_broker_entry.contact_flow_id
}

output "demo_data_api_endpoint" {
  description = "Public demo data API base URL. Set as the demo site VITE_API_BASE; call GET <endpoint>/data/{domain} (domain in properties/faqs/reservations/inquiries/summary)"
  value       = trimsuffix(aws_lambda_function_url.demo_data_api.function_url, "/")
}

output "line_webhook_url" {
  description = "LINE webhook endpoint (Lambda Function URL). Register this as the Messaging API webhook URL in the LINE Developers Console"
  value       = trimsuffix(aws_lambda_function_url.line_webhook.function_url, "/")
}

output "line_sessions_table_name" {
  description = "DynamoDB table name for LINE <-> Connect chat session mapping (TTL + contactId-index)"
  value       = aws_dynamodb_table.line_sessions.name
}

output "line_credentials_secret_arn" {
  description = "Secrets Manager ARN for the LINE credentials (populate channelSecret / channelAccessToken manually, see line.tf)"
  value       = aws_secretsmanager_secret.line_credentials.arn
}

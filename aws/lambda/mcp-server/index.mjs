/**
 * mcp-server Lambda: Connect AI agents 用 MCP サーバの器(スタブ)。
 *
 * 現段階はヘルスチェック応答のみ。MCP ツール実装(identify / unit-availability /
 * create-case / send-doc / sms-otp)は Apex REST /bot/* の I/F 確定後に別タスクで実装する。
 *
 * Salesforce 認証情報は SALESFORCE_SECRET_ARN(Secrets Manager)から取得する設計。
 */
const SERVICE_NAME = "connect-poc-mcp-server";

export const handler = async (event) => {
  console.log("mcp-server invoked:", JSON.stringify(event ?? {}));

  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      status: "ok",
      service: SERVICE_NAME,
      message: "Health check stub. MCP tools are not implemented yet.",
      timestamp: new Date().toISOString(),
    }),
  };
};

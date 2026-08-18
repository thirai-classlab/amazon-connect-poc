# §6 MCP 登録(AgentCore Gateway 経由)— 全手順

> [SKILL.md](../SKILL.md) §6 の深掘り。Lambda(mcp-server)の MCP ツールを Connect の AI エージェントから呼べるようにする登録・追加手順と、音声セッションデータの配線。
> 根拠: `docs/runbook/aws-phase0-setup.md`(§2-6・§2-7・§2-9・§2-10)/ `docs/PROJECT-STATE.md`(§3)/ `aws/lambda/mcp-server/tool-schema.json` / `aws/terraform/flows.tf`。

## 目的

サードパーティ MCP ツールは **AgentCore Gateway 経由で Connect に登録**するのが公式方式。Lambda が MCP ツールの実体(Gateway の target)、Connect からは app-integrations の MCP_SERVER application として参照する。

## 場所・前提

- Gateway 本体・target・Lambda は Terraform(`aws/terraform/agentcore.tf` ほか)。Connect への登録(app-integrations / integration-association)と SP 更新は **scratchpad venv boto3**(aws CLI 未対応)。
- Gateway: `amazon-connect-poc-mcp-bmuhek7jll`(READY)。endpoint `https://amazon-connect-poc-mcp-bmuhek7jll.gateway.bedrock-agentcore.ap-northeast-1.amazonaws.com/mcp`。Gateway ID は `terraform.tfvars`(gitignore)。
- 制約(常に意識): MCP ツール呼び出し **30 秒タイムアウト** / **1 Gateway = 1 Connect インスタンス** / Gateway の **Inbound Identity の Allowed audiences = Gateway ID**(未設定だとトークン拒否でツール失敗)。Inbound Discovery URL = `https://amazon-connect-poc-350655711289.my.connect.aws/.well-known/openid-configuration`(Connect インスタンス自身が OIDC IdP)。

## MCP ツール一覧(10 種・tool-schema.json)

`aws/lambda/mcp-server/tool-schema.json` が正。sms-otp は Phase 2 スタブ(success=false / NotImplemented)。

| ツール | 用途(要約) | required |
|---|---|---|
| identify | 発信者 E.164 → 顧客・契約・未クローズ Case を一括照会(冒頭 1 回) | phoneE164 |
| unit-availability | 物件名(部分一致・カナ可)+ 任意 roomNumber で空室/物確 | propertyName |
| create-case | 問い合わせを Case 起票 → receiptNumber。connectContactId は Lambda 側で解決 | recordType, subject |
| send-doc | 部屋の資料(マイソク/画像/VR)URL を照会 | (unitId か propertyName+roomNumber) |
| rent-status | 特定済み顧客のみ・家賃請求照会(contactId 必須) | contactId |
| property-rule | 物件の生活ルール(ゴミ出し等)を propertyId / contactId で照会 | (propertyId か contactId) |
| viewing-slots | 内見空き枠(10:00-18:00 JST・30分)。埋まり枠は案内しない | (unitId / propertyId / propertyName) |
| create-viewing | 内見仮予約 → reservationNumber。先に viewing-slots で確認 | unitId, startAt |
| faq-search | FAQ 検索(Lambda 内で qconnect QueryAssistant)。EXTERNAL KB の Retrieve 不能への根本対策 | query |
| sms-otp | 【Phase 2 スタブ】SMS OTP。現状 NotImplemented | phoneE164 |

## 実行 — 新 MCP ツールを 1 種追加する場合(3 箇所を揃える)

新ツールは **必ず次の 3 箇所を同一名で揃える**(1 つでも欠けると呼べない/拒否される):

1. **Gateway target(tool-schema.json)**: `aws/lambda/mcp-server/tool-schema.json` にツール定義(name/description/inputSchema)を追加し、mcp-server 本体に実装 → `cd aws/terraform && terraform apply`(target の inlinePayload が更新される。code hash のみ差分 → 再 plan No changes)。
2. **SP `poc-ai-agent` の Applications**: 当該ツールを追加。`update-security-profile` の **各エントリに `Type:"MCP"` が必須**(aws CLI が古く不可 → **boto3 必須**)。namespace は Gateway ID。ツール名は `mcp-server___<tool-name>` の形(例: `mcp-server___rent-status`)。
3. **AI エージェントのツール定義**: SKILL.md §3 の `update_ai_agent`。**MCP ツールは inputSchema/outputSchema/annotations/title/description を除去して送る**(サーバ導出)。

→ その後 SKILL.md §4(SP 再関連付け)→ §5(デフォルト差替)→ §7(回帰)。

## 実行 — Connect への MCP_SERVER 登録(初期構築の記録)

```
# boto3(app-integrations / connect)。ApplicationSourceConfig = MCP_SERVER
app-integrations create-application
  ApplicationSourceConfig = { MCP_SERVER: { endpoint = <Gateway MCP endpoint> } }
  Namespace = <Gateway ID>          # ← Namespace は Gateway ID 必須(API 仕様)
  → application e4414ba1-ccf1-47ff-adc1-2c5851493018

connect create-integration-association
  InstanceId = 813195c2-d918-4568-804a-be9ee1413b17
  IntegrationType = APPLICATION
  IntegrationArn  = <上記 application の ARN>
```

## 実行 — 音声セッションデータの配線(発信者番号)

フロー内の `InvokeLambdaFunction` の `LambdaInvocationAttributes` で音声セッションデータを **qic-session-data** Lambda に渡し、QiC の `UpdateSessionData`(namespace=Custom)へ登録する。AI プロンプトが `{{$.Custom.callerPhoneNumber}}` で参照する(公式仕様: adminguide/ai-agent-session.html)。

- `poc-voice-entry` の該当ブロック(`aws/connect/poc-voice-entry.json`):

  ```json
  { "Type": "InvokeLambdaFunction",
    "Parameters": {
      "LambdaInvocationAttributes": { "callerPhoneNumber": "$.CustomerEndpoint.Address" }
    } }
  ```

- 位置: `CreateWisdomSession` 直後に挿入。Lambda の失敗・非 E.164(anonymous 等)はスキップして Lex へ継続(番号なし = チャットと同じ応対にフォールバック)。qic-session-data は最小権限(`wisdom:UpdateSessionData`)。
- `poc-voice-broker-entry` は将来の分析用に **コンタクト属性 `channelMode=broker`** を CreateWisdomSession 前に設定(qic-session-data は callerPhoneNumber 固定実装のためセッションデータへは渡さない。渡すには Lambda コード変更が必要)。
- **実測知見**: Gateway → Lambda の `clientContext.custom` は 6 キーのみでセッション情報を含まない(`bedrockAgentCore{TargetId, GatewayId, MessageVersion, McpMessageId, AwsRequestId, ToolName}`)。将来含まれた場合に備え mcp-server の `extractSessionHints` が最優先で拾う実装済み。create-case / create-viewing の connectContactId は Lambda 側で `GetSession` / `SearchSessions` により解決(LLM 入力はヒント扱い)。

## 完了確認

- boto3: `get_gateway` / `get_gateway_target` が READY・target のツール定義が `tool-schema.json`(10 種)と一致。
- `connect list_integration_associations` に **WISDOM_ASSISTANT / WISDOM_KNOWLEDGE_BASE / APPLICATION** の 3 種。
- 実チャットで新ツールの実データ応答が返る(SKILL.md §7 回帰 6/6)。

## 不明時の調べ方

- ツールが呼ばれない/システムエラー → **Gateway メトリクスの `tools/call` 到達可否**で「Connect 送出前ブロック(= SP 未関連付け)」か「Gateway/Lambda 実体」かを切り分け(SKILL.md §9 ④・§8)。
- app-integrations / connect の exact リクエスト形状は botocore service model を grep(SKILL.md §9 ①)。
- `update-security-profile` の Applications 更新失敗は `Type:"MCP"` 欠落を最初に疑う(§8)。

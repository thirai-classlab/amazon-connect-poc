# 設計更新起案: MCP 接続の Bedrock AgentCore Gateway 経由化

- ステータス: **起案(承認待ち)**
- 起案日: 2026-08-09
- 対象: `docs/draft/bot-architecture-2026.md`(承認済み rev.3)の §2 / §7 / §8 への変更提案
- 種別: **接続点の変更**(機能・業務ロジック・AI 委任マトリクスは不変)
- 承認されるまで rev.3 本体は変更しない

---

## 1. 背景と変更理由

rev.3 は「MCP サーバ = Lambda を Connect AI agents に**直接**接続する」想定で、Phase 0 では mcp-server Lambda(現在はヘルスチェックスタブ)+ Connect からの `lambda:InvokeFunction` 許可を Terraform で構築済み。

Phase 0 実査(runbook §0 フィードバック②)と本起案の公式ドキュメント調査で、以下が確定した。

> **Connect AI agents にサードパーティ MCP ツールを接続する唯一の公式方式は Bedrock AgentCore Gateway 経由**。Connect 管理画面の「Add integration(Integration type: MCP server)」で Gateway を登録し、Gateway 側に Connect インスタンスの Discovery URL と allowed audiences を設定する。

つまり「Lambda をツール実装として使う」方針自体は正しいが、**Connect との接続点が Lambda 直接ではなく AgentCore Gateway(の Lambda target)になる**。rev.3 の §2 図・§7 Phase 1 完了条件・§8 リスク表の更新が必要。

### 調査の主要な結論(先に要約)

| 論点 | 結論 |
|---|---|
| Lambda target 可否 | **可**。Gateway が MCP ⇄ 通常の Lambda invoke を変換する。**Lambda 側に MCP プロトコル実装は不要**(既存スタブの延長で実装可) |
| 東京リージョン | **AgentCore Gateway は ap-northeast-1 で提供中**(公式リージョン表・エンドポイント表の両方で確認) |
| 料金 | Gateway API 呼び出し $0.005/1,000 + ツールインデックス $0.02/100 ツール/月。**月 300 件規模では合計 $0.01/月 未満 → §6 の月 $64 は実質据え置き** |
| IaC | **Terraform 管理可**。hashicorp/aws provider(v6.x)に `aws_bedrockagentcore_gateway` / `aws_bedrockagentcore_gateway_target` あり。Connect 側の統合登録のみコンソール手動 |

## 2. 公式仕様の要約(調査結果)

### 2-1. Connect 側: MCP ツール登録方式

出典: [AI agent MCP tools](https://docs.aws.amazon.com/connect/latest/adminguide/ai-agent-mcp-tools.html) / [Integrate an MCP server with Connect](https://docs.aws.amazon.com/connect/latest/adminguide/3p-apps-mcp-server.html) / [Use agentic self-service](https://docs.aws.amazon.com/connect/latest/adminguide/agentic-self-service.html)

- AI agents のツール種別は 3 つ: ①out-of-the-box ツール ②フローモジュールツール ③**サードパーティ MCP ツール(AgentCore Gateway 経由のみ)**
- 登録手順(Connect 管理画面 → Add integration):
  1. Integration type に **MCP server** を選択
  2. **既存の AgentCore Gateway を選択**(Gateway が API / Lambda / サービスを MCP 互換ツールに変換する)
  3. インスタンスを関連付け(後からでも可)
- Gateway 側の必須設定(Inbound Identity):
  - **Discovery URL**: `[Connect インスタンス URL]/.well-known/openid-configuration` 形式(例: `https://my-instance.my.connect.aws/.well-known/openid-configuration`)。**Connect インスタンス自身が OIDC IdP として JWT を発行**する
  - **Allowed audiences**: **Gateway ID を追加**(Connect が送る JWT の `aud` クレームに Gateway ID が入る。未設定だとトークン拒否でツール呼び出し失敗)。**Connect 用に設定必須なのはこの 1 項目のみ**(Allowed clients / scopes / custom claims は空で可)
- 登録後、AI agent 設定画面で「connected namespaces」からツールを追加し、**security profile** で AI agent が使えるツールを統制
- 制約:
  - **MCP ツール呼び出しは 30 秒タイムアウト**(超過時はリクエスト失敗)
  - **1 Gateway に関連付けられる Connect インスタンスは 1 つ**。**1 Gateway = 1 MCP サーバ統合**

### 2-2. AgentCore Gateway の仕組み(Lambda target)

出典: [AWS Lambda function targets](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-add-target-lambda.html) / [Inbound Auth](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-inbound-auth.html) / [Outbound Auth](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-outbound-auth.html) / [クォータ](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/bedrock-agentcore-limits.html)

- Gateway target の種類: **Lambda / OpenAPI / Smithy**(+ リモート MCP サーバ)。**既存の mcp-server Lambda は Lambda target として登録可能**
- **Lambda 側に MCP プロトコル実装は不要**。Gateway が MCP の `tools/list` / `tools/call` を通常の Lambda 呼び出しに変換する:
  - `event` = ツール引数のマップ(例: `{"keywords": "...", "category": "..."}`)
  - どのツールが呼ばれたかは `context.clientContext.custom.bedrockAgentCoreToolName` で受け取る。形式は `${target_name}___${tool_name}`(プレフィックスは自前で strip)
  - Lambda は Gateway がパース可能な JSON を返すだけ
- **ツールスキーマは target 登録時に ToolDefinition(JSON)で宣言**(`name` / `description` / `inputSchema` / 任意の `outputSchema`)。インライン(最大 1MB)または S3(最大 10MB)
- 認証構成:
  - **Inbound auth**: OAuth JWT(Gateway は OAuth リソースサーバ)。本構成では **IdP = Connect インスタンス**(2-1 の Discovery URL)。**Cognito は不要**
  - **Outbound auth**: Lambda target は **Gateway の実行ロール(IAM / SigV4)** で `lambda:InvokeFunction`。OAuth や API キーの設定は不要
- 主なクォータ(既定値・引き上げ可): target 100/Gateway、ツール 1,000/target、ペイロード 6MB、tool-call 200 TPS、Gateway 側呼び出しタイムアウト 15 分(**実効は Connect 側の 30 秒が律速**)

### 2-3. 東京リージョン提供状況

出典: [Supported AWS Regions(AgentCore)](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/agentcore-regions.html) / [エンドポイント一覧](https://docs.aws.amazon.com/general/latest/gr/bedrock_agentcore.html)

- **AgentCore Gateway・Identity は ap-northeast-1(東京)で提供中**(リージョン表で ✓)
- Gateway のデータプレーンエンドポイントも東京あり: `{gatewayId}.gateway.bedrock-agentcore.ap-northeast-1.amazonaws.com`
- → Connect インスタンス(東京)と同一リージョンで完結。**リージョン面の障害なし**

### 2-4. 料金

出典: [AgentCore 料金](https://aws.amazon.com/bedrock/agentcore/pricing/)

| 課金項目 | 単価 |
|---|---|
| Gateway API 呼び出し(ListTools / InvokeTool / Ping) | $0.005 / 1,000 回 |
| Search API(セマンティックツール検索。今回不使用) | $0.025 / 1,000 回 |
| ツールインデックス | $0.02 / 100 ツール / 月 |
| AgentCore Identity | Gateway 経由の利用は**追加費用なし** |

月 300 会話(音声 200 + チャット 100)× ツール呼び出し 3〜5 回/会話の試算:

- InvokeTool: 300 × 5 = 1,500 回、ListTools: 300 回(会話毎 1 回と仮定)→ 計 1,800 回 × $0.005/1,000 = **$0.009**
- ツールインデックス: 5 ツール → **$0.001/月**
- **合計 $0.01/月 前後(1,000 倍の余裕を見ても $10)→ §6 の月 $64 への影響は誤差(実質据え置き)**

### 2-5. IaC(Terraform)対応

出典: [aws_bedrockagentcore_gateway](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/bedrockagentcore_gateway) / [aws_bedrockagentcore_gateway_target](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/bedrockagentcore_gateway_target) / [aws-ia/terraform-aws-agentcore](https://github.com/aws-ia/terraform-aws-agentcore)

- **hashicorp/aws provider に `aws_bedrockagentcore_gateway` と `aws_bedrockagentcore_gateway_target` が存在**(公式モジュール aws-ia は aws >= 6.18 / awscc >= 1.30 を要求)。本リポジトリは `~> 6.0` 制約なので `terraform init -upgrade` で対応可
- **Terraform で管理できないのは Connect 側の統合登録(Add integration)のみ** → runbook のコンソール手動手順に追記して管理
- 注意: allowed audiences に**自身の Gateway ID** を設定する仕様のため、`aws_bedrockagentcore_gateway` は「作成 → 自身の ID を audiences に反映」の **2 段階 apply**(または作成後に 1 回だけ `aws bedrock-agentcore-control update-gateway`)が必要

## 3. 変更後アーキテクチャ

```mermaid
flowchart LR
    subgraph CUST["顧客"]
        TN["入居者"]
        BR["仲介業者"]
    end
    subgraph CONN["Amazon Connect Customer(東京)"]
        FLOW["Contact Flow"]
        AIA["Connect AI agents<br/>(agentic voice + チャット共通)"]
        COG["Customer authentication<br/>(Cognito — チャット本人確認専用)"]
    end
    subgraph GW["Bedrock AgentCore Gateway(東京)"]
        MCP["MCP エンドポイント<br/>inbound auth: Connect OIDC JWT<br/>(Discovery URL + aud=Gateway ID)"]
        TGT["Lambda target<br/>ツールスキーマ 5 種を宣言"]
    end
    subgraph AWSL["Lambda(ツール実装)"]
        L["mcp-server Lambda<br/>identify / unit-availability /<br/>create-case / send-doc / sms-otp"]
        SM["Secrets Manager<br/>(SF JWT 認証情報)"]
    end
    subgraph SF["Salesforce(唯一の真実源)"]
        REST["Apex REST /bot/*"]
    end
    TN & BR --> FLOW --> AIA
    COG -. "チャット顧客認証(Gateway とは独立)" .- FLOW
    AIA -- "MCP(JWT, 30 秒タイムアウト)" --> MCP --> TGT
    TGT -- "IAM(Gateway 実行ロール<br/>lambda:InvokeFunction)" --> L
    L --> SM
    L -- "JWT Bearer" --> REST
```

認証経路は 3 系統で、**相互に独立**:

1. **Connect → Gateway**: Connect インスタンス発行の OIDC JWT(`aud` = Gateway ID)。設定は Gateway 側の Discovery URL + allowed audiences のみ
2. **Gateway → Lambda**: IAM(Gateway 実行ロールに `lambda:InvokeFunction` 付与)
3. **Lambda → Salesforce**: 既存の JWT Bearer(Secrets Manager、変更なし)

**Cognito はチャット Customer authentication(顧客本人確認)専用のまま**。Gateway の inbound auth は Connect 自身が IdP のため Cognito と共用も連携も不要(使い分けで確定)。

## 4. 設計書 rev.3 からの変更点一覧(承認後に本体へ適用)

### 4-1. §2 全体アーキテクチャ図

| 変更前(rev.3) | 変更後 |
|---|---|
| `AIA --> TOOLS --> REST`(AI agents → MCP ツール層 = Lambda → Apex REST) | `AIA --> GW(AgentCore Gateway/MCP) --> TOOLS(Lambda target) --> REST` — TOOLS subgraph の外側に **AgentCore Gateway(東京)** を追加し、AI agents は Gateway の MCP エンドポイントにのみ接続 |
| 注記「音声・チャットとも同一の AI agent・同一の MCP ツール」 | 変更なし(+「MCP 接続は AgentCore Gateway 経由。ツール実体は Lambda target」を追記) |
| 注記(チャット本人確認 = Cognito) | 変更なし(+「Gateway inbound auth は Connect 自身の OIDC を使用し Cognito とは独立」を追記) |

### 4-2. §7 フェーズ計画

| 変更前(rev.3) | 変更後 |
|---|---|
| Phase 0 内容「… + MCP サーバ(Lambda)+ Terraform …」 | 「… + MCP ツール実装(**AgentCore Gateway + Lambda target**)+ Terraform …」 |
| Phase 0 完了条件「Apex green・MCP ツール疎通」 | 「Apex green・**Gateway 経由での MCP ツール疎通**(Gateway の MCP エンドポイントに対する tools/list・tools/call 確認)」 |
| Phase 1 内容「チャット: AI agents + MCP ツール + …」 | 「チャット: AI agents + **Gateway 登録済み MCP ツール**(Connect 統合登録 → AI agent へのツール追加 → security profile 割当)+ …」 |

### 4-3. §8 リスク表

| 変更前(rev.3) | 変更後 |
|---|---|
| 「MCP サーバの運用 / Lambda ベースで Terraform 管理。Return to Control で人への安全弁を常設」 | 「MCP ツールの運用 / **AgentCore Gateway + Lambda target 構成。Gateway・target とも Terraform(`aws_bedrockagentcore_gateway(_target)`)で管理**。Return to Control で人への安全弁を常設」 |
| (行なし) | **追加**: 「MCP ツール 30 秒タイムアウト(Connect 側制約)/ ツールは 1 呼び出し 1 責務に分割済み(5 種)。Lambda timeout を 25 秒に設定しタイムアウト前に自前のエラー応答を返す。SF 側は既存 REST の応答性能で十分」 |
| (行なし) | **追加**: 「1 Gateway = 1 Connect インスタンス・1 MCP 統合の制約 / PoC は単一インスタンスのため影響なし。本番で複数インスタンス化する場合はインスタンス毎に Gateway を用意」 |

※ §1 前提表 #2 の「AI agents のツールは MCP が正式方式」は正のまま。出典に本起案 §2 の URL を追加。§6 コストは据え置き(§6 に「AgentCore Gateway 約 $0.01/月を含む」と注記のみ)。

## 5. 実装への影響

### 5-1. Terraform 追加リソース(`aws/terraform/`)

| リソース | 内容 |
|---|---|
| `aws_bedrockagentcore_gateway` | protocol: MCP / authorizer: Custom JWT(discovery URL = Connect インスタンスの `/.well-known/openid-configuration`、allowed audiences = 自身の Gateway ID ← **2 段階 apply**) |
| `aws_bedrockagentcore_gateway_target` | Lambda target。既存 `aws_lambda_function.mcp_server` の ARN + **ツールスキーマ 5 種をインライン定義**(identify / unit-availability / create-case / send-doc / sms-otp。`jsonencode` でリポジトリ管理 — 1MB 制限に対して余裕) |
| `aws_iam_role`(Gateway 実行ロール) | `lambda:InvokeFunction`(mcp-server 限定)+ 信頼ポリシー principal `bedrock-agentcore.amazonaws.com` |
| 既存の変更 | `aws_lambda_permission.connect_invoke_mcp_server`(principal connect.amazonaws.com)は**不要になるため削除**(呼び出し元は Gateway 実行ロールに変わる)。provider `aws ~> 6.0` は 6.18 以上へ upgrade。terraform_user の IAM に `bedrock-agentcore-control` の管理権限を追加(PoC 撤収時に削除リストへ) |
| 手動(runbook 追記) | Connect 管理画面の Add integration(MCP server → Gateway 選択 → インスタンス関連付け)、AI agent へのツール追加 + security profile |

### 5-2. mcp-server Lambda の実装方針

- **MCP プロトコル(JSON-RPC / tools/list 等)の実装は不要**。書き直しではなく、スタブからの通常のハンドラ実装で足りる:
  1. `context.clientContext.custom.bedrockAgentCoreToolName` からツール名を取得し `___` プレフィックスを strip
  2. ツール名で 5 実装にディスパッチ(`event` はスキーマ通りの引数マップ)
  3. Secrets Manager の JWT で Salesforce 認証(既存設計のまま)→ Apex REST `/bot/*` 呼び出し → JSON 返却
- **ツールスキーマの定義場所は Lambda ではなく Gateway target**(Terraform 側)。Lambda 実装とスキーマの二重管理にならないよう、スキーマ JSON は `aws/lambda/mcp-server/tool-schema.json` に置き Terraform から `file()` で読む
- Lambda timeout は現行 30 秒 → **25 秒に変更**(Connect の 30 秒制限より先に自前エラーを返し、AI agent に「時間内に完了しなかった」ことを伝えるため)
- TDD: ツール名ディスパッチ + 各ツールの failing test を先行(Probity 準拠)

### 5-3. Cognito との関係(結論: 使い分け)

| 用途 | 認証基盤 | 変更 |
|---|---|---|
| チャット顧客の本人確認(Customer authentication) | Cognito(シークレットなしアプリクライアント) | **変更なし**(rev.3 のまま) |
| Gateway inbound auth | **Connect インスタンス自身の OIDC**(Discovery URL) | **Cognito 不要・共用しない**(公式手順で Connect 用に必須なのは allowed audiences のみ) |

## 6. コスト差分(§6 への影響)

| 項目 | rev.3 | 変更後 |
|---|---|---|
| 月額合計(050 構成・月 300 件) | 約 $64 | **約 $64(+$0.01 前後 — Gateway API 1,800 回 $0.009 + インデックス 5 ツール $0.001)** |

呼び出し回数が想定の 10 倍(18,000 回/月)でも +$0.09。**コストは実質据え置き**。

## 7. リスクと代替案

| リスク | 対応 / フォールバック |
|---|---|
| 30 秒タイムアウト超過(SF 応答遅延など) | ツールは 1 呼び出し 1 責務(設計済みの 5 分割)。Lambda 25 秒 timeout で自前エラー応答。実測は Phase 1 の会話シミュレーション API で回帰確認 |
| Gateway の 2 段階 apply(allowed audiences に自身の ID) | runbook に手順化(apply → ID 反映 → apply)。以後の plan/apply は通常運用 |
| 1 Gateway = 1 インスタンス制約 | PoC は単一インスタンスで影響なし。本番マルチインスタンス時はインスタンス毎に Gateway(コストは上記のとおり誤差) |
| Terraform provider の実装不備(AgentCore リソースは比較的新しい) | 公式モジュール aws-ia/terraform-aws-agentcore を参照実装に。最悪 Gateway のみ `aws bedrock-agentcore-control` CLI + import で管理 |
| Gateway が想定どおり使えない場合の代替 | **フローモジュールツール**(Connect ネイティブ。フローから既存 Lambda を直接呼ぶ。サードパーティ統合不要)へ切替。MCP 標準の外に出るが、ツール実装 Lambda と Apex REST はそのまま流用可 |
| コスト高騰時 | 課金構造上ほぼ起こり得ない($0.005/1,000 回)。仮に Search API を将来使う場合のみ再試算 |

## 8. 承認依頼事項

以下を承認いただければ Phase 1 に着手できます:

1. **接続点の変更**: MCP 接続を「Lambda 直接」から「AgentCore Gateway(Lambda target)経由」に変更する(§3 の図・認証 3 系統)
2. **rev.3 本体への差分適用**: §4 の変更点一覧(§2 図 / §7 Phase 0-1 / §8 リスク表)をそのまま bot-architecture-2026.md に反映し rev.4 とする
3. **Terraform 追加**: Gateway / Gateway target(ツールスキーマ 5 種インライン)/ Gateway 実行ロールの追加、connect_invoke Lambda permission の削除、provider を aws >= 6.18 へ upgrade、terraform_user へ bedrock-agentcore-control 権限追加(撤収時削除リスト入り)
4. **Lambda 実装方針**: MCP プロトコル実装なし・ツール名ディスパッチ方式(§5-2)。スキーマは `tool-schema.json` で一元管理。timeout 25 秒
5. **Cognito の位置づけ確定**: チャット Customer authentication 専用(Gateway inbound auth とは独立・共用しない)
6. **コスト**: §6 は据え置き(+$0.01/月 注記のみ)

### 参照 URL 一覧

- Connect: [AI agent MCP tools(30 秒タイムアウト明記)](https://docs.aws.amazon.com/connect/latest/adminguide/ai-agent-mcp-tools.html) / [MCP サーバ統合手順(Discovery URL / allowed audiences)](https://docs.aws.amazon.com/connect/latest/adminguide/3p-apps-mcp-server.html) / [agentic self-service](https://docs.aws.amazon.com/connect/latest/adminguide/agentic-self-service.html)
- AgentCore: [Lambda target(スキーマ・入力形式)](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-add-target-lambda.html) / [Inbound Auth](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-inbound-auth.html) / [Outbound Auth](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-outbound-auth.html) / [リージョン表](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/agentcore-regions.html) / [エンドポイント](https://docs.aws.amazon.com/general/latest/gr/bedrock_agentcore.html) / [クォータ](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/bedrock-agentcore-limits.html) / [料金](https://aws.amazon.com/bedrock/agentcore/pricing/)
- IaC: [aws_bedrockagentcore_gateway](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/bedrockagentcore_gateway) / [aws_bedrockagentcore_gateway_target](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/bedrockagentcore_gateway_target) / [aws-ia/terraform-aws-agentcore](https://github.com/aws-ia/terraform-aws-agentcore)

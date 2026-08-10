# amazon-connect-poc

Amazon Connect + Salesforce による CRM + ボイスボット + チャットボットの PoC。

## セッション開始時のルール(必読)

1. **最初に `docs/PROJECT-STATE.md` を読む** — 現在地(構築済み・残タスク・次アクション)と運用ルールの正はここ。作業完了時はこのファイルも更新する
2. 設計の正(承認済み): `docs/draft/bot-architecture-2026.md`(AWS ボット設計・ルーティングロジック)/ `docs/draft/overview-design.md`(CRM 概要設計)。**承認済み設計から逸脱する変更は再承認が必要**
3. 参照資料: `docs/architecture/business-coverage-tree.md`(業務棚卸し)/ `docs/architecture/itandi-bb-mapping.md`(ITANDI 連携仕様)

## ディレクトリ構成

| パス | 責務 |
|---|---|
| `aws/connect/` | Amazon Connect コンタクトフローの JSON export 保管(コンソール変更時は必ず export を保存) |
| `aws/lex/` | Lex V2 ボット定義(ボイスボット / チャットボット) |
| `aws/lambda/` | Connect ↔ Salesforce 連携の Lambda 関数 |
| `aws/terraform/` | AWS リソースの IaC(Terraform) |
| `salesforce/` | sf CLI プロジェクトルート(Apex / LWC / Flow) |
| `docs/architecture/` | 構成図・シーケンス図・連携仕様 |
| `docs/draft/` | 設計起案(起案 → 承認 → 実装) |
| `docs/test-catalog/` | E2E テストカタログ |

## 実行規約

### Salesforce (sf CLI)
- **sf コマンドは必ず `salesforce/` 内で実行する**(`cd salesforce && sf ...`)。sfdx-project.json がそこにある
- 対象 org は `--target-org` で明示するか `sf config set target-org` で設定
- **MCP の salesforce ツール(mcp__salesforce__*)は別 org に接続されているため本 PoC では使わない**。必ず sf CLI + `--target-org connect-poc` を使う
- 本番 org への直接 deploy 禁止。sandbox / scratch org を使う
- Apex テスト: `sf apex run test --wait 10 --code-coverage`

### AWS / Terraform
- AWS プロファイルは **`person-aws`**(アカウント 350655711289 / ap-northeast-1)。すべての aws / terraform コマンドで使用
- Terraform は `aws/terraform/` 内で実行。`plan` を確認してから `apply`
- Connect のフローをコンソールで変更したら JSON export を `aws/connect/` に保存して差分管理
- **新 API(qconnect の AI エージェント系 / bedrock-agentcore / app-integrations MCP_SERVER 等)はローカル aws CLI が古く未対応** → scratchpad の venv に最新 boto3 を入れて実行する
- **AI エージェントの新バージョンを公開したら、`connect associate-security-profiles`(EntityType=AI_AGENT)を新バージョンの ARN(バージョン付き)へ再実行する**。忘れると MCP ツール実行が「システムエラー」になる(セキュリティプロファイル `poc-ai-agent` が MCP ツール 5 種と KB 検索を許可している)
- コンソールのウィジェットスニペットは編集で再生成されることがある。埋め込み先(`aws/connect/widget-test.html`)との不一致は 403 になる

## 開発プロセス

### タスク実行の原則
- **追加タスクはすべてサブエージェント(Agent tool)に委譲して実行する**。メインセッションは要件整理・タスク分解・委譲・結果検証・報告に専念する
- サブエージェントへの委譲時は、対象パス・完了条件・検証手順(deploy / テスト実行)を明示する

1. **設計起案**: 新機能・仕様変更は `docs/draft/<slug>.md` に起案し、承認を得てから実装
2. **TDD(Probity で強制)**: Apex / LWC / Lambda の実装コードは failing test を先に書く。
   ルールは `probity.config.ts`、hook は `.claude/settings.json` に定義
3. **E2E テスト**: 設計・計画時は `salesforce-e2e-testing` スキルを参照。
   カタログは `docs/test-catalog/` で管理

## インストール済みスキル (.claude/skills/)

| スキル | 用途 |
|---|---|
| `terraform` | Terraform ベストプラクティス(モジュール / state / テスト / CI) |
| `salesforce-cli` | sf CLI 操作リファレンス(SOQL / メタデータ / deploy / Apex 実行) |
| `salesforce-development` | Apex / Trigger / LWC のコーディング規約 |
| `salesforce-e2e-testing` | E2E テスト設計・観測・手順の標準(hirai-method 由来) |

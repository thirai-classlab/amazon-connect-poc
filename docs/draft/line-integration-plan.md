# LINE 連携 詳細設計(案A・起案)

- ステータス: **リポジトリ側スキャフォールド実装済み(2026-08-24)/ apply 前**。上位計画 [chat-multilingual-and-line-plan.md](./chat-multilingual-and-line-plan.md) の**フェーズ2・案A(承認済み方針)**を詳細化。
  - 実装: `aws/lambda/line-shared|line-webhook|line-relay`(TDD 済・`node --test` 全緑)、`aws/terraform/line.tf`(DynamoDB/SNS/Secrets/IAM/Lambda×2/Function URL・`terraform validate` 成功・`plan` = 16 add/0 change/0 destroy)、手順は [../runbook/line-integration-setup.md](../runbook/line-integration-setup.md)。
  - 残: LINE アカウント/認証情報の準備(ユーザ手動)→ `terraform apply` → Secrets 投入 → Webhook URL 登録 → 実機疎通。
- 方針: **LINE → Lambda → Amazon Connect チャット(QiC AI agent)中継**。既存の QiC agent・MCP ツール・エスカレーション・**多言語(フェーズ1)**をそのまま再利用。
- 多言語: フェーズ1 の prompt(顧客言語に追従)を継承。LINE 利用者の言語で応答。

---

## 1. アーキテクチャ

```
LINE 利用者
  │  (メッセージ)
  ▼
LINE Messaging API ──webhook──▶ [Lambda: line-webhook]
                                   │ 署名検証 / userId→contactId 解決(DynamoDB)
                                   │ 新規: StartChatContact + CreateParticipantConnection
                                   │ 継続: SendMessage(ConnectionToken, 本文)
                                   ▼
                          Amazon Connect チャット(poc-selfservice-entry → QiC AI agent)
                                   │ AI 応答(多言語)/ ツール(MCP→SF)/ エスカレーション
                                   ▼ (Chat message streaming)
                          Amazon Connect Chat Message Streaming ──▶ SNS ──▶ [Lambda: line-relay]
                                   │ contactId→userId 解決(DynamoDB)
                                   ▼ LINE push message
                                 LINE 利用者
```

- **inbound(LINE→Connect)**: `line-webhook` Lambda が webhook を受け、署名検証 → セッション解決/新規作成 → Connect へ `SendMessage`。
- **outbound(Connect→LINE)**: Connect の **Chat Message Streaming**(SNS)で AI/システムのメッセージを受け、`line-relay` Lambda が LINE の **push message** で返す。
- reply token(30 秒)には依存せず **push** を基本にする(非同期・AI 応答は数秒かかるため)。

## 2. コンポーネント
| 要素 | 役割 |
|---|---|
| `line-webhook`(Lambda + 公開エンドポイント) | LINE webhook 受信・署名検証・セッション解決・StartChatContact/SendMessage |
| `line-relay`(Lambda・SNS サブスクライバ) | Connect chat streaming の出力を LINE push へ |
| DynamoDB `line_sessions` | `lineUserId ↔ {contactId, participantToken, connectionToken, expiresAt}` の対応表(TTL) |
| Connect Chat Message Streaming | チャットメッセージを SNS へストリーム(要有効化) |
| Secrets Manager | LINE `channel secret`(署名検証)/ `channel access token`(push) |

## 3. メッセージフロー詳細
1. **初回**: webhook 受信 → 署名検証 → `line_sessions` に無ければ `connect:StartChatContact`(ContactFlowId=poc-selfservice-entry、Attributes に channel=line 等)→ `connectparticipant:CreateParticipantConnection` で ConnectionToken 取得 → DynamoDB 保存 → 利用者本文を `SendMessage`。
2. **AI 応答**: QiC agent が応答 → Chat Message Streaming が SNS へ publish → `line-relay` が contactId→userId 解決 → LINE push。
3. **継続**: 既存セッションは ConnectionToken を再利用し `SendMessage`。
4. **終了/タイムアウト**: 一定無操作で Connect 側 chat が終了 → streaming の終了イベントで DynamoDB を掃除(TTL)。

## 4. terraform / IaC
- `line-webhook` Lambda + 公開エンドポイント(**Lambda Function URL** 推奨=API Gateway 権限問題を回避。既存 demo-data-api と同方式)。
- `line-relay` Lambda + SNS トピック + サブスクリプション。
- DynamoDB テーブル(TTL 有効)。
- IAM 最小権限(connect:StartChatContact / connectparticipant:*・dynamodb・secretsmanager・sns)。
- Connect Chat Message Streaming の有効化(`connect:StartContactStreaming` を StartChatContact 時に呼ぶ or 設定)。

## 5. 多言語(フェーズ1 継承)
- LINE 利用者の言語は AI(prompt :15+)が自動検出し同一言語で応答。追加のプロンプト変更は原則不要。
- 初回挨拶を LINE 向けにバイリンガルにするかは任意(webhook 側 or Connect フロー)。

## 6. ユーザ手動作業(前提・私では実施不可)
- **LINE 公式アカウント + Messaging API チャネル作成**(LINE Developer Console)。
- **channel secret / channel access token** の発行 → Secrets Manager 投入。
- **Webhook URL 登録**(`line-webhook` の Function URL)+ webhook 有効化・自動応答 OFF。
- 利用規約・友だち追加動線・push メッセージ課金の確認。

## 7. リポジトリ側で用意(実装タスク)
1. `line-webhook` / `line-relay` Lambda(TDD)+ 署名検証 + セッション管理。
2. terraform(Lambda×2・Function URL・SNS・DynamoDB・IAM・chat streaming)。
3. 回帰/実機(LINE 実アカウントで物確・FAQ・資料送付・エスカレーション・多言語)。

## 8. 要検証
- Connect **Chat Message Streaming** の設定と、外部クライアント(Lambda)からの StartChatContact/SendMessage の制約(公式手順で裏取り)。
- LINE push のレート/課金、reply vs push の使い分け。
- セッション TTL・並行会話・重複 webhook(再送)の冪等化。
- エスカレーション時の有人対応(Connect エージェント)と LINE の紐付け。

## 9. 段階
1. 本起案承認 → LINE アカウント/認証情報はユーザ準備。
2. リポジトリ側 Lambda×2 + IaC を実装(認証情報未投入でも配線まで)。
3. 認証情報投入後、実機で疎通・多言語確認。
4. 将来: Agentforce 方針が固まれば案C(SF Messaging for LINE)へ寄せる選択肢を再評価。

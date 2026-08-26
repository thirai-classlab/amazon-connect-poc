# Runbook: LINE 連携セットアップ(案A・LINE → Connect チャット中継)

対象: 承認済み起案 [line-integration-plan.md](../draft/line-integration-plan.md) 案A の稼働化手順。
リポジトリ側の配線(Lambda×2 / DynamoDB / SNS / Secrets コンテナ / IAM / Function URL)は
実装・テスト済み(`terraform apply` 前)。本 runbook は **残作業(ユーザ手動作業 + apply + 疎通確認)** を記す。

アーキテクチャ: `LINE → line-webhook(Lambda) → Connect チャット(QiC AI agent) → Chat Message Streaming(SNS) → line-relay(Lambda) → LINE push`

---

## 実施済み(リポジトリ側・コード/IaC)

- `aws/lambda/line-shared/`(署名検証・push・セッションストア・secrets ローダ)
- `aws/lambda/line-webhook/`(inbound。Function URL 公開・署名検証・StartChatContact/StartContactStreaming/SendMessage)
- `aws/lambda/line-relay/`(outbound。SNS 購読・AGENT/SYSTEM の text のみ LINE push)
- `aws/terraform/line.tf`(DynamoDB `*-line-sessions`(TTL + contactId-index)/ SNS / Secrets コンテナ `connect-poc/line` / IAM 最小権限 / Lambda×2 / Function URL / SNS 購読)
- テスト: `node --test $(find aws/lambda -name '*.test.mjs')` → 全緑

---

## 残作業

### 1. ユーザ手動作業(私〈Claude〉では実施不可)

**目的**: LINE 側のチャネルを用意し、認証情報を AWS へ渡す。

**場所**: [LINE Developers Console](https://developers.line.biz/console/)

**実行**:
1. プロバイダー作成 → **Messaging API チャネル**を作成(LINE 公式アカウントが紐づく)。
2. チャネル基本設定から **channel secret** を控える。
3. Messaging API 設定から **channel access token(長期)** を発行して控える。
4. Messaging API 設定で **応答メッセージ(自動応答)を OFF**、**Webhook を ON** にする(あいさつメッセージは任意)。
   - Webhook URL は手順 3(apply)で確定する `line_webhook_url` を後で登録する。

**完了確認**: channel secret と channel access token の 2 値が手元にある。

---

### 2. terraform apply(インフラ作成)

**目的**: LINE 用 Lambda・DynamoDB・SNS・Secrets コンテナ・Function URL を作成する。

**場所**: `aws/terraform/`

**実行**:
```bash
cd aws/terraform
AWS_PROFILE=person-aws terraform plan -out tfplan-line
AWS_PROFILE=person-aws terraform apply tfplan-line
```

**完了確認**: `terraform output` に以下が表示される。
- `line_webhook_url`(= LINE の Webhook URL に登録する値)
- `line_sessions_table_name` / `line_streaming_sns_topic_arn` / `line_credentials_secret_arn`

---

### 3. Secrets Manager へ LINE 認証情報を投入

**目的**: line-webhook/line-relay が署名検証・push に使う値を渡す(値は tfstate に残さない方針)。

**場所**: ターミナル(profile person-aws)

**実行**:
```bash
aws secretsmanager put-secret-value --profile person-aws \
  --secret-id connect-poc/line \
  --secret-string '{"channelSecret":"<手順1のchannel secret>","channelAccessToken":"<手順1のaccess token>"}'
```

**完了確認**: `aws secretsmanager get-secret-value --profile person-aws --secret-id connect-poc/line --query SecretString` が 2 キーを返す。

---

### 4. LINE に Webhook URL を登録

**目的**: LINE からのメッセージを line-webhook へ届ける。

**場所**: LINE Developers Console → 対象チャネル → Messaging API 設定

**実行**:
1. **Webhook URL** に手順 2 の `line_webhook_url` を貼る。
2. 「検証」を押す(line-webhook は空 events でも 200 を返すため成功する)。
3. **Webhook の利用を ON**。

**完了確認**: 「検証」が成功。CloudWatch Logs `/aws/lambda/amazon-connect-poc-line-webhook` に到達ログが出る。

---

### 5. 疎通確認(実機)

**目的**: 双方向(受信→AI応答→LINE返信)が通ることを確認する。

**場所**: LINE アプリ(対象公式アカウントを友だち追加)/ CloudWatch

**実行 → 完了確認**:
| 確認 | 送信例 | 期待 |
|---|---|---|
| FAQ 回答 | 「家賃の支払日は?」 | AI が KB 実データ(27日・口座振替)で返信 |
| 物件確認 | 「サンライズ渋谷の空室は?」 | SF 実データで空室・賃料を返信 |
| 資料送付 | 「募集図面を送って」 | 資料表示ページの URL を返信 |
| 多言語 | 英語で質問 | 同じ言語で返信(prompt :15 継承) |
| エスカレーション | 「オペレーターに繋いで」 | カテゴリキューへ転送 |

- 受信できない → 手順 4 の Webhook 設定 / line-webhook ログ / 署名検証(secret 一致)を確認。
- 返信が来ない → Chat Message Streaming(SNS)→ line-relay ログ、DynamoDB のセッション(contactId 逆引き)を確認。

---

## セキュリティ(security-reviewer 監査反映・2026-08-25)

CRITICAL なし。署名検証(`timingSafeEqual` + 長さ早期リターン)・エコーループ防止(CUSTOMER 除外)は堅牢と評価。

**反映済み**:
- M1: LINE secret キャッシュに TTL(10 分)= ローテーション反映
- M2: 未使用の `dynamodb:DeleteItem` を IAM から削除(最小権限)
- M4: DynamoDB(トークン格納先)を SSE 有効化 + PITR
- M5: ログの `lineUserId` をマスク(`***`+末尾4)
- L3: Connect へ渡す本文を 2000 文字にトランケート
- H1(部分): line-webhook に `reserved_concurrent_executions = 10`(公開 URL 攻撃の影響局所化)

**本番ハードニング残**(実機で前提を裏取りしてから):
- H1: 公開 Function URL の前段に CloudFront + WAF(レートベース)。または API Gateway + usage plan。
- M3: SNS topic policy に `aws:SourceArn`(ArnLike)追加 — publish 元 ARN(instance/contact)を実機確認後。
- M4(SNS): chat streaming SNS の SSE 化 — CMK を作り `connect.amazonaws.com` に `kms:GenerateDataKey*/Decrypt` を SourceAccount 条件付きで grant(AWS 管理鍵 alias/aws/sns は不可)。
- L1: 同時メッセージでのセッション二重作成 — `attribute_not_exists` 条件付き PutItem で冪等化。

## 要検証(スキャフォールドが前提を置いた箇所)

起案 §8 の未確定事項。実機フェーズで裏取りする。
- **Chat Message Streaming**: 外部クライアント(Lambda)からの `StartChatContact` + `StartContactStreaming` で、AGENT/SYSTEM 発話が SNS へ流れること。ContentType / ParticipantRole の実際の値(`line-relay/index.mjs` の `shouldForward` が前提)。
- **push のレート/課金**: LINE の push 上限・従量課金。
- **セッション**: TTL(既定 3600 秒)・並行会話・webhook 重複再送の冪等化。
- **エスカレーション**: 有人対応(Connect エージェント)時の LINE 継続の扱い。

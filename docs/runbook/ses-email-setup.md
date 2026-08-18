# SES メール送付(資料送付リンク)セットアップ Runbook

- 対象: 管理者(AWS アカウント所有者)と作業委譲先(Claude)
- 目的の全体像: ボット(Q in Connect AI エージェント)が資料送付を求められたとき、Lambda(mcp-server)の `send-doc` が `materialUrl = https://pmc-poc-demo.vercel.app/u/<unitId>` を返す。**この資料リンクを AWS Simple Email Service(SES v2)で顧客のメールアドレスへ送信する**。本 runbook は **SES 側の identity 検証・DKIM・カスタム MAIL FROM(SPF)・DMARC・サンドボックス→本番アクセス・configuration set の手動手順**に集中する(SES 送信コード・IAM・env 宣言・プロンプトのメール文言化はリポジトリ側で用意する前提。§7 参照)。
- リージョン: **ap-northeast-1(東京)** / アカウント: **350655711289**(プロファイル `person-aws`)
- **なぜ SMS ではなく SES か(切替経緯)**: 当初は資料リンクを SMS で送る設計だった([`sms-origination-number.md`](./sms-origination-number.md))。しかし本デモは**不特定多数のユーザが利用する**ため、米国 A2P SMS のキャリア登録(10DLC / Toll-Free verification)や日本 Sender ID の審査を避け、**SES メール送付を本 PoC の本命に切り替えた**。SMS runbook は経緯・代替経路として残す(本命は本書)。
- 関連: Connect の着信番号取得は [`aws-phase0-setup.md` §2-5・§3-4](./aws-phase0-setup.md)。SMS 発信元は [`sms-origination-number.md`](./sms-origination-number.md)。**本書はどちらとも別リソース(SES v2 = `sesv2` API)を扱う**。
- 最終更新: **2026-08-17(新規作成)** — 全手順を「**目的 / 場所 / 実行 / 完了確認**」の 4 点セットで記載し、末尾で「実施済み(リポジトリ側で用意)」と「ユーザ手動残作業」を分離

> **このドキュメントの読み方**
> - **§1 前提と設計**: なぜ SES か・リージョン・サンドボックス vs 本番(まず読む)
> - **§2 送信ドメインの選定**: 専用サブドメイン推奨の理由・最小構成(単一アドレス検証)との比較
> - **§3 ドメイン identity + DKIM + MAIL FROM + DMARC**: DNS レコードの追加(ユーザの DNS 権限)
> - **§4 本番アクセス申請**: 不特定多数へ送るための必須手続き
> - **§5 Configuration set**: バウンス/苦情/配信イベント監視・レート管理(アカウント停止回避)
> - **§6 CLI 例(`sesv2`)**: identity 作成・DKIM トークン取得・configuration set・疎通テスト
> - **§7 リポジトリ側との接続**: 取得値を Lambda env へ入れる場所
> - **§8 コンプライアンス** / **§9 チェックリスト(実施済み / ユーザ手動残作業)**

---

## 1. 前提と設計

### 1-1. なぜ SES を Connect と同じ ap-northeast-1 に構築するか

- **目的**: SES を Connect / Lambda と同一リージョンに置き、IAM・監視・運用を一本化する
- **場所**: 概念整理(操作なし)
- **実行(事実)**:
  - SES v2(`sesv2` API)は**リージョン別サービス**。identity 検証・サンドボックス状態・本番アクセスは**リージョンごとに独立**。複数リージョンから送るなら各リージョンで identity 検証と本番申請が要る([出典: creating-identities](https://docs.aws.amazon.com/ses/latest/dg/creating-identities.html))
  - 本 PoC は Connect / mcp-server Lambda が **ap-northeast-1**。SES も **ap-northeast-1 に統一**し、Lambda → SES を同一リージョン内呼び出しにする(レイテンシ・IAM リソース ARN・CloudWatch 監視を一本化)
- **完了確認**: 「SES は ap-northeast-1 に構築する」「identity・本番アクセスはリージョン単位」を認識できていること

### 1-2. サンドボックスと本番の違い(最初に把握)

- **目的**: 新規 SES アカウントは**サンドボックス**に入る。制約を理解し、検証と本番移行を設計する
- **場所**: SES コンソール → Account dashboard([https://console.aws.amazon.com/ses/](https://console.aws.amazon.com/ses/)、ap-northeast-1)
- **実行(公式の制約 — [出典: request-production-access](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html))**:

  | 項目 | サンドボックス | 本番(production access 後) |
  |---|---|---|
  | 宛先 | **検証済みのメール/ドメイン、または SES メールボックスシミュレータのみ** | **任意の宛先**(不特定多数の顧客に送れる) |
  | 送信量 | **24 時間で最大 200 通** | 承認された送信クォータ(段階的に自動引き上げ) |
  | 送信レート | **1 通/秒** | 承認されたレート |
  | サンドボックス状態 | **リージョンごとに独立** | 同左 |

  - **本 PoC は不特定多数の顧客の実メールへ送る** → **本番アクセス取得が必須**(§4)。それまでは検証済み宛先(検証者自身のメール)でのみ疎通確認する
- **完了確認**: 「サンドボックス中は検証済み宛先にしか送れない・24h/200 通上限」「本番アクセスで解除」を把握できていること

---

## 2. 送信ドメインの選定

### 2-1. 専用サブドメインを推奨(root ドメイン・単一アドレス検証との比較)

- **目的**: どの送信元(From ドメイン)で SES を検証するかを確定する。**既存のコーポレートメールのレピュテーション/認証と分離**するため、専用サブドメインを推奨する
- **場所**: 概念整理 + DNS 権限の確認(操作は §3 以降)
- **実行(選択肢と推奨)**:

  | 方式 | 内容 | 評価 |
  |---|---|---|
  | **(A) 専用サブドメイン検証(本 PoC 採用)** | `classlab.co.jp` の子である `<mail.classlab.co.jp>` や `<demo-mail.classlab.co.jp>` を SES ドメイン identity として DKIM 検証 | **推奨**。既存メール(`@classlab.co.jp`)の SPF/DMARC・送信レピュテーションと**分離**でき、PoC のバウンス/苦情が本業メールに波及しない。`no-reply@<mail.classlab.co.jp>` を送信元にできる |
  | (B) コーポレート root(`classlab.co.jp`)検証 | 既存ドメインを直接検証 | **非推奨**。既存の SPF/DMARC ポリシーと干渉しやすく、PoC のレピュテーション事故が本業メールに影響しうる |
  | (C) 単一メールアドレス検証(ドメイン不要・最小構成) | 例 `no-reply@classlab.co.jp` を 1 件だけ検証(確認メールのリンククリック) | **最小構成として可**だが、**DKIM 署名なし=なりすまし防止が弱い**・複数アドレスに拡張不可・配信性が劣る。**本 PoC では採用しない**(不特定多数へ送るため DKIM/DMARC 整合が必要) |

  - **本 PoC は (A) 専用サブドメインの DKIM 検証を採用**する。以降 `<sending-domain>` は `mail.classlab.co.jp`(または `demo-mail.classlab.co.jp`)を指すプレースホルダとする。**実際に使うサブドメイン名はユーザが確定**する
- **完了確認**: 送信ドメイン = 専用サブドメイン `<sending-domain>`、送信元アドレス = `no-reply@<sending-domain>` と決め、そのドメインの **DNS レコードを追加できる権限**(ユーザの DNS 管理権限)があることを確認できていること

---

## 3. ドメイン identity + DKIM / MAIL FROM / DMARC の検証

> §3-1〜§3-3 の DNS レコード追加は **すべてユーザの DNS 権限**で行う(SES はレコードの値を提示するだけ)。DNS 変更の反映は最大 72 時間([出典: creating-identities](https://docs.aws.amazon.com/ses/latest/dg/creating-identities.html))。

### 3-1. ドメイン identity 作成 + Easy DKIM(CNAME 3 本)

- **目的**: 専用サブドメインを SES に登録し、Easy DKIM でドメイン所有を検証する(DKIM = なりすまし防止の署名)
- **場所**: ローカルターミナル(`sesv2` API)+ DNS 管理画面(ユーザ)。コンソールなら SES → Configuration → Identities → Create identity → Domain
- **実行**:

```bash
export AWS_PROFILE=person-aws

# 1) ドメイン identity を作成(Easy DKIM 既定 = RSA 2048bit)
aws sesv2 create-email-identity \
  --email-identity <sending-domain> \
  --region ap-northeast-1
# 例: <sending-domain> = mail.classlab.co.jp(www. は付けない)

# 2) 返る DKIM トークンを取得(CNAME 3 本の材料)
aws sesv2 get-email-identity \
  --email-identity <sending-domain> \
  --region ap-northeast-1 \
  --query 'DkimAttributes.{Status:Status,Tokens:Tokens,HostedZone:SigningHostedZone}'
# → Tokens に 3 個の文字列(selector)、SigningHostedZone に接尾辞が返る
```

- **DNS へ追加する CNAME 3 本(ユーザの DNS 権限)**: 各トークン `<token>` について以下を追加する。値の接尾辞は `get-email-identity` の `SigningHostedZone`(リージョン/セルで異なる。汎用は `dkim.amazonses.com`)を使う:

  | レコード種別 | 名前(Name/Host) | 値(Value/Points to) |
  |---|---|---|
  | CNAME | `<token1>._domainkey.<sending-domain>` | `<token1>.<SigningHostedZone>` |
  | CNAME | `<token2>._domainkey.<sending-domain>` | `<token2>.<SigningHostedZone>` |
  | CNAME | `<token3>._domainkey.<sending-domain>` | `<token3>.<SigningHostedZone>` |

  - **注意(公式)**: 名前の先頭に**余計なアンダースコアを足さない**(`_<token>._domainkey...` は誤り。正: `<token>._domainkey...`)。DNS プロバイダが名前にドメインを自動付与する場合は末尾の重複を除く([出典: creating-identities トラブルシュート](https://docs.aws.amazon.com/ses/latest/dg/creating-identities.html))
- **完了確認**:

```bash
aws sesv2 get-email-identity --email-identity <sending-domain> \
  --region ap-northeast-1 --query 'DkimAttributes.Status'
# → "SUCCESS"(検証完了)。PENDING の間はまだ未検出(最大 72 時間)
aws sesv2 get-email-identity --email-identity <sending-domain> \
  --region ap-northeast-1 --query 'VerifiedForSendingStatus'
# → true(送信可能な検証済み identity)
```

### 3-2. カスタム MAIL FROM ドメイン(MX + SPF)

- **目的**: バウンス/苦情の戻り先(envelope from)を自ドメインにし、**SPF 整合で DMARC を通す**(なりすまし防止の強化)
- **場所**: ローカルターミナル(`sesv2`)+ DNS 管理画面(ユーザ)。コンソールなら identity 詳細 → Custom MAIL FROM domain → Edit
- **実行**:

```bash
export AWS_PROFILE=person-aws

# MAIL FROM 用サブドメインを設定(送信ドメインの子。送受信に使っていない専用サブドメイン)
aws sesv2 put-email-identity-mail-from-attributes \
  --email-identity <sending-domain> \
  --mail-from-domain <bounce.sending-domain> \
  --behavior-on-mx-failure USE_DEFAULT_VALUE \
  --region ap-northeast-1
# 例: <bounce.sending-domain> = bounce.mail.classlab.co.jp
```

- **DNS へ追加する 2 本(ユーザの DNS 権限。ap-northeast-1 の値)**:

  | レコード種別 | 名前 | 値 |
  |---|---|---|
  | MX | `<bounce.sending-domain>` | `10 feedback-smtp.ap-northeast-1.amazonses.com`(**優先度 10 は別フィールド**。MX は**必ず 1 本のみ** — 複数あると設定失敗) |
  | TXT(SPF) | `<bounce.sending-domain>` | `"v=spf1 include:amazonses.com ~all"`(引用符が要る DNS プロバイダが多い) |

  - `behavior-on-mx-failure` は `USE_DEFAULT_VALUE`(MX 未検出時は `amazonses.com` サブドメインにフォールバック=送信は継続)を推奨。`REJECT_MESSAGE` にすると MX 不備時に送信が拒否される([出典: mail-from](https://docs.aws.amazon.com/ses/latest/dg/mail-from.html))
- **完了確認**:

```bash
aws sesv2 get-email-identity --email-identity <sending-domain> \
  --region ap-northeast-1 --query 'MailFromAttributes.MailFromDomainStatus'
# → "SUCCESS"(SES が MX を検出。PENDING/FAILED は §3 冒頭の DNS 反映待ち or レコード誤り)
```

### 3-3. DMARC レコードの追加

- **目的**: 送信ドメインに DMARC ポリシーを公開し、DKIM/SPF 整合の検証結果に基づく受信側処理と集計レポート受領を有効にする(なりすまし防止の総仕上げ)
- **場所**: DNS 管理画面(ユーザの DNS 権限)。出典: [send-email-authentication-dmarc](https://docs.aws.amazon.com/ses/latest/dg/send-email-authentication-dmarc.html)
- **実行(DNS へ TXT 1 本を追加)**:

  | レコード種別 | 名前 | 値(例) |
  |---|---|---|
  | TXT | `_dmarc.<sending-domain>` | `"v=DMARC1; p=none; rua=mailto:<dmarc-reports@classlab.co.jp>"` |

  - `p=none` で開始(監視のみ・配信をブロックしない)し、集計レポート(`rua`)でアライメントを確認してから `p=quarantine` → `p=reject` へ段階的に強化する。**DMARC を通すには From ドメインと、DKIM 署名ドメインまたは MAIL FROM(SPF)ドメインが揃っている必要がある**(§3-1・§3-2 で満たす)
- **完了確認**: `dig TXT _dmarc.<sending-domain>` で公開したポリシーが返ること。数日後に `rua` 宛の集計レポートで DKIM/SPF が pass していること

---

## 4. サンドボックス → 本番アクセス申請

- **目的**: 検証済み宛先制限と 24h/200 通上限を外し、**不特定多数の顧客の実メール**へ送れるようにする(本 PoC 必須)
- **場所**: SES コンソール → **Account dashboard** → 「Request production access」、または `sesv2 put-account-details`。出典: [request-production-access](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html)
- **実行**:
  1. **前提**: §3-1 の**ドメイン identity が Verified** であること(ドメイン検証済みは審査承認が早まる公式のベストプラクティス)
  2. コンソール: Account dashboard の警告バナー → **View Get set up page** → **Request production access** → モーダルで以下を入力
     - **Mail type**: **Transactional**(資料リンク返信 = ユーザ起点の資料請求への 1:1 返信。プロモーションではない)
     - **Website URL**: `https://pmc-poc-demo.vercel.app`
     - **Additional contacts**: 通知先メール(最大 4 件)
     - **Preferred contact language**: Japanese 可
     - **Acknowledgement**: 「明示的に要求した相手にのみ送る」「バウンス/苦情の処理プロセスがある」に同意チェック
  3. または CLI:

     ```bash
     export AWS_PROFILE=person-aws
     aws sesv2 put-account-details \
       --production-access-enabled \
       --mail-type TRANSACTIONAL \
       --website-url https://pmc-poc-demo.vercel.app \
       --additional-contact-email-addresses <ops@classlab.co.jp> \
       --contact-language JA \
       --region ap-northeast-1
     ```

  4. **申請時に伝える要点**(モーダルの自由記述や追加照会で問われうる点。憶測で埋めず実態を書く):
     - **ユースケース**: 電話/チャットで顧客が「資料を送って」と明示要求したときだけ、当該物件の資料表示ページ URL(`https://pmc-poc-demo.vercel.app/u/<unitId>`)を返信する**トランザクションメール**
     - **想定量**: PoC 検証フェーズの少量(1 日あたり数通〜数十通程度。確定値は運用開始時に見積り)
     - **バウンス/苦情対応**: configuration set のイベントを SNS/CloudWatch で受け、バウンス/苦情アドレスは送信対象から除外(§5・§8)
     - **オプトイン/購読解除**: ユーザ起点の資料請求への返信のみ(未要求者へは送らない)。本文に問い合わせ窓口を明記
- **完了確認**: 申請後、AWS サポートの**初回応答は 24 時間以内**(承認できる場合は同 24 時間内に付与。追加情報を求められると延びる)。承認後:

```bash
aws sesv2 get-account --region ap-northeast-1 \
  --query '{Prod:ProductionAccessEnabled,Quota:SendQuota}'
# → ProductionAccessEnabled: true / SendQuota の Max24HourSend が 200 超に引き上げ
```

---

## 5. Configuration set(バウンス/苦情/配信イベント監視・レート管理)

- **目的**: 送信イベント(バウンス/苦情/配信 等)を SNS/CloudWatch で受け、**バウンス率・苦情率のしきい値を監視してアカウント停止を回避**する
- **場所**: ローカルターミナル(`sesv2`)+ CloudWatch。出典: [monitor-sending-activity](https://docs.aws.amazon.com/ses/latest/dg/monitor-sending-activity.html) / [reputationdashboard-cloudwatch-alarm](https://docs.aws.amazon.com/ses/latest/dg/reputationdashboard-cloudwatch-alarm.html)
- **実行**:

```bash
export AWS_PROFILE=person-aws

# 1) configuration set を作成
aws sesv2 create-configuration-set \
  --configuration-set-name pmc-poc-email \
  --region ap-northeast-1

# 2) イベント宛先を追加(SNS へ BOUNCE / COMPLAINT / DELIVERY を送出)
aws sesv2 create-configuration-set-event-destination \
  --configuration-set-name pmc-poc-email \
  --event-destination-name to-sns \
  --event-destination '{"Enabled":true,"MatchingEventTypes":["BOUNCE","COMPLAINT","DELIVERY"],"SnsDestination":{"TopicArn":"<SNS_TOPIC_ARN>"}}' \
  --region ap-northeast-1
# CloudWatch へ出す場合は SnsDestination の代わりに CloudWatchDestination を指定
```

- **バウンス率 / 苦情率のしきい値管理(公式・要暗記)**:
  - **バウンス率**: 常時 **5% 未満**を維持。**5% 超でアカウントが審査対象**、**10% 超で送信停止**の可能性
  - **苦情率**: 常時 **0.1% 未満**を維持(0.1% 以上は審査/停止対象)
  - **CloudWatch アラーム推奨値**: バウンス率のしきい値 `0.05`、苦情率のしきい値 `0.001`([出典](https://repost.aws/knowledge-center/ses-reputation-dashboard-bounce-rate))。SES の Reputation metrics(`Reputation.BounceRate` / `Reputation.ComplaintRate`)にアラームを張り、上限接近で通知する
  - 送信ドメインへの `send-doc` は URL 返信のみ(添付なし)だが、**存在しないメールへの送信はバウンスを増やす** → §8 のバウンス自動除外を必ず実装/尊重する
- **完了確認**:

```bash
aws sesv2 list-configuration-sets --region ap-northeast-1
# → pmc-poc-email が表示
aws sesv2 get-configuration-set-event-destinations \
  --configuration-set-name pmc-poc-email --region ap-northeast-1
# → to-sns が Enabled で BOUNCE/COMPLAINT/DELIVERY を含む
```

---

## 6. CLI 例(`sesv2`)

> **CLAUDE.md の注意を反映**: ローカル aws CLI が古く一部の新 API サブコマンドが無い場合は、**scratchpad の venv に入れた最新 boto3 / 最新 CLI で実行する**([phase0 §1-3](./aws-phase0-setup.md))。すべて `export AWS_PROFILE=person-aws` を前置し `--region ap-northeast-1` を付ける。プレースホルダは `<...>`。

### 6-1. identity 作成 / DKIM トークン取得(再掲・まとめ)

- **目的**: §3-1 の identity 作成と DKIM トークン取得をまとめて再実行できる形にする
- **実行**:

```bash
export AWS_PROFILE=person-aws
aws sesv2 create-email-identity --email-identity <sending-domain> --region ap-northeast-1
aws sesv2 get-email-identity --email-identity <sending-domain> --region ap-northeast-1 \
  --query 'DkimAttributes.{Status:Status,Tokens:Tokens,HostedZone:SigningHostedZone}'
```

- **完了確認**: `DkimAttributes.Status` が最終的に `SUCCESS`

### 6-2. configuration set の作成(再掲)

- **目的**: §5 の器を作る
- **実行**: §5 の `create-configuration-set` / `create-configuration-set-event-destination`
- **完了確認**: `list-configuration-sets` に `pmc-poc-email`

### 6-3. SendEmail 疎通テスト(サンドボックス中は検証済み宛先へ)

- **目的**: 送信元 → 宛先へ実際に資料リンク文面のメールを送り、到達を確認する
- **場所**: ローカルターミナル(または venv)
- **実行**:

```bash
export AWS_PROFILE=person-aws

# サンドボックス中は宛先も検証しておく(検証者自身のメール)
aws sesv2 create-email-identity \
  --email-identity <verified-recipient@example.com> --region ap-northeast-1
# → 宛先受信箱に届く確認メールのリンクをクリックして Verified にする

# 資料リンク文面を送信
aws sesv2 send-email \
  --from-email-address "no-reply@<sending-domain>" \
  --destination 'ToAddresses=<verified-recipient@example.com>' \
  --content '{"Simple":{"Subject":{"Data":"【PMC】ご案内した物件資料のご送付","Charset":"UTF-8"},"Body":{"Text":{"Data":"お問い合わせいただいた物件の資料はこちらです:\nhttps://pmc-poc-demo.vercel.app/u/<unitId>\n\n本メールは資料送付のご依頼への返信です。","Charset":"UTF-8"}}}}' \
  --configuration-set-name pmc-poc-email \
  --region ap-northeast-1
# → MessageId が返る
```

- **完了確認**: `MessageId` が返り、宛先にメールが着信。configuration set 経由の SNS/CloudWatch に `DELIVERY` イベントが記録されること。受信メールのヘッダで DKIM=pass / SPF=pass / DMARC=pass を確認

---

## 7. リポジトリ側との接続

- **目的**: 取得した検証済み送信元・configuration set を Lambda(mcp-server)の env へ入れ、`send-doc` が資料リンクをメール送信できるようにする
- **場所**: `aws/terraform/lambda.tf` の `aws_lambda_function.mcp_server` の `environment.variables`(`SES_SENDER` / `SES_CONFIGURATION_SET`)+ `aws/terraform/iam.tf`(`ses:SendEmail`)
- **前提(リポジトリ側で用意 — 既存の SMS `send-doc` 経路と同型。SES 固有コードは別途の変更で追加)**:
  - **送信コード**: `send-doc` が、メール送付要求(有効な宛先メール)かつ部屋特定済み(`materialUrl` あり)のときだけ AWS SDK v3 `@aws-sdk/client-sesv2` の `SendEmail` を呼ぶ(SMS 経路の `sms-client.mjs` と同型で `ses-client.mjs` を用意)。**Connect フロー側の送出ブロックは不要 — Lambda から直接送る**
  - **IAM**: mcp-server 実行ロールに **`ses:SendEmail` / `ses:SendRawEmail`** を付与(`aws/terraform/iam.tf`。Resource は当該アカウント/リージョンの**送信元 identity ARN**(`arn:aws:ses:ap-northeast-1:350655711289:identity/<sending-domain>`)と configuration-set に限定。SMS の `SendDocSmsTextMessage` statement と同じ最小権限方針)
  - **env 宣言**: `SES_SENDER`(例 `no-reply@<sending-domain>`)/ `SES_CONFIGURATION_SET`(任意)を `lambda.tf` に宣言(既定 `""` = 未設定)
  - **グレースフル**: `SES_SENDER` 未設定/空のときは送信せず「送付準備中」応答になる(資料照会・`materialUrl` は成功のまま)。送信例外時も照会応答は成功のまま(SMS 経路の `not-configured` / `send-failed` と同じ思想)
  - **プロンプト**: 電話/チャットで資料送付要求時にメールアドレスを聞き取り、`send-doc` へ渡す文言化(メール送付前提の言い回し)を AI プロンプト側で用意
- **実行(本番投入 = 手運用)**:
  1. §3〜§5 で検証済み送信ドメイン・送信元アドレス・(任意で)configuration set を用意する
  2. `aws/terraform/lambda.tf` の env を実値へ書き換える:

     ```hcl
     SES_SENDER            = "no-reply@<sending-domain>"  # 検証済み identity 配下のアドレス
     SES_CONFIGURATION_SET = "pmc-poc-email"              # 任意。使わないなら "" のまま
     ```

  3. `aws/terraform/` で `plan` → `apply`([phase0 §2-2](./aws-phase0-setup.md) と同じ)
- **完了確認**: `terraform plan` に env 変更のみ(他リソースにドリフトなし)。実機で資料送付要求 → `send-doc` 応答が送信成功を示し、宛先にメール着信。configuration set 経由の `DELIVERY` イベントを確認

---

## 8. コンプライアンス

- **目的**: 規制・キャリア(受信側)要件を満たし、送信レピュテーションとアカウントを守る
- **場所**: 運用ルール(SES 設定 + 送信ロジック)
- **実行(必須事項)**:
  - **バウンス/苦情の自動処理義務**: configuration set のイベント(§5)を購読し、**ハードバウンス・苦情を出したアドレスは以後の送信対象から自動除外**する(SES のアカウントレベル suppression list の活用も可)。放置はバウンス率/苦情率を押し上げ、5%/0.1% 超で審査・停止(§5)
  - **購読解除 / 問い合わせ窓口**: 本文に問い合わせ窓口を明記。マーケティングメールではないが、受信者が停止を求めた場合は送信対象から外す
  - **なりすまし防止(SPF/DKIM/DMARC 整合)**: §3 の DKIM(署名)+ カスタム MAIL FROM(SPF)+ DMARC を揃え、From ドメインと認証ドメインを整合させる
  - **用途の性質**: 本経路は**ユーザ起点の資料請求への 1:1 返信 = トランザクション性が高い**(未要求者への一斉送信ではない)。本番申請(§4)の Mail type = Transactional と実送信内容を一致させる
  - **PoC 用途の注記**: 検証中は検証者の実メールでのみ疎通確認し、不特定多数への本送信は**本番アクセス取得後**に限る
- **完了確認**: バウンス/苦情アドレスが再送されないこと(suppression が効く)。受信メールで DKIM/SPF/DMARC が pass。申請ユースケースと実文面が一致していること

---

## 9. チェックリスト

### 9-1. リポジトリ側で用意(コード経路・IAM・env 宣言 — 既存 SMS `send-doc` 経路と同型)

> SES 固有の送信コード・IAM・env は**別途の変更で追加**する前提(SMS の `send-doc` 実装をそのまま雛形にする)。本 runbook はその接続先を定義する。

- [ ] `send-doc` の **SES 送信コード**(`ses-client.mjs` — SMS の `sms-client.mjs` と同型)。メール送付要求かつ `materialUrl` ありのときだけ `SendEmail` を実行。未設定/例外はグレースフル(照会は成功のまま)
- [ ] **IAM `ses:SendEmail` / `ses:SendRawEmail` 付与**(`aws/terraform/iam.tf`。account/region の送信元 identity ARN・configuration-set に限定)
- [ ] **`SES_SENDER` / `SES_CONFIGURATION_SET` を Lambda env に宣言**(`aws/terraform/lambda.tf`。既定 `""` = 未設定 = グレースフル no-op)
- [ ] AI プロンプトの**メール送付文言化**(宛先メール聞き取り → `send-doc` へ渡す)
- [ ] 本 runbook(identity 検証・DKIM・本番アクセス・configuration set の手動手順)

### 9-2. ユーザ手動残作業(この runbook の対象)

- [ ] **リージョン確定**: `ap-northeast-1` で SES v2 を使うと決定(§1-1)
- [ ] **送信ドメイン確定**: 専用サブドメイン `<sending-domain>`(例 `mail.classlab.co.jp`)を採用(§2-1)
- [ ] **ドメイン identity 作成 + DKIM CNAME 3 本を DNS に追加**(§3-1。**ユーザの DNS 権限**)→ `DkimAttributes.Status = SUCCESS`
- [ ] **カスタム MAIL FROM の MX + SPF を DNS に追加**(§3-2)→ `MailFromDomainStatus = SUCCESS`
- [ ] **DMARC の TXT を DNS に追加**(§3-3。`p=none` 開始 → 段階強化)
- [ ] **本番アクセス申請**(§4。Mail type=Transactional / Website=`https://pmc-poc-demo.vercel.app`。初回応答 24 時間以内)→ `ProductionAccessEnabled = true`
- [ ] **configuration set 作成 + イベント宛先(SNS/CloudWatch)+ Reputation アラーム**(§5。バウンス 0.05 / 苦情 0.001)
- [ ] **検証済み宛先で `send-email` 疎通テスト**(§6-3。DKIM/SPF/DMARC=pass を確認)
- [ ] **バウンス/苦情アドレスの自動除外を運用**(§8)
- [ ] **取得値を Lambda env(`SES_SENDER` / 任意 `SES_CONFIGURATION_SET`)へ反映 → `terraform apply`**(§7)。**送信コード・IAM・env 宣言が用意され次第、実値を入れて apply すれば有効化**(Connect フロー配線は不要)
- [ ] 完了後、[`PROJECT-STATE.md`](../PROJECT-STATE.md) と [phase0 §1-1 現在地サマリ](./aws-phase0-setup.md) を更新

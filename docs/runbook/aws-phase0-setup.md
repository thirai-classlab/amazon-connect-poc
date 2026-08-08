# AWS Phase 0 セットアップ Runbook(Amazon Connect ボット PoC)

- 対象: 管理者(AWS アカウント所有者)。この 1 枚を上から順に実行すれば Phase 0 の AWS 基盤が立ち上がる
- 設計の正: [`docs/draft/bot-architecture-2026.md`](../draft/bot-architecture-2026.md)(承認済み rev.4)/ 現在地: [`docs/PROJECT-STATE.md`](../PROJECT-STATE.md)
- リージョン: **ap-northeast-1(東京)** / プラン: **Connect Customer(次世代・AI 込み料金)** / 番号: **050 × 2(代表 + 物確専用)**
- 作成日: 2026-08-08(Web 調査は同日時点の AWS 公式ドキュメントに基づく)

---

## 0. 設計へのフィードバック(Web 調査で判明した設計前提との差分)

| # | 設計・PROJECT-STATE の前提 | 公式ドキュメントの事実 | 影響 |
|---|---|---|---|
| 1 | 050 番号取得リードタイム「数日〜週」(PROJECT-STATE §4、設計 §8) | **通常 2〜6 週間、最大 60 日**([number-request](https://docs.aws.amazon.com/connect/latest/adminguide/number-request.html))。期日がある場合はサポートケースに明記せよとの記載あり | **クリティカルパスが想定より長い**。Phase 2(電話)の開始時期は KYC 承認に依存。Phase 1(チャット)は番号不要のため影響なし。**初日申請は必須** |
| 2 | agentic voice 東京提供(設計 §1-1) | **確認**: 公式リージョン表に Asia Pacific (Tokyo) 記載あり([regions](https://docs.aws.amazon.com/connect/latest/adminguide/regions.html#gv_region)) | 差分なし |
| 3 | Customer authentication(Cognito・チャット)東京提供(設計 §2) | **確認**: 東京提供あり([regions](https://docs.aws.amazon.com/connect/latest/adminguide/regions.html#customerauthentication_region))。Cognito 自体の従量課金は別途(無料枠内で収まる規模) | 差分なし(Cognito 費用はほぼゼロだが「追加費用なし」は Customer Profiles 部分のみが正確) |
| 4 | KYC 書類「法人 3 点」(PROJECT-STATE §4) | **確認**: 登記書類・代表者身分証・住所証明の 3 点(詳細は §2-1)。**すべて発行 6 ヶ月以内**、ZIP 1 ファイルにまとめる | 差分なし(発行 6 ヶ月以内の条件に注意) |
| 5 | AI agents に Bedrock モデルアクセス許可が必要か(未確認だった) | **不要**。agentic self-service のセットアップ手順([agentic-self-service](https://docs.aws.amazon.com/connect/latest/adminguide/agentic-self-service.html))に Bedrock コンソールでのモデルアクセス有効化手順は存在しない。AI は Connect Customer 料金に込みでマネージド提供。**自前で Bedrock Knowledge Bases を構築する場合のみ** Bedrock 側の設定が必要になる | Phase 0 では Bedrock 操作不要。FAQ ナレッジは S3 同期 → Connect 側 KB 接続で対応 |
| 6 | MCP サーバは Lambda 直結を想定(設計 §2) | サードパーティ MCP ツールは **Amazon Bedrock AgentCore Gateway 経由で Connect に登録**する方式([ai-agent-mcp-tools](https://docs.aws.amazon.com/connect/latest/adminguide/ai-agent-mcp-tools.html) / [3p-apps-mcp-server](https://docs.aws.amazon.com/connect/latest/adminguide/3p-apps-mcp-server.html))。Lambda を MCP サーバ実装にすること自体は可能だが、Connect への接続点は AgentCore Gateway(Discovery URL + allowed audiences)になる。MCP ツール呼び出しは **30 秒タイムアウト** | Terraform / Lambda 設計に AgentCore Gateway の登録を織り込む必要あり(Phase 1 着手前に要確認)。ほかに Flow module をそのまま MCP ツール化する簡易ルートもあり |
| 7 | Phase 2(電話)は 050 の KYC 承認待ちが開始条件(設計 §8) | 米国番号は **KYC 書類不要・即時取得可**で、東京インスタンスからも取得できる(§2.5) | **PoC 検証は米国番号先行で進める決定(2026-08-09)**。KYC 待ちの間に Phase 2 の技術検証を開始し、050 承認後に差し替える(§2.5-6) |

---

## 1. 前提条件チェックリスト

**実行者: ユーザー手動 / 所要: 15 分**

> **プロファイル前提(2026-08-09 決定)**: 本 PoC のアカウント **350655711289** は、この端末では **`person-aws`** プロファイル(IAM ユーザー `terraform_user`)。本書のすべての aws コマンドは実行前に `export AWS_PROFILE=person-aws` を済ませるか、`--profile person-aws` を付けて実行する。Terraform は `providers.tf` の `aws_profile` 変数(デフォルト `person-aws`)で自動的にこのプロファイルを使う。

| # | 項目 | 確認コマンド / 方法 | 期待結果 |
|---|---|---|---|
| 1 | AWS アカウント(本 PoC 用) | AWS コンソールにログイン | 請求先が意図したアカウント |
| 2 | 管理者権限 | 下記 `get-caller-identity` | `AdministratorAccess` 相当(最低限 `AmazonConnect_FullAccess` + IAM/Lambda/S3/SecretsManager/Cognito 操作権限) |
| 3 | AWS CLI v2 | `aws --version` | `aws-cli/2.x` |
| 4 | 認証設定 | `aws sts get-caller-identity` | Account / Arn が表示される |
| 5 | デフォルトリージョン | `aws configure get region` | `ap-northeast-1` |
| 6 | Terraform CLI | `terraform version` | v1.5 以上(`aws/terraform/versions.tf` の指定に従う) |
| 7 | KYC 書類(§2-1 の 3 点) | 書類の発行日を確認 | **すべて発行 6 ヶ月以内** |

```bash
# まとめて確認
export AWS_PROFILE=person-aws
aws --version
aws sts get-caller-identity        # → Account 350655711289 / user/terraform_user
aws configure get region   # ap-northeast-1 でなければ: aws configure set region ap-northeast-1
terraform version
```

完了確認: 上記 4 コマンドがすべてエラーなく期待値を返すこと。

---

## 2. Day 1 に着手すべき申請 — 050 × 2 番号の KYC(クリティカルパス)

> **リードタイム: 通常 2〜6 週間(最大 60 日)**。これが Phase 2(電話)全体のクリティカルパス。
> 書類収集(登記事項証明書の取得など)は**本日中に着手**する。
> サポートケースにはインスタンス ARN の記載が望ましいため、**§4 の terraform apply(インスタンス作成)→ 即ケース起票**の順で同日に実施する。

### 2-1. 必要書類(法人・050 番号)

出典: [phone-number-requirements — Japan (JP)](https://docs.aws.amazon.com/connect/latest/adminguide/phone-number-requirements.html#japan-requirements)

+81 50 番号は**全リージョンのインスタンスから取得可**(東京 OK)。法人は以下 **3 点**を **1 つの ZIP** にまとめて提出:

| # | 書類 | 条件 |
|---|---|---|
| 1 | **登記書類**(登記事項証明書 / 履歴事項全部証明書) | **発行 6 ヶ月以内**。事業所住所と**代表者名**が記載されていること |
| 2 | **代表者の本人確認書類の写し** | 政府発行の身分証(運転免許証)またはパスポート。**登記書類に記載された代表者本人**のもの |
| 3 | **事業所の住所証明** | **発行 6 ヶ月以内**。銀行取引明細・公共料金請求書・行政発行書類・住所記載の身分証など |

準備コマンド例:

```bash
mkdir -p ~/connect-kyc && cd ~/connect-kyc
# 3 点の PDF/画像を配置後:
zip kyc-documents.zip company-registration.pdf representative-id.pdf proof-of-address.pdf
```

**実行者: ユーザー手動 / 所要: 書類収集 1〜3 日(登記事項証明書はオンライン申請可)+ ZIP 化 10 分**

### 2-2. サポートケース起票

出典: [number-request](https://docs.aws.amazon.com/connect/latest/adminguide/number-request.html)

**実行者: ユーザー手動 / 所要: 20 分(起票)+ 審査 2〜6 週間**

1. [AWS サポート — Connect (Number Management) 事前入力フォーム](https://console.aws.amazon.com/support/home#/case/create?issueType=customer-service&serviceCode=service-connect-number-management) を開く(AWS ログイン必須)
2. **Service**: Connect (Number Management) / **Category**: Special Phone Number Request を確認
3. Severity を選択 → **Additional information** で件名・本文を入力(下記テンプレート)
4. **Contact us** タブで希望言語(日本語可)と連絡方法を選び **Submit**
5. **重要: この時点で書類は添付しない**(個人情報を含む書類のケース添付は禁止)。AWS 審査後に**セキュアな S3 アップロードリンク**が案内されるので、そこへ §2-1 の ZIP を提出する
6. 承認後、リクエストした番号数分が Connect コンソールの電話番号取得画面に表示される → §6-2 で紐付け

ケース本文テンプレート(コピペして `<>` を置換):

```text
件名: Request for 2 x Japan 050 (DID) numbers for Amazon Connect

Region: ap-northeast-1 (Tokyo)
Connect instance ARN: <terraform output のインスタンス ARN>
Country: Japan (+81)
Number type: DID (050 prefix)
Quantity: 2
Use case: Inbound customer service (voice bot PoC) for a property
  management company. One main line and one dedicated line for
  real-estate agent inquiries.
Deadline: <必要期日があれば記載 — 公式に「期日があれば知らせること」とあり>

We are a business (corporation) in Japan and will provide the three
required KYC documents (company registration, representative ID,
proof of address) via the secured upload link.
```

完了確認: ケース ID が発行され、ステータスが確認できること。以後**週 1 回ケースを確認**し、S3 リンク案内が来たら即提出する。

> 補足: 番号取得のデフォルトクォータは 1 インスタンス 5 番号。今回は 2 本なので緩和申請不要。

---

## 2.5. 米国番号の即時取得(050 取得までのつなぎ・Phase 2 先行検証用)

**決定(2026-08-09)**: 日本 050 の KYC(2〜6 週)を待つ間、**書類審査不要の米国番号を即時取得**して Phase 2(電話)の技術検証(コンタクトフロー・Lex ボイスボット・Lambda 連携の疎通)を先行する。KYC 承認後に 050 へ差し替え、米国番号は解放する(§2.5-6)。

> **位置づけ**: あくまで技術検証用のつなぎ番号。**日本の顧客向けの公開・案内には使わない**(発信者番号が +1 表示になり、日本からの架電は国際通話になるため)。

### 2.5-1. 公式確認結果(2026-08-09 時点)

| # | 確認事項 | 結果 | 出典 |
|---|---|---|---|
| 1 | 東京(ap-northeast-1)インスタンスから米国番号を取得できるか | **可**。米国 DID / Toll-free の Region Availability は「**All regions**」(例外なし)。要件ページも「All AWS Regions are supported—except Africa (Cape Town) and AWS GovCloud (US-West)—unless noted otherwise」で米国に例外記載なし | [Telecoms Country Coverage Guide (PDF)](https://d1v2gagwb6hfe1.cloudfront.net/Amazon_Connect_Telecoms_Coverage.pdf) United States 行 / [phone-number-requirements](https://docs.aws.amazon.com/connect/latest/adminguide/phone-number-requirements.html) |
| 2 | 米国番号に KYC(書類)要件があるか | **なし**。United States は Local(DID)・Toll-free とも「Are there ID requirements? **No**」— サポートケース不要で**コンソール / API から即時取得** | [phone-number-requirements — United States (US)](https://docs.aws.amazon.com/connect/latest/adminguide/phone-number-requirements.html#us-requirements) |
| 3 | claim API の実行リージョン | **インスタンスと同じリージョン(ap-northeast-1)で実行**。「You can call this API only in the same AWS Region where the … instance … was created」 | [ClaimPhoneNumber API](https://docs.aws.amazon.com/connect/latest/APIReference/API_ClaimPhoneNumber.html) |
| 4 | 米国番号からの国際発信(日本宛) | **可**(US 行の International Outbound = ✔)。発信料は東京リージョンのレートカードに従う(§2.5-4) | 同 Coverage Guide United States 行 |

**前提**: §4 の terraform apply 済みで Connect インスタンスが **ACTIVE** であること(`aws connect list-instances --region ap-northeast-1` で確認)。インスタンス ARN / ID は `terraform output` から取得する。

### 2.5-2. 経路 A: AWS コンソール手順

**実行者: ユーザー手動 / 所要: 10 分**

出典: [claim-phone-number(Get a local toll-free or DID number)](https://docs.aws.amazon.com/connect/latest/adminguide/claim-phone-number.html)

1. Connect 管理画面(インスタンスの Access URL)に Admin(または Phone numbers - Claim 権限のあるプロファイル)でログイン
2. **チャネル(Channels)→ 電話番号(Phone numbers)→ 番号の取得(Claim a number)**
3. **DID (Direct Inward Dialing)** タブ → 国 / 地域: **United States (+1)** を選択(米国は市外局番=エリアコードの指定も可)
4. 表示された候補から 1 本選択 → 説明欄に `Phase 2 先行検証用(050 取得後に解放)` と入力
5. **フロー / IVR** は任意(当面はデフォルトフローのままで着信確認可。後から §2.5-3 手順 4 や管理画面で変更可能)→ **保存**

完了確認: 電話番号一覧に `+1...` が表示されること。または:

```bash
aws connect list-phone-numbers-v2 --region ap-northeast-1 \
  --target-arn <インスタンス ARN> \
  --query 'ListPhoneNumbersSummaryList[].{Number:PhoneNumber,Type:PhoneNumberType,Country:PhoneNumberCountryCode}'
# → +1... が 1 件(Country: US)
```

> 番号が 1 本も表示されない場合: 国 = United States / タイプ = DID を選び直す。米国は KYC 不要のため §9 の「番号が出ない」トラブル(日本 050 特有)は該当しない。

### 2.5-3. 経路 B: AWS CLI 手順(Claude 実施)

**実行者: Claude(コマンド)+ ユーザー(IAM 権限付与)/ 所要: 権限付与 10 分 + 実行 10 分**

出典: [search-available-phone-numbers](https://docs.aws.amazon.com/cli/latest/reference/connect/search-available-phone-numbers.html) / [claim-phone-number](https://docs.aws.amazon.com/cli/latest/reference/connect/claim-phone-number.html) / [associate-phone-number-contact-flow](https://docs.aws.amazon.com/cli/latest/reference/connect/associate-phone-number-contact-flow.html)

#### 付与してほしい IAM ポリシー(ユーザー実施)

Claude が使う IAM エンティティ(想定: `terraform_user`)に以下のインラインポリシーをアタッチする。`<ACCOUNT_ID>` / `<INSTANCE_ID>` は `terraform output` の値に置換(§3 の SSO AdministratorAccess で実行する場合は追加権限不要)。

リソースタイプと Action の対応は公式の Actions リファレンス([Service Authorization Reference — Amazon Connect](https://docs.aws.amazon.com/service-authorization/latest/reference/list_amazonconnect.html))で確認済み: `SearchAvailablePhoneNumbers` / `ListPhoneNumbersV2` は `phone-number/*`(wildcard-phone-number)、`ClaimPhoneNumber` は instance + `phone-number/*`、`Describe/Update/Release/Associate/Disassociate` は `phone-number/<id>`(番号 ID は取得前に不明のため `*` で許可)、`AssociatePhoneNumberContactFlow` は contact-flow リソースも必要。

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "SearchAndClaimPhoneNumbers",
      "Effect": "Allow",
      "Action": [
        "connect:SearchAvailablePhoneNumbers",
        "connect:ListPhoneNumbersV2",
        "connect:ClaimPhoneNumber"
      ],
      "Resource": [
        "arn:aws:connect:ap-northeast-1:<ACCOUNT_ID>:phone-number/*",
        "arn:aws:connect:ap-northeast-1:<ACCOUNT_ID>:instance/<INSTANCE_ID>"
      ]
    },
    {
      "Sid": "ManageClaimedPhoneNumbers",
      "Effect": "Allow",
      "Action": [
        "connect:DescribePhoneNumber",
        "connect:UpdatePhoneNumber",
        "connect:AssociatePhoneNumberContactFlow",
        "connect:DisassociatePhoneNumberContactFlow",
        "connect:ReleasePhoneNumber",
        "connect:ListContactFlows"
      ],
      "Resource": [
        "arn:aws:connect:ap-northeast-1:<ACCOUNT_ID>:phone-number/*",
        "arn:aws:connect:ap-northeast-1:<ACCOUNT_ID>:instance/<INSTANCE_ID>",
        "arn:aws:connect:ap-northeast-1:<ACCOUNT_ID>:instance/<INSTANCE_ID>/contact-flow/*"
      ]
    }
  ]
}
```

アタッチ例(ユーザーが管理者権限で実行):

```bash
aws iam put-user-policy --user-name terraform_user \
  --policy-name connect-phone-number-ops \
  --policy-document file://connect-phone-number-policy.json
```

#### コマンド列(Claude 実行)

> **注意**: claim 系 API は**インスタンスと同じリージョン(ap-northeast-1)で実行**する(§2.5-1 #3)。

```bash
# 0) インスタンス ARN / ID を terraform output から取得(出力名は outputs.tf に従う)
cd /Users/t.hirai/develop/amazon-connect-poc/aws/terraform
INSTANCE_ARN=$(terraform output -raw connect_instance_arn)
INSTANCE_ID=$(terraform output -raw connect_instance_id)

# 1) 取得可能な米国 DID 番号を検索
aws connect search-available-phone-numbers \
  --target-arn "$INSTANCE_ARN" \
  --phone-number-country-code US \
  --phone-number-type DID \
  --max-items 10 \
  --region ap-northeast-1
```

出力例:

```json
{
  "AvailableNumbersList": [
    { "PhoneNumber": "+12065551234", "PhoneNumberCountryCode": "US", "PhoneNumberType": "DID" },
    { "PhoneNumber": "+13125555678", "PhoneNumberCountryCode": "US", "PhoneNumberType": "DID" }
  ]
}
```

```bash
# 2) 1 本選んで claim(取得)
aws connect claim-phone-number \
  --target-arn "$INSTANCE_ARN" \
  --phone-number "+12065551234" \
  --phone-number-description "Phase 2 advance verification (temporary US number; release after JP 050 KYC approval)" \
  --region ap-northeast-1
# → { "PhoneNumberId": "xxxxxxxx-...", "PhoneNumberArn": "arn:aws:connect:ap-northeast-1:...:phone-number/xxxxxxxx-..." }

# 3) 取得ステータス確認(CLAIMED になるまで確認。IN_PROGRESS なら少し待って再実行)
aws connect describe-phone-number \
  --phone-number-id <PhoneNumberId> \
  --region ap-northeast-1 \
  --query 'ClaimedPhoneNumberSummary.{Number:PhoneNumber,Status:PhoneNumberStatus.Status}'
# → { "Number": "+12065551234", "Status": "CLAIMED" }
# FAILED の場合は理由が Message に出る。FAILED から 1 日以内は再 claim 可、以降は在庫に戻る

# 4) コンタクトフローへの関連付け(Phase 2 の検証フローができてから実施)
aws connect list-contact-flows --instance-id "$INSTANCE_ID" --region ap-northeast-1 \
  --query 'ContactFlowSummaryList[].{Name:Name,Id:Id,Type:ContactFlowType}'
aws connect associate-phone-number-contact-flow \
  --phone-number-id <PhoneNumberId> \
  --instance-id "$INSTANCE_ID" \
  --contact-flow-id <ContactFlowId> \
  --region ap-northeast-1
```

完了確認:

```bash
aws connect list-phone-numbers-v2 --region ap-northeast-1 \
  --target-arn "$INSTANCE_ARN" \
  --query 'ListPhoneNumbersSummaryList[].{Number:PhoneNumber,Type:PhoneNumberType,Country:PhoneNumberCountryCode}'
# → +1... が 1 件(Country: US)
```

### 2.5-4. コスト(米国番号・東京インスタンス)

Asia Pacific (Tokyo) リージョンの Global Telephony レート([Connect Customer Pricing Appendix](https://aws.amazon.com/products/connect/customer/pricing/appendix/) の 2026-08-09 時点の値):

| 項目 | 単価 | 備考 |
|---|---|---|
| 米国 DID 番号費 | **$0.06/日 ≈ $1.8/月** | 050($0.10/日)より安い。claim した時点から発生 |
| 米国 DID への着信(テレフォニー) | $0.0040/分 | 別途サービス利用料 $0.038/分(§8)が加算 |
| 発信: 東京インスタンス → 米国宛 | $0.0142/分 | |
| 発信: 東京インスタンス → 日本宛 | **$0.0780/分** | 国際発信扱い。レートカード上は国単位(固定 / 携帯の区分なし) |

> 目安: 番号維持 $1.8/月 + テスト通話 100 分(着信中心)でも **$10/月未満**。

### 2.5-5. 検証時の留意点

- **発信者番号は +1 表示**になる。日本の携帯へテスト発信すると国際着信として表示され、迷惑電話判定・着信拒否されることがある(検証者自身の端末で行う)
- **日本からこの米国番号への架電は国際通話**になり、検証者の携帯キャリアの国際通話料(高額)が発生する。**着信検証は Connect のソフトフォン(CCP)・管理画面のテスト機能を中心に行い、実機からの国際発信は最小限にする**ことを推奨
- 番号の claim / release を**180 日間にクォータの 200% を超えて繰り返すとブロック**される([claim-phone-number](https://docs.aws.amazon.com/connect/latest/adminguide/claim-phone-number.html))。今回は 1 本の claim → 1 回の release なので問題なし
- **解放した番号は再取得できない**(§8 の 050 と同じ)。ただし米国番号は KYC 不要なので、必要なら別番号を即時再取得できる

### 2.5-6. 050 承認後の差し替え・解放手順

**実行者: ユーザー(§6-2)+ Claude(コマンド)/ 所要: 20 分**

1. KYC 承認後、§6-2 のとおり 050 × 2 を claim する
2. 検証フローの番号関連付けを 050 に付け替える:

```bash
# 050 側にフローを関連付け(番号 ID は list-phone-numbers-v2 で確認)
aws connect associate-phone-number-contact-flow \
  --phone-number-id <050 の PhoneNumberId> \
  --instance-id "$INSTANCE_ID" \
  --contact-flow-id <ContactFlowId> \
  --region ap-northeast-1

# 米国番号側のフロー関連付けを解除(任意。release すれば自動的に不要になる)
aws connect disassociate-phone-number-contact-flow \
  --phone-number-id <米国番号の PhoneNumberId> \
  --instance-id "$INSTANCE_ID" \
  --region ap-northeast-1
```

3. 050 への着信で検証フローが応答することを確認してから、米国番号を解放する:

```bash
aws connect release-phone-number \
  --phone-number-id <米国番号の PhoneNumberId> \
  --region ap-northeast-1
```

完了確認:

```bash
aws connect list-phone-numbers-v2 --region ap-northeast-1 \
  --target-arn "$INSTANCE_ARN" \
  --query 'ListPhoneNumbersSummaryList[].{Number:PhoneNumber,Country:PhoneNumberCountryCode}'
# → +8150... × 2 のみ(+1... が消えている)。米国番号の日額課金 $0.06/日 が停止
```

---

## 3. IAM / 認証設定(Terraform 実行用)

**実行者: ユーザー手動 / 所要: 20 分**

PoC 規模での推奨を一本化する: **IAM Identity Center(SSO)の AdministratorAccess ロール + `aws configure sso`**。長期アクセスキーは作らない(漏洩リスク・ローテーション不要化)。

```bash
# IAM Identity Center を有効化済みの場合
aws configure sso --profile connect-poc
# SSO start URL / リージョン / アカウント / ロール(AdministratorAccess)を選択
export AWS_PROFILE=connect-poc
aws sts get-caller-identity
```

Identity Center を使わない場合の次善策: IAM ユーザー + アクセスキーを発行し `aws configure` で設定。その場合は PoC 撤収時にキーを必ず無効化する。

Terraform 実行に必要な権限(参考): Connect / Lambda / IAM(ロール作成)/ S3 / Secrets Manager / CloudWatch Logs / Cognito。PoC では AdministratorAccess で進め、本番化時に最小権限化する。

完了確認: `aws sts get-caller-identity` が Terraform 実行に使うプロファイルで成功すること。

---

## 4. Terraform 実行(Connect インスタンス・Lambda・IAM・Secrets Manager・S3)

**実行者: Claude / Terraform(plan 確認はユーザー)/ 所要: 30 分**

> Terraform コードは `aws/terraform/` 配下(別途整備)。ここでは実行手順のみ示す。

### 4-1. init → plan

```bash
cd /Users/t.hirai/develop/amazon-connect-poc/aws/terraform
terraform init
terraform plan -out=tfplan
```

**plan の確認観点**(apply 前に必ず目視):

- [ ] リージョンが `ap-northeast-1` である
- [ ] 作成リソースに Connect インスタンス・Lambda・IAM ロール・Secrets Manager(`connect-poc/salesforce-jwt`)・S3(FAQ 同期先)が含まれる
- [ ] **意図しない削除(destroy)や置換(replace)が 0 件**
- [ ] 固定費が発生するのは Secrets Manager($0.40/月/シークレット)程度で、番号費は KYC 承認後の紐付けまで発生しない
- [ ] **Connect インスタンスの ID 管理方式とインスタンスエイリアス**が意図どおり — **どちらも作成後に変更不可**(§6-1 参照)。エイリアスは全リージョン・全アカウント横断で一意

### 4-2. apply → 出力値の控え

```bash
terraform apply tfplan
terraform output          # 全出力
terraform output -json > /tmp/tf-outputs.json   # 控え(git 管理外)
```

控えるべき出力値(名称は `outputs.tf` に従う): Connect インスタンス ARN / ID、Lambda ARN、S3 バケット名、Secrets Manager シークレット ARN。**インスタンス ARN は §2-2 のサポートケースに記載する**。

完了確認:

```bash
aws connect list-instances --region ap-northeast-1 \
  --query 'InstanceSummaryList[].{Alias:InstanceAlias,Status:InstanceStatus,Arn:Arn}'
# → 対象インスタンスが ACTIVE

aws lambda list-functions --region ap-northeast-1 \
  --query 'Functions[].FunctionName'
# → MCP 用 Lambda が表示される

aws secretsmanager describe-secret --secret-id connect-poc/salesforce-jwt --region ap-northeast-1 \
  --query '{Name:Name,Arn:ARN}'
# → シークレットが存在する(値は §5 で投入)
```

---

## 5. Salesforce JWT 接続の実値投入

**実行者: ユーザー手動(Connected App 作成)+ Claude(コマンド)/ 所要: 40 分**

対象 org: **connect-poc(thirai+pmc@classlab.co.jp)**。Lambda → Salesforce Apex REST `/bot/*` を JWT Bearer フローで呼ぶための資格情報を Secrets Manager に投入する。

### 5-1. 証明書と秘密鍵の生成

```bash
mkdir -p ~/connect-jwt && cd ~/connect-jwt
openssl req -x509 -sha256 -nodes -days 365 -newkey rsa:2048 \
  -keyout server.key -out server.crt \
  -subj "/CN=connect-poc-jwt"
```

> `server.key` は**絶対にリポジトリへコミットしない**。Secrets Manager 投入後はローカルからも削除推奨。

### 5-2. Connected App 作成(Salesforce 側・手動)

1. connect-poc org にログイン → **設定 → アプリケーションマネージャ → 新規接続アプリケーション**
2. 名称: `Connect Bot JWT`、連絡先メール: thirai@classlab.co.jp
3. **OAuth 設定を有効化**:
   - コールバック URL: `http://localhost:1717/OauthRedirect`(JWT では未使用だが必須項目)
   - **デジタル署名を使用** にチェック → `server.crt` をアップロード
   - OAuth 範囲: `api`, `refresh_token, offline_access`
4. 保存(反映まで最大 10 分待つ)→ **Manage(管理)→ ポリシーを編集**:
   - 許可されているユーザー: **管理者が承認したユーザーは事前承認済み**
   - IP 制限の緩和: 「IP 制限の緩和」を選択(Lambda の送信元 IP が不定のため)
5. **プロファイル**(または権限セット)に統合ユーザー(thirai+pmc@classlab.co.jp のプロファイル)を追加して事前承認
6. **コンシューマ鍵(client_id)を控える**

### 5-3. 接続テスト(sf CLI)

```bash
cd /Users/t.hirai/develop/amazon-connect-poc/salesforce
sf org login jwt \
  --client-id <コンシューマ鍵> \
  --jwt-key-file ~/connect-jwt/server.key \
  --username thirai+pmc@classlab.co.jp \
  --instance-url https://login.salesforce.com \
  --alias connect-poc-jwt
```

完了確認: `Successfully authorized thirai+pmc@classlab.co.jp` が表示されること。失敗する場合は §9 を参照。

### 5-4. Secrets Manager へ投入

シークレット本体(コンテナ)は Terraform が作成済み。**値の投入のみ**手動で行う:

```bash
cd ~/connect-jwt
jq -n \
  --arg client_id "<コンシューマ鍵>" \
  --arg username "thirai+pmc@classlab.co.jp" \
  --arg login_url "https://login.salesforce.com" \
  --rawfile private_key server.key \
  '{client_id: $client_id, username: $username, login_url: $login_url, private_key: $private_key}' \
  > jwt-secret.json

aws secretsmanager put-secret-value \
  --secret-id connect-poc/salesforce-jwt \
  --secret-string file://jwt-secret.json \
  --region ap-northeast-1

rm jwt-secret.json   # 平文の後始末
```

完了確認:

```bash
aws secretsmanager get-secret-value --secret-id connect-poc/salesforce-jwt \
  --region ap-northeast-1 --query SecretString --output text | jq 'keys'
# → ["client_id","login_url","private_key","username"]
```

---

## 6. Connect コンソール手動設定(IaC 化できない部分)

Connect Customer の管理画面(インスタンスの Access URL)にインスタンス管理者でログインして実施する。

### 6-1. インスタンス設定の確認(作成後に変更できない項目)

**実行者: ユーザー手動 / 所要: 10 分**

出典: [amazon-connect-instances](https://docs.aws.amazon.com/connect/latest/adminguide/amazon-connect-instances.html)

| 項目 | 変更可否 | 本 PoC の期待値 |
|---|---|---|
| **ID 管理方式**(Connect 内管理 / Directory Service / SAML 2.0) | **変更不可** | Connect 内管理(Store users in Connect Customer) |
| **インスタンスエイリアス(Access URL)** | **変更不可**(全リージョン横断で一意) | Terraform 定義値 |
| テレフォニー(受発信・early media)/ データストレージ(S3)/ Customer Profiles | 後から変更可 | 受信 ON・発信 ON。Customer Profiles はデフォルト有効のまま(**§6-4 の Customer authentication が内部利用するため無効化しない**) |

作り直しになるため、上記 2 点が誤っていたらこの時点で destroy → 修正 → 再 apply する。

### 6-2. 電話番号の紐付け(KYC 承認後 — 到着次第実施)

**実行者: ユーザー手動 / 所要: 15 分**

1. KYC 承認後、Connect 管理画面 → **チャネル → 電話番号 → 番号の取得**に、承認された 050 番号(2 本分)が表示される
2. 2 本を取得(claim)し、用途を控える: ①代表番号 ②物確専用ダイヤル
3. それぞれにコンタクトフローを割り当てる(Phase 2 で本設定。当面はデフォルトフローで着信確認のみ)

完了確認:

```bash
aws connect list-phone-numbers-v2 --region ap-northeast-1 \
  --target-arn <インスタンス ARN> \
  --query 'ListPhoneNumbersSummaryList[].{Number:PhoneNumber,Type:PhoneNumberType}'
# → +8150... が 2 件
```

> 番号紐付け以降、番号費 $0.10/日 × 2 = 約 $6/月 が発生開始。

### 6-3. AI agents(agentic self-service)の有効化

**実行者: ユーザー手動 / 所要: 60 分(初回)**

出典: [agentic-self-service](https://docs.aws.amazon.com/connect/latest/adminguide/agentic-self-service.html)。東京リージョン提供確認済み(§0-2)。**Bedrock コンソールでのモデルアクセス許可は不要**(Connect マネージド・料金込み)。

Connect Customer 管理画面で:

1. **AI agent designer → AI agents → Create AI agent** → タイプ **Orchestration**、**Copy from existing: SelfServiceOrchestrator** を選択
2. **Users → Security profiles** で AI agent 用セキュリティプロファイルを作成し、AI agent の **Security Profiles** セクションで割り当て(AI agent は人のエージェントと同じ権限フレームワークで統制される)
3. ツールを設定: MCP ツール(Phase 1 で AgentCore Gateway 経由の namespace を接続)+ デフォルトの Return to Control ツール(`Complete` / `Escalate`)。開発中は **Constant ツール**でバックエンドなしのモック応答が可能
4. オーケストレーションプロンプトを作成・添付(デフォルト `SelfServiceOrchestration` を起点に日本語カスタマイズ)。**応答は `<message>` タグ必須**(ないと顧客に表示されない)
5. **AI Agents ページ → Default AI Agent Configurations → Self Service 行**に作成した agent を設定
6. **Routing → Flows → Conversational AI** で Connect Customer AI agent intent を有効にしたボットを作成
7. コンタクトフローに **Get customer input**(上記ボット呼び出し)+ **Check contact attributes**(Lex セッション属性 `Tool` で `Complete`/`Escalate` を分岐)を配置

完了確認: チャットのテストシミュレーター(管理画面の Test chat)で AI agent が応答し、`Escalate` でフローに制御が返ること。

> Phase 0 の完了条件は「有効化と Constant ツールでの疎通」まで。MCP 実ツール接続(AgentCore Gateway 登録)は Phase 1(手順: §6-6)。

### 6-4. Customer authentication(Cognito 連携・チャット本人確認)

**実行者: ユーザー手動 / 所要: 40 分**

出典: [customer-auth](https://docs.aws.amazon.com/connect/latest/adminguide/customer-auth.html) / [enable-connect-managed-auth](https://docs.aws.amazon.com/connect/latest/adminguide/enable-connect-managed-auth.html)。東京提供確認済み。前提: **Customer Profiles が有効**(デフォルトのまま = OK。認証用途に限定して使用 — 設計 §2 のとおりデータ基盤としては不使用)。

1. Connect コンソール(AWS 側)→ 対象インスタンス → **Applications → Customer Authentication**
   - このメニューが見えない場合はリージョン提供状況と IAM 権限を確認(§9)
2. **Create user pool in Amazon Cognito** → Cognito コンソールでユーザープール作成
   - **重要: アプリクライアントは「クライアントシークレットを生成しない」を必ず選択**(シークレット付きクライアントは非対応)
   - サインイン方式: メールアドレス(入居者・仲介業者の登録メール)
3. Customer Authentication ページに戻り **Associate User Pool** → 作成したプールを選択して Confirm
4. チャット Widget スニペット末尾に認証パラメータを追加(§6-5 の Widget 作成後):

```javascript
amazon_connect('authenticationParameters', {
  redirectUri: '<サインイン後に戻す URL>',   // 例: https://example.com/auth-callback
  identityProvider: ''                        // Cognito 管理ログインなら省略可
});
```

5. フローに **Authenticate Customer** ブロックを追加(Phase 1 で本組み込み)

完了確認: Widget のテストページでサインインリンクが表示され、Cognito Hosted UI がポップアップすること。

### 6-5. チャット Widget(Communications widget)

**実行者: ユーザー手動 / 所要: 20 分**

1. Connect 管理画面 → **チャネル → Communications widget → 作成**
2. ドメイン許可リストにテストページのドメインを登録(セキュリティのため必須)
3. 生成されたスニペットを控える(→ §6-4 の authenticationParameters を追記)

完了確認: テスト HTML にスニペットを貼り、チャットが起動して §6-3 の AI agent に接続されること。

### 6-6. MCP 統合登録(AgentCore Gateway — Phase 1 着手時)

**実行者: ユーザー手動 / 所要: 30 分**

出典: [Integrate an MCP server with Connect(3p-apps-mcp-server)](https://docs.aws.amazon.com/connect/latest/adminguide/3p-apps-mcp-server.html) / [AI agent MCP tools](https://docs.aws.amazon.com/connect/latest/adminguide/ai-agent-mcp-tools.html)。設計の正: `docs/draft/bot-architecture-2026.md` rev.4(承認済み起案 `docs/draft/mcp-agentcore-gateway-update.md` §2 参照)。

前提: Terraform で AgentCore Gateway + Lambda target(mcp-server Lambda・ツールスキーマ 5 種)が作成済みであること。

1. **Gateway 側の Inbound Identity を設定**(Terraform 管理。2 段階 apply — 作成後に自身の Gateway ID を allowed audiences へ反映):
   - **Discovery URL**: `[Connect インスタンス URL]/.well-known/openid-configuration` 形式(例: `https://my-instance.my.connect.aws/.well-known/openid-configuration`)。**Connect インスタンス自身が OIDC IdP として JWT を発行**する
   - **Allowed audiences**: **Gateway ID を追加**(Connect が送る JWT の `aud` クレームに Gateway ID が入る。**未設定だとトークン拒否でツール呼び出しが失敗**)。Connect 用に設定必須なのはこの 1 項目のみ(Allowed clients / scopes / custom claims は空で可)
2. **Connect 管理画面で統合を登録**: **Add integration** → Integration type に **MCP server** を選択 → **既存の AgentCore Gateway を選択**(Gateway が Lambda を MCP 互換ツールに変換する)→ インスタンスを関連付け(後からでも可)
3. **AI agent にツールを追加**: AI agent 設定画面(§6-3)の「connected namespaces」から Gateway のツールを追加し、**security profile** で AI agent が使えるツールを統制する

制約(登録後の運用で常に意識する):

- **MCP ツール呼び出しは 30 秒タイムアウト**(超過時はリクエスト失敗。Lambda timeout は 25 秒に設定し自前のエラー応答を返す)
- **1 Gateway に関連付けられる Connect インスタンスは 1 つ**(1 Gateway = 1 MCP サーバ統合)

完了確認: AI agent のテスト(Test chat)からツール呼び出しが成功し、AI agent traces にツール実行が記録されること。

---

## 7. 動作確認(Phase 0 完了チェック)

**実行者: Claude(コマンド)+ ユーザー(コンソール確認)/ 所要: 20 分**

| # | 確認項目 | コマンド / 方法 | 期待結果 |
|---|---|---|---|
| 1 | Connect インスタンス | `aws connect list-instances --region ap-northeast-1` | `InstanceStatus: ACTIVE` |
| 2 | Lambda(MCP サーバ) | `aws lambda invoke --function-name <名称> --payload '{}' /tmp/out.json --region ap-northeast-1 && cat /tmp/out.json` | `StatusCode: 200`(ペイロード仕様は Lambda 実装に従う) |
| 3 | Secrets(SF JWT) | §5-4 の `get-secret-value ... | jq 'keys'` | 4 キー揃っている |
| 4 | SF JWT 認証 | §5-3 の `sf org login jwt` | 認証成功 |
| 5 | S3(FAQ 同期先) | `aws s3 ls s3://<バケット名>/ --region ap-northeast-1` | バケットにアクセス可 |
| 6 | AI agent(チャット) | 管理画面 Test chat | Constant ツールで応答・Escalate でフロー復帰 |
| 7 | Customer auth | Widget テストページ | Cognito Hosted UI が開く |
| 8 | KYC ケース | サポートセンターでケース確認 | 提出済み・審査中(承認後 §6-2 実施) |
| 9 | 着信(KYC 承認後) | 050 × 2 に架電 | デフォルトフローが応答 |

1〜7 が green なら **Phase 0 の AWS 基盤は完了**(8・9 は KYC 承認待ちの後続タスク)。

---

## 8. コスト・課金の注意

設計 §6 の前提: **月 300 件(音声 200 × 5 分 + チャット 100 × 20msg)で約 $64/月**(AI agents・会話分析・日本語要約すべて込み。出典: [Connect Customer pricing](https://aws.amazon.com/products/connect/customer/pricing/))。

apply 直後から発生する固定費(従量ゼロでも課金されるもの):

| 項目 | 金額 | 発生タイミング |
|---|---|---|
| 050 番号 × 2 | $0.10/日 × 2 = **約 $6/月** | **§6-2 で番号を claim した時点から**(KYC 申請中は未発生) |
| Secrets Manager | $0.40/月/シークレット | apply 時点から |
| S3 / CloudWatch Logs / Lambda / Cognito | 無料枠内(PoC 規模) | — |

従量費(音声 $0.038/分・チャット $0.01/msg)はテスト通話・チャットの分だけ発生。

### PoC 撤収(destroy)手順

```bash
# 1. 電話番号を先に解放(destroy がインスタンスを消せない場合があるため)
#    管理画面 → 電話番号 → 各番号 → 解放 / または:
aws connect release-phone-number --phone-number-id <ID> --region ap-northeast-1

# 2. Terraform 管理外の手動作成物を削除(Cognito ユーザープール、AI agent は
#    インスタンスと共に消える。Cognito をコンソールで作った場合は個別削除)

# 3. Terraform destroy
cd /Users/t.hirai/develop/amazon-connect-poc/aws/terraform
terraform plan -destroy -out=tfplan-destroy   # 削除対象を確認
terraform apply tfplan-destroy
```

注意: **解放した 050 番号は復元できない**(再取得は再度 KYC から)。撤収判断は番号維持費 $6/月 と天秤にかける。

---

## 9. トラブルシューティング

| 症状 | 原因 / 対処 |
|---|---|
| KYC 申請が却下される | 最頻: **書類の発行日が 6 ヶ月超** / 登記書類の代表者と身分証の名義不一致 / 住所証明の住所が登記住所と不一致。書類を再取得して同一ケースで再提出。却下理由はケース内で必ず確認 |
| 承認されたのに番号がコンソールに出ない | 表示されるのは「リクエストした本数分だけ」(国内の全在庫は見えない)。取得画面で国 = 日本・タイプ = DID を選択。それでも出ない場合はケースで問い合わせ |
| 「その国で使える番号はありません」表示 | KYC 未承認の状態では日本番号は表示されない(申請経由が正規ルート)。§2-2 のケースを先に完了させる |
| AI agent designer / Customer Authentication メニューが見えない | ① インスタンスが旧世代(Connect Customer でない)→ 新規作成が必要 ② IAM/セキュリティプロファイル権限不足 → 管理者(Admin プロファイル)でログイン ③ リージョン提供対象外 → 東京は両機能とも提供確認済みなので ①② を疑う |
| AI agent の応答が顧客に表示されない | オーケストレーションプロンプトの応答が **`<message>` タグで囲まれていない**([message parsing](https://docs.aws.amazon.com/connect/latest/adminguide/use-orchestration-ai-agent.html)) |
| Bedrock 関連のエラー(KB 構築時) | Connect の AI agents 自体に Bedrock 設定は不要。**自前の Bedrock Knowledge Bases を接続する場合のみ** Bedrock コンソール → Model access で対象モデルの有効化が必要 |
| MCP ツールがタイムアウトする | **30 秒制限**あり。Lambda 側の処理(SF API 呼び出し含む)を 30 秒以内に収める。コールドスタート対策も検討 |
| `sf org login jwt` が `invalid_grant` | ① Connected App の反映待ち(最大 10 分)② ユーザーが事前承認されていない(プロファイル/権限セット割り当て)③ `login_url` 誤り(sandbox は `https://test.salesforce.com`)④ 証明書と秘密鍵の不一致 |
| Cognito 連携でエラー | アプリクライアントに**クライアントシークレットが生成されている**(非対応)。シークレットなしでクライアントを作り直す |
| terraform apply が AccessDenied | 実行プロファイルの権限不足。`aws sts get-caller-identity` で想定ロールか確認(§3) |
| インスタンスエイリアスが「使用中」エラー | エイリアスは**全アカウント・全リージョン横断で一意**。別名に変更(作成後は変更不可なので慎重に) |

---

## 参照 URL(2026-08-08 時点の AWS 公式)

- 日本の番号 KYC 要件: <https://docs.aws.amazon.com/connect/latest/adminguide/phone-number-requirements.html#japan-requirements>
- 番号リクエスト手順(サポートケース・リードタイム): <https://docs.aws.amazon.com/connect/latest/adminguide/number-request.html>
- agentic self-service セットアップ: <https://docs.aws.amazon.com/connect/latest/adminguide/agentic-self-service.html>
- AI agent MCP ツール: <https://docs.aws.amazon.com/connect/latest/adminguide/ai-agent-mcp-tools.html>
- MCP サーバ統合(AgentCore Gateway): <https://docs.aws.amazon.com/connect/latest/adminguide/3p-apps-mcp-server.html>
- インスタンス作成(変更不可設定): <https://docs.aws.amazon.com/connect/latest/adminguide/amazon-connect-instances.html>
- Customer authentication(チャット): <https://docs.aws.amazon.com/connect/latest/adminguide/customer-auth.html> / <https://docs.aws.amazon.com/connect/latest/adminguide/enable-connect-managed-auth.html>
- 機能別リージョン提供状況: <https://docs.aws.amazon.com/connect/latest/adminguide/regions.html>
- 料金: <https://aws.amazon.com/products/connect/customer/pricing/>

§2.5(米国番号)関連(2026-08-09 時点):

- Telecoms Country Coverage Guide(取得可能国 × リージョン): <https://d1v2gagwb6hfe1.cloudfront.net/Amazon_Connect_Telecoms_Coverage.pdf>
- 番号取得手順(コンソール / API): <https://docs.aws.amazon.com/connect/latest/adminguide/claim-phone-number.html>
- ClaimPhoneNumber API(実行リージョン制約): <https://docs.aws.amazon.com/connect/latest/APIReference/API_ClaimPhoneNumber.html>
- CLI リファレンス: <https://docs.aws.amazon.com/cli/latest/reference/connect/search-available-phone-numbers.html> / <https://docs.aws.amazon.com/cli/latest/reference/connect/claim-phone-number.html> / <https://docs.aws.amazon.com/cli/latest/reference/connect/associate-phone-number-contact-flow.html>
- IAM Actions リファレンス(Amazon Connect): <https://docs.aws.amazon.com/service-authorization/latest/reference/list_amazonconnect.html>
- 料金 Appendix(Global Telephony・リージョン別レート): <https://aws.amazon.com/products/connect/customer/pricing/appendix/>

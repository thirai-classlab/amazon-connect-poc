# AWS 構築・運用 Runbook(Amazon Connect ボット PoC)

- 対象: 管理者(AWS アカウント所有者)と作業委譲先(Claude)
- 設計の正: [`docs/draft/bot-architecture-2026.md`](../draft/bot-architecture-2026.md)(承認済み rev.4)/ 現在地の正: [`docs/PROJECT-STATE.md`](../PROJECT-STATE.md)
- リージョン: **ap-northeast-1(東京)** / アカウント: **350655711289**(プロファイル `person-aws`)
- 最終更新: **2026-08-10(全面改訂)** — 実施済みの構築記録(§2)と残作業(§3)を分離し、全手順を「**目的 / 場所 / 実行 / 完了確認**」の 4 点セットで記載

> **このドキュメントの読み方**
> - **§1 概要と前提**: アカウント・プロファイル・venv 運用・現在地サマリ(1 分で把握)
> - **§2 実施済み構築の記録(構築ログ)**: 何をどう作ったか。再現コマンド付き。**普段は各項の「完了確認」だけ使えば現状点検になる**
> - **§3 残作業の手順**: これから実施する作業だけを記載(agentic voice 移行・仲介番号配線・050 移行 ほか)
> - **§4 運用**: AI エージェント版上げ・export 保存・回帰ハーネス・コスト・撤収・トラブルシュート

---

## 1. 概要と前提

### 1-1. 現在地サマリ(2026-08-10 時点)

| 領域 | 状態 |
|---|---|
| Phase 1(チャットボット) | **✅ 完了(2026-08-10 判定合格)** — 回帰ハーネス全 5 シナリオ PASS |
| Phase 1.5(rent-status / property-rule / 発信者番号配線) | **✅ 完了(2026-08-10)** |
| 内見管理化(viewing-slots / create-viewing) | **✅ 完了(2026-08-10)** — E2E PASS |
| 電話(音声)最小開通 | **✅ 開通** — `+1 402-810-7536` → `poc-voice-entry` 配線済み。実機架電での最終確認は一部未実施(§3-7) |
| AI エージェント | **v13 が現行デフォルト**(orchestration = Claude Sonnet 4.5・MCP 経由ツール込み。v12 は Sonnet 4.6 検証版で欠番) |
| MCP ツール(Gateway 登録) | **10 種**: identify / unit-availability / create-case / send-doc / rent-status / property-rule / viewing-slots / create-viewing / faq-search / sms-otp(スタブ) |
| 仲介用番号 | `+1 347-758-5073` **取得済み・未配線**(配線手順: §3-2) |
| チャット Widget | 作成済みだが**スニペット失効中**(再登録手順: §3-3) |
| 残作業 | agentic voice 移行(§3-1)/ 仲介番号配線(§3-2)/ Widget 再登録(§3-3)/ 050 移行(§3-4〜3-5) |

### 1-2. アカウント・プロファイル

- 本 PoC のアカウント **350655711289** は、この端末では **`person-aws`** プロファイル(IAM ユーザー `terraform_user`)
- **すべての aws / terraform コマンドで `export AWS_PROFILE=person-aws` を前置**する。Terraform は `providers.tf` の `aws_profile` 変数(デフォルト `person-aws`)で自動適用
- Connect 管理画面は AWS コンソールとは別物(専用 URL: `https://amazon-connect-poc-350655711289.my.connect.aws`)。管理画面ユーザーは未作成のため **AWS コンソール → Connect → インスタンス → 「緊急アクセス用にログイン」** で入る(admin 権限で入れる正規の方法。[公式](https://docs.aws.amazon.com/connect/latest/adminguide/emergency-admin-login.html))

### 1-3. ローカルツールと venv 運用

| ツール | 状態 / 運用 |
|---|---|
| AWS CLI v2 | インストール済みだが**古く、新 API(qconnect の AI エージェント系 / bedrock-agentcore / app-integrations MCP_SERVER 等)が未対応** |
| **scratchpad venv の boto3** | **新 API はすべてこちらで実行する**(最新 boto3 を venv に導入済み)。AI エージェント版上げスクリプト(例: `scratchpad/apply_and_publish_agent_v11.py`)もここで実行 |
| Terraform | v1.5+。実行場所は必ず `aws/terraform/` |
| 回帰ハーネス | `aws/tests/chat-regression/` に専用 `.venv` 構築済み(README どおり。boto3 + websockets) |
| sf CLI | Salesforce 側の確認・削除に使用。必ず `cd salesforce && sf ... --target-org connect-poc` |

### 1-4. 前提チェック(いつでも再実行可)

- **目的**: 正しいアカウント・リージョン・ツールで作業を始められる状態かを確認する
- **場所**: ローカルターミナル(任意のディレクトリ)
- **実行**:

```bash
export AWS_PROFILE=person-aws
aws sts get-caller-identity        # → Account 350655711289 / user/terraform_user
aws configure get region           # → ap-northeast-1
terraform version                  # → v1.5 以上
```

- **完了確認**: 3 コマンドの出力が上記コメントどおりであること。AccessDenied が出る場合はプロファイル間違い(§4-7)

---

## 2. 実施済み構築の記録(構築ログ)

> **この章はすべて実施済み**。時系列マイルストーン順(Terraform 基盤 → Connect → 番号 → Lambda / Gateway → Q in Connect → セキュリティプロファイル → フロー → Widget → Phase 1 / 1.5 / 内見)。
> 各項の「実行」は当時のコマンドの記録(再構築・監査時に再現可能)。「完了確認」は**今すぐ再実行できる現状点検コマンド**。
> 当時の数値(ツール 5 種・v2 等)を含む記録は原文保存しており、現況と異なる場合は現況を注記している。現況の正は §1-1 と PROJECT-STATE。

### 2-1. IAM / 認証基盤(実施済み: 2026-08-09)

- **目的**: Terraform・Connect・新 API(qconnect / bedrock-agentcore)を操作できる IAM 権限を用意する(当初案の IAM Identity Center はやめ、IAM ユーザー運用に確定)
- **場所**: AWS コンソール(IAM)+ ローカルターミナル
- **実行(構成の記録)**:
  - IAM ユーザー **`terraform_user`** + インラインポリシー `amazonconnect` / `connect-poc-terraform-extra`(Terraform / Connect / 電話番号操作用。**2048 字上限に到達済み・圧縮済み**)
  - IAM グループ **`connect-poc-qconnect-kb`**(qconnect / KB / bedrock-agentcore 用の別枠。インラインポリシー 5120 字枠)。**以後の権限不足はすべてこのグループへ追記する運用**(最新追記: `wisdom:QueryAssistant` / 検証用 `wisdom:CreateSession` / `GetSession` / `SearchSessions`)
  - 電話番号操作(Search / Claim / Describe / Update / Associate / Disassociate / Release)は `terraform_user` インラインポリシーに付与済み(リソース: `phone-number/*` + instance + `contact-flow/*`)
- **完了確認**: `aws sts get-caller-identity` → `user/terraform_user`。権限不足(AccessDenied)時の対処は §4-7

### 2-2. Terraform 基盤(実施済み: 2026-08-09 初回 apply、以後増分 apply)

- **目的**: AWS リソースを IaC で管理し、ドリフトなしの状態を維持する
- **場所**: `aws/terraform/`(ローカルターミナル)
- **実行(再現手順)**:

```bash
export AWS_PROFILE=person-aws
cd /Users/t.hirai/develop/amazon-connect-poc/aws/terraform
terraform init
terraform plan -out=tfplan     # 確認観点は §4-3
terraform apply tfplan
terraform output -json > /tmp/tf-outputs.json   # 控え(git 管理外)
```

- **構築済みリソース(現況)**: Connect インスタンス + 営業時間 + キュー 5 本 + Lambda 関連付け 2 本 + ストレージ設定 / **Lambda 3 関数**(mcp-server・faq-sync・qic-session-data)+ CW ロググループ + EventBridge / IAM ロール・ポリシー / Secrets Manager(`connect-poc/salesforce-jwt`)/ S3 × 2(FAQ 同期先 kb・添付 attachments)/ AgentCore Gateway + Lambda target / **コンタクトフロー 3 本**(§2-10)/ KB 専用 CMK(約 $1/月)
  - 初回 apply は 26 リソース。以後フロー・qic-session-data 等を増分 apply(現在 .tf 定義は 41 リソース)
  - **AgentCore Gateway は 2 段階 apply**(作成後に自身の Gateway ID を allowed audiences へ反映)。Gateway ID は `terraform.tfvars`(gitignore)
- **完了確認**:

```bash
cd /Users/t.hirai/develop/amazon-connect-poc/aws/terraform
terraform plan -detailed-exitcode    # → exit 0 = No changes(ドリフトなし)
aws connect list-instances --region ap-northeast-1 \
  --query 'InstanceSummaryList[].{Alias:InstanceAlias,Status:InstanceStatus}'
# → amazon-connect-poc-350655711289 が ACTIVE
```

### 2-3. Salesforce JWT 接続(実施済み: 稼働中・証明書 〜2028-08-07)

- **目的**: Lambda → Salesforce Apex REST `/bot/*` を JWT Bearer フローで呼べるようにする(対象 org: connect-poc = thirai+pmc@classlab.co.jp)
- **場所**: ローカルターミナル(`~/connect-jwt/`)+ Salesforce 設定画面 + Secrets Manager
- **実行(構築時の手順記録。証明書更新時に再利用)**:

  **(1) 証明書と秘密鍵の生成**

  ```bash
  mkdir -p ~/connect-jwt && cd ~/connect-jwt
  openssl req -x509 -sha256 -nodes -days 365 -newkey rsa:2048 \
    -keyout server.key -out server.crt -subj "/CN=connect-poc-jwt"
  ```

  > `server.key` は**絶対にリポジトリへコミットしない**。Secrets Manager 投入後はローカルから削除推奨(現物は `~/.connect-poc-secrets/` リポジトリ外に保管)。

  **(2) Connected App 作成(Salesforce 側・手動)**
  1. connect-poc org → 設定 → アプリケーションマネージャ → 新規接続アプリケーション(名前 **`ConnectPoc_JWT`**)
  2. OAuth 設定を有効化: コールバック URL `http://localhost:1717/OauthRedirect`(JWT では未使用だが必須項目)/ **デジタル署名を使用** → `server.crt` をアップロード / OAuth 範囲: `api`, `refresh_token, offline_access`
  3. 保存(反映まで最大 10 分)→ Manage → ポリシーを編集: 許可されているユーザー = **管理者が承認したユーザーは事前承認済み** / IP 制限の緩和(Lambda の送信元 IP が不定のため)
  4. プロファイル(または権限セット)で統合ユーザーを事前承認 → **コンシューマ鍵(client_id)を控える**

  **(3) 接続テスト(sf CLI)**

  ```bash
  cd /Users/t.hirai/develop/amazon-connect-poc/salesforce
  sf org login jwt \
    --client-id <コンシューマ鍵> \
    --jwt-key-file ~/connect-jwt/server.key \
    --username thirai+pmc@classlab.co.jp \
    --instance-url https://login.salesforce.com \
    --alias connect-poc-jwt
  # → Successfully authorized。失敗時(invalid_grant)は §4-7
  ```

  **(4) Secrets Manager へ投入**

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
    --secret-string file://jwt-secret.json --region ap-northeast-1
  rm jwt-secret.json   # 平文の後始末
  ```

- **完了確認**:

```bash
aws secretsmanager get-secret-value --secret-id connect-poc/salesforce-jwt \
  --region ap-northeast-1 --query SecretString --output text | jq 'keys'
# → ["client_id","login_url","private_key","username"]
```

- **注**: 本番移行時は専用統合ユーザーへの切替 + 証明書ローテーション計画が必要

### 2-4. Connect インスタンス(実施済み: 2026-08-09・Terraform 管理)

- **目的**: ボットの土台となる Connect インスタンス(東京)を構築する
- **場所**: `aws/terraform/connect.tf`(apply は §2-2 と同じ)
- **実行(設定の記録)**: インスタンス `813195c2-d918-4568-804a-be9ee1413b17`(alias: `amazon-connect-poc-350655711289`)+ 営業時間 + キュー 5 本 + 添付ストレージ設定
  - **作成後に変更できない項目**(変更が必要なら作り直し): ID 管理方式 = Connect 内管理 / インスタンスエイリアス(**全アカウント・全リージョン横断で一意**)
  - 後から変更可: テレフォニー(受信 ON・発信 ON)/ データストレージ / Customer Profiles(デフォルト有効のまま。Customer authentication が内部利用するため無効化しない)
- **完了確認**: §2-2 の `list-instances` で ACTIVE

### 2-5. 電話番号 — 米国 DID 2 本(実施済み: 2026-08-09 / 2026-08-10)

- **目的**: KYC 不要・即時取得の米国番号で電話(音声)検証を先行する(050 は本番移行時に §3-4)。**番号は Terraform 管理外 = API 運用**(import すると destroy 時 release リスク)
- **場所**: ローカルターミナル(aws CLI)。コンソールなら管理画面 → チャネル → 電話番号 → 番号の取得
- **実行(取得時のコマンド記録)**:

```bash
export AWS_PROFILE=person-aws
cd /Users/t.hirai/develop/amazon-connect-poc/aws/terraform
INSTANCE_ARN=$(terraform output -raw connect_instance_arn)

# 1) 検索
aws connect search-available-phone-numbers \
  --target-arn "$INSTANCE_ARN" \
  --phone-number-country-code US --phone-number-type DID \
  --max-items 10 --region ap-northeast-1

# 2) claim(例: 1 本目)
aws connect claim-phone-number \
  --target-arn "$INSTANCE_ARN" \
  --phone-number "+14028107536" \
  --phone-number-description "Phase 2 advance verification (temporary US number; release after JP 050 KYC approval)" \
  --region ap-northeast-1

# 3) フロー関連付け(1 本目のみ実施済み・2026-08-10)
aws connect associate-phone-number-contact-flow \
  --phone-number-id 52f1f8c9-2745-4a21-b947-a245818f8d98 \
  --instance-id 813195c2-d918-4568-804a-be9ee1413b17 \
  --contact-flow-id d02170e2-1ea6-47fb-85cf-aad29ca85264 \
  --region ap-northeast-1
```

- **取得済み番号の現況**:

| 番号 | PhoneNumberId | 用途 | 配線 |
|---|---|---|---|
| **+1 402-810-7536** | `52f1f8c9-2745-4a21-b947-a245818f8d98` | 入居者用(音声) | **✅ `poc-voice-entry` へ関連付け済み(2026-08-10)** |
| **+1 347-758-5073** | `a779e989-7a7b-4585-b11f-25058153b22e` | 仲介・物確専用 | **未配線**(手順: §3-2。一時関連付けした分は disassociate 済み) |

- **完了確認**:

```bash
aws connect list-phone-numbers-v2 --region ap-northeast-1 \
  --target-arn arn:aws:connect:ap-northeast-1:350655711289:instance/813195c2-d918-4568-804a-be9ee1413b17 \
  --query 'ListPhoneNumbersSummaryList[].{Number:PhoneNumber,Id:PhoneNumberId}'
# → +14028107536 / +13477585073 の 2 件
```

- **検証時の留意点(公式確認済み・2026-08-09)**:
  - 東京インスタンスから米国番号取得可(Region Availability「All regions」)・KYC 書類不要・即時取得([出典](https://docs.aws.amazon.com/connect/latest/adminguide/phone-number-requirements.html#us-requirements))
  - **発信者番号は +1 表示**。日本の携帯へのテスト発信は国際着信表示になり迷惑電話判定されることがある(検証者自身の端末で)
  - **日本からこの番号への架電は国際通話**(検証者キャリアの国際通話料)。着信検証は CCP ソフトフォン・実機架電は最小限に
  - claim / release を 180 日にクォータの 200% 超で繰り返すとブロック。解放した番号は再取得不可(米国番号は別番号を即時再取得可)
  - **日本の顧客向けの公開・案内には使わない**(技術検証用のつなぎ番号)

### 2-6. Lambda 3 関数(実施済み: 2026-08-09〜10・Terraform 管理)

- **目的**: Connect ↔ Salesforce 連携(MCP ツール実体)・FAQ 同期・発信者番号のセッション連携を担う
- **場所**: コードは `aws/lambda/`、デプロイは `aws/terraform/`(§2-2 の apply)
- **実行(構成の記録)**:

| 関数 | 役割 | 要点 |
|---|---|---|
| **mcp-server** | MCP ツール実体(AgentCore Gateway の target) | **ツール 10 種**(`tool-schema.json`): identify / unit-availability / create-case / send-doc / rent-status / property-rule / viewing-slots / create-viewing / faq-search / sms-otp(Phase 2 スタブ)。読み取り系 fetch タイムアウト 9 秒 + 残り時間予算ガード付き 1 回再試行、create-case は 15 秒・再試行禁止。Lambda timeout 25 秒(MCP 30 秒制限内)。rent-status は Lambda 境界でも contactId 必須検証。create-case の connectContactId は Lambda 側で GetSession / SearchSessions により解決(LLM 入力はヒント扱い)。env に ASSISTANT_ID、ロールに wisdom:QueryAssistant / GetSession / SearchSessions(assistant / session ARN 限定) |
| **faq-sync** | Faq__c → S3 同期 | 出力は **`.txt`**(KB のインポート対象は .pdf/.txt/.docx/.html のみ)。EventBridge イベント駆動 + 日次ルール。ファイル名は Faq__c レコード ID |
| **qic-session-data** | 発信者番号 → QiC セッションデータ登録 | `poc-voice-entry` の CreateWisdomSession 直後に InvokeLambdaFunction で呼ばれ、`$.CustomerEndpoint.Address` を namespace=Custom / key=**callerPhoneNumber** で UpdateSessionData。失敗・非 E.164(anonymous 等)はスキップして Lex へ継続。最小権限(wisdom:UpdateSessionData) |

- **テスト**: node --test(TDD)。最終記録 **166/166 PASS**(Phase 1.5 時点。内見ツール追加後も全件 PASS 運用)
- **完了確認**:

```bash
aws lambda list-functions --region ap-northeast-1 --query 'Functions[].FunctionName'
# → mcp-server / faq-sync / qic-session-data を含む
cd /Users/t.hirai/develop/amazon-connect-poc && node --test aws/lambda/**/*.test.mjs   # 全 PASS
aws s3 ls s3://$(cd aws/terraform && terraform output -raw kb_bucket_name)/faq/ --profile person-aws
# → faq/<FaqId>.txt のみ(.md なし)
```

### 2-7. AgentCore Gateway + Connect への MCP 統合登録(実施済み: 2026-08-09)

- **目的**: Lambda の MCP ツールを Connect の AI エージェントから呼べるようにする(サードパーティ MCP ツールは **AgentCore Gateway 経由で Connect に登録**が公式方式。[出典](https://docs.aws.amazon.com/connect/latest/adminguide/ai-agent-mcp-tools.html))
- **場所**: Gateway 本体は `aws/terraform/agentcore.tf`(§2-2 の apply)。Connect への登録は **scratchpad venv の boto3**(app-integrations / connect の新 API)
- **実行(構成の記録)**:
  - Gateway **`amazon-connect-poc-mcp-bmuhek7jll`**(READY)+ target = mcp-server Lambda(inlinePayload にツール定義)。MCP エンドポイント: `https://amazon-connect-poc-mcp-bmuhek7jll.gateway.bedrock-agentcore.ap-northeast-1.amazonaws.com/mcp`
  - **Inbound Identity**: Discovery URL = `https://amazon-connect-poc-350655711289.my.connect.aws/.well-known/openid-configuration`(Connect インスタンス自身が OIDC IdP)/ **Allowed audiences = Gateway ID**(未設定だとトークン拒否でツール呼び出し失敗)
  - Connect への登録(boto3): `app-integrations create-application`(ApplicationSourceConfig = MCP_SERVER。**Namespace は Gateway ID 必須**という API 仕様)→ application `e4414ba1-ccf1-47ff-adc1-2c5851493018` → `connect create-integration-association`(IntegrationType=APPLICATION)
  - 制約(運用で常に意識): MCP ツール呼び出し **30 秒タイムアウト** / **1 Gateway = 1 Connect インスタンス**
- **完了確認(boto3・scratchpad venv)**:
  - `get_gateway` / `get_gateway_target` → いずれも READY、target のツール定義が `aws/lambda/mcp-server/tool-schema.json` の 10 種と一致
  - `connect list_integration_associations` → WISDOM_ASSISTANT / WISDOM_KNOWLEDGE_BASE / APPLICATION の 3 種が存在

### 2-8. Q in Connect — アシスタント / KB / AI エージェント(実施済み: 2026-08-09〜10・すべて CLI = boto3 構築)

- **目的**: FAQ 自動回答 + Salesforce 連携ツールを持つ AI セルフサービス(agentic self-service)の頭脳部を構築する
- **場所**: scratchpad venv の boto3(qconnect API)。コンソールは確認用途のみ
- **実行(構成の記録)**:
  - **アシスタント(ドメイン)**: `amazon-connect-poc-assistant`(`39192a4e-2f38-436a-b26d-9c5733915323`)+ Connect へ WISDOM_ASSISTANT / WISDOM_KNOWLEDGE_BASE 関連付け
  - **ナレッジベース**: `faq-s3-kb`(`3c1f00ff-7d57-47ee-b037-f790f8d3f73e`、EXTERNAL・S3 連携・専用 CMK 約 $1/月)。FAQ 3 件 ACTIVE(修繕 / 家賃 / 物確・内見)。content name は MD5 ハッシュのため名前検索不可 → 検証は `query_assistant`(「家賃の支払日と支払方法」で家賃 FAQ 最上位・score 0.713 を確認済み)。**EXTERNAL KB はビルトイン Retrieve ツールで検索不能** → MCP ツール faq-search(Lambda 内で QueryAssistant)が根本対策
  - **AI エージェント**: `poc-self-service`(`43ffe7aa-…`、ORCHESTRATION・ja_JP)。**現行デフォルト = v13**。版の変遷:

| 版 | 日付 | 変更内容 |
|---|---|---|
| v1 | 08-09 | 初版(ビルトイン Complete / Escalate / Retrieve) |
| v2 | 08-09 | MCP 5 ツール追加(計 8。create_case のみ実行前ユーザー確認 true) |
| v6 | 08-09 | **faq_search 追加** / Retrieve は instruction で無効化 / Escalate「人と話したい」優先 |
| v9 | 08-10 | **orchestration モデルを Claude Sonnet 4.5(jp. クロスリージョン)へ強化**(カスタム AI プロンプト `poc-self-service-orchestration-claude`)。v8 で頻発した応答途切れ・受付番号捏造が解消 → **Phase 1 判定合格** |
| v10 | 08-10 | 音声バージイン対策(相槌で話題を進めない・冒頭 1 文で要点言い切り・部屋番号決め打ち禁止) |
| v11 | 08-10 | **rent_status / property_rule 追加** + プロンプト v2 が `{{$.Custom.callerPhoneNumber}}` 参照(音声 = 冒頭 identify 必須 / チャット = 従来どおり) |
| v12 | 08-10 | Sonnet 4.6 検証版(**欠番**。品質向上なし + 受付番号カタカナ読み退行のため不採用。プロンプト `2489f1ca-…:1` と v12 は保存済み・将来切替時は §4-7 参照) |
| **v13** | 08-10 | **viewing_slots / create_viewing 追加(現行デフォルト)**。内見の埋まり枠を案内しない枠管理対応 |

  - 応答は **`<message>` タグ必須**(ないと顧客に表示されない — [message parsing](https://docs.aws.amazon.com/connect/latest/adminguide/use-orchestration-ai-agent.html))
  - **知見**: `get_assistant` の `aiAgentConfiguration.ORCHESTRATION` に見える `539eb230:1`(SYSTEM ConnectAssistant)は汎用表示。**実際の self-service 実行エージェントは `orchestratorConfigurationList`(orchestratorUseCase=Connect.SelfService)が正**
- **完了確認(boto3)**: `get_assistant` → orchestratorConfigurationList の Connect.SelfService が `…:13`(現行版)/ `get_ai_agent` → toolConfigurations にビルトイン + MCP ツールが揃っている / `query_assistant("家賃の支払日と支払方法")` → 家賃 FAQ が最上位

### 2-9. セキュリティプロファイル `poc-ai-agent`(実施済み: 2026-08-09)

- **目的**: AI エージェントに MCP ツール実行と KB 検索を許可する(未割当だとツール実行が「システムエラー」→ エスカレーションになる。Gateway メトリクスで tools/call 0 件・認証成功 = Connect 送出前ブロック、と証拠特定した経緯あり)
- **場所**: scratchpad venv の boto3(connect 新 API。コンソールの AI agent 編集画面でも可だが CLI で完了済み)
- **実行(構成の記録)**:
  - `connect create-security-profile` — Applications に MCP namespace(Gateway ID)+ ツールを列挙(現行はツール 10 種のうち sms-otp 以外を許可対象に順次追加。rent-status / property-rule / viewing 系も追加済み)
  - `connect associate-security-profiles` — **EntityType=AI_AGENT、対象はバージョン付き ARN(現行 `:13`)**。バージョン付き ARN への関連付けだけが有効
  - **知見**: `update-security-profile` で Applications を更新する際は各エントリに **`Type: "MCP"` が必須**(aws CLI が古く不可 → **boto3 必須**)
- **完了確認**: AI エージェント版上げ後の実チャットで MCP ツールの実データ応答が返ること(例: 空室照会)。「システムエラー」になる場合は SP の関連付け先 ARN のバージョンを疑う(§4-1・§4-7)

### 2-10. 入口フロー 3 本 + Lex V2 ボット(実施済み: 2026-08-09〜10・Terraform 管理)

- **目的**: チャット / 音声(入居者)/ 音声(仲介)の入口を作り、Q in Connect AI エージェントへルーティングする
- **場所**: `aws/terraform/flows.tf` + export `aws/connect/*.json`(apply は §2-2)。Lex ボットは Terraform 管理外(boto3 構築)
- **実行(構成の記録)**:

| フロー | ID | 構成 |
|---|---|---|
| **poc-selfservice-entry**(チャット) | `b30a4c8e-3bf7-4fb1-935d-6ee58c90681e` | ログ有効化 → Amazon Q in Connect(CreateWisdomSession)→ Get customer input(Lex V2 ボット。**セッション属性 `x-amz-lex:q-in-connect:session-arn` = `$.Wisdom.SessionArn` を必ず渡す**)→ Lex セッション属性 `Tool` で分岐(Complete → 切断 / Escalate → キュー転送) |
| **poc-voice-entry**(音声・入居者) | `d02170e2-1ea6-47fb-85cf-aad29ca85264` | チャット入口と同一の QiC ルーティングに**音声必須アクションを前置**: ① `UpdateContactTextToSpeechVoice`(**Kazuha / Neural** — Lex ボット応答含む全 TTS に適用が公式仕様)② `UpdateContactData`(LanguageCode **ja-JP** — 非 en-US ボイス × Lex V2 で必須。Lex が ja_JP ロケール = 日本語 ASR で呼ばれる)③ CreateWisdomSession 直後に **qic-session-data を InvokeLambdaFunction**(発信者番号 → callerPhoneNumber。§2-6) |
| **poc-voice-broker-entry**(音声・仲介) | `a045c6d5-899c-4826-aa0d-7c1053950d74` | voice-entry との差分 = 挨拶「物件確認専用ダイヤルです」/ コンタクト属性 `channelMode=broker` / Escalate カテゴリ不明時の既定キューを仲介対応に。**フロー自体は apply 済み・番号は未配線**(§3-2) |

  - **Lex V2 ボット(Terraform 管理外・boto3)**: `poc-selfservice-bot`(botId `FCXLJXQJRZ` / alias `live` `D0ZBE2JO8B` → version 3 / ロケール ja_JP + en_US / **`AMAZON.QInConnectIntent`**(In の I が大文字))+ カスタム実行ロール `poc-selfservice-lex-role`(SLR は wisdom 権限が付かないことがある)+ Connect への bot 関連付け。会話ログ CW `/lex/poc-selfservice-bot`。**Lex ボット・alias・AI エージェントは 3 フロー共用**
- **完了確認**:

```bash
aws connect list-contact-flows --instance-id 813195c2-d918-4568-804a-be9ee1413b17 \
  --region ap-northeast-1 --query 'ContactFlowSummaryList[?contains(Name,`poc-`)].{Name:Name,Id:Id}'
# → poc-selfservice-entry / poc-voice-entry / poc-voice-broker-entry の 3 本
# describe-contact-flow の内容 = aws/connect/<フロー名>.json(export 保存済み)と一致
```

### 2-11. チャット Widget(実施済み: 2026-08-09 作成 — ⚠ スニペット現在失効中)

- **目的**: チャットボットの Web 入口(埋め込みチャット窓)。**Widget 作成は API 非対応でコンソールのみ**
- **場所**: Connect 管理画面(§1-2 の緊急アクセス)→ チャネル → コミュニケーションウィジェット
- **実行(作成時の手順記録)**: 「ウィジェットを追加」→ 名前 `poc-chat-widget` → チャネル = チャット・フロー = `poc-selfservice-entry` → ドメイン許可リストに検証ドメインを **HTTPS で登録** → セキュリティ(JWT)は「いいえ」→ 保存 → スニペットを `aws/connect/widget-test.html` に埋め込み(検証は `http://localhost:8080/widget-test.html`)
  - 当時の障害: 初回スニペットの 1 文字欠損で 403 → スニペット差し替えで解消
- **現況**: **スニペット失効中** → 再登録手順は §3-3。デモサイトで使う場合は許可ドメインに `pmc-poc-demo.vercel.app` / `pmc-chat-widget-test.vercel.app` の追加が必要(ユーザー作業)
- **完了確認**(再登録後): 許可ドメイン上のページでチャット起動ボタンが表示され、AI が日本語応答すること

### 2-12. マイルストーン記録 — Phase 1 完了 / Phase 1.5 / 内見管理化(実施済み: 2026-08-10)

- **目的**: 各マイルストーンの判定内容と検証方法を記録し、以後の回帰の基準にする
- **場所**: 回帰ハーネス = `aws/tests/chat-regression/`(§4-4)。Apex 検証 = `salesforce/`
- **実行・判定の記録**:
  - **🎉 Phase 1 完了(2026-08-10 判定合格)**: 回帰ハーネス全 5 シナリオ PASS(FAQ 実データ回答 / 物確全室列挙 / create-case 3 ターン起票 4/4 / Escalate 修繕班・経理班転送)。AI agent v9(Sonnet 4.5)でモデル起因の応答途切れ・受付番号捏造ゼロを確認。教訓: v9 は起票前に氏名・状況ヒアリングを挟む(設計 §3-2 準拠)ため試験脚本は 3 ターン化
  - **💰 Phase 1.5 完了(2026-08-10)**: Apex REST に `/bot/rent-status`(contactId 必須 = 特定済み顧客専用。金銭変更 API は非搭載のまま)と `/bot/property-rule` を TDD 追加(Apex 81 テスト PASS・Org 95%)。Lambda ツール 2 種追加 + Gateway target 更新(node 166 PASS)。SP に 2 ツール追加。**発信者番号配線** = qic-session-data(§2-6・§2-10)+ AI agent v11。実弾検証: rent-status 実データ / contactId なし・不明の 400 拒否(Lambda / Apex 両層)/ property-rule 実ルール 3 件 / UpdateSessionData 成功
  - **内見管理化(2026-08-10)**: MCP ツール viewing-slots / create-viewing + AI agent v13(埋まり枠を案内しない)。E2E PASS。CRM 側は LWC viewingCalendar ほか(PROJECT-STATE §3)
  - **音声実弾第 1 号の障害対応(2026-08-10)**: 実通話で話題固定事象 → 真因は **TTS 読み上げ中の相槌バージイン**(ASR・ツール・応答生成は正常)→ v10 の instruction 対策で解消(チャット回帰で要約先出し形式を確認)。**音声の実機再確認は未実施**(§3-7)
  - **レイテンシ・信頼性対策(2026-08-10)**: Lambda 読み取り系タイムアウト 9 秒 + 再試行 / Apex BotCaseService は実在しない unitId を 400 にせず無視して起票継続(形式不正の除去 = Lambda `sanitizeUnitId`、実在チェック = Apex `resolveReferableUnitId` の分担)
- **完了確認(いつでも回帰可能)**: §4-4 の回帰ハーネス全シナリオ PASS(現在 6/6)+ `node --test` 全 PASS + `cd salesforce && sf apex run test --target-org connect-poc --wait 10 --code-coverage` 全 PASS + `terraform plan` No changes

### 2-13. 総合検証の記録(2026-08-09 実施・当時の Phase 1 配線検証)

> 当時の記録を原文保存(監査・再構築時の参照用)。**ツール数(5 種)・AI agent 版(v2)・テスト数(76)は当時の値**であり、現況は §1-1 が正。

| # | 項目 | 方法 | 結果 |
|---|---|---|---|
| 1-1 | Gateway READY + ツール 5 種 | boto3 get_gateway / get_gateway_target | **PASS** — `amazon-connect-poc-mcp-bmuhek7jll` READY、target `BNBTE3U0NP` READY、inlinePayload 5 種一致 |
| 1-2 | Connect integration associations | boto3 list_integration_associations | **PASS** — WISDOM_ASSISTANT / WISDOM_KNOWLEDGE_BASE / APPLICATION の 3 種 |
| 1-3 | デフォルト AI agent = v2・8 ツール | boto3 get_assistant / get_ai_agent | **PASS** — Connect.SelfService = `43ffe7aa-…:2`。create_case のみ isUserConfirmationRequired=true |
| 1-4 | KB 3 件 ACTIVE + 検索ヒット | boto3 list_contents / search_content / query_assistant | **PASS** — 家賃 FAQ 最上位(score 0.713) |
| 2-1 | identify 実弾 | Lambda invoke + clientContext | **PASS** — `+819010011001` → callerType=broker |
| 2-2 | unit-availability 実弾 | 同上 | **PASS** — 「サンライズ渋谷」found=true・101 空室 |
| 2-3 | create-case 実弾 → SOQL → 削除 | Lambda invoke → sf data query → delete | **PASS** — 起票 → 確認 → 削除(COUNT()=0) |
| 3-1 | S3 faq/ が .txt のみ | aws s3 ls --recursive | **PASS** — 3 オブジェクトのみ |
| 3-2 | faq-sync invoke 済み | CloudWatch Logs 実読 | **PASS** — synced 3 |
| 4-1 | node --test 全 PASS | 5 ファイル明示列挙 | **PASS** — 76/76 |
| 4-2 | terraform plan | `-detailed-exitcode` | **PASS** — No changes |
| 5 | mcp-server ログのシークレット走査 | 全イベントをパターン走査 | **PASS** — 0 ヒット |

- 実測知見: **Gateway → Lambda の clientContext.custom は 6 キーのみでセッション情報は含まれない**(bedrockAgentCore{TargetId, GatewayId, MessageVersion, McpMessageId, AwsRequestId, ToolName})。将来含まれた場合に備え extractSessionHints が最優先で拾う実装済み

### 2-14. 設計前提との差分記録(2026-08-08 Web 調査)

> 設計時の前提と公式ドキュメントの突き合わせ結果(当時)。番号方針決定(米国番号先行)の根拠。

| # | 設計時の前提 | 公式の事実 | 帰結 |
|---|---|---|---|
| 1 | 050 取得リードタイム「数日〜週」 | **通常 2〜6 週間、最大 60 日**([number-request](https://docs.aws.amazon.com/connect/latest/adminguide/number-request.html)) | PoC は米国番号のみで実施と決定(2026-08-09)。050 KYC は本番移行判断時(§3-4) |
| 2 | agentic voice 東京提供 | 確認: 公式リージョン表に Tokyo あり | 差分なし |
| 3 | Customer authentication 東京提供 | 確認: あり | 差分なし |
| 4 | KYC 書類「法人 3 点」 | 確認: **すべて発行 6 ヶ月以内**・ZIP 1 ファイル | §3-4 に反映 |
| 5 | AI agents に Bedrock モデルアクセス許可が必要か | **不要**(Connect Customer 料金に込みでマネージド提供) | Bedrock コンソール操作不要 |
| 6 | MCP サーバは Lambda 直結 | **AgentCore Gateway 経由で登録**・**30 秒タイムアウト** | §2-7 に反映 |
| 7 | Phase 2 は 050 KYC 待ち | 米国番号は KYC 不要・即時・東京から取得可 | 米国番号先行(§2-5) |

---

## 3. 残作業の手順(これから実施)

> この章に載っているものだけが「未実施」。優先順に記載(1〜3 = 次セッション着手可・承認済み、4〜5 = 本番移行時、6〜7 = 任意)。

### 3-1. Connect agentic voice への移行(Phase 2 本命・承認済み)

- **目的**: 音声経路のレイテンシを改善する(発話終了 → 応答開始でツールなしターン 2 秒台が目標)。調査の結論として AWS ネイティブでの本命(詳細: [`docs/draft/voice-latency-aws-deep-dive.md`](../draft/voice-latency-aws-deep-dive.md) §7)。チャット経路・QiC AI エージェント・MCP ツール・Escalate ルーティングは現状のまま
- **場所**: Connect コンソール(Customer 有効化・ボット設定)+ `aws/terraform/flows.tf`(フロー音声設定)+ scratchpad venv boto3(AI エージェント版上げ)
- **実行(9 ステップ)**:
  1. コンソールで当インスタンスの **Connect Customer 状態を確認 → 未有効なら有効化**([手順](https://docs.aws.amazon.com/connect/latest/adminguide/enable-nextgeneration-amazonconnect.html))。**料金体系の変化($0.038/分)はユーザー承認事項**
  2. `poc-selfservice-bot` の Speech-to-Text を「Amazon Connect agentic voice / Advanced」へ変更
  3. `poc-voice-entry` / `poc-voice-broker-entry` の音声設定を agentic voice + 日本語ボイス(Aiko / Ren / Yumiko を試聴して 1 つ選定)へ変更(現行の Kazuha/Neural + ja-JP 設定を置換。フローは Terraform 管理 → 変更後 export 保存 §4-2)
  4. AI プロンプト(`poc-self-service-orchestration-claude`)に公式の Speech Output Formatting テンプレート + `<speed ratio="0.9">` 等の日本語向け調整を追記 → **AI エージェント新版公開 + SP 再関連付け(§4-1 の標準手順どおり)**
  5. ツール実行中の **filler audio を有効化**(ツール実行 0.3〜8 秒の体感対策)
  6. EOT チューニング: 既定(0.7 / 640ms)から開始し、実機架電で早すぎる打ち切りを確認しながら調整(v10 で対策した相槌バージイン問題の再評価を含む)
  7. 検証: **チャット回帰ハーネス全シナリオ 6/6(§4-4)+ 実機架電で発話終了 → 応答開始を計測**
  8. (任意・別トラック)orchestration モデル `jp.claude-haiku-4-5` の品質 / レイテンシ比較を v12(Sonnet 4.6)と同じ手順で実施
  9. (ウォッチ)Nova 2 Sonic の日本語対応発表 → Speech model を S2S へ切替えて 1 秒台を狙う(agentic voice 移行済みなら設定変更のみ)
- **完了確認**: チャット回帰 6/6 PASS(退行なし)+ 実機架電でツールなしターンの応答開始が 2 秒台 + フロー export が `aws/connect/` に保存済み + PROJECT-STATE 更新

### 3-2. 仲介番号の配線(+1 347-758-5073 → poc-voice-broker-entry)

- **目的**: 仲介・物確専用ダイヤルを開通する(番号 claim 済み・専用フロー apply 済みのため、残りは関連付け 1 コマンド + AI の仲介モード特化)
- **場所**: ローカルターミナル(aws CLI)。AI instruction 変更は scratchpad venv boto3(§4-1)
- **実行**:

```bash
export AWS_PROFILE=person-aws
aws connect associate-phone-number-contact-flow \
  --phone-number-id a779e989-7a7b-4585-b11f-25058153b22e \
  --instance-id 813195c2-d918-4568-804a-be9ee1413b17 \
  --contact-flow-id a045c6d5-899c-4826-aa0d-7c1053950d74 \
  --region ap-northeast-1
```

  - 併せて(承認済みタスク): AI エージェントに **仲介モード特化 instruction**(`channelMode=broker` 時の物確優先応答)を追加 → §4-1 の版上げ手順で新版公開 + SP 再関連付け
- **完了確認**: `list-phone-numbers-v2` で 2 番号とも表示 + `+1 347-758-5073` への実機架電で「物件確認専用ダイヤルです」の挨拶 → 物確応答。既存 `+1 402-810-7536` → `poc-voice-entry` の関連付けが無傷であること(前回スコープ変更時に無傷確認済み)+ チャット回帰 6/6

### 3-3. チャット Widget スニペット再登録(現在失効中)

- **目的**: 失効した Widget スニペットを再取得し、検証ページとデモサイトのチャットを復旧する
- **場所**: Connect 管理画面(§1-2 緊急アクセス)→ チャネル → コミュニケーションウィジェット → `poc-chat-widget`。反映先はリポジトリの `aws/connect/widget-test.html`(および `viz/demo-site/` の connect-widget.ts)
- **実行**:
  1. Widget 設定を開き、スニペットを再取得(**コンソールのスニペットは編集で再生成されることがある** — 埋め込み先との不一致は 403 になる)
  2. 許可ドメインに必要なら `pmc-poc-demo.vercel.app` / `pmc-chat-widget-test.vercel.app` を HTTPS で追加(ユーザー作業)
  3. スニペットを `aws/connect/widget-test.html` と `viz/demo-site/` の connect-widget.ts に貼り替え(Claude 委譲可)
- **完了確認**: `http://localhost:8080/widget-test.html`(または許可ドメイン上のページ)でチャット起動 → AI の日本語応答。403 が出る場合はスニペット不一致・ドメイン未登録(§4-7)

### 3-4. 日本 050 番号の KYC 申請(本番移行時に実施・保留中)

> **状態**: 保留(2026-08-09 決定)— PoC は米国番号のみで実施。**本番 Go 判断の 1.5 ヶ月前までに申請開始**(リードタイム: 通常 2〜6 週間・最大 60 日)。

#### 3-4-1. 必要書類の準備(法人・050 番号)

- **目的**: 申請却下(最頻: 発行 6 ヶ月超・名義不一致)を避け、一発承認できる書類一式を作る
- **場所**: ローカル(書類収集)。出典: [phone-number-requirements — Japan (JP)](https://docs.aws.amazon.com/connect/latest/adminguide/phone-number-requirements.html#japan-requirements)
- **実行**: +81 50 番号は全リージョンのインスタンスから取得可(東京 OK)。法人は以下 **3 点**を **1 つの ZIP** に:

| # | 書類 | 条件 |
|---|---|---|
| 1 | **登記書類**(登記事項証明書 / 履歴事項全部証明書) | **発行 6 ヶ月以内**。事業所住所と**代表者名**が記載されていること |
| 2 | **代表者の本人確認書類の写し** | 政府発行の身分証(運転免許証)またはパスポート。**登記書類に記載された代表者本人**のもの |
| 3 | **事業所の住所証明** | **発行 6 ヶ月以内**。銀行取引明細・公共料金請求書・行政発行書類・住所記載の身分証など |

```bash
mkdir -p ~/connect-kyc && cd ~/connect-kyc
# 3 点の PDF/画像を配置後:
zip kyc-documents.zip company-registration.pdf representative-id.pdf proof-of-address.pdf
```

- **完了確認**: ZIP 1 ファイルに 3 点が揃い、いずれも発行 6 ヶ月以内・代表者名義が登記と一致していること。所要: 書類収集 1〜3 日(登記事項証明書はオンライン申請可)+ ZIP 化 10 分

#### 3-4-2. サポートケース起票

- **目的**: 050 番号 2 本(①代表番号 ②物確専用)の取得承認を得る
- **場所**: [AWS サポート — Connect (Number Management) 事前入力フォーム](https://console.aws.amazon.com/support/home#/case/create?issueType=customer-service&serviceCode=service-connect-number-management)(AWS ログイン必須)。出典: [number-request](https://docs.aws.amazon.com/connect/latest/adminguide/number-request.html)
- **実行**:
  1. **Service**: Connect (Number Management) / **Category**: Special Phone Number Request を確認
  2. Severity を選択 → **Additional information** に下記テンプレートで件名・本文を入力
  3. **Contact us** タブで希望言語(日本語可)と連絡方法を選び **Submit**
  4. **重要: この時点で書類は添付しない**(個人情報を含む書類のケース添付は禁止)。AWS 審査後に案内される**セキュアな S3 アップロードリンク**へ 3-4-1 の ZIP を提出
  5. 承認後、リクエスト本数分が Connect の電話番号取得画面に表示される → 3-4-3 へ

ケース本文テンプレート(`<>` を置換):

```text
件名: Request for 2 x Japan 050 (DID) numbers for Amazon Connect

Region: ap-northeast-1 (Tokyo)
Connect instance ARN: arn:aws:connect:ap-northeast-1:350655711289:instance/813195c2-d918-4568-804a-be9ee1413b17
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

- **完了確認**: ケース ID が発行されステータスが確認できること。以後**週 1 回ケースを確認**し、S3 リンク案内が来たら即提出。所要: 起票 20 分 + 審査 2〜6 週間
- 補足: 番号取得のデフォルトクォータは 1 インスタンス 5 番号。現在米国 2 本 + 050 2 本 = 4 本で緩和申請不要

#### 3-4-3. 承認後の 050 番号取得・フロー割当

- **目的**: 承認された 050 × 2 を取得し、入口フローへ配線する
- **場所**: Connect 管理画面 → チャネル → 電話番号 → 番号の取得(+ ローカルターミナル)
- **実行**: 承認済みの 050 番号 2 本を claim(①代表番号 → `poc-voice-entry` ②物確専用 → `poc-voice-broker-entry`)し、それぞれフローを割り当てる(コマンドは §3-5 と同形)
- **完了確認**:

```bash
aws connect list-phone-numbers-v2 --region ap-northeast-1 \
  --target-arn <インスタンス ARN> \
  --query 'ListPhoneNumbersSummaryList[].{Number:PhoneNumber,Type:PhoneNumberType}'
# → +8150... が 2 件
```

> 番号紐付け以降、番号費 $0.10/日 × 2 ≈ $6/月 が発生開始。

### 3-5. 050 移行時の差し替え・米国番号解放

- **目的**: 米国番号 2 本($0.06/日 × 2)を 050 に置き換えてコストと「+1 表示」問題を解消する
- **場所**: ローカルターミナル(aws CLI)
- **実行**:

```bash
export AWS_PROFILE=person-aws

# 1) 050 をフローへ関連付け(2 本分)
aws connect associate-phone-number-contact-flow \
  --phone-number-id <050 の PhoneNumberId> \
  --instance-id 813195c2-d918-4568-804a-be9ee1413b17 \
  --contact-flow-id <対応する ContactFlowId> --region ap-northeast-1

# 2) 050 への着信で検証フローが応答することを確認してから、米国番号の関連付け解除 → 解放
aws connect disassociate-phone-number-contact-flow \
  --phone-number-id 52f1f8c9-2745-4a21-b947-a245818f8d98 \
  --instance-id 813195c2-d918-4568-804a-be9ee1413b17 --region ap-northeast-1
aws connect release-phone-number \
  --phone-number-id 52f1f8c9-2745-4a21-b947-a245818f8d98 --region ap-northeast-1
# 仲介用 +1 347-758-5073(a779e989-7a7b-4585-b11f-25058153b22e)も同様に release
```

- **完了確認**: `list-phone-numbers-v2` で +8150… × 2 のみ(+1… が消え、$0.06/日 × 2 が停止)。**解放した番号は復元できない**(050 の再取得は再度 KYC から)

### 3-6. (任意)Customer authentication 用 Cognito【チャット本人確認を使う場合のみ / 約 40 分】

- **目的**: チャットで「どの入居者か」を確実に本人確認する仕組み(Cognito ログイン)。**PoC の基本動作には不要**(電話番号ベースの identify で代替済み)
- **場所**: Cognito コンソール + AWS コンソール → Connect → 対象インスタンス → アプリケーション → Customer Authentication
- **実行**:
  1. Cognito でユーザープール作成。**アプリクライアントは「クライアントシークレットを生成しない」を必ず選択**(シークレット付きは Connect 非対応)。サインイン方式はメールアドレス
  2. Connect の Customer Authentication で **Associate User Pool** → 作成したプールを選択して Confirm
  3. Widget スニペット末尾に認証パラメータを追記:

     ```javascript
     amazon_connect('authenticationParameters', {
       redirectUri: '<サインイン後に戻す URL>',
       identityProvider: ''   // Cognito 管理ログインなら省略可
     });
     ```

  4. フローへの **Authenticate Customer** ブロック追加は Claude に委譲
- **完了確認**: Widget のテストページでサインインリンクが表示され、Cognito Hosted UI がポップアップすること

### 3-7. (任意・ユーザー作業)音声実機架電の確認【未実施分】

- **目的**: チャット回帰では検証できない音声固有の挙動を実機で確認する(**Test & Simulate API は observe が英語のみ対応で日本語 AI 応答の自動判定不可**のため実機架電が唯一の手段)
- **場所**: 検証者自身の携帯電話 → `+1 402-810-7536`(国際通話料が発生する点に注意 §2-5)
- **実行(確認シナリオ)**:
  1. 「サンライズ渋谷の空室状況を教えて」→ 要約先出しで全空室が案内される(v10 バージイン対策の再確認。読み上げ中に相槌を打っても話題が固定されないこと)
  2. 「ゴミ出しのルールを教えて」→ 発信者番号 identify → 契約物件の実ルール回答(v11 の callerPhoneNumber 配線確認。**未登録番号からだと「未登録」動作 = 名乗りを求められるのが正常**)
  3. 「内見の予約をしたい」→ 空き枠のみ案内(v13)
- **完了確認**: 3 シナリオとも日本語で期待応答。NG があれば contact ID と時刻を控えて調査委譲(Gateway メトリクス・CW Logs で切り分け可能 — §2-12 の障害対応が先例)

### 3-8. その他バックログ(このドキュメントの範囲外・ポインタ)

レイテンシ即効施策(Lambda provisioned concurrency・Lex end-timeout 短縮・計測基盤)/ デモ ⇔ Salesforce ライブ連携 / GitHub リポジトリ作成 + CI 有効化 / SMS OTP / 緊急・営業時間ルーティング / Queued callback / 通話要約 → SF ほか — 一覧と優先度は [`docs/PROJECT-STATE.md`](../PROJECT-STATE.md) §6 が正。

---

## 4. 運用

### 4-1. AI エージェント版上げの標準手順(最重要)

- **目的**: AI エージェント(`poc-self-service`)の挙動変更を、ツール実行破壊(「システムエラー」化)なしに本番反映する
- **場所**: scratchpad venv の boto3(qconnect / connect 新 API。aws CLI 不可)。参考実装: `scratchpad/apply_and_publish_agent_v10.py` / `apply_and_publish_agent_v11.py`
- **実行**:
  1. `update_ai_agent` で下書き(latest)に変更を適用(instruction / ツール追加等)
  2. `create_ai_agent_version` で新バージョン `:N` を発行
  3. **`connect associate-security-profiles`(EntityType=AI_AGENT)を新バージョンの ARN(`…:N`)へ実行** — **これを忘れると MCP ツール実行が「システムエラー」になる**(バージョン付き ARN への関連付けだけが有効。SP = `poc-ai-agent`)
  4. `update_assistant_ai_agent` で **orchestratorConfigurationList(orchestratorUseCase=Connect.SelfService)** のデフォルトを `:N` へ差し替え
  5. **チャット回帰ハーネス全シナリオ PASS(現在 6/6)を確認(§4-4)** — 音声関連の変更なら実機架電も(§3-7)
  6. PROJECT-STATE と本 runbook の該当箇所を更新
- **完了確認**: `get_assistant` → Connect.SelfService = `…:N` / 実チャットで MCP ツールの実データ応答(空室照会等)/ 回帰 6/6
- **注意**: SP の Applications にツールを追加する場合、`update-security-profile` の各エントリは **`Type: "MCP"` 必須**(boto3 のみ)。新ツール追加時は Gateway target(tool-schema)→ SP Applications → AI agent ツール定義の 3 箇所を揃える

### 4-2. コンソール変更時の export 保存ルール

- **目的**: コンソールで変更した Connect 設定をリポジトリで差分管理する(CLAUDE.md の規約)
- **場所**: `aws/connect/`
- **実行**: フローをコンソール(または API)で変更したら `describe-contact-flow` の Content を `aws/connect/<フロー名>.json` に保存。Widget スニペットを再生成したら `widget-test.html` も更新(§3-3)
- **完了確認**: `git status` で export 差分がコミット対象に見えること。describe の内容と export ファイルが一致すること

### 4-3. Terraform 変更の運用

- **目的**: IaC のドリフトを作らず、意図しない破壊を防ぐ
- **場所**: `aws/terraform/`
- **実行**: `terraform plan -out=tfplan` → **確認観点**: ① リージョンが ap-northeast-1 ② **意図しない destroy / replace が 0 件** ③ Connect インスタンスの ID 管理方式・エイリアスに変更が出たら即中止(作成後変更不可)→ `terraform apply tfplan`
- **完了確認**: apply 後に `terraform plan -detailed-exitcode` → exit 0(No changes)
- **注意**: 電話番号は **Terraform 管理外を維持**(import すると destroy 時 release リスク)。Lex ボット・QiC(アシスタント / KB / AI エージェント)・SP・app-integrations も Terraform 管理外(boto3 運用)

### 4-4. チャット回帰ハーネスの実行

- **目的**: AI エージェント・フロー・ツールの変更後に、実弾チャット 6 シナリオ(FAQ / 物確 / 内見空き枠 / create-case 3 ターン / Escalate × 2)で退行を検出する(2026-08-10 に viewing-slots を追加し 5 → 6 シナリオ。基準は常に「全シナリオ PASS」)
- **場所**: `aws/tests/chat-regression/`(専用 `.venv` 構築済み。詳細は同ディレクトリの README とテストカタログ `docs/test-catalog/chat-regression.md`)
- **実行**:

```bash
cd /Users/t.hirai/develop/amazon-connect-poc/aws/tests/chat-regression
.venv/bin/python run_regression.py    # 前提: person-aws 認証 + sf org alias connect-poc
```

- **完了確認**: **全シナリオ ALL PASS(現在 6/6)**。create-case シナリオのテスト Case はハーネスが SOQL で特定して必ず削除する(受付番号が既存実 Case と一致した場合は削除せず FAIL 報告する安全設計)

### 4-5. コスト

設計 §6 の前提: 月 300 件(音声 200 × 5 分 + チャット 100 × 20msg)で約 $64/月([出典](https://aws.amazon.com/products/connect/customer/pricing/))。

現在発生中の固定費:

| 項目 | 金額 | 備考 |
|---|---|---|
| 米国番号 × **2** | $0.06/日 × 2 ≈ **$3.6/月** | 050 移行時に解放(§3-5) |
| Secrets Manager | $0.40/月 | |
| KB 専用 CMK | 約 $1/月 | |
| (将来)050 番号 × 2 | $0.10/日 × 2 ≈ $6/月 | §3-4-3 で claim した時点から |
| (将来)Connect Customer | 音声 $0.038/分 | §3-1 の agentic voice 移行で有効化(ユーザー承認事項) |
| S3 / CW Logs / Lambda / Cognito | 無料枠内(PoC 規模) | |

従量費(音声 $0.038/分・チャット $0.01/msg・米国 DID 着信 $0.0040/分・日本宛発信 $0.0780/分)はテスト分のみ。

### 4-6. PoC 撤収(destroy)手順

- **目的**: PoC 終了時に課金を止め、リソースを漏れなく削除する
- **場所**: ローカルターミナル + 各コンソール
- **実行**:

```bash
# 1. 電話番号を先に解放(destroy がインスタンスを消せない場合があるため)
aws connect release-phone-number --phone-number-id 52f1f8c9-2745-4a21-b947-a245818f8d98 --region ap-northeast-1
aws connect release-phone-number --phone-number-id a779e989-7a7b-4585-b11f-25058153b22e --region ap-northeast-1

# 2. Terraform 管理外の手動作成物を削除
#    - チャット Widget(管理画面)/ Cognito ユーザープール(作成した場合)
#    - boto3 作成物: Lex ボット poc-selfservice-bot + ロール / qconnect ドメイン・AI エージェント・KB
#      / app-integrations application / セキュリティプロファイル poc-ai-agent / AI プロンプト
#    - IAM: terraform_user インラインポリシー / IAM グループ connect-poc-qconnect-kb(§2-1)

# 3. Terraform destroy
cd /Users/t.hirai/develop/amazon-connect-poc/aws/terraform
terraform plan -destroy -out=tfplan-destroy   # 削除対象を確認
terraform apply tfplan-destroy
```

- **完了確認**: `list-instances` で対象インスタンス消滅 / `list-phone-numbers-v2` 0 件 / 請求ダッシュボードで固定費停止
- **注意**: **解放した 050 番号は復元できない**(再取得は再度 KYC から)。撤収判断は番号維持費と天秤にかける

### 4-7. トラブルシューティング

| 症状 | 原因 / 対処 |
|---|---|
| Connect 管理画面に入れない | AWS コンソール → Connect → インスタンス → **「緊急アクセス用にログイン」**(§1-2)。IAM 権限不足なら管理者権限のユーザーで |
| AI のツール実行が「システムエラー」になりエスカレーションする | **AI エージェント新版に SP 未関連付け**が最頻。`associate-security-profiles`(EntityType=AI_AGENT)を**バージョン付き ARN**へ再実行(§4-1)。切り分け: Gateway メトリクスで tools/call が 0 件 + 認証成功なら Connect 送出前ブロック確定 |
| `update-security-profile` で Applications 更新が失敗する | 各エントリに **`Type: "MCP"` が必須**。aws CLI が古く不可 → **boto3 で実行** |
| チャット Widget がページに表示されない / 403 | ドメイン許可リスト未登録 / HTTP(HTTPS 必須)/ スニペット不一致(**コンソール編集でスニペットが再生成されることがある** → 再取得して貼り替え §3-3) |
| AI agent の応答が顧客に表示されない | オーケストレーションプロンプトの応答が **`<message>` タグで囲まれていない** |
| MCP ツールがタイムアウトする | **30 秒制限**。Lambda 側処理(SF API 込み)を 30 秒以内に(Lambda timeout 25 秒・読み取り系 fetch 9 秒 + 1 回再試行設定済み) |
| MCP ツール呼び出しがトークン拒否される | Gateway の **Allowed audiences に Gateway ID が未設定**(§2-7) |
| チャットで Lex ブロックが即エラー(`Amazon Lex needs active session for Q In Connect`) | Get customer input ブロックで **Lex セッション属性 `x-amz-lex:q-in-connect:session-arn` = `$.Wisdom.SessionArn`** を渡していない |
| Lex ブロックがエラー(直接 recognize-text は成功) | ① コンタクト言語未設定だと Connect は **en_US** で呼ぶ → alias で en_US も有効化 or 音声フローの ja-JP 設定(§2-10)② **ボットバージョンは roleArn をスナップショット** → 実行ロール変更後は新バージョン + alias 付け替え |
| `AMAZON.QinConnectIntent` が「Unknown parent intent signature」 | 正表記は **`AMAZON.QInConnectIntent`**(In の I が大文字)。SLR では wisdom 権限が付かないことがある → カスタムロール(`poc-selfservice-lex-role`) |
| 音声で AI が話題を決め打ちする / 読み上げが途切れる | **相槌バージイン**(TTS 読み上げ中の「うんうん」で中断 → AI が確認完了と解釈)。v10 の instruction 対策済み。再発したら contact ID で Gateway メトリクス・応答内容を照合(§2-12 の先例) |
| 音声応答の自動テストができない | **Test & Simulate API の observe は英語のみ対応** — 日本語 AI 応答の自動判定は不可。実機架電で確認(§3-7) |
| 受付番号がカタカナ読みされる | Sonnet 4.6 系(v12)で確認された退行。切替時は「受付番号は英数字表記」をプロンプト追記して再検証(PROJECT-STATE モデル比較の記録) |
| 権限不足(AccessDenied)— qconnect / KB / agentcore 系 | terraform_user のインラインポリシーは 2048 字上限到達済み → **IAM グループ `connect-poc-qconnect-kb` へ追記**(§2-1) |
| 新 API が aws CLI で「操作が存在しない」 | ローカル CLI が古い。**scratchpad venv の boto3 で実行**(§1-3) |
| `sf org login jwt` が `invalid_grant` | ① Connected App 反映待ち(最大 10 分)② ユーザー未事前承認 ③ `login_url` 誤り(sandbox は `https://test.salesforce.com`)④ 証明書と秘密鍵の不一致 |
| Cognito 連携でエラー | アプリクライアントに**クライアントシークレットが生成されている**(非対応)。シークレットなしで作り直す |
| KYC 申請が却下される | 最頻: 発行 6 ヶ月超 / 登記の代表者と身分証の名義不一致 / 住所不一致。書類を再取得して同一ケースで再提出 |
| 承認されたのに 050 番号がコンソールに出ない | 表示は「リクエスト本数分だけ」。取得画面で国 = 日本・タイプ = DID を選択。それでも出なければケースで問い合わせ |
| 「その国で使える番号はありません」表示 | KYC 未承認では日本番号は表示されない。§3-4-2 のケースを先に完了 |
| AI agent designer / Customer Authentication メニューが見えない | ① インスタンスが旧世代 ② 権限不足 → Admin でログイン(東京は両機能とも提供確認済み) |
| terraform apply が AccessDenied | 実行プロファイル確認: `aws sts get-caller-identity`(§1-4) |
| インスタンスエイリアスが「使用中」エラー | エイリアスは**全アカウント・全リージョン横断で一意**。別名に変更(作成後は変更不可) |

### 4-8. 参照 URL(AWS 公式)

- 日本の番号 KYC 要件: <https://docs.aws.amazon.com/connect/latest/adminguide/phone-number-requirements.html#japan-requirements>
- 番号リクエスト手順(サポートケース・リードタイム): <https://docs.aws.amazon.com/connect/latest/adminguide/number-request.html>
- agentic self-service セットアップ: <https://docs.aws.amazon.com/connect/latest/adminguide/agentic-self-service.html>
- AI agent MCP ツール: <https://docs.aws.amazon.com/connect/latest/adminguide/ai-agent-mcp-tools.html>
- MCP サーバ統合(AgentCore Gateway): <https://docs.aws.amazon.com/connect/latest/adminguide/3p-apps-mcp-server.html>
- AI agent セッションデータ(発信者番号連携): <https://docs.aws.amazon.com/connect/latest/adminguide/ai-agent-session.html>
- orchestration AI agent(message タグ): <https://docs.aws.amazon.com/connect/latest/adminguide/use-orchestration-ai-agent.html>
- Connect Customer(次世代)有効化: <https://docs.aws.amazon.com/connect/latest/adminguide/enable-nextgeneration-amazonconnect.html>
- チャット Widget(Communications widget): <https://docs.aws.amazon.com/connect/latest/adminguide/add-chat-to-website.html>
- インスタンス作成(変更不可設定): <https://docs.aws.amazon.com/connect/latest/adminguide/amazon-connect-instances.html>
- 緊急アクセス: <https://docs.aws.amazon.com/connect/latest/adminguide/emergency-admin-login.html>
- Customer authentication(チャット): <https://docs.aws.amazon.com/connect/latest/adminguide/customer-auth.html> / <https://docs.aws.amazon.com/connect/latest/adminguide/enable-connect-managed-auth.html>
- 機能別リージョン提供状況: <https://docs.aws.amazon.com/connect/latest/adminguide/regions.html>
- 料金: <https://aws.amazon.com/products/connect/customer/pricing/> / Appendix: <https://aws.amazon.com/products/connect/customer/pricing/appendix/>
- 番号取得(コンソール / API): <https://docs.aws.amazon.com/connect/latest/adminguide/claim-phone-number.html> / <https://docs.aws.amazon.com/connect/latest/APIReference/API_ClaimPhoneNumber.html>
- Telecoms Country Coverage Guide: <https://d1v2gagwb6hfe1.cloudfront.net/Amazon_Connect_Telecoms_Coverage.pdf>
- IAM Actions リファレンス(Amazon Connect): <https://docs.aws.amazon.com/service-authorization/latest/reference/list_amazonconnect.html>

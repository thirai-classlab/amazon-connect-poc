---
name: amazon-connect-ops
description: 本 PoC の Amazon Connect + Q in Connect(agentic self-service / agentic voice)を UI に頼らず boto3・aws CLI・Terraform で運用するとき — AI エージェント版上げ・セキュリティプロファイル再関連付け・音声フロー設定・MCP 登録・回帰検証の実績手順とプロジェクト固有 ID を参照する。
metadata:
  project: amazon-connect-poc
  account: "350655711289"
  region: ap-northeast-1
  profile: person-aws
  version: 1.0.0
  sources:
    - docs/PROJECT-STATE.md
    - docs/runbook/aws-phase0-setup.md
    - docs/draft/voice-latency-aws-deep-dive.md
    - memory/agentic-voice-flow-params.md
---

# Amazon Connect 運用スキル(amazon-connect-poc)

本 PoC の Amazon Connect + Q in Connect(QiC)を **コンソール操作に頼らず API/boto3/Terraform で再現・運用**するための実績手順集。値・コマンド・パラメータは根拠ドキュメント(frontmatter の sources)からの転記であり、推測値は含まない。**partial 表記の ID(`43ffe7aa-…` 等)は根拠ドキュメントが省略形のみを持つもの** — 実値は §9 のライブ照会で確定する。

各章は「**目的 / 場所・前提 / 実行(コピペ可)/ 完了確認 / 不明時の調べ方**」で構成する。深掘り手順は references/ に分割:

- [references/agentic-voice.md](references/agentic-voice.md) — §2 agentic voice(音声)移行の全手順(Set Voice / Lex STT Advanced / EOT / filler)
- [references/mcp-gateway.md](references/mcp-gateway.md) — §6 MCP ツール登録(Gateway target / SP Applications / セッションデータ配線)の全手順

## いつ使うか

**使う**: AI エージェント(`poc-self-service`)の instruction/ツール変更と公開、SP 再関連付け、デフォルト版差替・ロールバック、agentic voice の音声/言語設定、Lex STT の Advanced 化、MCP ツールの追加登録、回帰ハーネス実行、Connect まわりのトラブルシュート、プロジェクト固有 ID の参照。

**使わない**: Salesforce 側の Apex/LWC/Flow(→ `salesforce-cli` / `salesforce-development`)、Terraform 一般論(→ `terraform`)、Connect の一般的な入門・GUI 操作説明。

## 運用の鉄則(最初に読む)

- **すべての aws / terraform コマンドは `export AWS_PROFILE=person-aws` を前置**(アカウント 350655711289 / ap-northeast-1)。
- **新 API は必ず scratchpad の venv boto3 で実行**(ローカル aws CLI 2.27.33 は qconnect の AI エージェント系 / bedrock-agentcore / app-integrations MCP_SERVER 等が未対応)。§1 参照。
- **AI エージェント新版を公開したら、デフォルト差替の前に必ず SP を新バージョン ARN へ再関連付け**(§4)。忘れると MCP ツールが「システムエラー」になる。
- **電話番号・Lex ボット・QiC(アシスタント/KB/AI エージェント)・SP・app-integrations は Terraform 管理外**(boto3/API 運用)。フローと Lambda・Gateway・IAM 等は Terraform 管理。
- **コンソールで変更したら `describe-contact-flow` を `aws/connect/<フロー名>.json` に export 保存**(差分管理・CLAUDE.md 規約)。
- **git commit/push はメイン統合の判断**(このスキルの手順内では commit しない)。

---

## §1. 前提と規約(アカウント・venv・主要 ID)

- **目的**: 正しいアカウント・リージョン・ツールで作業を始め、主要リソース ID を即引きできる状態にする。
- **場所・前提**: ローカルターミナル。アカウント **350655711289** はこの端末では **`person-aws`**(IAM ユーザー `terraform_user`)。Connect 管理画面は AWS コンソールとは別 URL(下表)で、AWS コンソール → Connect → インスタンス → 「緊急アクセス用にログイン」で入る。

### 前提チェック(いつでも再実行可)

```bash
export AWS_PROFILE=person-aws
aws sts get-caller-identity        # → Account 350655711289 / user/terraform_user
aws configure get region           # → ap-northeast-1
terraform version                  # → v1.5 以上
aws --version                      # → aws-cli/2.27.x(新 API 非対応。新 API は下記 venv boto3)
```

### venv boto3 運用(新 API 用・必須)

ローカル aws CLI が古いため、**qconnect の AI エージェント系 / bedrock-agentcore / app-integrations の MCP_SERVER / connect の新 API(SP・AI_AGENT 関連)はすべて最新 boto3 を入れた venv で実行**する。既存運用は scratchpad 配下の venv(AI エージェント版上げスクリプト `scratchpad/apply_and_publish_agent_vNN.py` 等をここで実行)。新規に用意する場合:

```bash
# 初回のみ: 最新 boto3 の venv を作成
python3 -m venv ~/connect-poc-venv
~/connect-poc-venv/bin/pip install -U boto3 botocore
# 以後、新 API はこの python で実行(AWS_PROFILE / region は環境変数か boto3 Session で指定)
export AWS_PROFILE=person-aws AWS_DEFAULT_REGION=ap-northeast-1
~/connect-poc-venv/bin/python scratchpad/apply_and_publish_agent_vNN.py
```

### 主要 ID 一覧(この PoC の固定値)

> partial(`…`)表記は根拠ドキュメントが省略形しか持たないもの。名前(name)は検証済み。実 ID は §9 のライブ照会で確定する。

| リソース | 名前 | ID / 値 | 管理 |
|---|---|---|---|
| Connect インスタンス | amazon-connect-poc-350655711289 | `813195c2-d918-4568-804a-be9ee1413b17` | Terraform |
| Connect 管理画面 URL | — | `https://amazon-connect-poc-350655711289.my.connect.aws` | — |
| QiC アシスタント(ドメイン) | amazon-connect-poc-assistant | `39192a4e-2f38-436a-b26d-9c5733915323` | boto3 |
| QiC AI エージェント | poc-self-service(ORCHESTRATION・ja_JP) | `43ffe7aa-…`(現行デフォルト **v13**) | boto3 |
| カスタム AI プロンプト | poc-self-service-orchestration-claude(Claude Sonnet 4.5) | `600084be-…`(4.6 検証版は `2489f1ca-…:1`・欠番 v12) | boto3 |
| ナレッジベース | faq-s3-kb(EXTERNAL・S3 連携) | `3c1f00ff-7d57-47ee-b037-f790f8d3f73e` | boto3 |
| セキュリティプロファイル | poc-ai-agent | `b7530f02-…` | boto3 |
| AgentCore Gateway | amazon-connect-poc-mcp-bmuhek7jll | endpoint: `https://amazon-connect-poc-mcp-bmuhek7jll.gateway.bedrock-agentcore.ap-northeast-1.amazonaws.com/mcp` | Terraform + tfvars |
| app-integrations application(MCP_SERVER) | — | `e4414ba1-ccf1-47ff-adc1-2c5851493018`(Namespace=Gateway ID 必須) | boto3 |
| Lex V2 ボット | poc-selfservice-bot | botId `FCXLJXQJRZ` / alias `live` `D0ZBE2JO8B`(→ version 3)/ ロケール ja_JP + en_US / intent `AMAZON.QInConnectIntent` | boto3 |
| フロー: チャット入口 | poc-selfservice-entry | `b30a4c8e-3bf7-4fb1-935d-6ee58c90681e` | Terraform |
| フロー: 音声・入居者 | poc-voice-entry | `d02170e2-1ea6-47fb-85cf-aad29ca85264` | Terraform |
| フロー: 音声・仲介 | poc-voice-broker-entry | `a045c6d5-899c-4826-aa0d-7c1053950d74` | Terraform |
| 電話番号: 入居者(音声) | +1 402-810-7536 → poc-voice-entry | PhoneNumberId `52f1f8c9-2745-4a21-b947-a245818f8d98` | API(TF 管理外) |
| 電話番号: 仲介(未配線) | +1 347-758-5073 → poc-voice-broker-entry(配線待ち) | PhoneNumberId `a779e989-7a7b-4585-b11f-25058153b22e` | API(TF 管理外) |
| Secrets Manager(SF JWT) | connect-poc/salesforce-jwt | — | Terraform |
| Lambda | mcp-server / faq-sync / qic-session-data | — | Terraform |
| MCP ツール(10 種) | identify / unit-availability / create-case / send-doc / rent-status / property-rule / viewing-slots / create-viewing / faq-search / sms-otp(スタブ) | `aws/lambda/mcp-server/tool-schema.json` | — |

- **完了確認**: 前提チェック 4 コマンドが期待どおり。ID を使う操作の前に上表と実リソースが一致すること(§9 の照会で確認)。
- **不明時の調べ方**: partial ID の実値は §9 の boto3 照会(`get_assistant` / `get_ai_agent` / `list_security_profiles` / `list_contact_flows` / `list_phone_numbers_v2`)で確定。AccessDenied はプロファイル間違い(§8)。

---

## §2. agentic voice(音声)— サマリ

- **目的**: 音声経路のレイテンシ改善(発話終了 → 応答開始でツールなしターン 2 秒台目標)。チャット経路・QiC AI エージェント・MCP ツール・Escalate ルーティングは無変更で再利用。
- **場所・前提**: Connect コンソール(**Connect Customer 有効化はコンソールのみ・API 不可**)+ `aws/connect/*.json` → `aws/terraform`(flows.tf が `file()` 参照)+ Lex は boto3。
- **実行(要点。全手順は [references/agentic-voice.md](references/agentic-voice.md)):**
  - **Set Voice の確定値**(2026-08-10 実機確定): agentic voice 化は新フィールドではなく既存 `UpdateContactTextToSpeechVoice` の値違い。フロー JSON を下記へ書き換えて `terraform apply`:

    ```json
    { "Type": "UpdateContactTextToSpeechVoice",
      "Parameters": { "TextToSpeechVoice": "AIKO", "TextToSpeechEngine": "connect:agentic" } }
    ```

    - ボイス名は**大文字** `AIKO` / `REN` / `YUMIKO`(日本語ボイス)。エンジン値 `connect:agentic` は公式 docs 未掲載。
    - `UpdateContactData { "LanguageCode": "ja-JP" }` は agentic voice でも**必須**(非 multilingual 日本語ボイス要件)。
    - 前提: インスタンスで **Connect Customer(次世代)有効**($0.038/分 = ユーザー承認事項)。
    - 現況: `poc-voice-broker-entry` は AIKO/connect:agentic に**変更済み・公開済み・repo JSON 反映済み**(plan No changes)。`poc-voice-entry` は現状 **Kazuha / Neural** のまま。
  - **Lex STT Advanced 化**: `lexv2-models update_bot_locale` の `speechRecognitionSettings.speechModelPreference='Advanced'`(**置換系 API のため現行値=voiceSettings 等を全再指定**)→ `build_bot_locale` → `create_bot_version` → `update_bot_alias`。
  - **EOT 調整**(Lex セッション属性): `x-amz-lex:audio:end-confidence-threshold`(0.5–0.9・既定 0.7)/ `x-amz-lex:audio:end-timeout-ms`(500–10000・既定 640ms)/ `x-amz-lex:audio:allow-interrupt`(バージイン)。
- **完了確認**: 変更後フローを export 保存 → `terraform plan` No changes / チャット回帰 6/6(§7)+ 実機架電で応答開始 2 秒台。
- **不明時の調べ方**: 未知の音声パラメータは §9 の「コンソール 1 回操作 → `describe-contact-flow` export で確定」(`connect:agentic` はこの方法で判明)。

---

## §3. AI エージェント版上げ(QiC)— instruction/ツール変更の公開

- **目的**: AI エージェント(`poc-self-service`)の挙動変更を、ツール実行破壊(「システムエラー」化)なしに新バージョンとして発行する。
- **場所・前提**: scratchpad venv の boto3(qconnect / connect 新 API。aws CLI 不可)。参考実装 `scratchpad/apply_and_publish_agent_v11.py`。**§4 → §5 とセットで実施**(公開だけでは反映されない)。
- **実行(boto3・qconnect クライアント):**
  1. `update_ai_prompt` — カスタムプロンプトの下書き(latest)を更新 → `create_ai_prompt_version` で新版発行。
  2. `update_ai_agent` — AI エージェント下書き(latest)に instruction / ツール定義を適用。
  3. `create_ai_agent_version` — 新バージョン `:N` を発行(戻り値の versionNumber を控える)。
  4. → **必ず §4(SP 再関連付け)→ §5(デフォルト差替)へ**。

  ```python
  # 概略(qconnect クライアント。exact kwarg 形状は §9 の service model / 既存スクリプトで確定)
  qc = boto3.client("qconnect", region_name="ap-northeast-1")
  qc.update_ai_prompt(assistantId=ASSISTANT_ID, aiPromptId=PROMPT_ID, ...)          # 下書き更新
  pv = qc.create_ai_prompt_version(assistantId=ASSISTANT_ID, aiPromptId=PROMPT_ID)  # → :M
  qc.update_ai_agent(assistantId=ASSISTANT_ID, aiAgentId=AGENT_ID, configuration={...})
  av = qc.create_ai_agent_version(assistantId=ASSISTANT_ID, aiAgentId=AGENT_ID)     # → :N
  ```

### 【重要な既知制約】update_ai_agent のツール定義ペイロード

- **MCP ツール**は `inputSchema` / `outputSchema` / `annotations` / `title` / `description` を**除去して送る**(サーバがゲートウェイから導出するため、送ると拒否される)。ツール参照は名前・namespace 等の最小情報のみ。
- **RETURN_TO_CONTROL ツール**(Complete / Escalate)は**全フィールドを維持**して送る(MCP と扱いが逆)。
- **カスタム変数 `{{$.Custom.*}}`**(例: `{{$.Custom.callerPhoneNumber}}`)は instruction 本文で**各 1 回のみ**(同じ変数を重複記載すると拒否される)。
- 応答は **`<message>` タグ必須**(囲まれていないと顧客に表示されない)。

- **完了確認**: `create_ai_agent_version` が新 `:N` を返す。**この時点ではまだ本番反映されていない**(§4・§5 未実施)。
- **不明時の調べ方**: exact リクエスト形状は §9 の botocore service model(`qconnect` の `service-2.json`)を grep + 既存 `apply_and_publish_agent_v11.py` を雛形に。拒否エラーはまず上記 3 制約を疑う。

---

## §4. SP 再関連付け(必須・忘れると MCP がシステムエラー)

- **目的**: 新バージョンの AI エージェントに MCP ツール実行と KB 検索を許可する。**新版公開後・デフォルト差替の前に必ず実施**。未関連付けだとツール実行が「システムエラー」→ エスカレーションになる(Gateway メトリクスで tools/call 0 件・認証成功 = Connect 送出前ブロック、と特定できる)。
- **場所・前提**: scratchpad venv の boto3(connect 新 API)。SP = `poc-ai-agent`(`b7530f02-…`)。
- **実行**:
  - **バージョン付き ARN へ関連付け**(バージョン付きだけが有効):

    ```
    connect associate-security-profiles
      EntityType = AI_AGENT
      EntityArn  = arn:aws:wisdom:ap-northeast-1:350655711289:ai-agent/39192a4e-…/43ffe7aa-…:<新版 N>
      SecurityProfile = poc-ai-agent(b7530f02-…)
    ```

    - 形式: `…:ai-agent/<assistantId 39192a4e-…>/<aiAgentId 43ffe7aa-…>:<N>`。
  - **SP の Applications にツールを追加する場合**(新 MCP ツール追加時)は `update-security-profile` を使い、**各エントリに `Type: "MCP"` が必須**(aws CLI が古く不可 → **boto3 必須**)。詳細は §6。
- **完了確認**: 版上げ後の実チャットで MCP ツールの実データ応答(例: 空室照会)が返る。「システムエラー」なら関連付け先 ARN のバージョンを疑う(§8)。
- **不明時の調べ方**: `associate-security-profiles` / `update-security-profile` の exact kwarg は §9 の service model(`connect`)で確認。ARN の assistantId/aiAgentId は §1 の表 + `get_ai_agent`。

---

## §5. デフォルト差替と確認・ロールバック

- **目的**: self-service の実行エージェントを新バージョン `:N` へ切り替え、確実に反映を確認する。
- **場所・前提**: scratchpad venv boto3(qconnect)。**§4 完了後に実施**。
- **実行**:

  ```python
  qc.update_assistant_ai_agent(
      assistantId=ASSISTANT_ID,
      aiAgentType="ORCHESTRATION",
      configuration={"aiAgentId": f"{AGENT_ID}:{N}"},   # バージョン付き
      # orchestratorUseCase="Connect.SelfService"（self-service 実行系はこのユースケースが正）
  )
  ```

- **確認は `orchestratorConfigurationList`(orchestratorUseCase=Connect.SelfService)を見る**。
  - ⚠ `get_assistant` の `aiAgentConfiguration.ORCHESTRATION` に見える `539eb230:1`(SYSTEM ConnectAssistant)は**汎用表示で判定に使えない**。
  - 最新版の直接確認は `get_ai_agent(f"{AGENT_ID}:{N}")`(**`list_ai_agent_versions` は最新が欠けることがある**ため版番号指定が確実)。
- **ロールバック**: `update_assistant_ai_agent` を旧版 `:N-1` に戻す **1 コマンド**(SP は旧版にも関連付け済みなのでそのまま有効)。
- **完了確認**: `get_assistant` → `orchestratorConfigurationList` の Connect.SelfService が `…:N` / 実チャットで MCP 実データ応答 / 回帰 6/6(§7)。音声関連変更なら実機架電も。
- **不明時の調べ方**: 反映されない場合は「見ている設定が SYSTEM 表示側」を疑い、必ず `orchestratorConfigurationList` を確認。exact 形状は §9 の service model。

---

## §6. MCP 登録(Gateway 経由)— サマリ

- **目的**: Lambda(mcp-server)の MCP ツールを Connect の AI エージェントから呼べるようにする。サードパーティ MCP ツールは **AgentCore Gateway 経由で Connect に登録**が公式方式。
- **場所・前提**: Gateway 本体は `aws/terraform/agentcore.tf`(apply)。Connect への登録・SP 更新は scratchpad venv boto3。
- **実行(要点。全手順は [references/mcp-gateway.md](references/mcp-gateway.md)):**
  - 新ツール追加時は **3 箇所を揃える**: ① `aws/lambda/mcp-server/tool-schema.json`(現行 **10 ツール**)→ Gateway target(terraform apply)② SP `poc-ai-agent` の Applications に追加(`Type:"MCP"` 必須・boto3)③ AI エージェントのツール定義(§3)。
  - Connect への登録: `app-integrations create-application`(ApplicationSourceConfig=MCP_SERVER・**Namespace は Gateway ID 必須**)→ `connect create-integration-association`(IntegrationType=APPLICATION)。application `e4414ba1-…`。
  - 制約: MCP ツール呼び出し **30 秒タイムアウト** / **1 Gateway = 1 Connect インスタンス** / Gateway の **Allowed audiences = Gateway ID**(未設定だとトークン拒否)。
  - **音声セッションデータ配線**: フロー内の `InvokeLambdaFunction` の `LambdaInvocationAttributes` で `callerPhoneNumber = $.CustomerEndpoint.Address`(必要なら `channelMode`)を **qic-session-data** Lambda に渡し、`UpdateSessionData`(namespace=Custom)へ登録。AI プロンプトが `{{$.Custom.callerPhoneNumber}}` で参照。
- **完了確認**: `get_gateway` / `get_gateway_target` が READY・ツール定義が tool-schema.json 10 種と一致 / `list_integration_associations` に WISDOM_ASSISTANT / WISDOM_KNOWLEDGE_BASE / APPLICATION の 3 種。
- **不明時の調べ方**: ツールが呼ばれない時は Gateway メトリクスの tools/call 到達可否で切り分け(§9 ④)。

---

## §7. 検証(回帰ハーネス・音声)

- **目的**: AI エージェント・フロー・ツール変更後の退行を実弾チャットで検出する。
- **場所・前提**: `aws/tests/chat-regression/`(専用 `.venv` 構築済み)。前提: person-aws 認証 + sf org alias `connect-poc`。カタログ `docs/test-catalog/chat-regression.md`。
- **実行**:

  ```bash
  export AWS_PROFILE=person-aws
  cd /Users/t.hirai/develop/amazon-connect-poc/aws/tests/chat-regression
  .venv/bin/python run_regression.py
  ```

  - 6 シナリオ: `faq-rent` / `unit-availability` / `viewing-slots` / `create-case`(3 ターン起票)/ `escalate-repair` / `escalate-accounting`。**基準は ALL PASS**。
  - create-case のテスト Case はハーネスが SOQL で特定して必ず削除(実在 Case と番号一致時は削除せず FAIL 報告する安全設計)。
- **音声の合否**:
  - **チャット回帰でタグ混入ゼロを合否に含める**: 応答本文に音声用タグが混じっていないこと。grep パターン(現状ハーネス未組込の**追加チェック**として運用):

    ```bash
    # bot 応答ログに音声タグが混入していないこと(ヒット 0 が合格)
    grep -nE '</?(speed|spell|break|emotion|volume)>' aws/tests/chat-regression/logs/*.log
    ```

    混入する場合はプロンプトの proactive タグ命令が原因(§8)。
  - **音声実弾は実機架電**: `Test & Simulate` の observe は英語のみ対応で日本語 AI 応答の自動判定不可 → 実機架電(検証者携帯 → +1 402-810-7536)で確認。シナリオ例: 空室照会(要約先出し)/ ゴミ出しルール(発信者番号 identify)/ 内見予約(空き枠のみ案内)。
- **完了確認**: 回帰 6/6 ALL PASS + 音声タグ grep 0 ヒット + `node --test aws/lambda/**/*.test.mjs` 全 PASS + `terraform plan` No changes。
- **不明時の調べ方**: シナリオ定義は `scenarios.json`、判定は README。FAIL 時は contact ID を控え、Gateway メトリクス・CW Logs で切り分け(§8・§9 ④)。

---

## §8. トラブルシュート早見表

| 症状 | 原因 / 対処 |
|---|---|
| AI のツール実行が「システムエラー」→ エスカレーション | **新版に SP 未関連付け**が最頻。`associate-security-profiles`(EntityType=AI_AGENT)を**バージョン付き ARN**へ再実行(§4)。切り分け: Gateway メトリクス tools/call 0 件 + 認証成功 = Connect 送出前ブロック |
| `update-security-profile` で Applications 更新が失敗 | 各エントリに **`Type:"MCP"` 必須**。aws CLI が古く不可 → **boto3 で実行**(§6) |
| チャットに音声タグ混入(`<speed>` 等) | プロンプトの proactive タグ命令が原因。チャット用と音声用の出力整形を分離。回帰 grep(§7)で検出 |
| `describe-contact-flow` が旧値を返す | 公開前の**下書き**を見ている。フローを**公開してから再 export**(§2・§9 ②) |
| AI agent の応答が顧客に表示されない | オーケストレーション応答が **`<message>` タグで囲まれていない**(§3) |
| MCP ツールがタイムアウト | **30 秒制限**。Lambda 側処理(SF API 込み)を 30 秒以内に(Lambda timeout 25 秒・読み取り系 fetch 9 秒 + 1 回再試行済み) |
| MCP ツール呼び出しがトークン拒否 | Gateway の **Allowed audiences に Gateway ID 未設定**(§6) |
| Lex ブロックが即エラー(`Amazon Lex needs active session for Q In Connect`) | Get customer input で **`x-amz-lex:q-in-connect:session-arn` = `$.Wisdom.SessionArn`** を渡していない |
| Lex がエラー(直接 recognize-text は成功) | ① 言語未設定だと Connect は **en_US** で呼ぶ → alias で en_US も有効化 or 音声フローの ja-JP 設定(§2)② ボットバージョンは roleArn をスナップショット → 実行ロール変更後は新版 + alias 付け替え |
| `AMAZON.QinConnectIntent` が Unknown parent intent | 正表記は **`AMAZON.QInConnectIntent`**(In の I が大文字) |
| 音声で AI が話題を決め打ち / 読み上げ途切れ | **相槌バージイン**(TTS 読み上げ中の「うんうん」で中断 → AI が確認完了と解釈)。v10 instruction 対策済み。再発は contact ID で Gateway メトリクス・応答照合 |
| 受付番号がカタカナ読み | Sonnet 4.6 系(v12)で確認された退行。切替時は「受付番号は英数字表記」をプロンプト追記して再検証 |
| 権限不足(AccessDenied)qconnect/KB/agentcore 系 | terraform_user インラインは 2048 字上限到達 → **IAM グループ `connect-poc-qconnect-kb` へ追記** |
| 新 API が aws CLI で「操作が存在しない」 | ローカル CLI が古い。**scratchpad venv の boto3 で実行**(§1) |
| terraform apply が AccessDenied | 実行プロファイル確認: `aws sts get-caller-identity`(§1) |

---

## §9. 不明時の調べ方(新 API・未知パラメータ)【明記必須】

**大前提: 公式 docs に載っていない値がある前提で、コンソール操作 → export で確定する。**(agentic voice の `connect:agentic` はこの方法で判明した実例)

1. **service model を grep**(形状確認): venv boto3 の botocore に同梱される `service-2.json` を検索し、API の入出力形状・enum・必須項目を確認する。

   ```bash
   # 例: qconnect / connect のサービスモデルの所在と形状確認
   ~/connect-poc-venv/bin/python -c "import botocore, os; print(os.path.dirname(botocore.__file__))"
   #   → <path>/data/qconnect/<version>/service-2.json をエディタ/grep で開く
   grep -o '"[A-Za-z]*AiAgent[A-Za-z]*"' <path>/data/qconnect/*/service-2.json | sort -u
   ```

2. **コンソールで 1 度操作 → `describe-*` で export**(実パラメータ名を確定): GUI で 1 回だけ設定し、`describe-contact-flow` 等でエクスポートして実キー・実値を読み取る。**必ず公開してから export**(下書きは旧値を返す)。フローは `aws/connect/<フロー名>.json` に保存。

   ```bash
   aws connect describe-contact-flow \
     --instance-id 813195c2-d918-4568-804a-be9ee1413b17 \
     --contact-flow-id <FlowId> --region ap-northeast-1 \
     --query 'ContactFlow.Content' --output text | python3 -m json.tool
   ```

3. **AWS 公式 docs / What's New を WebFetch**: 機能提供状況・パラメータ・リージョン対応を一次情報で確認(出典一覧は runbook §4-8 / voice-latency-aws-deep-dive §8)。

4. **AgentCore Gateway のメトリクスで切り分け**: ツールが呼ばれない/システムエラー時は Gateway の `tools/call` 到達可否・Latency / TargetExecutionTime で「Gateway オーバーヘッド vs ツール実体 vs Connect 送出前ブロック」を分離特定する。

### partial ID をライブで確定する照会(boto3)

```python
# venv boto3。AWS_PROFILE=person-aws / region=ap-northeast-1
ASSISTANT_ID = "39192a4e-2f38-436a-b26d-9c5733915323"
qc = boto3.client("qconnect", region_name="ap-northeast-1")
qc.get_assistant(assistantId=ASSISTANT_ID)               # orchestratorConfigurationList で現行版 :N
qc.get_ai_agent(assistantId=ASSISTANT_ID, aiAgentId="<43ffe7aa-…>:13")  # ツール定義の確認
# SP / フロー / 番号は connect クライアント
cn = boto3.client("connect", region_name="ap-northeast-1")
cn.list_security_profiles(InstanceId="813195c2-d918-4568-804a-be9ee1413b17")  # poc-ai-agent の実 ID
cn.list_contact_flows(InstanceId="813195c2-d918-4568-804a-be9ee1413b17")
cn.list_phone_numbers_v2(TargetArn="arn:aws:connect:ap-northeast-1:350655711289:instance/813195c2-d918-4568-804a-be9ee1413b17")
```

---

## 参照

- [references/agentic-voice.md](references/agentic-voice.md) — §2 の全手順(Connect Customer 有効化・Set Voice・Lex STT Advanced・EOT・filler audio・実施 9 ステップ)
- [references/mcp-gateway.md](references/mcp-gateway.md) — §6 の全手順(tool-schema 10 ツール・Gateway target・app-integrations MCP_SERVER・SP Applications・セッションデータ配線)
- 根拠ドキュメント: `docs/PROJECT-STATE.md`(§3-4)/ `docs/runbook/aws-phase0-setup.md`(§2 構築・§4 運用)/ `docs/draft/voice-latency-aws-deep-dive.md`(§4・§7)/ `docs/draft/bot-architecture-2026.md`(設計の正)
- 関連スキル: `terraform` / `salesforce-cli` / `salesforce-development` / `salesforce-e2e-testing`

# AWS Phase 0/1 セットアップ Runbook(Amazon Connect ボット PoC)

- 対象: 管理者(AWS アカウント所有者)
- 設計の正: [`docs/draft/bot-architecture-2026.md`](../draft/bot-architecture-2026.md)(承認済み rev.4)/ 現在地の正: [`docs/PROJECT-STATE.md`](../PROJECT-STATE.md)
- リージョン: **ap-northeast-1(東京)** / アカウント: **350655711289**(プロファイル `person-aws`)
- 最終更新: **2026-08-09(全面改訂)** — 現在地ステータス化 + 残作業を「目的 → 場所 → 実行 → 完了確認」の 4 点セットで記載

> **このドキュメントの読み方**
> - **§0**: いま何が終わっていて、何が残っているか(1 分で把握)
> - **§1**: あなた(ユーザー)がコンソールでやること — **実質 1 作業(チャット Widget 作成、約 20 分)+ 動作確認 10 分**
> - **§2**: Claude に委譲する残作業(依頼するだけで OK)
> - **§3**: Phase 1 の完了判定
> - **付録 §A〜§L**: 実施済み手順の記録と、本番移行(050 番号 KYC)・撤収(destroy)時に必要な手順。**普段は読まなくてよい**

---

## 0. 現在地(2026-08-09 総合検証済み)

### 0-1. 実施済み ✅(全項目 検証 PASS — 検証の詳細は付録 §A)

| 状態 | 項目 | 内容 |
|---|---|---|
| ✅ | Terraform 基盤 | 26+α リソース apply 済み。`terraform plan` = **No changes(ドリフトなし)** |
| ✅ | Connect インスタンス | `813195c2-d918-4568-804a-be9ee1413b17` ACTIVE(alias: `amazon-connect-poc-350655711289`)+ 営業時間 + キュー 5 本 |
| ✅ | 電話番号 | 米国番号 **+1 402-810-7536** 取得済み(PoC 検証用。$0.06/日。フロー紐付けは残作業 §2-3) |
| ✅ | Salesforce JWT 認証 | Connected App `ConnectPoc_JWT` + Secrets Manager 投入済み。Lambda からの実弾呼び出し成功 |
| ✅ | Lambda mcp-server | MCP ツール 5 種(identify / unit-availability / create-case / send-doc / sms-otp)。identify・unit-availability・create-case は Salesforce 実 org への実弾検証 PASS |
| ✅ | Lambda faq-sync | Faq__c → S3 同期稼働(`.txt` 出力修正済み・synced 3 / S3 は `faq/*.txt` 3 件のみ) |
| ✅ | AgentCore Gateway | `amazon-connect-poc-mcp-bmuhek7jll` READY・target READY・MCP ツール 5 種登録一致 |
| ✅ | Connect 統合関連付け | WISDOM_ASSISTANT / WISDOM_KNOWLEDGE_BASE / APPLICATION(MCP サーバ)の 3 種すべて存在 |
| ✅ | Q in Connect | アシスタント `39192a4e-…` / AI エージェント `poc-self-service` **v2 がデフォルト**(ツール 8 種 = Complete / Escalate / Retrieve + MCP 5 種。create_case のみ実行前ユーザー確認あり) |
| ✅ | ナレッジベース | `faq-s3-kb` FAQ 3 件 ACTIVE(修繕 / 家賃 / 物確・内見)。`query_assistant("家賃の支払日と支払方法")` で家賃 FAQ が最上位ヒット(score 0.713) |
| ✅ | テスト・セキュリティ | node --test **76/76 PASS** / mcp-server 全ログのシークレット走査 **0 ヒット** |

### 0-2. 残作業(これだけやれば Phase 1 完了)

| # | 担当 | 作業 | 所要 | 手順 |
|---|---|---|---|---|
| 1 | **Claude** | ~~入口フロー作成(Q in Connect ブロック配置)~~ **✅ 完了(2026-08-09)** | — | §2-1 |
| 2 | **ユーザー** | ~~チャット Widget 作成~~ **✅ 完了(2026-08-09。検証ページ http://localhost:8080/widget-test.html)** | — | §1-1 |
| 2b | **Claude** | ~~AI エージェントへのセキュリティプロファイル割当~~ **✅ CLI で完了(2026-08-09)**: `poc-ai-agent` プロファイル(Wisdom.View + MCP ツール 5 種許可)を AI_AGENT へ関連付け。**ツール実行の実チャット検証済み(空室情報の実データ応答)** | — | 付録 §A |
| 3 | **Claude** | 回帰テスト(会話テストで FAQ 回答・ツール呼び出し確認) | 依頼のみ | §2-2 |
| 4 | **ユーザー** | 動作確認(テストチャットで AI 応答を見る) | 約 10 分 | §1-2 |
| 5 | ユーザー(任意) | Customer authentication 用 Cognito(チャット本人確認を使う場合のみ) | 約 40 分 | §1-3 |
| 6 | Claude(任意) | 米国番号へのフロー紐付け(電話検証 = Phase 2 先行) | 依頼のみ | §2-3 |

> **残りは #3(Claude・回帰テスト)→ #4(ユーザー・動作確認 10 分)のみ**。
> ⚠ 運用注意: AI エージェントの新バージョン(v3 以降)を公開したら、`connect associate-security-profiles`(EntityType=AI_AGENT)を新バージョン ARN にも実行すること(バージョン付き ARN への関連付けが有効)。

---

## 1. ユーザー作業(コンソール操作)

### 1-0. 前提: Connect 管理画面への入り方(緊急アクセス)

Connect の「管理画面」は AWS コンソールとは別物で、専用 URL(**https://amazon-connect-poc-350655711289.my.connect.aws**)にあります。今回のインスタンスは Terraform/CLI で構築したため**管理画面のログインユーザーをまだ作っていません**。そのため **AWS コンソール経由の「緊急アクセス」でログイン**します(admin 権限で入れる正規の方法です)。

1. AWS コンソールに `person-aws`(アカウント 350655711289)でログイン
2. <https://ap-northeast-1.console.aws.amazon.com/connect/v2/app/instances?region=ap-northeast-1> を開く(サービス検索で「Amazon Connect」でも可)
3. インスタンスエイリアス **`amazon-connect-poc-350655711289`** をクリック
4. 画面右上の **「緊急アクセス用にログイン(Log in for emergency access)」** をクリック
5. 別タブで管理画面(`https://amazon-connect-poc-350655711289.my.connect.aws`)が管理者権限で開けば成功

以降の §1-1〜§1-3 はすべてこの管理画面(または AWS コンソール)での作業です。

### 1-1. チャット Widget 作成 【必須 / 約 20 分】

- **目的(なぜ)**: チャットボットの「入口」を作る。Widget は Web ページに貼る埋め込みチャット窓で、これがないと顧客(入居者・仲介業者)がボットに話しかける手段がない。**この作業はコンソールでしか実施できない**(API 非対応)ため、ユーザー作業として残っている
- **場所(どこ)**: Connect 管理画面(§1-0 で開いたもの)→ 左メニュー **「チャネル(Channels)」→「コミュニケーションウィジェット(Communications widgets)」**
- **実行(何をする)**:
  1. **「ウィジェットを追加(Add widget)」** をクリック
  2. 名前: `poc-chat-widget`(説明は任意)
  3. チャネル: **チャット**を有効化し、コンタクトフローに **`poc-selfservice-entry`** を選択(**§2-1 で作成・公開済み(2026-08-09)**。ACTIVE / PUBLISHED のため選択肢に表示される。暫定フローでの仮置きは不要)
  4. デザインカスタマイズ(色・文言)はデフォルトのまま「次へ」
  5. **ドメイン許可リスト**: Widget を貼るテストページのドメインを **HTTPS で登録**(例: `https://example.classlab.co.jp`。後から追加・変更可能。未定なら仮のドメインで OK — 登録ドメイン以外では Widget が表示されないという安全機構)
  6. セキュリティ(JWT)の追加は **「いいえ」**(PoC では不要。本人確認は §1-3 の Customer authentication で別途)
  7. 保存 → 発行された**埋め込みスニペット(script タグ)をコピーして控える**
- **完了確認(何が見えれば OK)**:
  - ウィジェット一覧に `poc-chat-widget` が表示され、スニペットが取得できる
  - (ページに貼って確認する場合)許可ドメイン上の HTML にスニペットを貼るとチャット起動ボタンが右下に表示される

### 1-2. 動作確認: テストチャットで AI 応答を見る 【必須 / 約 10 分】

- **目的(なぜ)**: Phase 1 の成果(FAQ 自動回答 + Salesforce 連携ツール)が実際に動くことを自分の目で確認する。Widget をページに貼らなくても、管理画面内の**テストチャット**でフローと AI エージェントを検証できる
- **場所(どこ)**: Connect 管理画面 → 左メニュー **「ルーティング(Routing)」→「テストチャット(Test chat)」**(見つからない場合は画面上部の検索で「Test chat」)
- **実行(何をする)**:
  1. テスト対象のコンタクトフローに **`poc-selfservice-entry`**(§2-1 で Claude が作成)を選択
  2. チャット画面で試す(期待される挙動):
     - 「家賃の支払日を教えて」→ **FAQ(ナレッジベース)から回答**が返る
     - 「サンライズ渋谷の空室を教えて」→ **unit-availability ツール**で空室情報(101 号室など)が返る
     - 「水漏れの修理をお願いしたい」→ ケース起票の流れになり、**起票前に確認プロンプト**が出る(create_case は実行前ユーザー確認あり設定)
     - 「オペレーターに代わって」→ Escalate でフローに制御が返る
- **完了確認(何が見えれば OK)**: 上記 4 パターンで AI が日本語で応答し、エスカレーション時にフロー側に制御が戻ること。※Claude の回帰テスト(§2-2)が同内容を API でも検証するので、ここでは体感確認レベルで OK

### 1-3. (任意)Customer authentication 用 Cognito 【チャット本人確認を使う場合のみ / 約 40 分】

- **目的(なぜ)**: チャットで「どの入居者か」を確実に本人確認する仕組み(Cognito ログイン)を付ける。**PoC の基本動作には不要**(電話番号ベースの identify ツールで代替済み)なので、本人確認付きチャットを検証したくなった時だけ実施
- **場所(どこ)**: AWS コンソール → Amazon Connect → 対象インスタンス → **「アプリケーション(Applications)」→「Customer Authentication」**(+ Amazon Cognito コンソール)
- **実行(何をする)**:
  1. Cognito コンソールでユーザープールを作成。**アプリクライアントは「クライアントシークレットを生成しない」を必ず選択**(シークレット付きは Connect 非対応)。サインイン方式はメールアドレス
  2. Connect の Customer Authentication ページで **Associate User Pool** → 作成したプールを選択して Confirm
  3. §1-1 の Widget スニペット末尾に認証パラメータを追記:
     ```javascript
     amazon_connect('authenticationParameters', {
       redirectUri: '<サインイン後に戻す URL>',
       identityProvider: ''   // Cognito 管理ログインなら省略可
     });
     ```
  4. フローへの **Authenticate Customer** ブロック追加は Claude に依頼
- **完了確認(何が見えれば OK)**: Widget のテストページでサインインリンクが表示され、Cognito Hosted UI がポップアップすること

---

## 2. Claude 作業(委譲して実行)

依頼するだけで実行される作業。委譲時の完了条件・検証手順も明記済み。

### 2-1. 入口フロー作成(Q in Connect ブロック配置)【✅ 完了(2026-08-09)】

- **結果**: 入口フロー **`poc-selfservice-entry`** を Terraform(`aws/terraform/flows.tf` + `aws/connect/poc-selfservice-entry.json`)で作成・公開済み。**ACTIVE / PUBLISHED**(ID: `b30a4c8e-3bf7-4fb1-935d-6ee58c90681e`)。チャット実弾検証(start-chat-contact + WebSocket)で **AI エージェントの日本語応答とエスカレーション経路(Escalate → BasicQueue 転送)を確認済み**
- **構成**: ログ有効化 → Amazon Q in Connect(`CreateWisdomSession`)→ Get customer input(Lex V2 ボット `poc-selfservice-bot`、**セッション属性 `x-amz-lex:q-in-connect:session-arn` = `$.Wisdom.SessionArn` を必ず渡す**)→ Lex セッション属性 `Tool` で分岐(Complete → 切断 / Escalate → BasicQueue へ転送 ※総合キューが無いためデフォルトの BasicQueue を採用)
- **併せて構築(Terraform 管理外・boto3)**: Lex V2 ボット `poc-selfservice-bot`(botId `FCXLJXQJRZ` / alias `live` `D0ZBE2JO8B` → version 3 / ロケール ja_JP + en_US / `AMAZON.QInConnectIntent`)+ 実行ロール `poc-selfservice-lex-role` + Connect への bot 関連付け。会話ログは CW `/lex/poc-selfservice-bot`
- **既知の残課題(§2-2 で対応)**: AI がツール(Retrieve / MCP)を実行しようとすると「システムエラー」になりエスカレーションする。**AI エージェントにセキュリティプロファイルが未割当**なのが有力原因(割当はコンソールの AI agent 編集画面のみ。qconnect API に該当フィールドなし)。ツール不要の応答・Escalate 分岐は正常動作

### 2-1補足. 当時の作成手順(記録)

- Amazon Q in Connect ブロック(アシスタント `39192a4e-2f38-436a-b26d-9c5733915323` を指定)+ Complete / Escalate の分岐 + エスカレーション時のキュー転送という構成で起案 → agentic self-service の公式手順に従い **Lex V2 ボット(QInConnectIntent)経由**の構成に確定
- **検証済み**: `list-contact-flows` に表示 / describe-contact-flow の公開内容 = `aws/connect/poc-selfservice-entry.json`(export 保存済み)/ チャット実弾で AI 応答確認

### 2-2. 回帰テスト(会話テスト)【必須】

- **内容**: 会話テスト API で §1-2 の 4 パターン(FAQ 回答 / unit-availability / create-case 確認プロンプト / Escalate)を検証。create-case は起票後に SOQL 確認 → テストデータ削除まで実施(前回検証と同じ手順)
- **完了条件**: 4 パターン PASS + テスト Case の削除確認(COUNT()=0)

### 2-3. (任意・Phase 2 先行)米国番号へのフロー紐付け

- **内容**: `associate-phone-number-contact-flow` で +1 402-810-7536(PhoneNumberId: `52f1f8c9-2745-4a21-b947-a245818f8d98`)に入口フローを紐付け、電話(agentic voice)の疎通検証を先行する
- **留意**: 日本からこの番号への架電は国際通話(高額)。検証は CCP ソフトフォン中心で(付録 §E-4)

---

## 3. Phase 1 完了判定

以下がすべて green で **Phase 1(チャットボット)完了**:

| # | 項目 | 確認方法 | 状態 |
|---|---|---|---|
| 1 | 基盤(Terraform / Gateway / Q in Connect / KB / Lambda) | 付録 §A の検証マトリクス | ✅ 済(2026-08-09) |
| 2 | 入口フロー | §2-1 | ✅ 済(2026-08-09) |
| 3 | チャット Widget | §1-1 | 🔲 |
| 4 | 回帰テスト 4 パターン | §2-2 | 🔲 |
| 5 | ユーザー体感確認 | §1-2 | 🔲 |

完了後は `docs/PROJECT-STATE.md` を更新し、Phase 2(電話 = agentic voice)へ。050 番号の KYC 申請(付録 §D)は**本番移行判断の 1.5 ヶ月前まで**に開始する。

---
---

# 付録(実施済み手順の記録・本番移行 / 撤収時に必要な手順)

> ここから下は「過去に実施した手順の記録」と「本番移行・撤収時に必要になる手順」。日常の残作業には不要。
> 実施記録の各節には(実施済み)を付し、当時の手順を原文のまま保存している(再構築・監査・本番移行時の参照用)。

## §A. 総合検証結果(2026-08-09 実施)

Phase 1 配線の総合検証。§0-1 のステータス表の根拠。

| # | 項目 | 方法 | 結果 |
|---|---|---|---|
| 1-1 | Gateway READY + ツール 5 種 | boto3 get_gateway / get_gateway_target | **PASS** — `amazon-connect-poc-mcp-bmuhek7jll` READY、target `BNBTE3U0NP`(mcp-server)READY、inlinePayload = identify / unit-availability / create-case / send-doc / sms-otp の 5 種一致 |
| 1-2 | Connect integration associations | boto3 list_integration_associations | **PASS** — 3 種すべて存在: WISDOM_ASSISTANT(`39192a4e-…`)/ WISDOM_KNOWLEDGE_BASE(`3c1f00ff-…`)/ APPLICATION(app-integrations application `e4414ba1-ccf1-47ff-adc1-2c5851493018`) |
| 1-3 | デフォルト AI agent = v2・8 ツール | boto3 get_assistant / get_ai_agent | **PASS** — `orchestratorConfigurationList` の Connect.SelfService = `43ffe7aa-…:2`。v2 の toolConfigurations は 8 個(Complete / Escalate / Retrieve + MCP 5 種、create_case のみ isUserConfirmationRequired=true)。※汎用 ORCHESTRATION 枠はシステム既定 agent(539eb230:1)のままだが、セルフサービスは Connect.SelfService 枠が使われるため設計どおり |
| 1-4 | KB 3 件 ACTIVE + 検索ヒット | boto3 list_contents / search_content / query_assistant | **PASS** — 3 件 ACTIVE(title = Faq__c レコード ID、本文確認済み: 修繕 / 家賃 / 物確・内見)。search_content(NAME)各 1 ヒット。※content name は MD5 ハッシュのため NAME='家賃' 検索は構造上不可 → `query_assistant("家賃の支払日と支払方法")` で代替し 3 件ヒット、**最上位が家賃 FAQ(score 0.713)** |
| 2-1 | identify 実弾 | Lambda invoke + clientContext(`mcp-server___identify`) | **PASS** — `+819010011001` → success, callerType=**broker**(高橋 営業 / 駅前不動産仲介株式会社) |
| 2-2 | unit-availability 実弾 | 同上 | **PASS** — 「サンライズ渋谷」found=true、物件情報 + 6 部屋(101 が空室 isAvailable=true、賃料等の募集詳細あり) |
| 2-3 | create-case 実弾 → SOQL → 削除 | Lambda invoke → sf data query → sf data delete | **PASS** — Case `500fj0000245yxuAAA` / 受付番号 `R20260809-00001213` 起票 → SOQL で RecordType=Other・ConnectContactId__c・ReceiptNumber__c を確認 → **削除済み(削除後 COUNT()=0 確認)** |
| 3-1 | S3 faq/ が .txt のみ | aws s3 ls --recursive | **PASS** — バケット全体で 3 オブジェクトのみ、すべて `faq/<FaqId>.txt`(.md なし) |
| 3-2 | faq-sync invoke 済み | CloudWatch Logs 実読 | **PASS** — 最新実行 2026-08-09 04:14 JST `faq-sync completed: {"fetched":3,"synced":3,"skipped":0,"deleted":0}`。S3 タイムスタンプ(04:14:52)と一致。コードも `.txt` 出力(`KB_KEY_EXTENSION=".txt"`)に修正済み・修正版デプロイ済み |
| 4-1 | node --test 全 PASS | 5 ファイル明示列挙で実行 | **PASS** — 76 tests / 76 pass / 0 fail |
| 4-2 | terraform plan | `-detailed-exitcode` | **PASS** — exit 0 = **No changes**(ドリフトなし) |
| 5 | mcp-server ログのシークレット走査 | 全 32 イベントをパターン走査 | **PASS** — PEM 秘密鍵 / JWT / Bearer / SF セッション ID / access_token / client_secret / assertion / AKIA / SecretString いずれも 0 ヒット |

IAM 変更(検証時): `query_assistant` 実行に `wisdom:QueryAssistant` が不足 → IAM グループ **`connect-poc-qconnect-kb`** のインラインポリシー(QConnectWisdomKb ステートメント)へ追記(1730 → 1754 字。5120 字枠内)。

## §B. 設計フィードバック(Web 調査で判明した設計前提との差分・2026-08-08)

| # | 設計・PROJECT-STATE の前提 | 公式ドキュメントの事実 | 影響 |
|---|---|---|---|
| 1 | 050 番号取得リードタイム「数日〜週」 | **通常 2〜6 週間、最大 60 日**([number-request](https://docs.aws.amazon.com/connect/latest/adminguide/number-request.html))。期日がある場合はサポートケースに明記せよとの記載あり | クリティカルパスが想定より長い。→ **PoC は米国番号のみで実施と決定(2026-08-09)**。050 KYC は本番移行判断時まで保留(§D) |
| 2 | agentic voice 東京提供 | **確認**: 公式リージョン表に Asia Pacific (Tokyo) 記載あり([regions](https://docs.aws.amazon.com/connect/latest/adminguide/regions.html#gv_region)) | 差分なし |
| 3 | Customer authentication(Cognito・チャット)東京提供 | **確認**: 東京提供あり。Cognito 自体の従量課金は別途(無料枠内で収まる規模) | 差分なし |
| 4 | KYC 書類「法人 3 点」 | **確認**: 登記書類・代表者身分証・住所証明の 3 点。**すべて発行 6 ヶ月以内**、ZIP 1 ファイルにまとめる | 差分なし(発行 6 ヶ月以内の条件に注意) |
| 5 | AI agents に Bedrock モデルアクセス許可が必要か(未確認だった) | **不要**。agentic self-service のセットアップ手順に Bedrock コンソールでのモデルアクセス有効化手順は存在しない。AI は Connect Customer 料金に込みでマネージド提供 | Phase 0 では Bedrock 操作不要。FAQ ナレッジは S3 同期 → Connect 側 KB 接続で対応(構築済み) |
| 6 | MCP サーバは Lambda 直結を想定 | サードパーティ MCP ツールは **AgentCore Gateway 経由で Connect に登録**する方式([ai-agent-mcp-tools](https://docs.aws.amazon.com/connect/latest/adminguide/ai-agent-mcp-tools.html))。MCP ツール呼び出しは **30 秒タイムアウト** | Terraform に AgentCore Gateway を織り込み(構築済み・§A 1-1) |
| 7 | Phase 2(電話)は 050 の KYC 承認待ちが開始条件 | 米国番号は **KYC 書類不要・即時取得可**で、東京インスタンスからも取得できる(§E) | 米国番号先行で検証と決定(2026-08-09)→ **取得済み +1 402-810-7536** |

## §C. 前提条件チェックリスト(実施済み)

> **プロファイル前提(2026-08-09 決定)**: 本 PoC のアカウント **350655711289** は、この端末では **`person-aws`** プロファイル(IAM ユーザー `terraform_user`)。すべての aws コマンドは `export AWS_PROFILE=person-aws` を前置。Terraform は `providers.tf` の `aws_profile` 変数(デフォルト `person-aws`)で自動的にこのプロファイルを使う。

| # | 項目 | 確認コマンド / 方法 | 期待結果 |
|---|---|---|---|
| 1 | AWS アカウント(本 PoC 用) | AWS コンソールにログイン | 請求先が意図したアカウント |
| 2 | 管理者権限 | `aws sts get-caller-identity` | Account 350655711289 / user/terraform_user |
| 3 | AWS CLI v2 | `aws --version` | `aws-cli/2.x`(※ローカル CLI が古く、新 API は scratchpad venv の boto3 で実行する運用) |
| 4 | デフォルトリージョン | `aws configure get region` | `ap-northeast-1` |
| 5 | Terraform CLI | `terraform version` | v1.5 以上 |

```bash
export AWS_PROFILE=person-aws
aws sts get-caller-identity        # → Account 350655711289 / user/terraform_user
aws configure get region           # → ap-northeast-1
terraform version
```

## §D. 日本 050 番号の KYC 申請手順(本番移行時に実施)

> **状態**: **保留中(2026-08-09 決定)** — PoC は米国番号のみで実施。**本番 Go 判断の 1.5 ヶ月前までに申請開始**すること(リードタイム: 通常 2〜6 週間・最大 60 日)。

### D-1. 必要書類(法人・050 番号)

出典: [phone-number-requirements — Japan (JP)](https://docs.aws.amazon.com/connect/latest/adminguide/phone-number-requirements.html#japan-requirements)

+81 50 番号は全リージョンのインスタンスから取得可(東京 OK)。法人は以下 **3 点**を **1 つの ZIP** にまとめて提出:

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

所要: 書類収集 1〜3 日(登記事項証明書はオンライン申請可)+ ZIP 化 10 分。

### D-2. サポートケース起票

出典: [number-request](https://docs.aws.amazon.com/connect/latest/adminguide/number-request.html) / 所要: 起票 20 分 + 審査 2〜6 週間

1. [AWS サポート — Connect (Number Management) 事前入力フォーム](https://console.aws.amazon.com/support/home#/case/create?issueType=customer-service&serviceCode=service-connect-number-management) を開く(AWS ログイン必須)
2. **Service**: Connect (Number Management) / **Category**: Special Phone Number Request を確認
3. Severity を選択 → **Additional information** で件名・本文を入力(下記テンプレート)
4. **Contact us** タブで希望言語(日本語可)と連絡方法を選び **Submit**
5. **重要: この時点で書類は添付しない**(個人情報を含む書類のケース添付は禁止)。AWS 審査後に**セキュアな S3 アップロードリンク**が案内されるので、そこへ D-1 の ZIP を提出する
6. 承認後、リクエストした番号数分が Connect コンソールの電話番号取得画面に表示される → D-3 で紐付け

ケース本文テンプレート(コピペして `<>` を置換):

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

完了確認: ケース ID が発行され、ステータスが確認できること。以後**週 1 回ケースを確認**し、S3 リンク案内が来たら即提出する。

> 補足: 番号取得のデフォルトクォータは 1 インスタンス 5 番号。2 本なら緩和申請不要。

### D-3. 承認後の 050 番号紐付け

1. Connect 管理画面 → **チャネル → 電話番号 → 番号の取得**に、承認された 050 番号(2 本分)が表示される
2. 2 本を取得(claim)し、用途を控える: ①代表番号 ②物確専用ダイヤル
3. それぞれにコンタクトフローを割り当てる

完了確認:

```bash
aws connect list-phone-numbers-v2 --region ap-northeast-1 \
  --target-arn <インスタンス ARN> \
  --query 'ListPhoneNumbersSummaryList[].{Number:PhoneNumber,Type:PhoneNumberType}'
# → +8150... が 2 件
```

> 番号紐付け以降、番号費 $0.10/日 × 2 = 約 $6/月 が発生開始。米国番号の解放は §E-5。

## §E. 米国番号の取得・差し替え・解放(取得済み: +1 402-810-7536)

> **状態**: **取得済み(2026-08-09)** — `+1 402-810-7536`(PhoneNumberId: `52f1f8c9-2745-4a21-b947-a245818f8d98`、$0.06/日)。フロー紐付けは本文 §2-3。以下は取得時の手順記録と、050 移行時の差し替え・解放手順。
> **位置づけ**: 技術検証用のつなぎ番号。**日本の顧客向けの公開・案内には使わない**(発信者番号が +1 表示になり、日本からの架電は国際通話になるため)。

### E-1. 公式確認結果(2026-08-09 時点)

| # | 確認事項 | 結果 | 出典 |
|---|---|---|---|
| 1 | 東京インスタンスから米国番号を取得できるか | **可**。米国 DID / Toll-free の Region Availability は「All regions」 | [Telecoms Country Coverage Guide (PDF)](https://d1v2gagwb6hfe1.cloudfront.net/Amazon_Connect_Telecoms_Coverage.pdf) |
| 2 | 米国番号に KYC(書類)要件があるか | **なし**。コンソール / API から即時取得 | [phone-number-requirements — United States (US)](https://docs.aws.amazon.com/connect/latest/adminguide/phone-number-requirements.html#us-requirements) |
| 3 | claim API の実行リージョン | インスタンスと同じリージョン(ap-northeast-1)で実行 | [ClaimPhoneNumber API](https://docs.aws.amazon.com/connect/latest/APIReference/API_ClaimPhoneNumber.html) |
| 4 | 米国番号からの国際発信(日本宛) | 可。発信料は東京リージョンのレートカードに従う(§E-3) | 同 Coverage Guide |

### E-2. 取得手順(実施済み・記録)

コンソール: 管理画面 → **チャネル → 電話番号 → 番号の取得** → DID タブ → United States (+1) → 候補選択 → 保存。

CLI(実施した方法):

```bash
export AWS_PROFILE=person-aws
cd /Users/t.hirai/develop/amazon-connect-poc/aws/terraform
INSTANCE_ARN=$(terraform output -raw connect_instance_arn)

# 1) 検索
aws connect search-available-phone-numbers \
  --target-arn "$INSTANCE_ARN" \
  --phone-number-country-code US --phone-number-type DID \
  --max-items 10 --region ap-northeast-1

# 2) claim
aws connect claim-phone-number \
  --target-arn "$INSTANCE_ARN" \
  --phone-number "+14028107536" \
  --phone-number-description "Phase 2 advance verification (temporary US number; release after JP 050 KYC approval)" \
  --region ap-northeast-1

# 3) ステータス確認(CLAIMED になるまで)
aws connect describe-phone-number --phone-number-id <PhoneNumberId> --region ap-northeast-1 \
  --query 'ClaimedPhoneNumberSummary.{Number:PhoneNumber,Status:PhoneNumberStatus.Status}'
```

IAM: `terraform_user` に電話番号操作のインラインポリシー(Search/Claim/Describe/Update/Associate/Disassociate/Release)を付与済み。リソースは `phone-number/*` + instance + `contact-flow/*`(出典: [Service Authorization Reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_amazonconnect.html))。

### E-3. コスト(米国番号・東京インスタンス)

[Connect Customer Pricing Appendix](https://aws.amazon.com/products/connect/customer/pricing/appendix/)(2026-08-09 時点):

| 項目 | 単価 | 備考 |
|---|---|---|
| 米国 DID 番号費 | **$0.06/日 ≈ $1.8/月** | 050($0.10/日)より安い。claim 時点から発生中 |
| 米国 DID への着信(テレフォニー) | $0.0040/分 | 別途サービス利用料 $0.038/分が加算 |
| 発信: 東京インスタンス → 米国宛 | $0.0142/分 | |
| 発信: 東京インスタンス → 日本宛 | **$0.0780/分** | 国際発信扱い |

> 目安: 番号維持 $1.8/月 + テスト通話 100 分でも $10/月未満。

### E-4. 検証時の留意点

- **発信者番号は +1 表示**。日本の携帯へテスト発信すると国際着信として表示され、迷惑電話判定されることがある(検証者自身の端末で行う)
- **日本からこの番号への架電は国際通話**(検証者のキャリアの国際通話料が発生)。**着信検証は Connect のソフトフォン(CCP)・管理画面のテスト機能を中心に**行う
- claim / release を 180 日間にクォータの 200% 超で繰り返すとブロック。今回は 1 claim → 1 release なので問題なし
- 解放した番号は再取得できない(ただし米国番号は KYC 不要なので別番号を即時再取得可)

### E-5. 050 承認後の差し替え・解放手順(050 移行時に実施)

1. D-3 のとおり 050 × 2 を claim
2. フローの番号関連付けを 050 に付け替え:

```bash
aws connect associate-phone-number-contact-flow \
  --phone-number-id <050 の PhoneNumberId> \
  --instance-id 813195c2-d918-4568-804a-be9ee1413b17 \
  --contact-flow-id <ContactFlowId> --region ap-northeast-1

aws connect disassociate-phone-number-contact-flow \
  --phone-number-id 52f1f8c9-2745-4a21-b947-a245818f8d98 \
  --instance-id 813195c2-d918-4568-804a-be9ee1413b17 --region ap-northeast-1
```

3. 050 への着信で検証フローが応答することを確認してから、米国番号を解放:

```bash
aws connect release-phone-number \
  --phone-number-id 52f1f8c9-2745-4a21-b947-a245818f8d98 --region ap-northeast-1
```

完了確認: `list-phone-numbers-v2` で +8150… × 2 のみ(+1… が消え、$0.06/日 が停止)。

## §F. IAM / 認証設定(実施済み)

当初案は IAM Identity Center(SSO)だったが、**実際は IAM ユーザー `terraform_user` + `person-aws` プロファイル**で運用中(PoC 撤収時にキー無効化・ポリシー削除)。

現在の IAM 状態(撤収時に削除する対象):

| エンティティ | 内容 |
|---|---|
| `terraform_user` インラインポリシー `amazonconnect` + `connect-poc-terraform-extra` | Terraform / Connect 操作用。**2048 字上限に到達済み(圧縮済み)** |
| IAM グループ **`connect-poc-qconnect-kb`** | qconnect / KB / bedrock-agentcore 用の別枠(インラインポリシー 5120 字枠)。**権限不足時はここへ追記する運用**(最新: `wisdom:QueryAssistant` 追記・1754 字) |

> ローカル aws CLI が古く新 API(qconnect / bedrock-agentcore 等)が使えないため、新 API は scratchpad venv の **boto3** で実行する運用。

## §G. Terraform 実行手順(実施済み・26+α リソース)

> **状態**: apply 済み・`terraform plan -detailed-exitcode` = exit 0(No changes)。以下は再実行・変更時の手順。

```bash
export AWS_PROFILE=person-aws
cd /Users/t.hirai/develop/amazon-connect-poc/aws/terraform
terraform init
terraform plan -out=tfplan
```

**plan の確認観点**(apply 前に必ず目視):

- [ ] リージョンが `ap-northeast-1`
- [ ] **意図しない削除(destroy)や置換(replace)が 0 件**
- [ ] Connect インスタンスの **ID 管理方式とエイリアスは作成後変更不可**(変更が出たら即中止して確認)

```bash
terraform apply tfplan
terraform output -json > /tmp/tf-outputs.json   # 控え(git 管理外)
```

構築済みリソース(概要): Connect インスタンス + 営業時間 + キュー 5 本 / Lambda(mcp-server・faq-sync)/ IAM ロール / Secrets Manager(`connect-poc/salesforce-jwt`)/ S3(FAQ 同期先・EventBridge イベント駆動)/ AgentCore Gateway + Lambda target(2 段階 apply — 作成後に自身の Gateway ID を allowed audiences へ反映)/ 専用 CMK(約 $1/月)。Gateway ID は `terraform.tfvars`(gitignore)。

AgentCore Gateway の Inbound Identity(記録):
- **Discovery URL**: `https://amazon-connect-poc-350655711289.my.connect.aws/.well-known/openid-configuration`(Connect インスタンス自身が OIDC IdP として JWT を発行)
- **Allowed audiences**: Gateway ID(未設定だとトークン拒否でツール呼び出し失敗)
- 制約: MCP ツール呼び出しは **30 秒タイムアウト**(Lambda timeout は 25 秒に設定)/ 1 Gateway に関連付けられる Connect インスタンスは 1 つ

完了確認(いつでも再実行可):

```bash
aws connect list-instances --region ap-northeast-1 \
  --query 'InstanceSummaryList[].{Alias:InstanceAlias,Status:InstanceStatus}'
# → amazon-connect-poc-350655711289 が ACTIVE
aws lambda list-functions --region ap-northeast-1 --query 'Functions[].FunctionName'
# → mcp-server / faq-sync
```

## §H. Salesforce JWT 接続(実施済み)

> **状態**: 稼働中。証明書 RSA 2048(有効期限 **2028-08-07**)+ Connected App **`ConnectPoc_JWT`**。秘密鍵等は `~/.connect-poc-secrets/`(リポジトリ外)。**本番移行時は専用統合ユーザーへ切替 + 証明書ローテーション計画が必要**。以下は構築時の手順記録(証明書更新時に再利用)。

対象 org: connect-poc(thirai+pmc@classlab.co.jp)。Lambda → Salesforce Apex REST `/bot/*` を JWT Bearer フローで呼ぶ。

### H-1. 証明書と秘密鍵の生成

```bash
mkdir -p ~/connect-jwt && cd ~/connect-jwt
openssl req -x509 -sha256 -nodes -days 365 -newkey rsa:2048 \
  -keyout server.key -out server.crt -subj "/CN=connect-poc-jwt"
```

> `server.key` は**絶対にリポジトリへコミットしない**。Secrets Manager 投入後はローカルからも削除推奨。

### H-2. Connected App 作成(Salesforce 側・手動)

1. connect-poc org → **設定 → アプリケーションマネージャ → 新規接続アプリケーション**
2. **OAuth 設定を有効化**: コールバック URL `http://localhost:1717/OauthRedirect`(JWT では未使用だが必須項目)/ **デジタル署名を使用** → `server.crt` をアップロード / OAuth 範囲: `api`, `refresh_token, offline_access`
3. 保存(反映まで最大 10 分)→ **Manage → ポリシーを編集**: 許可されているユーザー = **管理者が承認したユーザーは事前承認済み** / IP 制限の緩和(Lambda の送信元 IP が不定のため)
4. プロファイル(または権限セット)で統合ユーザーを事前承認
5. **コンシューマ鍵(client_id)を控える**

### H-3. 接続テスト(sf CLI)

```bash
cd /Users/t.hirai/develop/amazon-connect-poc/salesforce
sf org login jwt \
  --client-id <コンシューマ鍵> \
  --jwt-key-file ~/connect-jwt/server.key \
  --username thirai+pmc@classlab.co.jp \
  --instance-url https://login.salesforce.com \
  --alias connect-poc-jwt
```

完了確認: `Successfully authorized thirai+pmc@classlab.co.jp`。失敗時は §K。

### H-4. Secrets Manager へ投入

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

完了確認:

```bash
aws secretsmanager get-secret-value --secret-id connect-poc/salesforce-jwt \
  --region ap-northeast-1 --query SecretString --output text | jq 'keys'
# → ["client_id","login_url","private_key","username"]
```

## §I. Connect 設定の実施記録(旧 §6 — 計画時はコンソール手順、実際は大半を CLI で構築)

> 当初はコンソール手動を想定していたが、**実際は AI エージェント・KB・MCP 統合を CLI(boto3)で構築**した。差分と当時の手順を記録する。

### I-1. インスタンス設定(作成後に変更できない項目)— 確認済み

| 項目 | 変更可否 | 本 PoC の実際 |
|---|---|---|
| ID 管理方式 | **変更不可** | Connect 内管理(Store users in Connect Customer) |
| インスタンスエイリアス(Access URL) | **変更不可**(全リージョン・全アカウント横断で一意) | `amazon-connect-poc-350655711289` |
| テレフォニー / データストレージ / Customer Profiles | 後から変更可 | 受信 ON・発信 ON。Customer Profiles はデフォルト有効のまま(Customer authentication が内部利用するため無効化しない) |

### I-2. AI エージェント(agentic self-service)— CLI で構築済み

計画時のコンソール手順([agentic-self-service](https://docs.aws.amazon.com/connect/latest/adminguide/agentic-self-service.html))に対し、実際は **qconnect API(boto3)で構築**:

- ドメイン(アシスタント)`amazon-connect-poc-assistant`(`39192a4e-2f38-436a-b26d-9c5733915323`)作成 + Connect へ WISDOM_ASSISTANT / WISDOM_KNOWLEDGE_BASE 関連付け
- AI エージェント `poc-self-service`(ORCHESTRATION・ja_JP)作成 → **v2 で MCP ツール 5 種追加**(update-ai-agent → 新版公開 → デフォルト差替)。ツール 8 種 = Complete / Escalate / Retrieve + MCP 5 種、`create_case` のみ isUserConfirmationRequired=true
- 応答は **`<message>` タグ必須**(ないと顧客に表示されない — [message parsing](https://docs.aws.amazon.com/connect/latest/adminguide/use-orchestration-ai-agent.html))

### I-3. ナレッジベース(FAQ)— CLI で構築済み

- KB `faq-s3-kb`(`3c1f00ff-7d57-47ee-b037-f790f8d3f73e`、EXTERNAL・S3 連携・専用 CMK)
- Faq__c → S3 同期は Lambda faq-sync(EventBridge イベント駆動。**KB のインポート対象は .pdf/.txt/.docx/.html のみ**のため `.txt` 出力)
- content name は MD5 ハッシュになるため名前検索は不可 → 検証は `query_assistant` で行う(§A 1-4)

### I-4. MCP 統合登録(AgentCore Gateway)— CLI で構築済み

計画時のコンソール手順([3p-apps-mcp-server](https://docs.aws.amazon.com/connect/latest/adminguide/3p-apps-mcp-server.html))に対し、実際は **`app-integrations create-application`(MCP_SERVER)+ `connect create-integration-association`(APPLICATION)** で登録(application `e4414ba1-ccf1-47ff-adc1-2c5851493018`)。

制約(運用で常に意識): MCP ツール呼び出し **30 秒タイムアウト** / 1 Gateway = 1 Connect インスタンス。

### I-5. チャット Widget / Customer authentication

- Widget: **API 非対応のためコンソールのみ** → 本文 §1-1(残作業)
- Customer authentication(Cognito): 任意 → 本文 §1-3。アプリクライアントは**シークレットなし必須**

## §J. コスト・課金と PoC 撤収(destroy)手順

### J-1. コスト

設計 §6 の前提: 月 300 件(音声 200 × 5 分 + チャット 100 × 20msg)で約 $64/月(出典: [Connect Customer pricing](https://aws.amazon.com/products/connect/customer/pricing/))。

現在発生中の固定費:

| 項目 | 金額 | 発生タイミング |
|---|---|---|
| 米国番号 × 1 | $0.06/日 ≈ **$1.8/月** | claim 済み(050 移行時に解放 §E-5) |
| Secrets Manager | $0.40/月 | apply 時点から |
| KB 専用 CMK | 約 $1/月 | KB 作成時点から |
| (将来)050 番号 × 2 | $0.10/日 × 2 ≈ $6/月 | D-3 で claim した時点から |
| S3 / CloudWatch Logs / Lambda / Cognito | 無料枠内(PoC 規模) | — |

従量費(音声 $0.038/分・チャット $0.01/msg)はテスト分のみ。

### J-2. PoC 撤収(destroy)手順

```bash
# 1. 電話番号を先に解放(destroy がインスタンスを消せない場合があるため)
aws connect release-phone-number --phone-number-id <ID> --region ap-northeast-1

# 2. Terraform 管理外の手動作成物を削除
#    - チャット Widget(管理画面)/ Cognito ユーザープール(作成した場合)
#    - CLI 作成物: qconnect ドメイン・AI エージェント・KB / app-integrations application
#    - IAM: terraform_user インラインポリシー / IAM グループ connect-poc-qconnect-kb(§F)

# 3. Terraform destroy
cd /Users/t.hirai/develop/amazon-connect-poc/aws/terraform
terraform plan -destroy -out=tfplan-destroy   # 削除対象を確認
terraform apply tfplan-destroy
```

注意: **解放した 050 番号は復元できない**(再取得は再度 KYC から)。撤収判断は番号維持費と天秤にかける。

## §K. トラブルシューティング

| 症状 | 原因 / 対処 |
|---|---|
| Connect 管理画面に入れない | AWS コンソール → Connect → インスタンス → **「緊急アクセス用にログイン」**(§1-0)。IAM 権限(`connect:GetFederationToken` 相当)不足なら管理者権限のユーザーで |
| チャット Widget がページに表示されない | ドメイン許可リスト未登録 / HTTP(HTTPS 必須)/ スニペット貼り付けミス。許可ドメインは Widget 設定でいつでも追加可 |
| AI agent の応答が顧客に表示されない | オーケストレーションプロンプトの応答が **`<message>` タグで囲まれていない** |
| MCP ツールがタイムアウトする | **30 秒制限**。Lambda 側の処理(SF API 呼び出し含む)を 30 秒以内に(Lambda timeout 25 秒設定済み) |
| MCP ツール呼び出しがトークン拒否される | Gateway の **Allowed audiences に Gateway ID が未設定**(§G) |
| チャットで Lex ブロックが即エラー(`Amazon Lex needs active session for Q In Connect`) | Get customer input ブロックで **Lex セッション属性 `x-amz-lex:q-in-connect:session-arn` = `$.Wisdom.SessionArn`** を渡していない(Q in Connect ブロックのセッションは自動では渡らない) |
| Lex ブロックがエラー(直接 recognize-text は成功する) | ① コンタクト言語未設定だと Connect は **en_US** で呼ぶ → ボット alias で en_US ロケールも有効化(または Set voice / 言語属性で ja-JP 設定)② **ボットバージョンは roleArn をスナップショット**する → 実行ロール変更後は新バージョン作成 + alias 付け替えが必要 |
| `AMAZON.QinConnectIntent` が「Unknown parent intent signature」 | 正しい表記は **`AMAZON.QInConnectIntent`**(In の I が大文字)。また SLR では wisdom 権限が自動付与されないことがある → カスタムロール(`poc-selfservice-lex-role` 参照)を使う |
| 権限不足(AccessDenied)— qconnect / KB / agentcore 系 | terraform_user のインラインポリシーは 2048 字上限到達済み → **IAM グループ `connect-poc-qconnect-kb` のインラインポリシーへ追記**(§F) |
| 新 API が aws CLI で「操作が存在しない」 | ローカル CLI が古い。**scratchpad venv の boto3 で実行**(§C) |
| `sf org login jwt` が `invalid_grant` | ① Connected App の反映待ち(最大 10 分)② ユーザーが事前承認されていない ③ `login_url` 誤り(sandbox は `https://test.salesforce.com`)④ 証明書と秘密鍵の不一致 |
| Cognito 連携でエラー | アプリクライアントに**クライアントシークレットが生成されている**(非対応)。シークレットなしで作り直す |
| KYC 申請が却下される | 最頻: 書類の発行日が 6 ヶ月超 / 登記書類の代表者と身分証の名義不一致 / 住所不一致。書類を再取得して同一ケースで再提出 |
| 承認されたのに 050 番号がコンソールに出ない | 表示は「リクエストした本数分だけ」。取得画面で国 = 日本・タイプ = DID を選択。それでも出ない場合はケースで問い合わせ |
| 「その国で使える番号はありません」表示 | KYC 未承認の状態では日本番号は表示されない。§D-2 のケースを先に完了させる |
| AI agent designer / Customer Authentication メニューが見えない | ① インスタンスが旧世代 ② IAM / セキュリティプロファイル権限不足 → Admin でログイン(東京は両機能とも提供確認済み) |
| terraform apply が AccessDenied | 実行プロファイル確認: `aws sts get-caller-identity`(§C) |
| インスタンスエイリアスが「使用中」エラー | エイリアスは**全アカウント・全リージョン横断で一意**。別名に変更(作成後は変更不可) |

## §L. 参照 URL(AWS 公式)

- 日本の番号 KYC 要件: <https://docs.aws.amazon.com/connect/latest/adminguide/phone-number-requirements.html#japan-requirements>
- 番号リクエスト手順(サポートケース・リードタイム): <https://docs.aws.amazon.com/connect/latest/adminguide/number-request.html>
- agentic self-service セットアップ: <https://docs.aws.amazon.com/connect/latest/adminguide/agentic-self-service.html>
- AI agent MCP ツール: <https://docs.aws.amazon.com/connect/latest/adminguide/ai-agent-mcp-tools.html>
- MCP サーバ統合(AgentCore Gateway): <https://docs.aws.amazon.com/connect/latest/adminguide/3p-apps-mcp-server.html>
- チャット Widget(Communications widget): <https://docs.aws.amazon.com/connect/latest/adminguide/add-chat-to-website.html>
- インスタンス作成(変更不可設定): <https://docs.aws.amazon.com/connect/latest/adminguide/amazon-connect-instances.html>
- 緊急アクセス: <https://docs.aws.amazon.com/connect/latest/adminguide/emergency-admin-login.html>
- Customer authentication(チャット): <https://docs.aws.amazon.com/connect/latest/adminguide/customer-auth.html> / <https://docs.aws.amazon.com/connect/latest/adminguide/enable-connect-managed-auth.html>
- 機能別リージョン提供状況: <https://docs.aws.amazon.com/connect/latest/adminguide/regions.html>
- 料金: <https://aws.amazon.com/products/connect/customer/pricing/> / Appendix: <https://aws.amazon.com/products/connect/customer/pricing/appendix/>
- 番号取得(コンソール / API): <https://docs.aws.amazon.com/connect/latest/adminguide/claim-phone-number.html> / <https://docs.aws.amazon.com/connect/latest/APIReference/API_ClaimPhoneNumber.html>
- Telecoms Country Coverage Guide: <https://d1v2gagwb6hfe1.cloudfront.net/Amazon_Connect_Telecoms_Coverage.pdf>
- IAM Actions リファレンス(Amazon Connect): <https://docs.aws.amazon.com/service-authorization/latest/reference/list_amazonconnect.html>

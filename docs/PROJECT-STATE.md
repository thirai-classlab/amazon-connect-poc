# PROJECT-STATE — 現在地と残タスク(セッション開始時に必読)

最終更新: 2026-08-10(仲介用米国番号の取得(未配線)+ 仲介専用入口フロー poc-voice-broker-entry 新設を追記)

## 1. プロジェクト概要

Amazon Connect + Salesforce による賃貸管理会社の CRM + AI 問い合わせボット PoC。
顧客 = **入居者** と **仲介業者**。CRM 側は完成、AWS フェーズ(ボット構築)はこれから。

## 2. 承認済み設計(正となるドキュメント)

| パス | 内容 | 状態 |
|---|---|---|
| `docs/draft/overview-design.md` | CRM + ボット概要設計(ユースケース・データモデル・SMS 送付) | 承認済み rev.3 |
| `docs/draft/bot-architecture-2026.md` | **AWS ボットアーキテクチャ**: AI agents(MCP = AgentCore Gateway 経由)+ agentic voice(東京)、ルーティング決定 6 Step、AI 委任マトリクス、全機能採用マップ、CRM 追加 7 項目、Phase 0-3 計画 | **承認済み rev.4(2026-08-09)** |
| `docs/architecture/business-coverage-tree.md` | 業務棚卸しツリー(経営→アルバイト × 川上→川下、54 業務のカバレッジ) | 確定 |
| `docs/architecture/itandi-bb-mapping.md` | ITANDI BB API との項目・enum マッピング(将来の同期仕様) | 確定 |

MDV(閲覧用): [概要設計](https://mdv.sandboxes.jp/docs/amazon-connect-poc-overview-design) / [ボット設計](https://mdv.sandboxes.jp/docs/amazon-connect-bot-architecture-2026) / [業務ツリー](https://mdv.sandboxes.jp/docs/pmc-business-coverage-tree) / [AWS Phase 0 Runbook](https://mdv.sandboxes.jp/docs/amazon-connect-poc-aws-phase0-runbook)
可視化: [業務カバレッジマップ(React Flow)](https://pmc-coverage-tree.vercel.app)(ソース: `viz/coverage-tree/`)

## 3. 構築済み(Salesforce CRM — connect-poc org: thirai+pmc@classlab.co.jp)

- **オブジェクト**: Property__c(建物詳細 12 項目+緊急連絡先)/ Unit__c(募集詳細 27+ 項目・マイソク URL・空室期間管理)/ PropertyRule__c / LeaseContract__c(解約理由・退去日)/ RentInvoice__c / Application__c(審査日数)/ ViewingReservation__c / Advertisement__c(媒体×反響)/ MaintenanceTask__c(法定点検・期限超過)/ KpiSnapshot__c(月次 18 ヶ月+毎月 1 日自動記録)/ OwnerStatement__c(管理業務報告書 兼 収支報告・業法 20 条対応 7 項目・PDF 出力)/ Opportunity 拡張(受託営業)/ Case 拡張(RT 7 種・ボット項目・エスカレーション)
- **自動化**: Flow 6 本(申込承認→契約 / 解約 Case→契約更新 / 更新アラート / 緊急キュー割当 / 空室期間記録 / 審査確定日)+ KpiSnapshotScheduler(Apex)+ OwnerStatementScheduler(Apex・毎月 1 日 3:00 JST に前月分生成。**スケジュール登録は未実行** — 登録コマンドはメイン判断で実行)
- **Apex**: ImageGalleryController(85%)/ KpiSnapshotService(95%)/ OwnerStatementService(99%)/ OwnerStatementScheduler(100%)— Apex 全 91 テスト PASS・Org カバレッジ 96%(2026-08-10)
- **LWC**: imageGallery(複数画像・メイン画像選択・区分)
- **UX**: 業務別 4 アプリ(入居者サポート/リーシング/物件管理/経営・受託営業、各アプリ先頭にダッシュボードタブ)/ ダッシュボード 9 枚(Analytics API 実行検証済み)/ レポート 30+ 本 / リストビュー 24 本(カンバン用含む)/ Path 9 本 / Dynamic Forms レコードページ 4 枚 / ランチャー整理済み
- **データ**: 物件 8・部屋 60・契約 49・請求 117・Case 205+ ほか(全ダッシュボードにデータあり)
- **内見可視化(2026-08-10・CRM のみ)**: LWC `viewingCalendar`(Property レコードページ「内見カレンダー」タブ・月/週表示・ステータス色分け)+ ViewingCalendarController(TDD 8 テスト・カバレッジ 100%)/ ダッシュボード **内見・空室 俯瞰**(Viewing_Vacancy_Overview・6 コンポーネント Analytics API 実行検証済み・Leasing_Dashboard_Page 3 枚目に配置)+ 新規レポート 4 本(Viewing_By_Property_Month / Viewing_Weekly_Trend / Avg_Vacant_Days_By_Property / Vacant_No_Viewing_Units)。Apex 全 116 テスト PASS・Org 96%・LWC Jest 7/7。詳細とメタデータ知見: `docs/draft/viewing-reservation-redesign.md` §10
- **CI/CD**: `.github/workflows/`(SF PR ゲート・main デプロイ・Terraform チェック)— **GitHub リポジトリ未作成・未 push のため未稼働**。要: `gh repo create` + Secrets `SFDX_AUTH_URL`
- **TDD 強制**: Probity(`probity.config.ts` + PreToolUse hook)。⚠ 既知問題: サブエージェントの transcript を読めず false positive 拒否(メモリ `probity-subagent-limitation` 参照。回避: TDD 実体厳守 + Bash 配置)

## 4. 残タスク(優先順)

### 次にやる: ボット設計 Phase 0(承認済み・着手可)
1. ~~**CRM 追加 7 項目**~~ **完了(2026-08-08)**: Faq__c(+タブ・permission set)/ PhoneE164__c + 正規化 Flow 2 本(検証済)/ Case.ConnectContactId__c(externalId)/ Property__c.EmergencyPhone__c(既存 EmergencyContact__c は自由記述のため別項目)/ キュー 4 本 + 割当ルール ConnectBotRouting(旧 Standard ルールは無効化。クレーム/鍵/その他 RT は意図的に対象外)/ Case.CallbackRequestedAt__c + リストビュー / 仲介携帯 1 件投入。**残り: Faq__c→S3 同期スクリプト(Terraform タスクとセットで実装)、新規項目のページレイアウト配置**
2. ~~**Apex REST /bot/***~~ **完了(2026-08-08)**: BotRestApi(`/bot/*` ディスパッチャ)+ BotIdentifyService / BotUnitService / BotCaseService。TDD(39 テスト先行 → 全 52 テスト PASS・Org カバレッジ 94%)。受付番号 `R+JST日付+CaseNumber`、RecordType 3 段階解決、割当ルール発火、金銭・契約・暗証番号 API は構造的非搭載。既存 Contact/Account の PhoneE164 バックフィル済み(Contact 38 / Account 14 件)
3. **Terraform 基盤**(`aws/terraform/`): Connect インスタンス(東京・Customer プラン)/ Lambda(MCP サーバ)/ IAM / Secrets Manager(SF JWT)+ Faq__c→S3 同期
4. **番号方針(2026-08-09 確定)**: **PoC は米国番号のみで実施**(KYC 不要・即時・$0.06/日、東京インスタンスから取得可を公式確認済み。手順: runbook §2.5)。**050 × 2 の KYC 申請は本番移行の判断時まで保留**(必要書類: 法人 3 点、リードタイム 2〜6 週・最大 60 日 — 本番 Go 判断の 1.5 ヶ月前までに申請開始すること。手順: runbook §2)
5. Cognito(チャット Customer authentication 用。アプリクライアントは**シークレットなし**必須)

### AWS 側の状態(2026-08-09 apply 完了・稼働中)
- **Terraform apply 済み(26 リソース・ドリフトなし)**: アカウント 350655711289 / プロファイル `person-aws` / ap-northeast-1
- **Connect インスタンス ACTIVE**: `813195c2-d918-4568-804a-be9ee1413b17`(alias: amazon-connect-poc-350655711289)+ 営業時間 + キュー 5 本
- **米国番号取得済み**: `+1 402-810-7536`(PhoneNumberId: 52f1f8c9-2745-4a21-b947-a245818f8d98、$0.06/日。フロー未紐付け。050 移行時に release)
- Lambda: **mcp-server = MCP ツール 4 種実装済み**(identify / unit-availability / create-case / send-doc、sms-otp は Phase 2 スタブ。TDD 50 テスト + 敵対的レビュー 8 findings 修正済み、実 org E2E 検証済み)/ faq-sync 稼働中(⚠ 出力 .md → **.txt への修正が必要** — KB のインポート対象は .pdf/.txt/.docx/.html のみ。S3 上は .txt 置換済み)
- **AgentCore Gateway 稼働(2026-08-09)**: `amazon-connect-poc-mcp-bmuhek7jll` READY(2 段階 apply 完了・ツール 6 種登録済み: identify / unit-availability / create-case / send-doc / faq-search / sms-otp)。MCP エンドポイント: `https://amazon-connect-poc-mcp-bmuhek7jll.gateway.bedrock-agentcore.ap-northeast-1.amazonaws.com/mcp`。terraform.tfvars(gitignore)に Gateway ID
- **Q in Connect 稼働(2026-08-09・すべて CLI 構築)**: ドメイン `amazon-connect-poc-assistant`(39192a4e-…)/ AI エージェント `poc-self-service`(ORCHESTRATION・ja_JP・v1 公開・デフォルト設定済み)/ KB `faq-s3-kb`(EXTERNAL・S3 連携・FAQ 3 件 ACTIVE・search-content 確認済み・専用 CMK 約 $1/月)。S3 同期は EventBridge イベント駆動(新規/更新は自動、既存はインプレースコピーで発火)
- **JWT 認証稼働中**: 証明書 RSA 2048(〜2028-08-07)+ Connected App `ConnectPoc_JWT`。秘密鍵等は `~/.connect-poc-secrets/`(リポジトリ外)。本番は専用統合ユーザーへ切替要
- **Phase 1 配線完了(2026-08-09 総合検証 12 項目 PASS)**: faq-sync .txt 化デプロイ済み(76 テスト PASS)/ MCP 統合登録済み(Application `e4414ba1-…` MCP_SERVER、**Namespace は Gateway ID 必須**という API 仕様)/ AI エージェント **v2 = 8 ツール**(ビルトイン 3 + MCP 5、create_case のみ実行前ユーザー確認 true)デフォルト設定済み / `query_assistant("家賃の支払日…")` で FAQ ヒット(score 0.713)/ create-case 実弾は起票→SOQL 確認→削除済み / terraform plan No changes
- **入口フロー稼働(2026-08-09)**: `poc-selfservice-entry`(ACTIVE・Terraform 管理・export 保存済み)。agentic self-service チャットは **Lex V2 ボット経由が必須**(AMAZON.QInConnectIntent + セッション属性 `x-amz-lex:q-in-connect:session-arn`)→ 付帯で `poc-selfservice-bot`(FCXLJXQJRZ、ja_JP/en_US)+ 実行ロール構築。**チャット実弾で AI 日本語応答・Escalate→BasicQueue 転送を確認済み**
- **チャット Widget 開通(2026-08-09)**: Widget 作成済み・検証ページ `aws/connect/widget-test.html`(http://localhost:8080)。初回スニペットの 1 文字欠損 403 は差し替えで解消
- **セキュリティプロファイル割当も CLI で完了(2026-08-09)**: 新 API `connect create-security-profile`(Applications に MCP namespace + ツール 5 種)+ `associate-security-profiles`(EntityType=AI_AGENT、**バージョン付き ARN `:2` への関連付けが有効**)。根本原因は Gateway メトリクスで証拠特定(tools/call が 0 件・認証は成功 → Connect が送出前にブロック)。**修正後の実チャットで空室情報の実データ応答を確認**。⚠ AI agent 新版公開時は新 ARN へ associate 再実行
- **faq-search + セッション解決 + AI agent v6(2026-08-09 完了)**: ① MCP ツール **faq-search** 追加(Lambda 内で qconnect QueryAssistant を呼ぶ。EXTERNAL KB は Retrieve で検索不能なことへの根本対策。Gateway target = ツール 6 種、security profile poc-ai-agent の Applications にも追加済み)② **create-case の connectContactId を Lambda 側で解決**(LLM 入力はヒントに格下げ・省略可 → GetSession / SearchSessions でセッション name = 実 ContactId を解決。失敗時は null で起票。Apex BotCaseService も connectContactId optional 化 + null 時は dedupe スキップ)③ **AI agent v6** 公開・デフォルト設定済み(faq_search 追加 / Retrieve は instruction で無効化 / Escalate に「人と話したい」優先を追記 / SP は :6 ARN へ関連付け済み)。実チャット E2E で FAQ 実データ回答(27日・口座振替)と Escalate 優先を確認。**実測: Gateway → Lambda の clientContext.custom は 6 キーのみでセッション情報は含まれない**(bedrockAgentCore{TargetId,GatewayId,MessageVersion,McpMessageId,AwsRequestId,ToolName})— 将来含まれた場合に備え extractSessionHints が最優先で拾う実装済み。Lambda env に ASSISTANT_ID、mcp-server ロールに wisdom:QueryAssistant/GetSession/SearchSessions(assistant/session ARN 限定)追加。IAM グループ connect-poc-qconnect-kb に検証用 wisdom:CreateSession/GetSession/SearchSessions 追記
- **レイテンシ・信頼性対策(2026-08-10 完了)**: ① Lambda 読み取り系(identify / unit-availability / send-doc / faq-search)の fetch タイムアウトを 9 秒に延長 + 残り時間予算ガード付きで 1 回だけ再試行(create-case は 15 秒・再試行禁止のまま)。node --test 全 6 ファイル **143/143 PASS**、terraform apply 済み(mcp-server code hash のみ変更・再 plan No changes)② Apex BotCaseService: **形式は正しいが実在しない/参照不能な unitId は 400 にせず無視して起票継続**(resolveReferableUnitId 追加。形式不正の除去は Lambda sanitizeUnitId、実在チェックは Apex という分担)。Apex 全テスト **60/60 PASS**・デプロイ済み。実証: 捏造 18 桁 unitId(a05fj0000099999AAA)で Lambda 直接 invoke → 起票成功(Unit__c=null・受付番号採番)→ SOQL 確認後に削除(COUNT()=0)
- **🎉 Phase 1 完了(2026-08-10 判定合格)**: 回帰ハーネス全 5 シナリオ PASS(FAQ 実データ回答 / 物確全室列挙 / create-case 3 ターン起票 4/4 / Escalate 修繕班・経理班転送)。**AI agent v9 = orchestration モデルを Claude Sonnet 4.5(jp. クロスリージョン)に強化**(カスタム AI プロンプト poc-self-service-orchestration-claude)— v8 で頻発した応答途切れ・受付番号捏造はモデル強化後ゼロ。判定の教訓: v9 は起票前に氏名・状況ヒアリングを挟む(設計 §3-2 準拠の適正挙動)ため試験脚本を 3 ターン化。リグレッション: node 143/143・Apex 60/60(94%)・plan No changes
- **Phase 1 残り(任意)**: ユーザーの体感確認(widget-test.html)/ Cognito(本人確認強化を試す場合のみ)/ 回帰ハーネスの .venv 構築(現状は scratchpad venv で実行)
- **📞 Phase 2 先行: 電話の最小開通(2026-08-10)**: 音声専用入口フロー **poc-voice-entry**(`d02170e2-1ea6-47fb-85cf-aad29ca85264`・Terraform 管理 `flows.tf` + export `aws/connect/poc-voice-entry.json`)を新設し、**+1 402-810-7536 を関連付け済み**(`associate-phone-number-contact-flow`。番号は TF 管理外のため API 運用 — import すると destroy 時 release リスク)。構成 = チャット入口と同一の QiC ルーティングに音声必須 2 アクションを前置: ① `UpdateContactTextToSpeechVoice`(**Kazuha / Neural** — Lex ボット応答含む全 TTS に適用が公式仕様)② `UpdateContactData`(LanguageCode **ja-JP** — 非 en-US ボイス × Lex V2 で必須。これで Lex が ja_JP ロケール = 日本語 ASR で呼ばれる)。**Lex ボット・alias・AI agent v9 はチャットと共用・無変更**(チャット回帰ハーネス 5/5 PASS 確認済み)。⚠ **Test & Simulate API(CreateTestCase 等)は権限・API とも利用可能だが、observe(応答検証)が英語のみ対応のため日本語 AI 応答の自動判定は不可** — 音声の実弾確認は実機架電で行う(未実施。ユーザー確認待ち)
- **📞 音声実弾第 1 号の障害対応 = AI agent v10(2026-08-10)**: 実通話(contact 5510d7cf・11:36 JST)で「サンライズ渋谷の空室状況」照会が『自動的に 101 宛』に聞こえた事象を調査。**ASR・unit-availability(Gateway メトリクスで 11:37 に 1 回のみ・create-case 0 回)・応答生成はすべて正常**(応答内容は SOQL 実データと完全一致・Case 起票なし)。真因 = **TTS 読み上げ開始 3 秒後の相槌「うんうん」がバージインで読み上げを中断** → AI が相槌を確認完了と解釈し唯一の空室 101 号室に話題を固定。対策として **v10** を公開(unit_availability instruction に①冒頭 1 文で要点言い切り②直後の相槌のみ発話では話題を進めず要点を言い直す③顧客が言っていない部屋番号への決め打ち禁止を追記。スクリプト: scratchpad/apply_and_publish_agent_v10.py)。SP :10 関連付け + Connect.SelfService デフォルト差替済み・チャット回帰 5/5 PASS(空室照会は要約先出し形式に改善を確認)。**音声の実弾再確認は実機架電待ち**。調査で得た知見: セッション/get_assistant の `aiAgentConfiguration.ORCHESTRATION` に見える `539eb230:1`(SYSTEM ConnectAssistant)は汎用表示で、実際の self-service 実行エージェントは `orchestratorConfigurationList`(orchestratorUseCase=Connect.SelfService)が正
- **💰 Phase 1.5 完了(2026-08-10)= rent-status / property-rule + 発信者番号配線 + AI agent v11**: ① Apex REST に **/bot/rent-status**(contactId 必須 → 有効契約 → RentInvoice__c 照会。未指定・不明は 400 = 特定済み顧客専用。金銭変更 API は非搭載のまま)と **/bot/property-rule**(propertyId または contactId → PropertyRule__c rules[]。複数契約物件は candidates)を TDD 追加(BotRentStatusService / BotPropertyRuleService + permission set classAccesses。Apex 全 **81 テスト PASS**・Org カバレッジ 95%)② Lambda mcp-server にツール 2 種追加(tool-schema.json = **8 ツール**、rent-status は Lambda 境界でも contactId 必須検証)+ Gateway target 更新(terraform apply → 再 plan No changes)。node 全 **166 テスト PASS** ③ SP poc-ai-agent の Applications に mcp-server___rent-status / ___property-rule 追加(計 8)④ **発信者番号配線(音声)**: 公式仕様([ai-agent-session](https://docs.aws.amazon.com/connect/latest/adminguide/ai-agent-session.html))どおり、新 Lambda **qic-session-data**(TF 管理・wisdom:UpdateSessionData 最小権限)を poc-voice-entry の CreateWisdomSession 直後に InvokeLambdaFunction で挿入し、$.CustomerEndpoint.Address を QiC セッションデータ(namespace=Custom / key=**callerPhoneNumber**)へ登録。失敗・非 E.164(anonymous 等)はスキップして Lex へ継続。AI プロンプト poc-self-service-orchestration-claude **v2** が {{$.Custom.callerPhoneNumber}} を参照(値あり=音声: 冒頭で identify 必須 / 空=チャット: 従来どおり抑止)⑤ **AI agent v11** 公開(rent_status = 特定済みのみ・滞納でも事実は回答・支払相談は Escalate(accounting)/ property_rule = 物件特定後に使用・faq_search と使い分け / identify = 音声は callerPhoneNumber で冒頭実行)+ SP :11 関連付け + Connect.SelfService デフォルト差替済み(スクリプト: scratchpad/apply_and_publish_agent_v11.py)。実弾検証: rent-status(鈴木花子 → INV 実データ)/ contactId なし・不明の 400 拒否(Lambda / Apex 両層)/ property-rule(サンライズ渋谷 実ルール 3 件・contactId 経由解決)/ qic-session-data(実セッションで UpdateSessionData 成功)。**音声の実機架電確認は未実施(ユーザー確認待ち。例: 「ゴミ出しのルールを教えて」→ 契約物件の実ルール回答)**。⚠ お使いの番号が CRM 未登録の場合 identify は「未登録」動作(名乗りを求める)になる
- **📞 仲介用番号を取得済み・未配線(2026-08-10・配線はユーザー指示待ち)**: 米国 DID 2 本目 **+1 347-758-5073**(PhoneNumberId: `a779e989-7a7b-4585-b11f-25058153b22e`、説明「仲介・物確専用(PoC・未配線)。050 移行時に release」、$0.06/日 ≒ +$1.8/月)を claim。**フロー関連付けは未実施**(作業途中のスコープ変更で「取得のみ」に縮小。一時関連付けした分は disassociate 済み)。番号は入居者用と同じく Terraform 管理外 = API 運用(import すると destroy 時 release リスク)。**仲介専用入口フロー `poc-voice-broker-entry`(`a045c6d5-899c-4826-aa0d-7c1053950d74`)はスコープ変更前に Terraform apply まで完了していたため残置**(flows.tf + export `aws/connect/poc-voice-broker-entry.json`・plan No changes。差分 = 挨拶「物件確認専用ダイヤルです」/ コンタクト属性 channelMode=broker / Escalate カテゴリ不明時の既定キューを仲介対応に。Lex・AI エージェントは共用・無変更)。配線再開時は `connect associate-phone-number-contact-flow`(phone-number-id a779e989-… → contact-flow-id a045c6d5-…)の 1 コマンドのみ。既存 +1 402-810-7536 → poc-voice-entry の関連付けは無傷確認済み。チャット回帰 5/5 ALL PASS(2026-08-10・回帰ハーネス `.venv` を README どおり構築済み)
- **IAM 状態(PoC 撤収時に削除)**: terraform_user インラインポリシー `amazonconnect` + `connect-poc-terraform-extra`(2048 字上限に到達済み・圧縮済み)+ IAM グループ `connect-poc-qconnect-kb`(qconnect/KB 用の別枠)+ bedrock-agentcore 権限。ローカル aws CLI が古く新 API は scratchpad venv の boto3 で実行する運用
- **Runbook**: `docs/runbook/aws-phase0-setup.md`(§6-6 に MCP 統合登録手順追記済み。**全面改訂を予定** — 目的/場所/実行/完了確認の 4 点セット化)

### モデル比較の記録(2026-08-10)
- **Sonnet 4.6(`jp.anthropic.claude-sonnet-4-6`)は利用可能**(prefill 削除で作成可)だが、**比較実測の結果 v11(Sonnet 4.5)継続を採用**: 品質・レイテンシに向上なし + 受付番号をカタカナ読みで返す退行が 2 周中 1 周発生。4.6 プロンプト(2489f1ca-…:1)と **AI agent v12(4.6 版・SP 関連付け済み)は保存済み** — 将来切替時は update_assistant_ai_agent で :12 を指し「受付番号は英数字表記」をプロンプト追記の上で再検証。デフォルトは :11 復帰確認済み(回帰 5/5)

### Web デモサイト(2026-08-10)
- **https://pmc-poc-demo.vercel.app**(viz/demo-site/、React+shadcn/ui・モック = SF 連携はモック段階では不要のユーザー方針)。初見者向け 3 ステップガイド / 物件 8 棟(SF 登録画像を静的同梱 — ⚠ org には静的リソース 2 枚のみで複数物件が同一写真)/ FAQ 全文表示 / CRM 画面フレーム + デモ再生演出 / 入居者・仲介の 2 番号カード(現在は共通番号表記)
- 仲介・物確専用番号 **+1 347-758-5073 確保済み・未配線**(専用フロー poc-voice-broker-entry は待機状態・配線は associate 1 コマンド)
- チャット有効化には widget 許可ドメインへ pmc-poc-demo.vercel.app / pmc-chat-widget-test.vercel.app の追加が必要(ユーザー作業)

### Phase 1 以降(設計書 §7 のとおり)
チャットボット(AI agents + MCP)→ 電話(agentic voice)→ Outbound Campaigns 等

### 提案済み・未着手(ユーザー承認待ち)
- ~~管理業務報告書拡張(業法 20 条)~~ **完了(2026-08-10・起案 `docs/draft/mgmt-report-enhancement.md` どおり実装)**: OwnerStatement__c に 7 項目追加(報告対象期間 自/至・維持保全明細+件数・Case サマリ+総数+苦情件数)/ Service 転記拡張(完了タスク明細・RT 別件数+苦情明細・BrokerInquiry 除外・金銭ゼロでも実績ありオーナー生成・32KB 切詰ガード)/ OwnerStatementScheduler 新設 / PDF 3 セクション化(タイトル「管理業務報告書 兼 月次収支報告書」)。Apex 91 テスト PASS・実 org 検証済(検証生成分は削除済)。**残り(メイン判断)**: ① スケジュール登録 ② 既存 2026-03〜08 分のバックフィル(generateForMonth 再実行で新項目転記)③ business-coverage-tree F2 を 🟩 へ更新
- 法定点検の要否自動判定(物件属性 → 14 種周期 → タスク自動生成 Flow)— 同「高」

## 5. 運用ルール(このプロジェクトの合意事項)

- 追加タスクはすべてサブエージェント委譲(CLAUDE.md 記載)。委譲時は「sf コマンドは毎回 `cd .../salesforce &&` 前置」「git commit 禁止(メイン統合)」「permissionsets の FLS は `<hasActivationRequired>` 直前に挿入」を必ず伝える
- ダッシュボード変更時は Analytics API で実行検証(deploy 成功だけでは実行時エラーを検出できない)
- 質問形式より推奨一本化の提案(ユーザー選好・メモリ参照)
- ドキュメントは MDV(classlab-salesforce > amazon-connect-poc)へアップロード

## 6. 次セッション引き継ぎ(2026-08-10 セッション終了時点)

### このセッションの最終状態
- Phase 1/1.5 完了・電話開通(v13 = 内見枠ツール込み・Claude Sonnet 4.5)・CRM 拡張 2 本完了・内見管理化完了(枠管理 + AI が埋まり枠を案内しない、E2E PASS)・デモサイト最終版(モーダル+週表示予約枠)
- AI agent は **v13**(viewing_slots/create_viewing 追加。v12 は 4.6 検証版で欠番)。SP は :13 関連付け済み
- 運用知見追加: update-security-profile の Applications は Type:"MCP" 必須(boto3 必須)

### 次セッションで実施するタスク(ユーザー指示済み・承認済み)
1. **Connect agentic voice への移行**(手順 9 項 = docs/draft/voice-latency-aws-deep-dive.md。Connect Customer 有効化 $0.038/分)
2. **電話番号の分割配線**(+1 347-758-5073 → poc-voice-broker-entry associate + AI 仲介モード特化 instruction)
3. デモ: セクション名「このページで試せる AI コールセンターの機能」へ変更 + 仲介受付/入居者問い合わせの 2 分割
4. **デモ ⇔ Salesforce ライブ連携**(履歴・カレンダー・物件・FAQ 実データ化・マスク維持)
5. Widget スニペット再登録(現在失効中・ユーザーの貼り付け待ち → connect-widget.ts と widget-test.html 更新)
6. レイテンシ即効施策(Lambda provisioned concurrency・Lex end-timeout 短縮・計測基盤)
7. 既存内見 Case の VR 移行 / EmergencyPhone__c 全物件投入 / GitHub リポジトリ作成+push+CI 有効化
8. 設計書 rev.6 + runbook 更新(faq-search・内見管理・agentic voice・番号 2 本)/ 回帰ハーネスへ内見シナリオ追加
9. 再現音声の Polly 化(polly:SynthesizeSpeech 権限付与→mp3 差替)/ 判断待ち: OwnerStatement 過去分バックフィル・Cognito・MDV 旧営業資料削除
10. Phase 2 バックログ: SMS OTP / 緊急・営業時間ルーティング / Queued callback / 通話要約→SF / CTI / カスタム語彙 / 審査状況照会

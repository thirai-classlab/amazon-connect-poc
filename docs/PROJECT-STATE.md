# PROJECT-STATE — 現在地と残タスク(セッション開始時に必読)

最終更新: 2026-08-08(セッションリセット前の状態固定)

## 1. プロジェクト概要

Amazon Connect + Salesforce による賃貸管理会社の CRM + AI 問い合わせボット PoC。
顧客 = **入居者** と **仲介業者**。CRM 側は完成、AWS フェーズ(ボット構築)はこれから。

## 2. 承認済み設計(正となるドキュメント)

| パス | 内容 | 状態 |
|---|---|---|
| `docs/draft/overview-design.md` | CRM + ボット概要設計(ユースケース・データモデル・SMS 送付) | 承認済み rev.3 |
| `docs/draft/bot-architecture-2026.md` | **AWS ボットアーキテクチャ**: AI agents(MCP)+ agentic voice(東京)、ルーティング決定 6 Step、AI 委任マトリクス、全機能採用マップ、CRM 追加 7 項目、Phase 0-3 計画 | **承認済み rev.3(2026-08-08)** |
| `docs/architecture/business-coverage-tree.md` | 業務棚卸しツリー(経営→アルバイト × 川上→川下、54 業務のカバレッジ) | 確定 |
| `docs/architecture/itandi-bb-mapping.md` | ITANDI BB API との項目・enum マッピング(将来の同期仕様) | 確定 |

MDV(閲覧用): [概要設計](https://mdv.sandboxes.jp/docs/amazon-connect-poc-overview-design) / [ボット設計](https://mdv.sandboxes.jp/docs/amazon-connect-bot-architecture-2026) / [業務ツリー](https://mdv.sandboxes.jp/docs/pmc-business-coverage-tree) / [AWS Phase 0 Runbook](https://mdv.sandboxes.jp/docs/amazon-connect-poc-aws-phase0-runbook)
可視化: [業務カバレッジマップ(React Flow)](https://pmc-coverage-tree.vercel.app)(ソース: `viz/coverage-tree/`)

## 3. 構築済み(Salesforce CRM — connect-poc org: thirai+pmc@classlab.co.jp)

- **オブジェクト**: Property__c(建物詳細 12 項目+緊急連絡先)/ Unit__c(募集詳細 27+ 項目・マイソク URL・空室期間管理)/ PropertyRule__c / LeaseContract__c(解約理由・退去日)/ RentInvoice__c / Application__c(審査日数)/ ViewingReservation__c / Advertisement__c(媒体×反響)/ MaintenanceTask__c(法定点検・期限超過)/ KpiSnapshot__c(月次 18 ヶ月+毎月 1 日自動記録)/ OwnerStatement__c(収支報告・PDF 出力)/ Opportunity 拡張(受託営業)/ Case 拡張(RT 7 種・ボット項目・エスカレーション)
- **自動化**: Flow 6 本(申込承認→契約 / 解約 Case→契約更新 / 更新アラート / 緊急キュー割当 / 空室期間記録 / 審査確定日)+ KpiSnapshotScheduler(Apex)
- **Apex**: ImageGalleryController(85%)/ KpiSnapshotService(95%)/ OwnerStatementService(98%)— テスト 13/13 PASS・Org カバレッジ 92%
- **LWC**: imageGallery(複数画像・メイン画像選択・区分)
- **UX**: 業務別 4 アプリ(入居者サポート/リーシング/物件管理/経営・受託営業、各アプリ先頭にダッシュボードタブ)/ ダッシュボード 9 枚(Analytics API 実行検証済み)/ レポート 30+ 本 / リストビュー 24 本(カンバン用含む)/ Path 9 本 / Dynamic Forms レコードページ 4 枚 / ランチャー整理済み
- **データ**: 物件 8・部屋 60・契約 49・請求 117・Case 205+ ほか(全ダッシュボードにデータあり)
- **CI/CD**: `.github/workflows/`(SF PR ゲート・main デプロイ・Terraform チェック)— **GitHub リポジトリ未作成・未 push のため未稼働**。要: `gh repo create` + Secrets `SFDX_AUTH_URL`
- **TDD 強制**: Probity(`probity.config.ts` + PreToolUse hook)。⚠ 既知問題: サブエージェントの transcript を読めず false positive 拒否(メモリ `probity-subagent-limitation` 参照。回避: TDD 実体厳守 + Bash 配置)

## 4. 残タスク(優先順)

### 次にやる: ボット設計 Phase 0(承認済み・着手可)
1. ~~**CRM 追加 7 項目**~~ **完了(2026-08-08)**: Faq__c(+タブ・permission set)/ PhoneE164__c + 正規化 Flow 2 本(検証済)/ Case.ConnectContactId__c(externalId)/ Property__c.EmergencyPhone__c(既存 EmergencyContact__c は自由記述のため別項目)/ キュー 4 本 + 割当ルール ConnectBotRouting(旧 Standard ルールは無効化。クレーム/鍵/その他 RT は意図的に対象外)/ Case.CallbackRequestedAt__c + リストビュー / 仲介携帯 1 件投入。**残り: Faq__c→S3 同期スクリプト(Terraform タスクとセットで実装)、新規項目のページレイアウト配置**
2. ~~**Apex REST /bot/***~~ **完了(2026-08-08)**: BotRestApi(`/bot/*` ディスパッチャ)+ BotIdentifyService / BotUnitService / BotCaseService。TDD(39 テスト先行 → 全 52 テスト PASS・Org カバレッジ 94%)。受付番号 `R+JST日付+CaseNumber`、RecordType 3 段階解決、割当ルール発火、金銭・契約・暗証番号 API は構造的非搭載。既存 Contact/Account の PhoneE164 バックフィル済み(Contact 38 / Account 14 件)
3. **Terraform 基盤**(`aws/terraform/`): Connect インスタンス(東京・Customer プラン)/ Lambda(MCP サーバ)/ IAM / Secrets Manager(SF JWT)+ Faq__c→S3 同期
4. **050 × 2 番号の KYC 申請**(ユーザー作業: 法人書類 3 点 = 登記書類・代表者身分証・事業所住所証明、①③は発行 6 ヶ月以内。**公式リードタイム 2〜6 週間・最大 60 日** — Phase 2 電話のクリティカルパス。Phase 1 チャットは番号不要)→ 手順: `docs/runbook/aws-phase0-setup.md` §2
   - **決定(2026-08-09)**: KYC 待ちの間、**米国番号(KYC 不要・即時・$0.06/日)を先行取得**して Phase 2 技術検証を進める(runbook §2.5)。東京インスタンスから取得可・公式確認済み。CLI 実行用 IAM ポリシーは runbook §2.5-3(terraform_user へアタッチ、SSO Admin なら不要)。050 承認後に差し替え・release
5. Cognito(チャット Customer authentication 用。アプリクライアントは**シークレットなし**必須)

### AWS 側の状態(2026-08-08)
- **Terraform 完成・plan 済み(26 add / apply 未実行)**: アカウント 350655711289 / terraform_user / ap-northeast-1。Connect インスタンス + 営業時間 + キュー 5 本 + Lambda 2 本(mcp-server スタブ / faq-sync 実装済み・テスト 8/8)+ IAM + Secrets(`connect-poc/salesforce-jwt` プレースホルダ)+ S3 KB
- **Runbook 作成済み**: `docs/runbook/aws-phase0-setup.md`(KYC 申請 → IAM → terraform apply → JWT 実値投入 → コンソール手動設定 → 検証 9 項目 → destroy)
- **設計へのフィードバック(要確認・runbook §0)**: ①番号リードタイムは公式 2〜6 週(設計想定より長い)②サードパーティ MCP ツールは **Bedrock AgentCore Gateway 経由**で Connect に登録(Discovery URL + allowed audiences、30 秒タイムアウト)— Lambda MCP 設計は可能だが接続点が Gateway になるため **Phase 1 着手前に bot-architecture-2026.md への反映と再承認が必要**。③Bedrock モデルアクセス許可は不要(Connect マネージド)

### Phase 1 以降(設計書 §7 のとおり)
チャットボット(AI agents + MCP)→ 電話(agentic voice)→ Outbound Campaigns 等

### 提案済み・未着手(ユーザー承認待ち)
- 管理業務報告書拡張(業法 20 条: OwnerStatement に維持保全実績 + Case 実績を自動転記)— 業務ツリーの優先度「高」
- 法定点検の要否自動判定(物件属性 → 14 種周期 → タスク自動生成 Flow)— 同「高」

## 5. 運用ルール(このプロジェクトの合意事項)

- 追加タスクはすべてサブエージェント委譲(CLAUDE.md 記載)。委譲時は「sf コマンドは毎回 `cd .../salesforce &&` 前置」「git commit 禁止(メイン統合)」「permissionsets の FLS は `<hasActivationRequired>` 直前に挿入」を必ず伝える
- ダッシュボード変更時は Analytics API で実行検証(deploy 成功だけでは実行時エラーを検出できない)
- 質問形式より推奨一本化の提案(ユーザー選好・メモリ参照)
- ドキュメントは MDV(classlab-salesforce > amazon-connect-poc)へアップロード

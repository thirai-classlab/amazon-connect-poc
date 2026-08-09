# 管理業務報告書拡張(賃貸住宅管理業法 20 条対応)— 実装起案

- 作成日: 2026-08-09
- 状態: **承認済み(2026-08-09 ユーザー承認「すべて問題ありません」)・実装可**
- 優先度: 高(業務棚卸しツリー `docs/architecture/business-coverage-tree.md` §4 の最優先ギャップ)
- 対象: OwnerStatement__c / OwnerStatementService.cls / OwnerStatementPdf.page(VF)+ 新規スケジューラ

## 1. 背景・目的

賃貸住宅管理業法(令和 2 年法律第 60 号)第 20 条は、管理業者に対し委託者(オーナー)への定期報告を義務付けている。現行の OwnerStatement__c は月次「収支報告書」として金銭面の集計・PDF 出力まで実装済みだが、法定報告事項のうち「管理業務の実施状況」(維持保全の実施記録)と「入居者からの苦情の発生状況及び対応状況」を含んでいない。

本起案は、既存の月次収支報告書に **MaintenanceTask__c(維持保全実績)と Case(入居者対応・苦情実績)を自動転記**し、業法 20 条の「管理業務報告書」として成立させる拡張である。ボット受付 → Case → 法定報告書の自動生成という「電話から法定報告まで」の一気通貫が本 PoC の独自価値になる(業務ツリー §5)。

## 2. 法定要件の整理

### 2.1 根拠法令

| 法令 | 内容 |
|---|---|
| 法 第 20 条(委託者への定期報告) | 管理業務の実施状況その他国土交通省令で定める事項を、省令の定めに従い**定期的に委託者へ報告**しなければならない |
| 施行規則 第 40 条 第 1 項 | 報告事項は **① 報告の対象となる期間 ② 管理業務の実施状況 ③ 管理業務の対象となる賃貸住宅の入居者からの苦情の発生状況及び対応状況** の 3 点。頻度は **(a) 管理受託契約締結日から 1 年を超えない期間ごと**、および **(b) 契約期間の満了後遅滞なく** |
| 施行規則 第 40 条 第 2〜3 項 | 管理業務報告書を**交付して説明**する。委託者の承諾を得れば**電磁的方法**(メール・クラウド閲覧等)による提供が可能 |
| 解釈・運用の考え方(第 20 条関係) | 「管理業務の実施状況」は法 2 条 2 項の管理業務に限らず**管理受託契約の委託業務すべて**が対象。**家賃等の金銭の収受状況**など法定 3 事項以外も、賃貸人の求めに応じて報告することが**望ましい** |

出典(公式・一次資料):
- [国交省 賃貸住宅管理業法 条文 PDF(法 20 条)](https://www.mlit.go.jp/tochi_fudousan_kensetsugyo/const/content/001404841.pdf)
- [国交省 解釈・運用の考え方(令和 5 年 3 月 31 日施行版)](https://www.mlit.go.jp/tochi_fudousan_kensetsugyo/const/content/001474894.pdf)
- [国交省 賃貸住宅管理業法ポータル 制度解説](https://www.mlit.go.jp/tochi_fudousan_kensetsugyo/pm_portal/system_commentary.html)
- [日管協 法律解説・条文一覧](https://www.jpm.jp/laws/article.html)

### 2.2 法定要件と現行実装のギャップ

| 報告事項(規則 40 条) | 要件 | 現行 OwnerStatement__c | 判定 | 対応 |
|---|---|---|---|---|
| ① 報告の対象となる期間 | 必須 | StatementMonth__c(YYYY-MM テキスト)のみ。PDF に期間の自至なし | 🟨 | 期間(自/至)の Date 項目を追加し PDF に明記 |
| ② 管理業務の実施状況 | 必須(委託業務すべて) | 金銭面(賃料収入・管理手数料・修繕費・送金額)のみ。**維持保全の実施記録(点検・清掃・工事)なし** | 🟥 | MaintenanceTask__c 完了実績を自動転記 |
| ③ 入居者からの苦情の発生状況及び対応状況 | 必須 | **なし** | 🟥 | Case 実績(RT 別件数+苦情明細)を自動転記 |
| (推奨)家賃等の金銭収受状況 | 望ましい(解釈・運用) | RentIncome__c = 入金済+一部入金の月次集計あり | 🟩 | 充足(既存のまま) |
| 頻度: 1 年を超えない期間ごと+満了後遅滞なく | 必須 | 手動実行のみ(Anonymous Apex)。スケジューラなし | 🟨 | 月次自動生成スケジューラ新設(月次交付なら年 1 回要件を常に充足)。満了時は手動生成の運用 |
| 交付+説明(電磁的方法は承諾要) | 必須 | PDF ボタンで交付物は生成可能。説明・交付はシステム外 | 🟨 | Status__c(作成済→送付済→確定)で交付管理。説明の実施は運用ルール(本拡張のスコープ外) |

## 3. 既存実装の調査結果

### 3.1 OwnerStatement__c(現行 10 項目)

| 項目 | 型 | 用途 |
|---|---|---|
| Owner__c | Lookup(Account)・必須 | オーナー |
| StatementMonth__c | Text(7)・必須 | 対象月 YYYY-MM |
| RentIncome__c / ManagementFee__c / MaintenanceCost__c / RemittanceAmount__c | Currency(18,0) | 賃料収入・管理手数料(5%)・修繕費・送金額 |
| FeeRate__c | Number(3,1) | 管理料率 |
| Status__c | Picklist(作成済/送付済/確定)restricted | 交付ステータス |
| UniqueKey__c | Text(40)・unique・externalId | `OwnerId-YYYY-MM`(upsert キー・再実行安全) |
| Note__c | LongTextArea(32768) | 備考 |

### 3.2 関連実装

- **OwnerStatementService.cls**(カバレッジ 98%): `generateForMonth(String yyyymm)` が RentInvoice__c(入金済・一部入金)と MaintenanceTask__c(CompletedDate__c が対象月)をオーナー単位で集計し UniqueKey__c で upsert。**入金も修繕費もないオーナーはスキップ**(拡張ポイント)
- **PDF 出力は Visualforce**: `OwnerStatementPdf.page`(standardController + `renderAs="pdf"`、A4 縦、Arial Unicode MS で日本語出力済み)+ webLink ボタン `報告書PDF`。拡張コントローラなし
- **呼び出し**: 手動(Anonymous Apex)のみ。スケジューラ未設置。KpiSnapshotScheduler(毎月 1 日 2:00 に KPI スナップショット)が月次スケジューラの既存パターン
- **MaintenanceTask__c**: Property__c(必須 Lookup)/ TaskType__c(消防設備点検・エレベーター点検・受水槽清掃・巡回点検・定期清掃・修繕工事・原状回復工事)/ Status__c(予定・手配済・完了・期限超過)/ IsLegal__c(法定点検)/ ScheduledDate__c / CompletedDate__c / Cost__c / Vendor__c
- **Case**: RT 7 種(Repair・Complaint・Rent・ContractChange・KeyAccess・BrokerInquiry・Other)/ Unit__c(→ Property__r.Owner__c でオーナーへ辿れる)/ LeaseContract__c / ResolutionDays__c(解決日数の数式)/ ボット項目(BotHandled__c・EscalatedToHuman__c・ReceiptNumber__c 等)

### 3.3 実データ(connect-poc org・SOQL 確認済み 2026-08-09)

| データ | 件数 |
|---|---|
| OwnerStatement__c | 12 件(2026-03〜2026-08 の 6 ヶ月 × オーナー 2) |
| MaintenanceTask__c | 50 件(完了 18 = 法定 11 + 一般 7 / 手配済 12 / 予定 13 / 期限超過 7)。直近(6 月以降)完了かつオーナー紐付けあり 10 件 |
| Case | 205 件(Repair 45・Rent 29・ContractChange 25・Complaint 23・BrokerInquiry 22・KeyAccess 18・Other 15・RT なし 28)。**Unit__c 紐付け 134 件、全件 Unit→Property→Owner まで到達可** |

転記の材料は両データとも十分に存在する。

## 4. 設計

### 4.1 方針(KISS・スナップショット固定)

- 報告書は**生成時点の事実をテキスト+件数としてレコードに固定**する(転記方式)。後から Case / タスクが変更されても交付済み報告書は変わらない — 帳簿保存(業法 18 条)との整合、および PDF 側は standardController のまま(拡張コントローラ不要、テストは Service に集中)
- 月次で生成・交付する運用により「1 年を超えない期間ごと」の頻度要件を常に充足する。契約満了時報告は手動生成(既存の Anonymous Apex 実行)で対応
- 明細子オブジェクトは作らない(YAGNI)。PoC ではテキスト転記+件数で法定様式を満たす

### 4.2 新規項目(OwnerStatement__c に 7 項目追加)

| API 名 | 型 | ラベル | 内容 |
|---|---|---|---|
| ReportPeriodStart__c | Date | 報告対象期間(自) | 月初日(規則 40 条①) |
| ReportPeriodEnd__c | Date | 報告対象期間(至) | 月末日 |
| MaintenanceSummary__c | LongTextArea(32768) | 維持保全の実施状況 | 完了タスク明細(日付・【法定】区分・種別・物件・業者・費用)。実績ゼロは「該当なし」 |
| MaintenanceCompletedCount__c | Number(5,0) | 維持保全 完了件数 | 対象期間の完了タスク数 |
| CaseSummary__c | LongTextArea(32768) | 入居者対応・苦情の状況 | RT 別受付件数サマリ+苦情(Complaint)の明細(受付日・件名・状況・解決日数) |
| CaseTotalCount__c | Number(5,0) | 入居者対応件数 | 対象期間の受付 Case 総数 |
| ComplaintCount__c | Number(5,0) | 苦情件数 | うち Complaint RT 件数 |

FLS: `PropertyStaff.permissionset-meta.xml` に 7 項目分の fieldPermissions を追加(**`<hasActivationRequired>` 直前に挿入**する — プロジェクト運用ルール)。

### 4.3 転記ロジック(OwnerStatementService 拡張)

`generateForMonth(yyyymm)` に以下を追加する(既存の集計・upsert 構造は不変)。

1. **維持保全実績**(規則 40 条②)
   - SOQL 1 本: `MaintenanceTask__c WHERE CompletedDate__c >= :monthStart AND < :nextMonthStart AND Property__r.Owner__c != null ORDER BY CompletedDate__c`(オーナー単位に Map で振り分け — 件数非依存のバルク処理)
   - 明細行フォーマット例: `08/05 【法定】消防設備点検|グランメゾン青葉|完了|○○防災|¥55,000`
   - 完了以外(手配済・予定・期限超過)は転記しない(「実施状況」= 実施済みの事実。予定は月次収支の対象外)
2. **入居者対応・苦情実績**(規則 40 条③)
   - SOQL 1 本: `Case WHERE CreatedDate >= :monthStart AND < :nextMonthStart AND Unit__r.Property__r.Owner__c != null`(RecordType.DeveloperName・Subject・Status・IsClosed・ResolutionDays__c を取得)
   - サマリ部: RT 別受付件数(例: `修繕対応 4 件 / 家賃・支払 2 件 / クレーム 1 件(うち解決済 1 件)`)
   - 明細部: **Complaint RT は全件明細**(受付日・件名・対応状況・解決日数)= 法定の「苦情の発生状況**及び対応状況**」。その他 RT は件数のみ(過剰な個人情報転記を避ける)
   - BrokerInquiry(仲介業者)は入居者対応ではないため集計から除外する
3. **生成対象オーナーの拡張**: 現行の「入金 or 修繕費があるオーナー」に加え、**維持保全完了 or 入居者対応 Case があるオーナー**も生成対象に含める(金銭ゼロ月でも法定報告事項が発生し得るため)
4. **報告対象期間**: ReportPeriodStart__c = 月初 / ReportPeriodEnd__c = 月末(`Date.addMonths(1).addDays(-1)`)
5. **上限ガード**: 転記テキストが 32,768 字を超える場合は切り詰め、末尾に「※以降 n 件は Salesforce レコードを参照」と注記(定数 `SUMMARY_MAX_LENGTH`)

### 4.4 生成タイミング(スケジューラ)

- **新規 `OwnerStatementScheduler`(Schedulable)を追加**し、毎月 1 日 3:00 JST に**前月分**を `generateForMonth` する
  - cron: `0 0 3 1 * ?`(KpiSnapshotScheduler の 2:00 と時間帯を分離)
  - KpiSnapshotScheduler への相乗りはしない: 単一責務の維持、失敗時の独立リトライ、業法対応という異なるライフサイクルのため(既存承認済み設計への変更なし)
- 再実行・随時生成は既存どおり Anonymous Apex(UniqueKey__c upsert により冪等)。契約満了時の随時報告もこの手段で対応

### 4.5 PDF レイアウト(OwnerStatementPdf.page への追記)

- タイトルを **「管理業務報告書 兼 月次収支報告書」** に変更し、副題に報告対象期間(自/至)を明記(規則 40 条①)
- 既存の収支表(賃料収入〜送金額)の下に 2 セクション追加:
  1. **維持保全の実施状況**(完了 n 件)— MaintenanceSummary__c を `white-space: pre-wrap` で表示
  2. **入居者対応・苦情の発生状況及び対応状況**(受付 n 件・うち苦情 n 件)— CaseSummary__c を同様に表示
- `page-break-inside: avoid` と複数ページ許容(A4 縦のまま)。standardController・webLink ボタンは変更なし

## 5. TDD 実装計画

Probity の TDD 強制に従い、**failing test を先に書く**。既存 OwnerStatementServiceTest(3 テスト)を拡張し、スケジューラ用テストを新設する。

### 5.1 テストシナリオ一覧

| # | テスト(クラス.メソッド) | 検証内容 |
|---|---|---|
| 1 | Service.transcribesMaintenanceDetailsForMonth | 対象月に完了した維持保全タスクが明細テキスト(法定区分・種別・物件・業者・費用)と完了件数に転記される |
| 2 | Service.excludesNonCompletedAndOtherMonthTasks | 手配済・予定・期限超過、および期間外完了のタスクは転記されない |
| 3 | Service.transcribesCaseSummaryForMonth | 対象月受付の Case が RT 別件数サマリ・総数・苦情件数に転記される |
| 4 | Service.transcribesComplaintDetailWithResolution | Complaint RT は全件が明細(受付日・件名・対応状況・解決日数)として転記される |
| 5 | Service.excludesBrokerInquiryAndOtherOwners | BrokerInquiry RT・他オーナー物件の Case が混入しない |
| 6 | Service.includesOwnerWithActivityButNoMoney | 入金・修繕費ゼロでも Case または維持保全完了があるオーナーの報告書が生成される(生成条件の拡張) |
| 7 | Service.setsReportPeriodBoundaries | ReportPeriodStart__c / End__c が月初・月末になる(2 月・うるう年含む) |
| 8 | Service.rendersPlaceholderWhenNoActivity | 実績ゼロの区分は「該当なし」の定型文になる |
| 9 | Service.truncatesSummaryOverLimit | 32,768 字超過時に切り詰めと注記が入る |
| 10 | Service.rerunUpdatesExistingStatementWithoutDuplicates(既存拡張) | 再実行で新項目も上書きされ重複レコードが生じない |
| 11 | Scheduler.generatesPreviousMonthStatements | `System.schedule` + `Test.startTest/stopTest` で前月 YYYY-MM が算出され Service が呼ばれる |

### 5.2 実装ステップ(コミット単位)

1. 新項目 7 件 + FLS(PropertyStaff)+ レイアウト配置 → deploy 確認
2. RED: テスト #1〜10 を追加(失敗確認)→ GREEN: Service 拡張 → リファクタ
3. RED: テスト #11 → GREEN: OwnerStatementScheduler 追加 + `System.schedule` 実行
4. OwnerStatementPdf.page 拡張 → 実 org でサンプル PDF を目視検証(日本語・改ページ)
5. `sf apex run test --wait 10 --code-coverage` で全テスト PASS・カバレッジ 80% 以上(現行 Org 92%)を確認

### 5.3 検証手順(完了条件)

- 全 Apex テスト PASS・OwnerStatementService カバレッジ 90% 以上維持
- 実 org で `generateForMonth('2026-07')` を再実行 → 既存 12 レコードが重複せず新項目が埋まる
- 「報告書PDF」ボタンから A4 PDF に 3 セクション(収支・維持保全・入居者対応)+ 報告対象期間が出力される

## 6. 工数目安

| 作業 | 目安 |
|---|---|
| 項目追加・FLS・レイアウト | 0.5h |
| テスト作成(11 本)+ Service/Scheduler 実装(TDD) | 2〜3h |
| VF PDF 拡張 + 目視検証 | 1h |
| 実 org 検証・ドキュメント更新(PROJECT-STATE 等) | 0.5h |
| **合計** | **約 0.5 人日** |

## 7. リスク・留意点

| リスク | 影響 | 対応 |
|---|---|---|
| 「苦情」の範囲解釈(Complaint RT のみ vs 全 Case) | 過少報告の懸念 | Complaint を「苦情」明細、全入居者 Case を「対応状況」件数として**併記**し保守的に報告。RT 運用ルールを維持 |
| Unit__c 未設定の Case は報告対象外(現データは紐付け済 134 件が対象。RT なし 28 件は旧データ) | 転記漏れ | ボット経由 Case は Unit 特定済み。手動起票の運用ルール「入居者 Case は Unit 必須」を周知(Validation Rule 追加は次段判断) |
| 交付「+説明」義務はシステムでは完結しない | 法令順守は運用依存 | 報告書生成・交付管理(Status__c)までがシステム責務であることを明記。説明実施は PM の運用 |
| 契約満了時の随時報告 | 自動化対象外 | Anonymous Apex での手動生成で対応(頻度が低く PoC では自動化しない) |
| テキスト転記 32KB 上限 | 大規模オーナーで切り詰め | 上限ガード+注記(#9)。本番規模で問題になれば明細子オブジェクト化を再検討 |
| FEE_RATE_PERCENT(5%)ハードコード | 既知の既存課題 | 本拡張のスコープ外(契約別料率は受託契約管理の実装時に対応) |

## 8. 承認済み設計との整合

- `docs/draft/overview-design.md`(承認済み rev.3)のデータモデルに対する**追加項目のみ**(既存項目・既存ロジックの変更なし、破壊的変更なし)
- `docs/draft/bot-architecture-2026.md`(承認済み rev.4)への影響なし(ボット API は金銭・契約系を構造的に非搭載のまま)
- 業務ツリー F2「管理業法 20 条 定期報告」が 🟨 → 🟩 になる(実装完了時に business-coverage-tree.md の更新をメインセッションへ依頼)

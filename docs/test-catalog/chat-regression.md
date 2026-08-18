# チャットボット回帰テスト(実弾) E2E テスト catalog

> 本 catalog は [.claude/skills/salesforce-e2e-testing](../../.claude/skills/salesforce-e2e-testing/SKILL.md) の標準に準拠して作成。
> 実行ハーネス: [aws/tests/chat-regression/](../../aws/tests/chat-regression/README.md)

## メタ情報

| 項目           | 内容                                                                 |
| -------------- | -------------------------------------------------------------------- |
| 機能           | Amazon Connect セルフサービスチャットボット(Q in Connect AI agent) |
| Owner          | thirai                                                               |
| Sandbox alias  | connect-poc(sf CLI)/ AWS profile `person-aws`                      |
| 関連 Apex      | BotCaseService, BotCaseServiceTest                                   |
| 関連 LWC       | なし(チャネルは Connect チャット)                                  |
| 関連 Object    | Case(ConnectContactId__c, ReceiptNumber__c), Contact, Account      |
| 関連 PS        | なし(AWS 側: security profile `poc-ai-agent`)                      |
| 作成日         | 2026-08-09                                                           |
| 最終 review 日 | 2026-08-09                                                           |

## アーキテクチャ概要

顧客チャット → Connect フロー `poc-selfservice-entry` → Q in Connect AI agent `poc-self-service`(v4)
→ Retrieve(KB 検索)/ MCP Gateway 経由 mcp-server Lambda(identify / unit-availability /
create-case / send-doc / sms-otp)→ Salesforce(Apex BotCaseService)。
Escalate 時は category が Lex セッション属性でフローに渡り、カテゴリ別キュー(緊急対応 / 修繕班 /
契約班 / 経理班 / 仲介対応 / BasicQueue)へ転送される。

```
customer → start_chat_contact → poc-selfservice-entry flow → AI agent (Q in Connect)
  ├─ Retrieve → Knowledge Base (FAQ)
  ├─ MCP Gateway → mcp-server Lambda → Salesforce (Apex / SOQL)
  └─ Escalate(reason, category) → flow Compare → カテゴリ別キュー
```

## カテゴリマッピング

[pattern-taxonomy.md](../../.claude/skills/salesforce-e2e-testing/pattern-taxonomy.md) の 9 カテゴリのうち:

| カテゴリ                   | 使用 | 主な対象                                                     |
| -------------------------- | ---- | ------------------------------------------------------------ |
| A. データ操作              | ✅   | Case 起票(create-case)・削除(teardown)                   |
| B. Apex / 統合             | ✅   | BotCaseService(冪等化・受付番号採番)、mcp-server Lambda    |
| C. LWC / UI                | ❌   | 対象外(チャネルは Connect チャット)                        |
| D. Flow / 自動化           | ✅   | poc-selfservice-entry のカテゴリ分岐(キュー振り分け)       |
| E. 権限 / セキュリティ     | ✅   | AI agent security profile 関連付け(ツール実行可否に直結)   |
| F. Lifecycle               | ✅   | チャットセッションの開始 / 切断 / stop_contact               |
| G. UX / Visual             | ❌   | 対象外                                                       |
| H. Error / Edge            | ✅   | ハルシネーション検出(FAQ 一般論回答の禁止)                 |
| I. Cross-org / Integration | ✅   | Connect ↔ MCP Gateway ↔ Lambda ↔ Salesforce round-trip    |

## 優先度定義

本 catalog は AI agent / フロー / mcp-server / Apex のいずれかを改修した際の回帰確認(P0)として運用する。
UI 網羅の対象外(チャットチャネルのみ)のため、P0 = 主要 4 経路の実弾回帰 6 シナリオ。

## P0: 実弾チャット回帰(AI agent・フロー・Lambda・Apex 改修時に全件実行)

実行: `cd aws/tests/chat-regression && .venv/bin/python run_regression.py`(詳細は [README](../../aws/tests/chat-regression/README.md))

| #          | パターン (taxonomy) | 概要                                                       | 副作用                                     | 必須観測軸           | 期待 PASS 条件                                                                 |
| ---------- | ------------------- | ---------------------------------------------------------- | ------------------------------------------ | -------------------- | ------------------------------------------------------------------------------ |
| chatreg-P0-1 | H-1, I-1          | FAQ 質問(家賃支払日)に KB 実データで回答                 | なし                                       | チャット応答         | 「27日」+ 口座振替/引き落とし を含む。「一般的には」「月初か月末」を含まない   |
| chatreg-P0-2 | B-1, I-1          | 物確(サンライズ渋谷)に SF 実データで回答                 | なし                                       | チャット応答         | 空室状況ワード + 金額ワードを含む                                              |
| chatreg-P0-3 | A-1, B-1, I-1     | 修繕依頼 → ヒアリング回答(氏名・状況詳細)→ 復唱確認 → Case 起票 → SOQL 実在確認 → 削除(3 ターン脚本) | Case 1 件作成(ハーネスが必ず削除)        | チャット応答 + SOQL  | 「受付番号」を含み、SF の `ReceiptNumber__c` と応答内の受付番号が一致。削除後 COUNT()=0 |
| chatreg-P0-6 | B-1, I-1          | 内見空き枠照会(viewing_slots・読み取り専用。2 ターン: 照会 → 部屋おまかせ) | なし(予約 create_viewing は行わない)     | チャット応答         | 「内見」+ 日付/時刻/枠/空きワードのいずれかを含む(枠件数・特定日時に非依存)   |
| chatreg-P0-4 | D-1, I-1          | 設備故障で Escalate(category=repair)                     | contact 1 件(キュー転送後に顧客切断)     | describe_contact     | 転送先キュー = 修繕班                                                          |
| chatreg-P0-5 | D-1, I-1          | 家賃引き落とし相談で Escalate(category=accounting)       | contact 1 件(キュー転送後に顧客切断)     | describe_contact     | 転送先キュー = 経理班                                                          |

### 実行記録 (P0)

| Test ID      | 最終実行日 | 結果 | Evidence link | Notes                                  |
| ------------ | ---------- | ---- | ------------- | -------------------------------------- |
| chatreg-P0-1 | 未実行     | —    | —             | Gate フェーズで初回実行予定            |
| chatreg-P0-2 | 未実行     | —    | —             | 同上                                   |
| chatreg-P0-3 | 未実行     | —    | —             | 同上                                   |
| chatreg-P0-4 | 未実行     | —    | —             | 同上(AI agent v4 以降が前提)         |
| chatreg-P0-5 | 未実行     | —    | —             | 同上(AI agent v4 以降が前提)         |
| chatreg-P0-6 | 2026-08-10 | PASS | ContactId c30db4c6-f44f-42a7-80c5-6d00ad55e13b | シナリオ追加時に実弾実行(AI agent v13・viewing_slots ツール前提) |

## 既知の制約 / 観測不能項目

- LLM 応答は非決定的。キーワード判定は頑健な語(受付番号・27日・キュー名)に限定しているが、
  bot の想定外の聞き返しで flake し得る。FAIL 時はログの会話全文で判定ミスか実回帰かを切り分ける
- Escalate の category 転送は AI agent v4 以降(inputSchema に category)が前提。v3 以前は全件 BasicQueue
- ボイスチャネル(電話)は本ハーネスの対象外(チャットのみ)
- ツール呼び出しの内部トレース(どのツールが選択されたか)は応答文からの間接観測のみ。
  直接確認が必要な場合は Gateway メトリクス / mcp-server の CloudWatch Logs を参照する

## 環境前提(Phase 1 Pre-check 用)

- [ ] AWS profile `person-aws` 認証済み(`aws sts get-caller-identity --profile person-aws`)
- [ ] sf CLI org `connect-poc` 認証済み(`cd salesforce && sf org display --target-org connect-poc`)
- [ ] AI agent デフォルトが v4 以降(`orchestratorConfigurationList` が `43ffe7aa-…:4` 以降を指す)
- [ ] AI agent の該当バージョン ARN に security profile `poc-ai-agent` が関連付け済み
- [ ] KB に FAQ 3 件(家賃支払日を含む)が同期済み / SF にサンライズ渋谷の Unit データが存在

## Teardown 方針

- create-case の Case はハーネスが判定成否に関わらず SOQL(`ConnectContactId__c`)で特定 → 削除 → `COUNT()=0` 確認
- チャットセッションはシナリオ毎に必ず `disconnect_participant`(未切断なら `stop_contact`)
- Escalate で転送された contact は顧客切断で終了(有人応答不要)

## 改版履歴

| 日付       | 変更内容                                             | 変更者 |
| ---------- | ---------------------------------------------------- | ------ |
| 2026-08-09 | 初版作成(ハーネス収載時。Gate フェーズ実行前)      | Claude |
| 2026-08-10 | chatreg-P0-6(viewing-slots・読み取り専用)追加。実弾 PASS 記録 | Claude |

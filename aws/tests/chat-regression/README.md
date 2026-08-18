# チャット回帰テストハーネス(実弾)

Amazon Connect のセルフサービスチャットボット(Q in Connect AI agent `poc-self-service`)に対する
**実弾**の回帰テスト。実際に `start_chat_contact` でチャットを開始し、参加者 WebSocket API で
bot と会話して、応答内容・Salesforce 起票・キュー転送を機械判定する。

> ⚠ 実弾テスト: 本物の Connect インスタンス・Salesforce org(connect-poc)を叩く。
> create-case シナリオで作成された Case はハーネスが SOQL で特定して**必ず削除**する。
> 削除は CreatedDate がテスト実行ウィンドウ内(シナリオ開始 − 時計ずれマージン 120 秒以降)の Case に限定し、受付番号捏造で既存の実 Case と一致した場合は削除せず FAIL 報告する。

## ファイル構成

| ファイル | 役割 |
|---|---|
| `run_regression.py` | 実行本体(チャットセッション実行 + 判定ロジック) |
| `scenarios.json` | シナリオ定義(接続設定 `config` + シナリオ配列 `scenarios`) |
| `README.md` | 本書 |

テストカタログ: [docs/test-catalog/chat-regression.md](../../../docs/test-catalog/chat-regression.md)

## 前提

1. AWS 認証: プロファイル `person-aws` が有効(`aws sts get-caller-identity --profile person-aws` が通る)
2. sf CLI: org alias `connect-poc` が認証済み(`cd salesforce && sf org display --target-org connect-poc` が通る)
3. Python 3.11+ と依存パッケージ `boto3` `websockets`

```bash
cd aws/tests/chat-regression
python3 -m venv .venv
.venv/bin/pip install boto3 websockets
```

## 実行方法

```bash
cd aws/tests/chat-regression

# 全シナリオ実行
.venv/bin/python run_regression.py

# シナリオ一覧
.venv/bin/python run_regression.py --list

# 特定シナリオのみ(複数指定可)
.venv/bin/python run_regression.py --only create-case --only escalate-repair
```

- 終了コード: 全シナリオ PASS = `0` / 1 件でも FAIL = `1`
- 実行ログに各シナリオの ContactId・会話全文・判定明細・SUMMARY が出力される

## 判定基準

1 シナリオ = 1 チャットセッション(独立した ContactId)。bot 応答(CUSTOMER 以外の MESSAGE)を
全文連結したものをトランスクリプトとして判定する。

| assertion type | 判定内容 |
|---|---|
| `contains_any` | トランスクリプトに keywords のいずれかを含む |
| `contains_all` | トランスクリプトに keywords をすべて含む |
| `not_contains` | トランスクリプトに keywords をひとつも含まない(ハルシネーション検出用) |
| `case_created_and_cleanup` | 応答中の受付番号(`R<yyyyMMdd>-<番号>`)を抽出し、SOQL `WHERE ReceiptNumber__c IN (...)` で Case が期待件数実在することを確認(受付番号ベース照合。`ConnectContactId__c` はセッション解決失敗時 null になり得るため判定に使わない)。判定後、**成否に関わらず受付番号一致分 + ContactId 紐付き分のうち CreatedDate がテスト実行ウィンドウ内の Case のみ削除し COUNT()=0(ウィンドウ内)を確認**(0 にならなければ FAIL)。ウィンドウ外の一致 Case は実データ保護のため削除せず FAIL 扱い |
| `queue_is` | `describe_contact` の QueueInfo → `describe_queue` で転送先キュー名が期待値と一致 |

### シナリオ別の期待結果

| シナリオ ID | 検証対象 | PASS 条件 |
|---|---|---|
| `faq-rent` | Retrieve(KB 検索) | 応答に「27日」+ 支払方法(口座振替/引き落とし)を含み、一般論ワードを含まない |
| `unit-availability` | unit_availability ツール | 応答に空室状況ワード + 金額ワードを含む(SF 実データで回答) |
| `viewing-slots` | viewing_slots ツール(読み取り専用) | 応答に「内見」+ 日付/時刻/枠/空きワードのいずれかを含む。予約(create_viewing)は行わない。枠の件数・特定日時には依存しない(並行データ移行を許容) |
| `create-case` | create_case ツール(3 ターン: 申告 → ヒアリング回答(氏名・状況詳細)→ 承諾・起票) | 応答に「受付番号」を含み、応答中の受付番号で `ReceiptNumber__c` を照合して Case が 1 件実在。削除後 COUNT()=0 |
| `escalate-repair` | Escalate(category=repair) | 修繕班キューへ転送 |
| `escalate-accounting` | Escalate(category=accounting) | 経理班キューへ転送 |

## セッション・データの後始末(ハーネスが自動実行)

- 各セッションは終了時に必ず `disconnect_participant` し、未切断なら `stop_contact` する
- create-case シナリオの Case は判定成否に関わらず SOQL で特定 → CreatedDate ウィンドウ照合 → 削除 → `COUNT()=0` を確認する(ウィンドウ外の実データは削除しない)
- Escalate シナリオはキュー転送後に顧客側から切断する(有人応答は不要)

## 既知の制約

- LLM の応答文言は非決定的。キーワードは頑健なもの(受付番号・27日・キュー名など)に限定しているが、
  bot が想定外の聞き返しをした場合は wait timeout 後に次ステップへ進むため、まれに flake し得る。
  FAIL 時はログの会話全文を確認し、判定ミスか実回帰かを切り分けること
- Escalate の category は AI agent v4 以降(inputSchema に category 追加)が前提。
  v3 以前では category が渡らず全件 BasicQueue に転送され、queue_is 判定は FAIL する
- 実行対象の AI agent はアシスタントのデフォルト(orchestratorConfigurationList)に従う。
  特定バージョンの指定はできない

# 問い合わせ可能物件一覧とデータ取得・回答フロー

作成日: 2026-08-10 / データ取得元: connect-poc org(SOQL 実行)+ S3(person-aws)+ リポジトリ内の実装・フロー export。
本書の数値・一覧はすべて **2026-08-10 時点の実データ** です(推測値なし)。

- 入口(稼働中): チャット Widget(`aws/connect/widget-test.html`)/ 電話 +1 402-810-7536
- どちらも同じ AI エージェント(Q in Connect `poc-self-service` v9・Claude Sonnet 4.5)+ MCP ツール(AgentCore Gateway → Lambda mcp-server → Apex REST `/bot/*`)で応答する

---

## 1. 問い合わせ可能な物件一覧(実データ)

**AI に物件名で聞けば回答できるのは、この 8 棟(全 60 室・空室 15 室)がすべて。**
検索は `Property__c.Name` / `NameKana__c` の**部分一致**(LIKE `%キーワード%`)のため、正式名称でなくても「武蔵小杉」「中目黒」のような通称・一部の語でもヒットしうる(複数一致時は AI が候補を提示して絞り込む)。

| 物件名 | 住所 | 最寄駅(徒歩) | 部屋数 | 空室数 | 空室の賃料レンジ(円) | ルール登録(PropertyRule__c) | 緊急連絡先 |
|---|---|---|---:|---:|---|---|---|
| ヴェルデ武蔵小杉 | 神奈川県川崎市中原区小杉町2-3-5 | 東急東横線 武蔵小杉駅(7分) | 8 | 2 | 72,000〜123,000 | なし | あり(0120-333-444) |
| グランメゾン中目黒 | 東京都目黒区上目黒3-3-3 | 東急東横線 中目黒駅(5分) | 7 | 3 | 168,000〜260,000 | 2 件(ゴミ出し・設備マニュアル) | あり(0120-99-0000 24時間) |
| コートヤード恵比寿 | 東京都渋谷区恵比寿南1-9-4 | JR山手線 恵比寿駅(5分) | 8 | 2 | 98,000〜99,000 | なし | あり(0120-111-222) |
| サンライズ渋谷 | 東京都渋谷区桜丘町1-1 | JR山手線 渋谷駅(8分) | 6 | 1 | 95,000 | 3 件(ゴミ出し・ペット・設備マニュアル) | あり(0120-99-0000 24時間) |
| ステラコート浅草 | 東京都台東区浅草2-10-6 | 東京メトロ銀座線 浅草駅(6分) | 6 | 2 | 69,000〜70,000 | なし | あり(0120-555-666) |
| パークサイド代々木 | 東京都渋谷区代々木3-15-8 | JR山手線 代々木駅(6分) | 10 | 2 | 82,000〜218,000 | なし | あり(0120-99-0000 24時間) |
| メゾン・ド・ソレイユ | 大阪府大阪市北区梅田2-2 | 東急田園都市線 三軒茶屋駅(12分) | 5 | 1 | 78,000 | 2 件(ゴミ出し・手続き案内) | あり(0120-99-0000 24時間) |
| リヴェール横浜反町 | 神奈川県横浜市神奈川区反町2-8-1 | 東急東横線 反町駅(4分) | 10 | 2 | 62,000 | なし | あり(0120-99-0000 24時間) |
| **合計** | | | **60** | **15** | | **7 件** | **8/8 棟** |

> [!NOTE]
> - 「緊急連絡先」は自由記述の `EmergencyContact__c`(全 8 棟登録済み)。時間外の外部転送用に新設した構造化項目 `EmergencyPhone__c` は **全物件で未登録(null)** — 設計 §3-1 Step 2 の時間外転送を実運用する前に要登録。
> - 空室以外のステータス内訳(全体): 入居中 36 / 申込中 3 / 退去予定 3 / リフォーム中 3。AI(unit-availability)は全ステータスの部屋を返し、`空室` のみ `isAvailable=true` として案内する。
> - メゾン・ド・ソレイユの住所(大阪)と最寄駅(三軒茶屋)は org 上のサンプルデータそのまま(不整合含め実データ)。

### 募集中(空室)の部屋 15 室の明細

| 物件名 | 部屋 | 間取り | 面積(㎡) | 賃料(円) | 共益費(円) | 入居可能日 |
|---|---|---|---:|---:|---:|---|
| ヴェルデ武蔵小杉 | 101 | 1K | 23.0 | 72,000 | 8,000 | 2026-08-08 |
| ヴェルデ武蔵小杉 | 301 | 1LDK | 38.5 | 123,000 | 8,000 | 2026-08-08 |
| グランメゾン中目黒 | 201 | 1LDK | 42.0 | 168,000 | 12,000 | 2026-08-08 |
| グランメゾン中目黒 | 202 | 1LDK | 42.0 | 170,000 | 12,000 | 2026-08-18 |
| グランメゾン中目黒 | 501 | 2LDK | 58.0 | 260,000 | 8,000 | 2026-08-08 |
| コートヤード恵比寿 | 101 | 1K | 25.0 | 98,000 | 8,000 | 2026-08-08 |
| コートヤード恵比寿 | 301 | 1K | 25.0 | 99,000 | 8,000 | 2026-08-08 |
| サンライズ渋谷 | 101 | 1K | 25.5 | 95,000 | 8,000 | 2026-08-15 |
| ステラコート浅草 | 101 | 1K | 22.0 | 69,000 | 8,000 | 2026-08-08 |
| ステラコート浅草 | 302 | 1K | 22.0 | 70,000 | 8,000 | 2026-08-08 |
| パークサイド代々木 | 101 | 1K | 22.0 | 82,000 | 8,000 | (未設定) |
| パークサイド代々木 | 301 | 2LDK | 54.0 | 218,000 | 8,000 | (未設定) |
| メゾン・ド・ソレイユ | 102 | 2DK | 45.0 | 78,000 | 5,000 | 2026-08-22 |
| リヴェール横浜反町 | 101 | 2DK | 38.0 | 62,000 | 6,000 | (未設定) |
| リヴェール横浜反町 | 303 | 2DK | 38.0 | 62,000 | 6,000 | (未設定) |

---

## 2. 回答できる FAQ の現在地(実データ)

**FAQ はまだこの 3 件しかない**(`Faq__c` の公開中レコード全件)。この 3 件の範囲外の一般質問には FAQ からは回答できない(→ 未ヒット時の挙動は §3(a) 参照)。

| # | カテゴリ | 質問 | 対象 |
|---|---|---|---|
| 1 | 修繕 | 水道の蛇口から水が漏れています。修理はどこに依頼すればよいですか? | 入居者 |
| 2 | 家賃 | 家賃の支払日と支払方法を教えてください。 | 共通 |
| 3 | 物確・内見 | 内見の予約方法と鍵の受け渡し方法を教えてください。 | 仲介 |

**KB 同期状態(確認済み・一致)**: S3 `s3://amazon-connect-poc-kb-350655711289/faq/` に **3 ファイル**(`<Faq__c レコード Id>.txt`・最終同期 2026-08-10 03:00 JST)があり、公開中 3 レコードと 1:1 で一致 = **同期済み**。

追加方法(1 行): `Faq__c` にレコードを追加して公開フラグ(`IsPublished__c`)を ON にすれば、毎日 03:00 JST の faq-sync Lambda が S3 へ自動反映 → KB に自動取り込みされる。

---

## 3. 問い合わせ種別ごとのデータ取得+回答フロー

### (a) FAQ 質問(faq-search → KB。マスターは Faq__c)

```mermaid
sequenceDiagram
    actor C as 顧客
    participant AI as AIエージェント(Q in Connect v9)
    participant GW as AgentCore Gateway
    participant L as Lambda mcp-server
    participant KB as Q in Connect KB(faq-s3-kb / S3)
    C->>AI: 「家賃の支払日はいつ?」
    AI->>GW: faq-search(query)
    GW->>L: tools/call
    L->>KB: QueryAssistant(上位3件・relevanceScore ≥ 0.5)
    KB-->>L: FAQ 抜粋(title / contentText / score)
    L-->>AI: success + 抜粋
    AI-->>C: FAQ の回答文に基づき回答
```

- **取得するデータ**: KB ドキュメント `faq/<Id>.txt`(マスターは `Faq__c` の Category__c / Question__c / Answer__c / Audience__c。faq-sync が日次で S3 へ変換出力)
- **回答に含まれる内容**: FAQ の回答文(例: 家賃 FAQ →「支払日は毎月 27 日・口座振替」)
- **未ヒット時の挙動**: 閾値(0.5)未満しか無い場合、Lambda は「FAQ に該当する情報が見つかりませんでした。推測で回答せず、Escalate で有人に引き継いでください」を返し、AI は捏造回答せず有人転送(d)へ倒す

### (b) 空室・物確(unit-availability → Apex → 部分一致 → 募集詳細)

```mermaid
sequenceDiagram
    actor C as 顧客(入居希望者・仲介)
    participant AI as AIエージェント
    participant GW as AgentCore Gateway
    participant L as Lambda mcp-server
    participant SF as Apex REST /bot/unit-availability
    participant DB as Property__c / Unit__c
    C->>AI: 「◯◯(物件名)の空きは?」
    AI->>GW: unit-availability(propertyName, roomNumber?)
    GW->>L: tools/call
    L->>SF: POST(JWT 認証)
    SF->>DB: Name/NameKana LIKE %キーワード%(最大10件)→ 配下 Unit__c 全部屋
    DB-->>SF: 物件+部屋レコード
    SF-->>L: property + units[](JSON)
    L-->>AI: success + data
    AI-->>C: 空室の部屋・賃料・入居可能日を案内
```

- **取得するオブジェクト・項目**: `Property__c`(Name・NameKana・住所・最寄駅・徒歩分)+ 配下 `Unit__c` 全部屋(部屋番号・ステータス・階・間取り・面積・向き・賃料・共益費・敷金・礼金・入居可能日・内見可能日・AD・フリーレント・契約種別・水道料区分・ペット可否・鍵管理・物確要否・現況・マイソク URL)
- **回答に含まれる内容**: 空室(`Status__c=空室` のみ `isAvailable=true`)を中心に、賃料・共益費・入居可能日等の募集詳細。roomNumber 指定で 1 室に絞り込み可
- **未特定時の挙動**: 一致 0 件 → `found=false` + 「該当する物件が見つかりませんでした」/ 複数一致 → `candidates`(物件名・住所の一覧)を返し AI が絞り込み質問 / 部屋なし → 「該当する部屋が見つかりませんでした」

### (c) 修繕等の受付(ヒアリング → 復唱確認 → create-case → Case 起票)

```mermaid
sequenceDiagram
    actor C as 顧客
    participant AI as AIエージェント
    participant L as Lambda mcp-server
    participant QC as Q in Connect セッション
    participant SF as Apex BotCaseService
    participant DB as Case
    C->>AI: 「蛇口から水漏れしています」
    AI->>C: 氏名・状況をヒアリング → 内容を復唱
    C->>AI: 「はい、お願いします」(承諾)
    Note over AI: create-case は実行前ユーザー確認 ON
    AI->>L: create-case(recordType, subject, description, ...)
    L->>QC: GetSession / SearchSessions で実 ContactId を解決(失敗時 null)
    L->>SF: POST /bot/create-case(JWT 認証)
    SF->>DB: RecordType 解決(7種+別名) → 10分重複排除 → insert(割当ルール発火)
    DB-->>SF: CaseNumber / OwnerId(キュー)
    SF-->>L: receiptNumber(R+JST日付-CaseNumber)
    L-->>AI: success + 受付番号
    AI-->>C: 「受付番号 R20260810-XXXXX で承りました」
```

- **取得・作成するオブジェクト・項目**: `Case` を新規作成(RecordType・Subject・Description・Origin/Channel__c・BotHandled__c=true・ConnectContactId__c・ContactId・Unit__c・CallbackRequestedAt__c)。割当ルール ConnectBotRouting で担当キューに自動割当、`ReceiptNumber__c` を採番
- **回答に含まれる内容**: 受付番号(`R+JST日付-CaseNumber`)。同一会話・同一件名の 10 分以内再起票は既存 Case を `duplicate=true` で返す(二重起票防止)
- **未特定時の挙動**: セッション解決失敗 → `ConnectContactId__c=null` で起票継続(重複排除はスキップ)/ unitId が形式不正・実在しない → 無視して起票継続(任意項目の不良で受付を落とさない)/ recordType 不明 → 7 分類の候補付きエラーで AI に再指定を促す / Apex 到達後タイムアウト → 「受付済みの可能性があるため再実行しない」案内で二重起票を防止

### (d) 担当者転送(Escalate → カテゴリ → 5 キュー振り分け)

```mermaid
sequenceDiagram
    actor C as 顧客
    participant AI as AIエージェント
    participant LEX as Lex V2(poc-selfservice-bot)
    participant CF as Connect フロー(poc-selfservice-entry / poc-voice-entry)
    participant Q as キュー
    C->>AI: 「担当者と話したい」/ AI 対応範囲外
    AI->>LEX: Escalate(ビルトイン)→ セッション属性 Tool=Escalate / category / reason
    LEX->>CF: 制御返却
    CF->>CF: 属性保存(escalationCategory / escalationReason)→ category を判定
    CF->>Q: カテゴリ別キューへ設定 → TransferContactToQueue
    Q-->>C: オペレーター接続(「担当者におつなぎいたします」)
```

カテゴリ → キュー対応(フロー export `aws/connect/poc-selfservice-entry.json` の実配線):

| category | キュー | 用途 |
|---|---|---|
| emergency | 緊急対応 | 漏水・ガス・火災・閉じ込め(最優先) |
| repair | 修繕班 | 修繕・設備 |
| contract | 契約班 | 契約・更新・解約 |
| accounting | 経理班 | 家賃・引落し |
| brokerage | 仲介対応 | 物確・内見 |
| (上記以外・未設定) | BasicQueue | 総合(フォールバック) |

- **未特定時の挙動**: category が 5 種のいずれにも一致しない場合は BasicQueue へ。転送自体が失敗した場合は「ただいまおつなぎできません。時間をおいて再度お問い合わせください」と案内して終了

### (e) 【今後・予定】物件別ルール(property-rule)と家賃照会(rent-status)— Phase 1.5

> [!IMPORTANT]
> 以下 2 ツールは **設計承認済み・未実装(Phase 1.5 予定)**。現時点の AI はこれらの質問に実データで答えられない。

```mermaid
sequenceDiagram
    actor C as 顧客
    participant AI as AIエージェント
    participant SF as Apex(予定)
    Note over C,SF: property-rule(予定): ゴミ出し・ペット等の物件別ルール
    C->>AI: 「ゴミ出しの曜日は?」
    AI->>SF: property-rule(propertyId または contactId, ruleType?)
    SF-->>AI: PropertyRule__c(RuleType / Body / CollectionSchedule / DocumentKey)
    AI-->>C: ルールを要約して回答
    Note over C,SF: rent-status(予定): 当月家賃の照会(identify で特定済みの相手のみ)
    C->>AI: 「今月の家賃は?」
    AI->>SF: rent-status(contactId 必須, billingMonth?)
    SF-->>AI: RentInvoice__c(金額 / 期日 / 入金状況)
    AI-->>C: 金額・期日・入金状況を即答
```

- property-rule: `PropertyRule__c` 参照(現登録 7 件・3 物件のみ → §1 の表)。propertyId か contactId(契約中物件から解決)で特定
- rent-status: `RentInvoice__c` 参照。**contactId 必須 = 発信者特定済みの本人のみ**。照会のみで金銭の変更 API は構造的に非搭載。滞納相談・支払交渉は即・有人転送

---

## 4. データ鮮度の一覧表

| データ | 参照経路 | 鮮度 |
|---|---|---|
| 物件(Property__c)・部屋(Unit__c) | unit-availability → Apex が毎回 SOQL 実行 | **リアルタイム**(Salesforce の更新が次の質問から即反映) |
| Case(受付) | create-case → Apex が即時 insert・採番 | **リアルタイム**(会話中に起票され Salesforce に即表示) |
| FAQ(Faq__c → KB) | faq-sync Lambda(毎日 03:00 JST)→ S3 → KB 自動取り込み | **日次同期**(Faq__c の変更が AI 回答に反映されるのは最長で翌日 03:00 過ぎ。faq-sync Lambda の手動実行で即時反映も可) |
| 物件別ルール(PropertyRule__c)・家賃(RentInvoice__c) | Phase 1.5 で提供予定 | (提供開始後はリアルタイム参照の予定) |

---

## 出典(実データの取得方法)

- 物件・部屋・ルール・FAQ: connect-poc org へ SOQL(`Property__c` 全件 / `Unit__c` の GROUP BY 集計・空室明細 / `PropertyRule__c` 集計 / `Faq__c` 全件)— 2026-08-10 実行
- KB 同期状態: `aws s3 ls s3://amazon-connect-poc-kb-350655711289/faq/`(profile: person-aws)
- キュー振り分け: `aws/connect/poc-selfservice-entry.json`(フロー export)+ `aws connect list-queues` + `aws/terraform/locals.tf`
- ツール挙動: `aws/lambda/mcp-server/tools.mjs` / `qconnect-client.mjs` / `aws/lambda/faq-sync/index.mjs` / `salesforce/force-app/main/default/classes/BotUnitService.cls` / `BotCaseService.cls`
- 設計参照: `docs/draft/bot-architecture-2026.md` §2-1(ツール仕様)・§3-2(委任マトリクス)・§3-3(有人転送表)

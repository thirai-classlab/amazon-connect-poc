# 問い合わせボット「現在できること」の網羅版(チャネル・ツール・データ・回答フロー)

**最終更新: 2026-08-10 — 現在できることの網羅版**(データ取得元: connect-poc org への SOQL + S3(person-aws)+ リポジトリ内の実装・フロー export。数値・一覧はすべて 2026-08-10 時点の実データ・実装で、推測値なし)

更新履歴: 2026-08-10 rev.2 全面拡充 — 物件一覧・フロー版(同日 rev.1)にチャネル 2 系統 / 全ツール網羅 / 本人確認の現状 / 安全設計 / 実装中(Phase 1.5)/ 既知の制約を追補。実データ表は同日 SOQL で再確認済み。

---

## 0. 全体像(1 枚図)

チャット・電話とも**同じ AI エージェント**(Q in Connect `poc-self-service` **v10**・Claude Sonnet 4.5)+ 同じ MCP ツール群(AgentCore Gateway → Lambda mcp-server → Apex REST `/bot/*` / KB)で応答する。入口フローの差分は音声用 2 アクション(TTS ボイス / 言語コード)のみ。

```mermaid
flowchart LR
    W["① チャット Widget<br/>(widget-test.html)"] --> CF1["フロー poc-selfservice-entry"]
    P["② 電話 +1 402-810-7536"] --> CF2["フロー poc-voice-entry<br/>(Kazuha Neural / ja-JP)"]
    CF1 --> LEX["Lex V2 poc-selfservice-bot<br/>(AMAZON.QInConnectIntent)"]
    CF2 --> LEX
    LEX --> AI["AI エージェント poc-self-service v10<br/>(Claude Sonnet 4.5)"]
    AI --> GW["AgentCore Gateway(MCP)"]
    GW --> L["Lambda mcp-server"]
    L --> SF["Apex REST /bot/*<br/>(Salesforce connect-poc org)"]
    L --> KB["Q in Connect KB faq-s3-kb<br/>(S3・FAQ 3 件)"]
    AI -. "Escalate 時は制御返却" .-> CF1
    AI -. "同左" .-> CF2
```

| いまできること | 使うツール | 詳細 |
|---|---|---|
| FAQ 回答(公開 3 件) | faq-search | §2(a) |
| 空室・物確(8 棟 60 室の実データ) | unit-availability | §2(b) |
| 修繕等の受付(Case 起票・受付番号発行) | create-case | §2(c) |
| 担当者転送(カテゴリ別 5 キュー + 総合) | Escalate(ビルトイン) | §2(d) |
| 資料照会(マイソク URL 等) | send-doc | §2(e) |
| 顧客特定(電話番号 → 契約・Case 履歴) | identify | §3(自動配線は実装中) |

---

## 1. 入口チャネル(2 系統)

### ① チャット Widget(検証ページ)

- **開始方法**: リポジトリの `aws/connect/widget-test.html` をローカル HTTP サーバで配信して開く(運用実績: `http://localhost:8080`)→ 右下のチャットボタンをクリック
- **体験の流れ**: 「こんにちは。AIアシスタントが対応いたします。ご用件をお知らせください。」の挨拶 → 自由文で質問(FAQ・空室・受付・転送・資料の §2 全機能が利用可)。text/markdown とインタラクティブメッセージに対応
- **注意**: コンソールでウィジェットスニペットが再生成されると埋め込みと不一致になり 403(既知の制約 §7)

### ② 電話 +1 402-810-7536(日本語音声)

- **開始方法**: `+1 402-810-7536` へ架電(**米国番号のため発信側に国際通話料**。番号維持費は $0.06/日)
- **体験の流れ**: 「お電話ありがとうございます。AIアシスタントが対応いたします。ご用件をお話しください。」→ 日本語音声 **Kazuha(Neural)** が応答・日本語 ASR(ja-JP)で聞き取り。チャットと同一の AI・ツールで §2 全機能が利用可
- **バージイン対応(v10 改善済み)**: 読み上げ中の相槌(「うんうん」等)で読み上げが中断されても話が飛ばないよう、**①冒頭 1 文で要点を言い切る ②直後の相槌のみでは話題を進めず要点を言い直す ③顧客が言っていない部屋番号への決め打ち禁止** を instruction 化(実通話障害の対策。チャット回帰 5/5 PASS 確認済み・音声の実弾再確認は実機架電待ち)
- **フロー実体**: `aws/connect/poc-voice-entry.json`(チャット入口と同一構成の先頭に `UpdateContactTextToSpeechVoice`(Kazuha/Neural)+ `UpdateContactData`(ja-JP)を前置)

---

## 2. AI が現在できること(全ツールの網羅)

AI エージェント v10 のツール構成: **ビルトイン 3**(Escalate / Return to Control / Retrieve — Retrieve は instruction で無効化し faq-search に一本化)+ **MCP 6 種**(identify / unit-availability / create-case / send-doc / faq-search / sms-otp — sms-otp は Phase 2 スタブで呼んでも NotImplemented)。create-case のみ実行前ユーザー確認 ON。

### (a) FAQ 回答(faq-search → KB。マスターは Faq__c)

```mermaid
sequenceDiagram
    actor C as 顧客
    participant AI as AIエージェント(v10)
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
- **回答に含まれる内容**: FAQ の回答文(例: 家賃 FAQ →「支払日は毎月 27 日・口座振替」)。回答は検索結果の contentText のみに基づき、一般論・推測での補完は instruction で禁止
- **未ヒット時の挙動**: 閾値(0.5)未満しか無い場合、Lambda は「FAQ に該当する情報が見つかりませんでした。推測で回答せず、Escalate で有人に引き継いでください」を返し、AI は捏造回答せず有人転送(d)へ倒す
- **回答できる範囲**: 公開中の 3 件のみ(§4-2 の表)。範囲外は上記の未ヒット挙動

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
    AI-->>C: 空室の部屋・賃料・入居可能日を案内(音声は要点先出し)
```

- **取得するオブジェクト・項目**: `Property__c`(Name・NameKana・住所・最寄駅・徒歩分)+ 配下 `Unit__c` 全部屋(部屋番号・ステータス・階・間取り・面積・向き・賃料・共益費・敷金・礼金・入居可能日・内見可能日・AD・フリーレント・契約種別・水道料区分・ペット可否・鍵管理・物確要否・現況・マイソク URL)
- **回答に含まれる内容**: 空室(`Status__c=空室` のみ `isAvailable=true`)を中心に、賃料・共益費・入居可能日等の募集詳細。roomNumber 指定で 1 室に絞り込み可
- **未特定時の挙動**: 一致 0 件 → `found=false` + 「該当する物件が見つかりませんでした」/ 複数一致 → `candidates`(物件名・住所の一覧)を返し AI が絞り込み質問 / 部屋なし → 「該当する部屋が見つかりませんでした」
- **問い合わせ可能な物件**: 8 棟 60 室(全量は §4-1 の表)

### (c) 修繕等の受付(3 ターン: ヒアリング → 復唱確認 → 承諾 → 受付番号発行)

```mermaid
sequenceDiagram
    actor C as 顧客
    participant AI as AIエージェント
    participant L as Lambda mcp-server
    participant QC as Q in Connect セッション
    participant SF as Apex BotCaseService
    participant DB as Case
    C->>AI: 「蛇口から水漏れしています」(1ターン目)
    AI->>C: 氏名・状況をヒアリング → 内容を復唱(2ターン目)
    C->>AI: 「はい、お願いします」(3ターン目 = 承諾)
    Note over AI: create-case は実行前ユーザー確認 ON(承諾必須)
    AI->>L: create-case(recordType, subject, description, ...)
    L->>QC: GetSession / SearchSessions で実 ContactId を解決(失敗時 null)
    L->>SF: POST /bot/create-case(JWT 認証)
    SF->>DB: RecordType 解決(7分類+日本語別名32語) → 10分重複排除 → insert(割当ルール発火)
    DB-->>SF: CaseNumber / OwnerId(キュー)
    SF-->>L: receiptNumber(R+JST日付-CaseNumber)
    L-->>AI: success + 受付番号
    AI-->>C: 「受付番号 R20260810-XXXXX で承りました」
```

- **受け付けられる種別**: Repair(修繕・設備)/ Complaint(クレーム)/ ContractChange(更新・解約)/ KeyAccess(鍵・入退室)/ Rent(家賃)/ BrokerInquiry(物確・内見)/ Other の 7 分類。**日本語別名 32 語**(「水漏れ」「締め出し」「内見予約」など。`BotCaseService.RECORD_TYPE_ALIASES` 実測)でも解決できる
- **取得・作成するオブジェクト・項目**: `Case` を新規作成(RecordType・Subject・Description・Origin/Channel__c・BotHandled__c=true・ConnectContactId__c・ContactId・Unit__c・CallbackRequestedAt__c)。割当ルール ConnectBotRouting で担当キューに自動割当、`ReceiptNumber__c` を採番
- **回答に含まれる内容**: 受付番号(`R+JST日付-CaseNumber`)。受付番号はツール応答の値のみ発話可(推測・生成は instruction で禁止)
- **重複起票防止**: 同一会話(connectContactId)・同一件名の 10 分以内再起票は既存 Case を `duplicate=true` で返す(二重登録なし)
- **未特定時の挙動**: セッション解決失敗 → `ConnectContactId__c=null` で起票継続(重複排除はスキップ)/ unitId が形式不正・実在しない → 無視して起票継続(任意項目の不良で受付を落とさない)/ recordType 不明 → 7 分類の候補付きエラーで AI に再指定を促す / Apex 到達後タイムアウト → 「受付済みの可能性があるため再実行しない」案内で二重起票を防止

### (d) 担当者転送(Escalate → カテゴリ → 5 キュー + 総合)

**「人と話したい」の発話で AI 対応を待たず即・転送**(v6 以降の instruction で Escalate 優先を明記・実チャット確認済み)。AI の対応範囲外・FAQ 未ヒット時も同じ経路に倒れる。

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

カテゴリ → キュー対応(フロー export `aws/connect/poc-selfservice-entry.json` / `poc-voice-entry.json` の実配線。両フローで同一):

| category | キュー | 用途 |
|---|---|---|
| emergency | 緊急対応 | 漏水・ガス・火災・閉じ込め(最優先) |
| repair | 修繕班 | 修繕・設備 |
| contract | 契約班 | 契約・更新・解約 |
| accounting | 経理班 | 家賃・引落し |
| brokerage | 仲介対応 | 物確・内見 |
| (上記以外・未設定) | BasicQueue | 総合(フォールバック) |

- **未特定時の挙動**: category が 5 種のいずれにも一致しない場合は BasicQueue へ。転送自体が失敗した場合は「ただいまおつなぎできません。時間をおいて再度お問い合わせください」と案内して終了

### (e) 資料照会(send-doc → マイソク URL 等)

```mermaid
sequenceDiagram
    actor C as 顧客(主に仲介)
    participant AI as AIエージェント
    participant GW as AgentCore Gateway
    participant L as Lambda mcp-server
    participant SF as Apex REST /bot/send-doc
    participant DB as Unit__c
    C->>AI: 「◯◯101号室のマイソクをください」
    AI->>GW: send-doc(unitId または propertyName+roomNumber)
    GW->>L: tools/call
    L->>SF: POST(JWT 認証)
    SF->>DB: 部屋を特定 → 資料 URL 項目を収集
    DB-->>SF: MaisokuUrl__c / ImageUrl__c / VrImageUrl__c
    SF-->>L: documents[](type / label / url)
    L-->>AI: success + data
    AI-->>C: 資料の URL を回答文中に提示
```

- **取得するデータ**: 部屋(`Unit__c`)の **募集図面マイソク**(`MaisokuUrl__c`)/ **物件画像**(`ImageUrl__c`)/ **VR 内見**(`VrImageUrl__c`)の URL 一覧。unit-availability の結果に含まれる unitId、または propertyName + roomNumber の組で部屋を指定
- **回答に含まれる内容**: チャットでは AI が回答文中に URL を提示(ツール自体は照会のみ。設計上の送付手段 = チャット添付・SMS リンクのうち、電話向け SMS リンク送付は未配線)
- **未登録時の挙動**: 資料未登録の部屋は `documents` が空 + 「送付可能な資料が登録されていません。」

---

## 3. 本人確認の現状(できること・できないこと)

| チャネル | 現状 | 内容 |
|---|---|---|
| チャット | **匿名 + 自己申告** | Cognito(Customer authentication)未導入のため本人確認なし。氏名等の自己申告は Case 起票に使うが本人確認ではない。identify ツールに自己申告の電話番号を渡して照会することは技術的に可能だが、本人確認としては成立しない |
| 電話 | **発信者番号による自動特定 — 配線は実装中(本日完了予定・§6)** | identify ツール(E.164 番号 → 呼者区分 tenant/broker/unknown・Contact/Account・有効契約一覧・未クローズ Case 一覧を一括返却)は稼働中だが、現行フローは発信者番号を AI に渡していない |

**未特定時に「できないこと」(意図した拒否)**:

- **契約情報(契約内容・期間)・家賃額・入金状況の開示はしない**。個人の契約に紐づく情報の照会は、発信者特定済みの本人のみに限定する設計(rent-status は contactId 必須 = §6)
- 鍵・暗証番号の案内はしない(そもそも開示 API 非搭載 = §5。鍵・入退室系の本人確認強化 SMS OTP は Phase 2 — sms-otp ツールは現在スタブで、呼んでも NotImplemented が返り有人引き継ぎになる)

---

## 4. 問い合わせ可能な物件・データの現在地(実データ)

2026-08-10 SOQL 再確認済み: **物件 8 棟・60 室・空室 15 / PropertyRule 7 件(3 物件)/ FAQ 公開 3 件** — 下表と一致。

### 4-1. 問い合わせ可能な物件一覧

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

### 4-2. 回答できる FAQ の現在地

**FAQ はまだこの 3 件しかない**(`Faq__c` の公開中レコード全件)。この 3 件の範囲外の一般質問には FAQ からは回答できない(→ 未ヒット時の挙動は §2(a) 参照)。

| # | カテゴリ | 質問 | 対象 |
|---|---|---|---|
| 1 | 修繕 | 水道の蛇口から水が漏れています。修理はどこに依頼すればよいですか? | 入居者 |
| 2 | 家賃 | 家賃の支払日と支払方法を教えてください。 | 共通 |
| 3 | 物確・内見 | 内見の予約方法と鍵の受け渡し方法を教えてください。 | 仲介 |

**KB 同期状態(確認済み・一致)**: S3 `s3://amazon-connect-poc-kb-350655711289/faq/` に **3 ファイル**(`<Faq__c レコード Id>.txt`・最終同期 2026-08-10 03:00 JST)があり、公開中 3 レコードと 1:1 で一致 = **同期済み**。

追加方法(1 行): `Faq__c` にレコードを追加して公開フラグ(`IsPublished__c`)を ON にすれば、毎日 03:00 JST の faq-sync Lambda が S3 へ自動反映 → KB に自動取り込みされる。

### 4-3. データ鮮度の一覧表

| データ | 参照経路 | 鮮度 |
|---|---|---|
| 物件(Property__c)・部屋(Unit__c)・資料 URL | unit-availability / send-doc → Apex が毎回 SOQL 実行 | **リアルタイム**(Salesforce の更新が次の質問から即反映) |
| Case(受付) | create-case → Apex が即時 insert・採番 | **リアルタイム**(会話中に起票され Salesforce に即表示) |
| FAQ(Faq__c → KB) | faq-sync Lambda(毎日 03:00 JST)→ S3 → KB 自動取り込み(EventBridge イベント駆動) | **日次同期**(Faq__c の変更が AI 回答に反映されるのは最長で翌日 03:00 過ぎ。faq-sync Lambda の手動実行で即時反映も可) |
| 物件別ルール(PropertyRule__c)・家賃(RentInvoice__c) | Phase 1.5 で提供(§6・実装中) | (提供開始後はリアルタイム参照) |

---

## 5. 安全設計(構造的に「できないこと」)

| 分類 | 内容 |
|---|---|
| **金銭変更・契約変更・暗証番号の構造的非搭載** | これらを実行する API 自体を AI に与えていない(Apex REST `/bot/*` にエンドポイントが存在しない = 構造的排除)。rent-status 追加後(§6)も金銭は**照会のみ**で変更 API は非搭載のまま |
| **create-case の承諾必須** | create-case は AI エージェント設定で**実行前ユーザー確認 ON**(全ツール中これのみ)。復唱確認 → 顧客の承諾なしには起票されない |
| **受付番号の捏造禁止** | 顧客に伝える受付番号はツール応答の `receiptNumber` の値のみ(応答を受け取る前に番号を口にすることを instruction で禁止) |
| **二重登録防止** | ① 同一会話・同一件名の 10 分以内再起票は既存 Case を `duplicate=true` で返す ② create-case の Apex 呼び出しは 15 秒タイムアウト・**再試行禁止**(読み取り系 4 ツールは 9 秒 + 残り時間予算ガード付き 1 回再試行) ③ タイムアウト時は「受付済みの可能性があるため再実行しない」案内 |
| **FAQ の捏造防止** | 回答は検索結果の contentText のみに基づく。未ヒット(閾値 0.5 未満)時は推測回答せず有人転送へ(§2(a)) |
| **不良入力で受付を落とさない** | 形式不正の unitId は Lambda が除去・実在しない unitId は Apex が無視し、いずれも起票は継続(受付機会の喪失 > 任意項目の欠落、の設計判断) |

---

## 6. 実装中(本日完了予定)— Phase 1.5(完了後に「できること」へ昇格)

> [!IMPORTANT]
> 以下は**設計承認済み(bot-architecture-2026.md rev.5 §2-1)・本日(2026-08-10)実装中**。完了後に本書の §2 / §3 へ昇格させる。それまで AI はこれらの質問に実データで答えられない。

| 項目 | 内容 | 昇格先 |
|---|---|---|
| **rent-status** | 当月家賃の照会(`RentInvoice__c`: 金額・期日・入金状況)。**contactId 必須 = 発信者特定済みの本人のみ**。照会のみで金銭変更 API は非搭載。滞納相談・支払交渉は即・有人転送 | §2 に (f) として追加 |
| **property-rule** | 物件別ルール(`PropertyRule__c`: ゴミ出し・ペット等。現登録 7 件・3 物件 → §4-1)。propertyId か contactId(契約中物件から解決)で特定 | §2 に (g) として追加 |
| **電話の自動顧客特定(発信者番号配線)** | 入口フローで発信者番号を AI に渡し、会話冒頭の identify 自動実行で「◯◯様ですね」から始まる体験に。rent-status の前提 | §3 の電話行を「稼働中」へ |
| **AI agent v11** | 上記ツールを組み込んだ新バージョン公開 + セキュリティプロファイル再関連付け | — |

```mermaid
sequenceDiagram
    actor C as 顧客
    participant AI as AIエージェント(v11 予定)
    participant SF as Apex REST /bot/*(実装中)
    Note over C,SF: property-rule(実装中): ゴミ出し・ペット等の物件別ルール
    C->>AI: 「ゴミ出しの曜日は?」
    AI->>SF: property-rule(propertyId または contactId, ruleType?)
    SF-->>AI: PropertyRule__c(RuleType / Body / CollectionSchedule / DocumentKey)
    AI-->>C: ルールを要約して回答
    Note over C,SF: rent-status(実装中): 当月家賃の照会(特定済みの本人のみ)
    C->>AI: 「今月の家賃は?」
    AI->>SF: rent-status(contactId 必須, billingMonth?)
    SF-->>AI: RentInvoice__c(金額 / 期日 / 入金状況)
    AI-->>C: 金額・期日・入金状況を即答
```

---

## 7. 既知の制約

| 制約 | 内容 |
|---|---|
| FAQ 反映は同期タイミング依存 | Faq__c の追加・変更が AI 回答に反映されるのは日次同期(03:00 JST)後。急ぐ場合は faq-sync Lambda の手動実行(§4-3) |
| LLM の非決定性 | 同じ質問でも言い回し・ヒアリング順が揺れうる。回帰ハーネス(5 シナリオ: FAQ 実データ回答 / 物確全室列挙 / create-case 3 ターン起票 / Escalate 修繕班・経理班転送)で監視し、agent 新版公開時に全 PASS を確認する運用 |
| 米国番号(+1) | 発信側に国際通話料が発生。050 番号への移行は本番判断時(KYC 申請リードタイム 2〜6 週) |
| PoC データ | 物件・FAQ・契約はサンプルデータ(メゾン・ド・ソレイユの住所不整合等も実データのまま)。`EmergencyPhone__c` 全物件未登録(§4-1 NOTE) |
| チャット Widget スニペット | コンソールで再生成されると埋め込み先(`aws/connect/widget-test.html`)と不一致になり 403。再生成時は差し替えが必要 |
| 音声の自動テスト不可 | Connect Test & Simulate API の応答検証(observe)が英語のみ対応のため、日本語 AI 応答の自動判定は不可。音声の確認は実機架電で行う(v10 の実弾再確認も実機待ち) |

---

## 出典(実データ・実装の確認方法)

- 物件・部屋・ルール・FAQ・請求: connect-poc org へ SOQL(`Property__c` 全件 / `Unit__c` の GROUP BY 集計・空室明細 / `PropertyRule__c` 集計 / `Faq__c` 公開全件 / `RentInvoice__c` 件数)— 2026-08-10 実行・再確認
- KB 同期状態: `aws s3 ls s3://amazon-connect-poc-kb-350655711289/faq/`(profile: person-aws)
- チャネル・キュー振り分け: `aws/connect/poc-selfservice-entry.json` / `aws/connect/poc-voice-entry.json`(フロー export)+ `aws connect list-queues` + `aws/terraform/locals.tf`
- ツール定義・挙動: `aws/lambda/mcp-server/tool-schema.json`(ツール実定義)/ `tools.mjs`(タイムアウト・再試行)/ `qconnect-client.mjs`(FAQ 閾値 0.5)/ `aws/lambda/faq-sync/index.mjs` / `salesforce/force-app/main/default/classes/BotUnitService.cls`(物確・資料 URL)/ `BotCaseService.cls`(別名 32 語・10 分重複排除)/ `BotIdentifyService.cls`
- 稼働状態・バージョン: `docs/PROJECT-STATE.md`(2026-08-10 時点 = AI agent v10・Phase 1 完了・電話最小開通)
- 設計参照: `docs/draft/bot-architecture-2026.md` rev.5 §2-1(ツール仕様・rent-status / property-rule)・§3-2(委任マトリクス)・§3-3(有人転送表)

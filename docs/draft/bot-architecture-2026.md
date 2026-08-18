# AWS ボットアーキテクチャ概要設計(2026-08 版)

- ステータス: **rev.6(2026-08-10)承認済み — rev.5(2026-08-09 承認)からの拡張(下記 ★ 印)はすべて実装完了・実データ検証済み。2026-08-10 ユーザー承認取得済み**
- 起案日: 2026-08-08(rev.3: 全機能棚卸し 2 調査を反映 — Voice ID EOL・MCP 標準化・新料金体系・標準コールバック等)
- 改訂履歴: **rev.6(2026-08-10)実装反映**: ★ agentic voice 移行完了(音声 2 フローを `AIKO`/`connect:agentic`/ja-JP へ・**API/Terraform のみで管理可能を実証**・UI 不要)/ ★ 米国番号 2 本運用(+1 402-810-7536=入居者入口 poc-voice-entry・+1 347-758-5073=仲介物確入口 poc-voice-broker-entry)/ ★ 内見管理ツール 2 種追加(viewing-slots / create-viewing・前後枠案内。別起案 [`viewing-reservation-redesign.md`](./viewing-reservation-redesign.md) 由来を本設計へ統合)/ ★ AI agent v17→v18(broker mode: 物確要点先出し・物確→内見→予約→マイソクのシームレス動線・send_doc を仲介でも許可 / v18: 社名 identity「デモ管理会社」+ 入居者/仲介の問い合わせルーティング明示)/ ★ channelMode(broker)を QiC セッションデータへ配線 / ★ チャットの入居者/仲介分離(HostedWidget-channelMode 属性でデモのセクション別チャット → 音声=番号と同じ channelMode 方式)/ ★ ノイズ対策(Lex ja_JP speechDetectionSensitivity=Default→HighNoiseTolerance・実機で「周りの音を拾いすぎる」改善を確認)/ rev.5(2026-08-09)番号方針を実態反映(PoC = 米国番号 1 本、050 KYC は本番 Go 判断の 1.5 ヶ月前に申請)+ §6 コスト実態反映(米国番号・KMS CMK・Gateway)+ MCP ツール 2 種追加(rent-status / property-rule = Phase 1.5)+ 審査状況照会(Application__c)を Phase 2 に明記 / rev.4(2026-08-09)MCP 接続を Bedrock AgentCore Gateway 経由に変更(承認済み起案 [`mcp-agentcore-gateway-update.md`](./mcp-agentcore-gateway-update.md) の差分を反映。機能・業務ロジック・AI 委任マトリクスは不変)
- ユーザー決定事項: Salesforce Contact Center with Amazon Connect は不使用
- 設計原理(第一原理): **顧客は最短で解決したい(待たない・たらい回されない・二度言わない)/ 管理会社は人の時間を判断と交渉だけに使いたい / 生命・財産リスクは全てに優先**

## 1. 全機能調査で確定した前提(公式ドキュメント実査)

| # | 事実 | 設計への反映 |
|---|---|---|
| 1 | **日本語 agentic voice が東京で利用可能**(2026-07 言語拡大 + 公式リージョン表で東京確認) | 電話も AI agents で構成(Lex IVR は補助)。**【rev.6 実装済み】音声 2 フローを agentic voice 化(TTS=`AIKO`・エンジン=`connect:agentic`・言語=ja-JP)。前提の Connect Customer 有効化はコンソールのみ、フロー側 2 値は API/Terraform で管理可能を実証。Nova 2 Sonic の日本語 S2S は将来切替(ウォッチ)** |
| 2 | **AI agents のツールは MCP が正式方式** + Bedrock Knowledge Bases 複数接続(接続は [AI agent MCP tools](https://docs.aws.amazon.com/connect/latest/adminguide/ai-agent-mcp-tools.html) / [MCP サーバ統合](https://docs.aws.amazon.com/connect/latest/adminguide/3p-apps-mcp-server.html) のとおり AgentCore Gateway 経由) | Salesforce 連携は MCP ツールで実装 |
| 3 | **Voice ID(声紋認証)は 2026-05-20 で EOL** | 本人確認は SMS OTP(電話)+ Customer authentication(チャット・Cognito・追加費用なし)の二段構え |
| 4 | **Queued callback が標準機能**(待ち順維持・リトライ・チャット/Email 起点の音声折り返し) | 折り返しは自作せず標準機能を採用 |
| 5 | **Persistent chat(7 日継続)+ 添付(〜100MB)+ 既読 + Push** | マイソクはチャット添付で送付(SMS はリンク送付で補完) |
| 6 | **新料金体系: 音声 $0.038/分・チャット $0.01/msg に AI 全部込み**(agentic セルフサービス・エージェント支援・会話分析・自動評価を包含) | AI 従量の個別積算を廃止。Contact Lens「見送り」判断を撤回(込みのため採用) |
| 7 | **ポストコンタクト要約が日本語対応**(2026-06) | 通話要約を Salesforce 活動記録へ自動転記 |
| 8 | **顧客コンテキストのセルフサービス引き渡し**(2026-04) | 特定済み顧客の再認証なしボット対話 |
| 9 | **会話テスト/シミュレーション API**(音声 2026-02・チャット 2026-03) | ボットの E2E 回帰テストを CI 化(docs/test-catalog/ と直結) |
| 10 | **Outbound Campaigns は東京→日本国内番号に発信可** | Phase 3 の更新案内・督促の自動架電に採用 |
| 11 | 営業時間の定期オーバーライド(2026-01)・フローのネスト JSON/配列ループ | 祝日運用・物件リスト応答のフロー簡素化 |
| 12 | 米国番号 = $0.06/日(KYC 不要・即時取得・東京インスタンスから取得可を確認済み)/ 050 = $0.10/日(KYC 必要: 2〜6 週・最大 60 日)/ 0120 = $0.48/日 + 着信 $0.08/分 | **【rev.6】PoC は米国番号 2 本で実施(取得・配線済み)**: +1 402-810-7536(入居者入口 poc-voice-entry)/ +1 347-758-5073(仲介物確入口 poc-voice-broker-entry)。050 × 2 の KYC は本番 Go 判断の 1.5 ヶ月前に申請開始 |

出典: [機能別リージョン表](https://docs.aws.amazon.com/connect/latest/adminguide/regions.html) / [Voice ID EOL](https://docs.aws.amazon.com/connect/latest/adminguide/amazonconnect-voiceid-end-of-support.html) / [agentic self-service(MCP)](https://docs.aws.amazon.com/connect/latest/adminguide/agentic-self-service.html) / [Queued callback](https://docs.aws.amazon.com/connect/latest/adminguide/setup-queued-cb.html) / [Customer authentication](https://docs.aws.amazon.com/connect/latest/adminguide/customer-auth.html) / [料金](https://aws.amazon.com/products/connect/customer/pricing/) / [次世代 Connect(2025-03)](https://aws.amazon.com/about-aws/whats-new/2025/03/next-generation-amazon-connect-ai-improves-customer-interaction) / [agentic voice 日本語(2026-07)](https://aws.amazon.com/about-aws/whats-new/2026/07/amazon-connect-agentic-voice/)

## 2. 全体アーキテクチャ

```mermaid
flowchart LR
    subgraph CUST["顧客"]
        TN["入居者"]
        BR["仲介業者"]
    end
    subgraph CONN["Amazon Connect Customer(東京・Customer プラン)"]
        N1["入居者入口<br/>(PoC: 米国 +1 402-810-7536)"]
        N2["物確専用ダイヤル<br/>(rev.6: 米国 +1 347-758-5073 配線済み)"]
        WG["チャット Widget<br/>(Persistent・添付・既読)"]
        FLOW["Contact Flow<br/>(番号判定/緊急判定/営業時間/コンテキスト引渡)"]
        AIA["Connect AI agents<br/>(agentic voice + チャット共通)<br/>guardrails・PII レダクション"]
        CB["Queued callback(標準)"]
        Q["カテゴリ別キュー 5 本"]
        SUM["日本語ポストコンタクト要約"]
        TRC["AI agent traces + 自動評価"]
    end
    GW["Bedrock AgentCore Gateway(東京)<br/>MCP エンドポイント<br/>inbound auth: Connect OIDC JWT<br/>(Discovery URL + aud=Gateway ID)"]
    subgraph TOOLS["MCP ツール層(Lambda target)"]
        M1["identify(本人/業者特定)"]
        M2["unit-availability(物確)"]
        M3["create-case(復唱確認→起票)"]
        M4["send-doc(マイソク添付/SMS)"]
        M5["sms-otp(電話の本人確認)"]
        M6["rent-status(家賃請求照会)<br/>Phase 1.5"]
        M7["property-rule(物件ルール照会)<br/>Phase 1.5"]
        M8["viewing-slots(内見空き枠照会)<br/>rev.6 ★"]
        M9["create-viewing(内見予約+前後枠)<br/>rev.6 ★"]
    end
    subgraph KB["ナレッジ"]
        K1["S3 KB(FAQ/規約 — Faq__c から同期)"]
    end
    subgraph SF["Salesforce(唯一の真実源)"]
        REST["Apex REST /bot/*"]
        ACT["活動記録(要約自動転記)"]
        POP["CTI 画面ポップ(AIサマリ付き)"]
    end
    TN --> N1 & WG
    BR --> N2 & N1
    N1 & N2 & WG --> FLOW --> AIA
    AIA -- "MCP(JWT・30 秒タイムアウト)" --> GW
    GW -- "IAM(Gateway 実行ロール<br/>lambda:InvokeFunction)" --> TOOLS --> REST
    AIA --> K1
    AIA -->|エスカレーション| Q --> POP
    FLOW --> CB
    SUM --> ACT
```

- 音声・チャットとも**同一の AI agent・同一の MCP ツール**。チャネル差はフローと音声設定のみ。**MCP 接続は AgentCore Gateway 経由。ツール実体は Lambda target**
- **【rev.6】仲介入口(poc-voice-broker-entry)はコンタクト属性 `channelMode=broker` を QiC セッションデータ(namespace=Custom / key=channelMode)へ登録**(Lambda qic-session-data 拡張 → wisdom UpdateSessionData)。AI agent v18 が broker mode で物確優先・シームレス動線に切替(単一エージェント内のモード分岐。エージェント本体はチャネル・入口を問わず共通)
- Connect Cases / Customer Profiles(データ基盤としては)不使用 — 真実源は Salesforce。※Customer authentication のプロファイル自動作成は認証用途に限定
- チャットの本人確認 = **Customer authentication(Cognito)**、電話の本人確認強化(鍵・入退室系)= **SMS OTP**(Voice ID は EOL のため)。**Gateway inbound auth は Connect 自身の OIDC を使用し Cognito とは独立**

### 2-1. MCP ツール一覧(Apex REST `/bot/{action}` エンドポイント対応)

ツール名 = Apex REST の action 名(`POST /services/apexrest/bot/{action}`・BotRestApi がディスパッチ)。1 呼び出し 1 責務・照会と書き込みを分離。

| ツール(= action) | フェーズ | 入力 | 出力 |
|---|---|---|---|
| identify | 1(実装済) | phoneE164 | 呼者区分(tenant / broker / unknown)・Contact / Account・有効契約一覧・未クローズ Case 一覧(前回対応者含む) |
| unit-availability | 1(実装済) | propertyName(部分一致)・roomNumber(任意) | 部屋ごとの募集状況(賃料・共益費・敷金礼金・入居可能日・内見可否・AD 等)。複数一致時は candidates |
| create-case | 1(実装済) | connectContactId・recordType・subject(必須)+ description・contactId・unitId・callbackRequestedAt・channel | receiptNumber(R+JST日付+CaseNumber)。同一会話の再起票は duplicate=true |
| send-doc | 1(実装済) | unitId または propertyName+roomNumber | 送付可能資料(マイソク・画像・VR)の URL 一覧(送付自体は Connect 側機能) |
| sms-otp | 2(スタブ) | phoneE164 | OTP 送信・検証結果 |
| **rent-status** | **1.5(承認済・新規)** | contactId(必須)・billingMonth(任意) | 当月請求の即答(下記仕様) |
| **property-rule** | **1.5(承認済・新規)** | propertyId または contactId・ruleType(任意) | 物件別ルール(下記仕様) |
| **viewing-slots** | **rev.6(実装済・新規★)** | propertyName または unitId・期間(任意) | 内見の空き枠一覧(**埋まり枠は返さない**) |
| **create-viewing** | **rev.6(実装済・新規★)** | unitId・希望枠・仲介会社名・担当者名 | 予約確定 + receiptNumber。**枠競合時は before(直前)/ after(直後)の空き枠 + alternatives を返す**(Apex BotViewingService.createViewing) |

#### rent-status(RentInvoice__c 照会 — Phase 1.5)

- 参照: `RentInvoice__c`(`LeaseContract__c` の主従詳細)。**照会のみ — 金銭の変更操作(減額・期日変更・入金消込)は API 自体を持たない(§3-2 の構造的排除を維持)**
- 解決順: contactId → 有効な `LeaseContract__c` → `BillingMonth__c` 一致の請求レコード
- 入力: `contactId`(必須。identify で特定済みの相手のみ応答)/ `billingMonth`(YYYY-MM。省略時は JST 当月)
- 出力:

| フィールド | ソース(実スキーマ確認済み) | 例 |
|---|---|---|
| invoiceNumber | `Name`(AutoNumber `INV-{00000}`) | INV-00042 |
| billingMonth | `BillingMonth__c`(Text 7・YYYY-MM) | 2026-08 |
| amount | `Amount__c`(Currency) | 85000 |
| dueDate | `DueDate__c`(Date) | 2026-08-27 |
| paymentStatus | `PaymentStatus__c`(制限付き選択リスト: 未入金 / 入金済 / 一部入金 / 滞納) | 未入金 |
| paidDate | `PaidDate__c`(Date。入金済・一部入金時のみ) | — |

- 会話動作: 金額・期日・入金状況を即答。paymentStatus が「滞納」でも事実は答えるが、**支払相談・分割希望は即・有人(3-2)へ Return to Control**

#### property-rule(PropertyRule__c 照会 — Phase 1.5)

- 参照: `PropertyRule__c`(`Property__c` の主従詳細)
- 入力: `propertyId` または `contactId`(契約中物件から解決。両方省略は不可)/ `ruleType`(任意。制限付き選択リスト: ゴミ出し / 駐車場 / ペット / 設備マニュアル / 手続き案内 / その他 — 騒音等の個別マナーは「その他」または Faq__c 側でカバー)
- 出力: rules[] —

| フィールド | ソース(実スキーマ確認済み) |
|---|---|
| ruleName | `Name`(Text) |
| ruleType | `RuleType__c` |
| body | `Body__c`(LongTextArea 32,768。AI が要約して応答) |
| collectionSchedule | `CollectionSchedule__c`(Text 255。ゴミ出しの収集曜日等) |
| documentKey | `DocumentKey__c`(S3 オブジェクトキー。資料送付は Connect 側機能に連携) |

## 3. 重要ロジック: ルーティング決定(確定事項)

### 3-1. 着信決定フロー(電話)

```
Step 0│DNIS 判定 — 物確専用ダイヤル(+1 347-758-5073 → poc-voice-broker-entry)→ channelMode=broker を QiC セッションへ登録 → 仲介モードで AI 直行(即「物件名をどうぞ」)【rev.6 配線済み】
Step 1│発信者特定(E.164 → Contact/Account)→ 特定済みなら名乗り不要
      │  コンテキスト引き渡しで AI は挨拶時点で契約・物件・未クローズ Case を把握
Step 2│緊急判定(全発話で常時監視・最優先)— 漏水/ガス/火災/閉じ込め
      │  営業時間内 → 緊急対応キュー(最優先)
      │  営業時間外 → Property__c.EmergencyPhone__c へ外部転送(物件不明時は全社デフォルト)
Step 3│営業時間判定(定期オーバーライドで祝日対応)
      │  時間外・非緊急 → AI 24h 受付(受付番号+SMS控え)+ Queued callback 登録
Step 4│AI 対応(委任マトリクス 3-2)。鍵・入退室系は SMS OTP で本人確認後に案内
Step 5│有人転送(3-3 の表)。再入電(未クローズ Case)は前回対応者優先
Step 6│待ち 3 分超 → Queued callback 提案(待ち順維持・標準機能)
```

### 3-2. AI 委任マトリクス

| 区分 | 対象 | 動作 |
|---|---|---|
| AI 完結(照会) | 空室・賃料・入居可能日(unit-availability)/ 当月家賃・支払期日・入金状況(rent-status・Phase 1.5)/ 物件別ルール: ゴミ出し・駐車場・ペット等(property-rule・Phase 1.5)/ 内見の空き枠(viewing-slots・rev.6)/ 契約・更新料 / 審査状況(Application__c・Phase 2 — §7 注記)/ 生活ルール FAQ / 営業時間・振込先 | 即答 + 資料送付(チャット=添付、電話=SMS リンク)。**【rev.6】マイソク送付 send-doc は仲介モードでも許可**(資料 URL 照会で contactId 不要 = 入居者専用ではない。v5 プロンプトの禁止は誤りだった) |
| AI 受付(書き込み) | 修繕 / クレーム / 解約申請 / 手続き受付 / **内見予約(rev.6: viewing-slots で空き枠提示 → create-viewing。仲介会社名・担当者名を確認、枠競合時は前後枠を案内)** | ヒアリング → **復唱確認 → 承諾後に起票** → 受付番号 + SMS 控え |
| 本人確認強化 | 鍵・入退室・締め出し | SMS OTP 成功後のみ案内(暗証番号そのものは非開示) |
| 即・有人 | 交渉 / 滞納相談 / 否決理由 / 感情的クレーム / OTP 失敗 / 「担当者に」 | **Return to Control で理由・要約・感情を引き継いで転送**(二度言わせない) |
| ツール非搭載 | 金銭変更・契約変更・暗証番号開示 | AI に能力を与えない(構造的排除。rent-status 追加後も金銭は照会のみで変更 API は非搭載) |

### 3-3. 有人転送表(カテゴリ → キュー)/ 3-4. 発信の電話先

3-3: 緊急→緊急対応 / 修繕・設備→修繕班 / 契約・更新・解約→契約班 / 家賃→経理班 / 物確・内見(仲介)→仲介対応 / 不明→総合。ウィスパーフローで「◯◯様・鍵紛失の件」を接続前アナウンス。
3-4: 折り返し = Queued callback(customer-first)。督促・更新案内(Phase 3)= Outbound Campaigns(RentInvoice 滞納 / 契約満了 90 日前のリストから、発信前に状態再チェック)。

## 4. 全機能 × 採用マップ(要約)

| 判断 | 機能 |
|---|---|
| **採用(Phase 1-2)** | agentic self-service(MCP)+ **agentic voice(rev.6 配線済み: AIKO/connect:agentic/ja-JP)** / **内見枠管理(viewing-slots・create-viewing・前後枠案内 = rev.6)** / チャット Widget(Persistent・添付・既読・Push)/ Queued callback / Customer authentication(チャット)/ SMS OTP(DIY)/ 日本語ポストコンタクト要約 → SF 活動記録 / AI guardrails・PII レダクション / AI agent traces + 自動評価 / 会話テスト・シミュレーション API(CI)/ ウィスパーフロー / 営業時間オーバーライド / カテゴリ別キュー / CTI Adapter / カスタム語彙(物件名) |
| **採用(Phase 3)** | Outbound Campaigns(更新案内・督促・点検通知)/ Email チャネル(仲介窓口)/ step-by-step guides(有人の定型応対 + チャット内フォーム)/ Contact Lens テーマ検出の本格運用 |
| **不採用(理由)** | Voice ID(**EOL**)/ Connect Cases・Customer Profiles データ基盤(Salesforce と重複)/ Salesforce Contact Center(ユーザー決定)/ WFM 予測・スケジューリング(PoC 規模に過剰)/ 画面録画(同)/ WhatsApp・Apple Messages(日本の利用実態)/ Global Resiliency(PoC 不要。本番時に東京⇔大阪)/ ビデオ通話(入居者アプリなし) |

## 5. CRM 側の追加項目(承認後に実装)

| # | 追加 | 目的 |
|---|---|---|
| 1 | `Faq__c`(カテゴリ/質問/回答/対象: 入居者・仲介・共通/公開)+ S3 同期スクリプト | AI ナレッジ(KB は S3 が最短、編集は CRM が便利 → Faq__c を正として同期) |
| 2 | `Contact.PhoneE164__c` / `Account.PhoneE164__c`(Flow 自動正規化) | 発信者特定 |
| 3 | `Case.ConnectContactId__c`(externalId) | traces・録音追跡、再入電の前回対応者ルーティング |
| 4 | `Property__c.EmergencyPhone__c`(Phone) | 時間外緊急の外部転送先 |
| 5 | キュー 4 本(修繕/契約/経理/仲介)+ Case 割当ルール | 転送表の受け皿 |
| 6 | `Case.CallbackRequestedAt__c` + 折り返しビュー | コールバック管理(Connect 側は標準機能) |
| 7 | 仲介担当者 Contact の携帯番号データ拡充 | 業者特定の実態対応 |

## 6. コスト(月 300 件: 音声 200 × 5 分 + チャット 100 × 20msg、Customer プラン)

- PoC 実構成(**rev.6: 米国番号 2 本**): **約 $63/月(約 9,500 円)** — 内訳: 音声 $38(200 件 × 5 分 × $0.038)+ チャット $20(100 件 × 20msg × $0.01)+ 米国番号 $3.6($0.06/日 × 2 = 入居者 +1 402 / 仲介 +1 347)+ KB 用 KMS CMK 約 $1 + AgentCore Gateway 約 $0.01。AI agents・会話分析・日本語要約すべて込み
- (参考)本番想定 050 × 2 構成: 約 $65/月(番号費 $6/月)/ 0120 構成: 約 $153/月。本番移行時は米国 2 本を release して 050 × 2 へ差し替え

## 7. フェーズ計画

| フェーズ | 内容 | 完了条件 |
|---|---|---|
| Phase 0 | §5 CRM 項目 + Apex REST /bot/*(TDD)+ MCP ツール実装(**AgentCore Gateway + Lambda target**)+ Terraform + 米国番号取得(+1 402-810-7536・KYC 不要)+ Cognito(チャット認証) | Apex green・**Gateway 経由での MCP ツール疎通**(Gateway の MCP エンドポイントに対する tools/list・tools/call 確認) |
| Phase 1 | チャット: AI agents + **Gateway 登録済み MCP ツール**(Connect 統合登録 → AI agent へのツール追加 → security profile 割当)+ Customer authentication + 添付送付 + エスカレーション。**テスト・シミュレーション API で回帰テスト整備**、traces + 自動評価で解決率計測 | 物確/修繕/FAQ/家賃/解約がチャット完結 |
| **Phase 1.5(チャット拡充)** | MCP ツール 2 種追加(承認済み): **rent-status**(家賃請求照会)/ **property-rule**(物件ルール照会)— §2-1 仕様。Apex REST /bot/ アクション追加(TDD)→ Gateway target 更新 → AI agent 新版公開 + セキュリティプロファイル再割当 | 家賃照会・物件ルール照会がチャット完結(金銭変更 API は非搭載のまま) |
| **Phase 1.6(内見管理・rev.6 ★)** | MCP ツール 2 種追加: **viewing-slots**(空き枠照会・埋まり枠は返さない)/ **create-viewing**(予約 + 前後枠案内)。Apex BotViewingService(TDD)→ Gateway target 更新 → AI agent v13→v18。内見 Case→ViewingReservation__c 移行 | 内見の空き枠案内・予約がチャット/音声完結(埋まり枠を案内しない・競合時は前後枠) |
| Phase 2 | 電話: agentic voice(日本語品質を音声テスト API で実測)+ 物確専用ダイヤル(米国 2 本目 or 050 移行時に追加)+ SMS OTP + Queued callback + 時間外ルーティング + 要約の SF 転記 + CTI ポップ + **審査状況照会ツール(Application__c)** | 3-1 全 Step 動作 <br>**【rev.6 進行中】音声 2 フローを agentic voice 化・番号 2 本配線済み。実機架電での日本語品質実測は未実施(残)** |
| Phase 3 | Outbound Campaigns(更新・督促)/ Email チャネル / step-by-step guides / Contact Lens テーマ検出 | — |

※ 審査状況照会(Application__c)を現時点でツール非搭載としている理由: 申込者は入居前で PhoneE164 による発信者特定の精度が低く、否決理由の案内は即・有人対象(3-2)のため誤案内リスクが高い。SMS OTP(Phase 2)による本人確認強化とセットで搭載する。

## 8. リスク

| リスク | 対応 |
|---|---|
| agentic voice 日本語品質 | Phase 2 冒頭に音声テスト API で実測。不足時は Lex(LLM インテント判定 + Wait & Continue 日本語)+ Bedrock へフォールバック(MCP ツール共通)。**【rev.6】音声 2 フローは agentic voice 配線済み。ただし Test & Simulate の observe(応答検証)は英語のみ対応のため日本語品質は実機架電で判定 — 未実施。過去の実弾では TTS 読み上げ中の相槌バージインで話題固定が発生 → v10 instruction で対策済み(音声側の再評価は EOT チューニングと併せて実施)** |
| AI 誤アクション | 復唱確認必須 + 金銭・契約・暗証番号はツール非搭載 + guardrails + traces 週次レビュー |
| MCP ツールの運用 | **AgentCore Gateway + Lambda target 構成。Gateway・target とも Terraform(`aws_bedrockagentcore_gateway(_target)`)で管理**。Return to Control で人への安全弁を常設 |
| MCP ツール 30 秒タイムアウト(Connect 側制約) | ツールは 1 呼び出し 1 責務に分割済み(7 種 — Phase 1.5 で rent-status / property-rule を追加)。Lambda timeout を 25 秒に設定しタイムアウト前に自前のエラー応答を返す。SF 側は既存 REST の応答性能で十分 |
| 1 Gateway = 1 Connect インスタンス・1 MCP 統合の制約 | PoC は単一インスタンスのため影響なし。本番で複数インスタンス化する場合はインスタンス毎に Gateway を用意 |
| 050 KYC リードタイム(2〜6 週・最大 60 日) | PoC は米国番号 +1 402-810-7536(KYC 不要・取得済み)で先行。050 × 2 の KYC は**本番 Go 判断の 1.5 ヶ月前**に申請開始。米国番号は発信者に国際通話料が生じるため PoC の検証者架電に限定し、本番前に 050 へ移行(移行時に米国番号 release) |

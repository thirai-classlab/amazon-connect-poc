# 内見予約の再設計起案(枠管理・カレンダー)

- 起案日: 2026-08-10
- 状態: **起案(承認待ち)** ※ただし §10「可視化フェーズ」のみユーザー承認済み・実装完了(2026-08-10)
- 前提: **本書は設計のみ。コード・メタデータ・AWS・AI エージェントへの変更は一切行っていない**(AI 関連 Apex は別部署確認中のため実装凍結中。凍結解除後に §8 のフェーズで着手)
- 関連文書: `docs/draft/overview-design.md`(承認済み rev.3)/ `docs/draft/bot-architecture-2026.md`(承認済み rev.4)/ `docs/architecture/inquiry-data-flow.md`

---

## 0. 要旨(推奨の一本化)

**推奨: (c) カスタム枠管理(軽量版)+ (a) 標準カレンダー/Event 同期のハイブリッド。**

- 内見予約の正を Case から **ViewingReservation__c** に移し、開始/終了日時・ステータス 4 段階(仮予約→確定→実施済/キャンセル)・起票元 Case・予約者情報・担当者を持たせる
- 空き枠は専用オブジェクトを作らず「営業時間ルール − 既存予約」の**計算型**で表現(YAGNI。PoC 規模 = 物件 8 棟・スタッフ実質 1 名に枠オブジェクトは過剰)
- カレンダーは **Salesforce 標準のオブジェクトカレンダー(無償)** で表示し、確定時に **Event を Flow で自動生成**して担当者の個人カレンダーに載せる
- 重複防止は Apex トリガ(期間の重なり判定)。検証ルールではクロスレコードの範囲重複を判定できないため
- **追加費用ゼロで PoC が成立**。Salesforce Scheduler($25/ユーザー/月・Enterprise/Unlimited 限定)は PoC org(Developer Edition)ではそもそも購入・有効化できないため不採用とし、本番移行の規模判断時に再評価(§2 比較表・§8 移行パス)

承認済み設計との整合: overview-design.md は内見予約を「○ 受付: 空き枠提示 → 予約作成 → 鍵受取方法案内」・ユースケース #5「内見予約(仲介)= ボットによるレコード作成」と定義済み。本起案は**承認済み設計の意図(予約レコード作成)を実装に落とす具体化**であり方向転換ではないが、ボットツールの追加(§6)は bot-architecture-2026 §2-1 のツール一覧の変更に当たるため再承認を依頼する。

---

## 1. 現状の問題(実査結果)

### 1-1. 実例: Case 00001240「サンライズ渋谷101号室 内見予約」

2026-08-10 11:58 JST、ボット(電話)経由で起票された実 Case(RT: BrokerInquiry・所有者: 仲介キュー):

```
【内見予約】
物件名: サンライズ渋谷
部屋番号: 101号室
予約者名: 平田様
連絡先: 080-6148-2536
希望日時: 2026年8月10日 15時
間取り: 1K、25.5平米
賃料: 95,000円/月
共益費: 8,000円/月
```

問題点(この 1 件に全部出ている):

| # | 問題 | 詳細 |
|---|---|---|
| 1 | **希望日時が自由記述に埋没** | 「2026年8月10日 15時」は Description 内のテキスト。日時型でないためカレンダー表示・ソート・抽出・リマインドが一切効かない |
| 2 | **重複予約を防げない** | 同じ部屋・同じ時間帯に別の予約が入っても検知する仕組みがない(Case にも ViewingReservation__c にも) |
| 3 | **空き枠が見えない** | 「明日の 15 時は空いていますか」にボットもスタッフも即答できない。予約状況が Case の山に分散 |
| 4 | **担当アサインが手動** | 仲介キューに入るだけで、誰が立ち会うか・その人のカレンダーに載るかは全部手作業 |
| 5 | **ViewingReservation__c に入らない** | 予約管理用オブジェクトが既に存在する(60 件のシード・レポート 2 本・リストビュー 3 本・カンバン)のに、ボット経由の予約はそこに乗らず二重管理になっている |
| 6 | **Unit 参照なし** | Case.Unit__c も未設定(ボットが unitId を渡していない)。「サンライズ渋谷101」は文字列でしか特定できない |

同型の Case は他にも「内見希望の連絡」等 5 件(00001084/00001087/00001171/00001177/00001183)が実在する。

### 1-2. ViewingReservation__c の現行スキーマ(実査)

オブジェクト定義: 自動採番 `VR-{0000}`・活動有効(enableActivities=true)・レポート有効・共有 ReadWrite。カスタム項目は **5 つだけ**:

| 項目 | 型 | 必須 | 備考 |
|---|---|---|---|
| Unit__c | Lookup(Unit__c) | ○ | 削除制約 Restrict |
| Broker__c | Lookup(Account) | − | 仲介業者 |
| ReservedAt__c | DateTime | ○ | **開始時点のみ。終了・所要時間の概念がない** |
| Status__c | Picklist(制限付き) | − | **予約(既定)/実施/キャンセル — 「仮予約/確定」の区別なし** |
| KeyHandover__c | Text(255) | − | 鍵受渡方法 |

**不足している概念**: 終了日時(枠の幅)/ 仮予約と確定の区別 / 起票元 Case への参照 / 予約者情報(氏名・連絡先)/ 立会担当者(Owner 兼用のみ)/ 受付チャネル / Connect の会話 ID(重複起票防止)/ Event 同期。

### 1-3. 既存データ・関連資産(実査)

- **データ 60 件**(シード): 実施 31 / 予約 18 / キャンセル 11。全件所有者 = 平井拓真。現時点で同一部屋×同一時刻の重複なし
- **レポート 2 本**: `KPI_Reports/Today_Viewings`(直近の内見予約)・`KPI_Reports/Viewing_Status`(内見予約状況)— Field / Leasing_Field ダッシュボードが参照
- **リストビュー 3 本**: TodayViewings / ThisWeekViewings / ViewingKanban(Status__c カンバン)
- **配置**: Leasing アプリのタブ / Unit__c レコードページ・レイアウトの関連リスト / Account レイアウトの関連リスト
- **Flow: 0 本**(ViewingReservation__c を参照する自動化は存在しない)
- **ボット権限(PropertyBot_Integration)**: ViewingReservation__c は **Read のみ(allowCreate=false)**。ボットが予約を作るには権限追加が必要(§6)
- **Event: 0 件**(行動・カレンダーは未使用)/ 実ユーザーは平井 1 名(+Integration 系 3)
- **Unit__c 側の関連項目**: Status__c(空室/申込中/入居中/退去予定/リフォーム中)・ViewingAvailableFrom__c(内見可能開始日)・KeyManagement__c(鍵管理方法)— 空き枠判定の入力に使える

---

## 2. カレンダー / 枠管理の選択肢比較

Web 調査(2026-08 時点)と org 実査に基づく:

| 観点 | (a) 標準 Event + カレンダービュー | (b) Salesforce Scheduler | (c) カスタム枠管理(ViewingReservation__c 拡張) | (d) 外部カレンダー連携(Google Calendar 等) |
|---|---|---|---|---|
| 追加費用 | **なし** | **$25/ユーザー/月**(年間契約のみ・無償枠なし)。物理リソース中心なら Asset Scheduler $15/ユーザー/月 | **なし** | API 利用は無償枠内。開発・認証運用コストが発生 |
| エディション要件 | 全エディション | **Enterprise / Unlimited 限定のアドオン** → **PoC org(Developer Edition)では購入・有効化不可** | 全エディション | 全エディション(外部認証設定が必要) |
| 枠管理(空き枠提示・重複防止) | ✕ Event に「枠」概念なし。重複も防げない | ◎ 製品機能(稼働時間・同時実行数・スロット計算) | ○ 自前実装(営業時間ルール − 既存予約の計算型 + Apex 重複チェック) | △ free/busy はあるが「物件×部屋」軸がなく結局自前ロジックが要る |
| ボット連携(API) | △ Event CRUD は可能だが枠照会は自前 | ○ 標準 API あり(ただし PoC では使えない) | ◎ **既存 /bot/* Apex REST + MCP ツールのパターンをそのまま踏襲**(8 ツール実装済みの延長) | △ 外部 API・OAuth 運用・障害点が増える |
| カレンダー表示 | ◎ 標準(個人/公開/オブジェクトカレンダー) | ◎ 専用 UI | ○ **オブジェクトカレンダー(標準・無償)で ViewingReservation__c を直接表示** + Event 同期で個人カレンダーにも | ○ Google 側 UI(Salesforce 内に出すには追加開発) |
| 実装工数(凍結解除後) | 小 | 小〜中(設定型)+ 調達リードタイム | 中(項目 + Flow + Apex トリガ + ボットツール 2 種) | 大 |
| 本番拡張性(多店舗・複数スタッフ) | △ 手動運用の限界が早い | ◎ | ○ スタッフ増までは十分。超えたら (b) へ移行(§8 に対応表) | △ |
| PoC 適合性 | △ 単体では枠管理が成立しない | **✕(物理的に不可)** | **◎** | ✕ 過剰 |

出典: [Salesforce Scheduler Pricing 2026(Zeeg)](https://zeeg.me/en/blog/post/salesforce-scheduler-pricing) / [Salesforce 料金(公式)](https://www.salesforce.com/jp/small-business/pricing/) / オブジェクトカレンダーの表示上限(日・週ビューで 150 件)は [Salesforce Ideas](https://ideas.salesforce.com/s/idea/a0B8W00000Gdj44UAB/salesforce-lightning-to-allow-150-calendar-items-total-in-the-day-or-week-view) 参照。

### 判断(推奨 = (c) + (a) ハイブリッド)

1. **(b) は PoC では選択肢にならない**: Developer Edition にアドオンは載らない。かつ $25/ユーザー/月・年間契約は「まず PoC で業務が回るか確かめる」段階に不適
2. **(a) 単体では要件を満たさない**: Event には部屋×時間帯の枠・重複防止がなく、今回の課題(§1-1 の #2/#3)が解決しない
3. **(c) は既存資産との整合が最良**: ViewingReservation__c・レポート・カンバンが既にあり、ボット連携も実装済みの /bot/* + MCP パターンの純増分で済む。無償で成立
4. **(a) は (c) の表示層として無償で相乗り**: オブジェクトカレンダーで予約一覧をカレンダー表示(PoC 規模なら 150 件/ビュー上限は無関係)+ 確定時の Event 自動生成で「担当者のカレンダーに載せる」を実現
5. **本番拡張パス**: スタッフ複数名・多店舗・同時実行数制御が必要になった時点で (b) Scheduler を再評価。§8 にデータ移行対応表を用意(乗り換えても無駄にならない設計)

---

## 3. データモデル設計

### 3-1. ViewingReservation__c 項目拡張案

既存 5 項目は API 名を維持(レポート・リストビュー・カンバン・権限セットの互換のため)。追加・変更は以下:

| 項目(API 名) | 型 | 必須 | 新規/変更 | 用途 |
|---|---|---|---|---|
| ReservedAt__c | DateTime | ○ | ラベル変更「開始日時」 | 枠の開始。**API 名は維持**(既存レポート・カンバン互換) |
| **EndAt__c** | DateTime | ○(Flow 補完) | 新規 | 枠の終了。未入力時は Flow で開始 +30 分を自動設定 |
| Status__c | Picklist | ○ | **値の再編** | `仮予約`(既定・新規)→ `確定`(新規)→ `実施済` / `キャンセル`。既存値マッピング: 予約→確定・実施→実施済・キャンセル→キャンセル(§7) |
| **Case__c** | Lookup(Case) | − | 新規 | 起票元 Case(移行期・フォールバック起票の逆参照) |
| **VisitorName__c** | Text(80) | − | 新規 | 予約者名(例: 平田様)。エンド顧客は Contact 化しない(個人情報最小・YAGNI) |
| **VisitorPhone__c** | Phone | − | 新規 | 予約者連絡先。確定連絡・リマインドに使用 |
| **AssignedStaff__c** | Lookup(User) | − | 新規 | 立会担当。Event 同期先。未定の間は空(Owner はキュー/受付者のままにできる) |
| **Channel__c** | Picklist | − | 新規 | bot-voice / bot-chat / phone / web / manual(Case.Channel__c と同系) |
| **ConnectContactId__c** | Text(255) | − | 新規 | Connect の会話 ID。**同一会話からの重複起票防止キー**(create-case と同じ仕組み) |
| **Note__c** | LongTextArea | − | 新規 | 自由記述(間取り・賃料の復唱メモ等は Description に入れず Unit__c 参照で解決するのが原則) |
| Unit__c / Broker__c / KeyHandover__c | (現行どおり) | | 変更なし | |

補足:
- 「間取り 1K・賃料 95,000 円」のような**物件属性は予約レコードに複写しない**。Unit__c 参照で常に最新を見る(§1-1 の Case はここが崩れていた)
- Status__c は制限付きピックリストのため、新値追加 → データ移行 → 旧値無効化の順(§7)。カンバン・レポートのフィルタ値も同時に更新する

### 3-2. 空き枠の定義(計算型・枠オブジェクトなし)

「物件×日時×担当の稼働」は、PoC では**専用オブジェクトを持たず計算で導出**する:

```
空き枠 = 営業時間ルール − 既存予約(仮予約・確定)

- 粒度: 30 分(定数 SLOT_MINUTES = 30)
- 営業時間: 10:00–18:00 JST・定休日なし(PoC 簡略化。カスタム表示ラベル or カスタムメタデータ型で定数管理)
- 部屋の前提条件: Unit__c.Status__c が「空室 / 退去予定」かつ ViewingAvailableFrom__c <= 対象日
- 衝突判定: 同一 Unit__c で [ReservedAt__c, EndAt__c) が重なる 仮予約/確定 が存在しないこと
- 担当稼働: スタッフ実質 1 名の現状では「全予約横断で同時刻 1 件まで」を追加条件にできる
  (定数 MAX_PARALLEL_VIEWINGS = 1。複数名体制になったら AssignedStaff__c 単位の判定に切替)
```

将来スタッフ・店舗が増えて「担当ごとの稼働表」が必要になった時点で、初めて ViewingSlot__c(または Scheduler の稼働時間・ServiceResource)を導入する。**枠オブジェクトを今作らないのは YAGNI の適用**であり、計算型なら「枠の事前生成・メンテナンス」という運用負債も発生しない。

### 3-3. Event 同期(担当者カレンダーへの反映)

Record-Triggered Flow(after save)1 本で同期する(実装は凍結解除後):

| トリガ条件 | 動作 |
|---|---|
| Status__c が「確定」に変わり AssignedStaff__c あり | Event 作成(OwnerId=AssignedStaff__c・StartDateTime=ReservedAt__c・EndDateTime=EndAt__c・Subject=「内見: {物件 部屋} {予約者名}」・WhatId=ViewingReservation__c)。enableActivities=true 済みなので WhatId 直付け可 |
| 確定後に日時・担当が変更 | 対応する Event を更新(担当変更時は Owner 付替え) |
| キャンセル / 実施済 | キャンセル→ Event 削除。実施済→そのまま(履歴として残す) |

対応 Event の特定は WhatId(ViewingReservation__c)検索で行い、同期用の Id 保持項目は追加しない(項目最小)。

カレンダー表示は 2 経路:
1. **オブジェクトカレンダー**(設定のみ・無償): ViewingReservation__c を開始 ReservedAt__c / 終了 EndAt__c でカレンダー化し、Leasing アプリのスタッフ全員に共有 → 空き状況の目視確認
2. **個人カレンダー**: 上記 Flow の Event で立会予定が担当者の標準カレンダー・モバイルに載る

### 3-4. 重複防止ルール

| 層 | 仕組み | 備考 |
|---|---|---|
| DB 層(正) | **Apex トリガ(before insert/update)**: 同一 Unit__c・ステータス 仮予約/確定 の既存レコードと [開始, 終了) が重なれば addError | 検証ルールはクロスレコードの範囲重複を判定できないため Apex 必須。ロジックは BotViewingService(§6)と共有し二重実装しない |
| ボット層 | create-viewing が起票前に同一判定を実行し、衝突時は `conflict=true` + 代替枠を返す(AI が言い直せる) | Apex 側チェックの手前で会話体験を良くするための先行判定 |
| 会話層 | ConnectContactId__c × Unit × 開始日時の一致は duplicate=true で既存予約を返す(create-case の 10 分ルールと同型) | 同一会話の二重送信対策 |
| 運用(凍結中の暫定) | オブジェクトカレンダー目視 + ThisWeekViewings リストビュー | Apex が書けない間の割り切り |

---

## 4. 業務フロー

### 4-1. 予約成立まで

```
仲介業者/エンド顧客
   │ ①電話・チャットで内見希望(ボット受付)
   ▼
ボット: unit-availability で部屋特定 → viewing-slots で空き枠照会(§6)
   │ ②「8/11(火)は 13:00 / 15:00 が空いています」→ 希望枠を復唱確認
   ▼
create-viewing → ViewingReservation__c(Status=仮予約・Channel=bot-voice/bot-chat)
   │ ③予約番号 VR-xxxx を回答(SMS 控え送付は Phase 2)
   ▼
スタッフ: ViewingKanban / オブジェクトカレンダーで仮予約を確認
   │ ④鍵手配(KeyHandover__c)・立会者決定(AssignedStaff__c)→ Status=確定
   ▼
Flow: Event 自動生成(担当者カレンダー)+ 確定連絡(PoC は手動架電。将来 SMS 自動)
   │ ⑤当日実施 → Status=実施済
   ▼
レポート: 内見→申込コンバージョン(既存 KPI 設計 overview-design §5-6 に接続)
```

- 仮予約に**確認期限の目安 = 営業時間内 2 時間**を置く(SLA。超過分は TodayViewings 相当のリストビューで滞留可視化)
- ボットを介さない受付(店頭・直電)はスタッフが手動で ViewingReservation__c を直接作成(Channel=manual)。入口が違うだけで以降は同一フロー

### 4-2. キャンセル・変更

| ケース | 操作 | 付随動作 |
|---|---|---|
| 顧客都合キャンセル | Status=キャンセル(レコードは削除しない) | Event 削除(Flow)。キャンセル理由は Note__c |
| 日時変更 | ReservedAt__c / EndAt__c を更新 | 重複チェック(Apex)再判定 → Event 更新(Flow) |
| ボット経由のキャンセル・変更 | **Phase 2**(予約番号 or 電話番号 + identify で本人特定してから) | PoC では有人対応(Escalate → 仲介対応キュー) |
| 無断不実施 | Status=キャンセル + Note__c に記録 | ノーショー率は将来のレポート軸 |

---

## 5. Case との関係(内見系は Case でなく予約オブジェクトへ)

- **内見予約の正規記録 = ViewingReservation__c**。成立した予約について Case は起票しない(二重管理の排除が本起案の目的)
- overview-design 共通原則 (3)「全対話は Case として記録」との整合: 内見予約は「対話の記録」ではなく**予約という状態を持つ業務レコード**であり、会話自体は Connect 側のコンタクト記録 + ConnectContactId__c で追跡できる。この原則の適用範囲変更を承認事項とする(§9-③)
- **フォールバックは現行維持**: create-viewing が失敗した場合(部屋特定不能・衝突解消不能・システムエラー)は、従来どおり create-case(BrokerInquiry)で受け付けて取りこぼさない。その際 Description に構造化テキスト + 可能なら Case.Unit__c を設定し、スタッフが手動で ViewingReservation__c 化して Case__c で相互参照する
- 物確・募集資料・申込確認など**内見予約以外の BrokerInquiry 用件は現行どおり Case**

---

## 6. ボット連携の将来形(設計のみ — **実装は凍結中**)

> ⚠ 本章のツール・Apex・AI エージェント変更はすべて**凍結解除後**の作業。bot-architecture-2026 §2-1 ツール一覧への追加に当たるため、本起案の承認をもって設計変更の承認とする。

### 6-1. 新 MCP ツール 2 種(/bot/* Apex REST パターン踏襲)

| ツール(= action) | 種別 | 入力 | 出力 |
|---|---|---|---|
| **viewing-slots** | 照会 | unitId または propertyName+roomNumber(unit-availability と同じ解決系)・date(YYYY-MM-DD・省略時は翌営業日)・time(任意 HH:mm) | 空き枠一覧(30 分粒度)。time 指定時は `available: true/false` + 代替枠 3 件 → 「明日の 15 時は空いていますか」に即答 |
| **create-viewing** | 書き込み | unitId(必須)・startAt(必須・ISO8601)・visitorName・visitorPhone・brokerAccountId(identify 結果があれば)・connectContactId(Lambda 側でセッション解決 — create-case と同方式)・keyHandoverRequest(任意) | 予約番号(VR-xxxx)・確定連絡の案内文言。衝突時 `conflict=true` + 代替枠。同一会話の再送は `duplicate=true` |

設計上の位置づけ:
- AI 委任マトリクス(bot-architecture-2026 §3-2)の「AI 受付(書き込み)- 内見予約」の実装先が create-case → **create-viewing に置換**。復唱確認 → 承諾後に起票・実行前ユーザー確認 true(create_case と同運用)の原則は維持
- viewing-slots は「AI 完結(照会)」に追加。**書き込みと照会の分離**(1 呼び出し 1 責務)も既存原則どおり
- create-case は内見系のフォールバック + その他 BrokerInquiry 用件で存続(§5)

### 6-2. 実装コンポーネント(凍結解除後)

| 層 | 内容 |
|---|---|
| Apex | `BotViewingService`(slots 計算 + 予約作成 + 重複判定。判定ロジックはトリガと共有)+ BotRestApi へのルート追加。TDD(failing test 先行)・既存 81 テストへの追加 |
| 権限 | PropertyBot_Integration に ViewingReservation__c の **allowCreate=true** + 新項目 FLS を追加(実査: 現状 Read のみ・FLS は `<hasActivationRequired>` 直前に挿入の規約) |
| Lambda | mcp-server に 2 ツール追加(tool-schema.json 8→10)・startAt の形式検証と JST 解釈は Lambda 境界でも実施 |
| AWS | Gateway target 更新(terraform)+ SP poc-ai-agent の Applications に 2 ツール追加 |
| AI agent | 新版公開(instruction: 空き枠は viewing-slots の結果のみ発話可・予約番号はツール応答値のみ・決め打ち禁止)+ **SP のバージョン付き ARN 再関連付け + Connect.SelfService デフォルト差替**(運用ルール既知の落とし穴) |
| 回帰 | 回帰ハーネスに「空き枠照会→仮予約」シナリオを追加(現行 5 → 6 シナリオ) |

---

## 7. 移行

### 7-1. 既存 ViewingReservation__c 60 件(シード)

| 作業 | 内容 |
|---|---|
| EndAt__c バックフィル | 全件 `ReservedAt__c + 30 分` を一括設定(匿名 Apex or Data Loader) |
| Status__c 値移行 | 予約(18)→ **確定** / 実施(31)→ **実施済** / キャンセル(11)→ そのまま。新値追加 → 一括更新 → 旧値「予約」「実施」を無効化 |
| 追随修正 | Viewing_Status / Today_Viewings レポート・ViewingKanban ほかリストビュー 3 本のフィルタ値を新ステータスに更新(ダッシュボード 2 枚は Analytics API で実行検証 — 運用ルール) |
| 既定値 | 新規レコードの既定は「仮予約」(ボット経由の初期状態) |

### 7-2. 既存 Case ベース受付

- 内見系の既存 Case(実査で 6 件: 00001240・00001183・00001177・00001171・00001087・00001084)は、未クローズ分のみ手動で ViewingReservation__c を起こし Case__c で相互参照 → Case クローズ。クローズ済みはそのまま(履歴)
- 切替日以降、ボットの内見予約は create-viewing 経由に一本化。移行期に手動起票された内見 Case も同手順で予約化
- 割当ルール ConnectBotRouting・仲介キューは変更不要(フォールバック Case とその他 BrokerInquiry 用件で引き続き使用)

---

## 8. 実装フェーズ案・工数目安(凍結解除後)

| フェーズ | 内容 | 目安 | 依存 |
|---|---|---|---|
| **A. CRM データモデル + カレンダー** | 項目追加(§3-1)・Status 値再編 + 60 件移行(§7-1)・オブジェクトカレンダー設定・Event 同期 Flow(§3-3)・レイアウト/レポート/カンバン追随 | 1.5〜2 日 | なし(**AI 関連 Apex に非依存** — 凍結範囲の解釈次第で先行着手可能。§9-④) |
| **B. 重複防止 Apex** | トリガ + BotViewingService の判定コア(TDD) | 0.5〜1 日 | A |
| **C. ボットツール 2 種** | Apex REST(TDD)・Lambda・Gateway・SP・AI agent 新版 + 再関連付け(§6-2) | 2〜3 日 | A・B・**凍結解除** |
| **D. E2E・回帰** | 回帰ハーネス 6 シナリオ・実チャット/実機架電の実弾確認・Case→予約の運用切替 | 0.5 日 | C |

**本番移行パス(参考)**: スタッフ複数名・多店舗化で Scheduler($25/ユーザー/月・EE/UE)を採用する場合の対応 — ViewingReservation__c → ServiceAppointment / AssignedStaff__c → ServiceResource / 営業時間定数 → Operating Hours / 計算型空き枠 → Scheduler のスロット計算。本設計の項目構成はそのまま写像できるため、PoC 投資は無駄にならない。

### リスク

| リスク | 影響 | 対策 |
|---|---|---|
| 制限付きピックリスト値の再編がレポート・カンバン・ダッシュボードを壊す | 中 | §7-1 の追随修正を同一デプロイで実施 + Analytics API 実行検証(運用ルール) |
| Event 同期 Flow の多重発火・ループ | 中 | 更新条件を Status/日時/担当の変化に限定。トリガ順序は「Apex 検証 → Flow 同期」 |
| AI agent 新版公開時の SP 再関連付け忘れ | 高(MCP がシステムエラー化) | 既知の運用ルール(CLAUDE.md 記載)をフェーズ C チェックリストに明記 |
| ボットの空き枠・予約番号の捏造 | 高 | instruction で「ツール応答値のみ発話可」(受付番号で実績ある型)+ 回帰シナリオで検証 |
| オブジェクトカレンダーの表示上限(日・週 150 件) | 低 | PoC 規模(60 件/全期間)では到達しない。本番で近づいたら Scheduler 再評価のシグナル |
| 「全対話 = Case」原則との不整合 | 低 | §5 の整理を承認事項に含め設計書(overview-design)側に反映 |

---

## 9. 承認依頼事項

1. **推奨案の採用**: (c) カスタム枠管理 + (a) 標準カレンダー/Event 同期のハイブリッド(追加費用ゼロ・Salesforce Scheduler は PoC 不採用、本番判断時に再評価)
2. **データモデル**: §3-1 の項目拡張・Status 4 値への再編(既存 60 件・レポート・カンバンの追随変更を含む)
3. **Case 起票からの移管**: 内見予約成立時は Case を作らず ViewingReservation__c を正とする(overview-design 共通原則 (3) の適用範囲変更。フォールバック時のみ Case)
4. **凍結範囲の確認**: フェーズ A(CRM のみ・AI 関連 Apex 非依存)を凍結中に先行着手してよいか(不可なら全フェーズ凍結解除待ち)
5. **ボットツール追加の設計承認**: viewing-slots / create-viewing(bot-architecture-2026 §2-1 ツール一覧への追加。実装は凍結解除後)

---

## 10. 可視化フェーズ(承認済み・実装完了 2026-08-10)

本章のみ本体起案(§3〜§8)に先行してユーザー承認・実装完了。**CRM のみ — Bot 系 Apex・AI エージェント・AWS には一切触れていない**(凍結維持)。データモデルも**既存スキーマのまま**(EndAt__c 等の §3-1 拡張は未承認のため未実施)。

### 10-1. ユーザー決定事項

1. **物件ごとのカレンダー表示は LWC で実装**(Property__c レコードページに配置)
2. **ダッシュボードで俯瞰観測**: 内見予約の全体状況 + 空室日数等が見られること

### 10-2. 実装内容

#### LWC 物件カレンダー(viewingCalendar)

| 項目 | 内容 |
|---|---|
| Apex | `ViewingCalendarController.getReservations(propertyId, year, month)` — @AuraEnabled(cacheable=true) + with sharing + WITH USER_MODE。月範囲 [月初 00:00, 翌月初 00:00) をユーザー TZ で解決。TDD(failing test 先行 → 8 テスト: 物件絞り込み / 月境界 / 12 月年跨ぎ / 全ステータス転記 / null・範囲外入力)。カバレッジ 100% |
| LWC | 月表示カレンダー + **週切替**。日付セルに時刻+部屋番号チップ(予約=青 #0176d3 / 実施=緑 #2e844a / キャンセル=灰 #706e6b)。チップクリックで ViewingReservation__c レコードへ遷移(NavigationMixin)。外部 JS ライブラリなし(自前グリッド)。グリッド端の前後月分も cacheable 呼び出しで取得し表示 |
| Jest | 4 テスト(曜日ヘッダー+当月セル数 / ステータス別チップ+遷移 / 月送り / 週表示 7 セル)。`lightning/navigation` モックを `force-app/test/jest-mocks/` に追加(lwc-recipes 標準パターン)し jest.config.js に moduleNameMapper 登録 |
| 配置 | `Property_Record_Page` flexipage の mainTabs に「内見カレンダー」タブを追加(部屋一覧の次) |

#### ダッシュボード「内見・空室 俯瞰」(Viewing_Vacancy_Overview)

上段 = 内見、下段 = 空室。リーシングアプリの「リーシングダッシュボード」タブ(Leasing_Dashboard_Page)3 枚目として到達可能。

| # | コンポーネント | レポート | 実行検証値(2026-08-10) |
|---|---|---|---|
| ① | 物件別 内見件数(今月・キャンセル除く)Bar | **Viewing_By_Property_Month**(新規) | 計 27 件(リヴェール横浜反町 9 / パークサイド代々木 8 / グランメゾン中目黒 4 / サンライズ渋谷 4 / メゾン・ド・ソレイユ 2) |
| ② | ステータス内訳 Donut | Viewing_Status(既存) | 実施 31 / 予約 18 / キャンセル 11 = 60 件 |
| ③ | 週次トレンド(直近 60 日 ≒ 8 週・ステータス積上)ColumnStacked | **Viewing_Weekly_Trend**(新規) | 9 週バケット計 46 件(直近 2 週は 10 件/週) |
| ④ | 物件別 平均空室日数 Bar | **Avg_Vacant_Days_By_Property**(新規) | 空室 15 室・全体平均 55 日(最長: メゾン・ド・ソレイユ 102 / リヴェール横浜反町 100) |
| ⑤ | 長期空室(60 日以上)FlexTable | LongTerm_Vacancy(既存) | 8 室(賃料計 ¥796,000) |
| ⑥ | 募集中なのに今月内見ゼロの部屋 FlexTable | **Vacant_No_Viewing_Units**(新規) | 7 室(ヴェルデ武蔵小杉 101・301 / コートヤード恵比寿 101・301 / ステラコート浅草 101・302 / グランメゾン中目黒 501) |

空室日数は Unit__c の既存項目 `VacantDays__c`(数式: 空室 かつ VacantSince__c あり → TODAY() − VacantSince__c)をそのまま使用。全コンポーネントを Analytics REST API(dashboards refresh → status → results)で実行検証済み(componentDataStatus=DATA・エラーゼロ)。

#### 実装で得たメタデータ知見(再利用価値あり)

- **Unit×内見予約の結合レポートタイプは `CustomEntity$ViewingReservation__c@ViewingReservation__c.Unit__c`**(部屋が関連する内見予約)。`CustomEntityCustomEntity$Unit__c$ViewingReservation__c` は存在しない(Unit は MD 子のため単独タイプもない)
- 上記タイプで Unit 側項目を参照する Metadata API 列名は **`FK_$Unit__c.<field>`**(例: `FK_$Unit__c.Property__c`。Analytics REST の describe では `FK_Unit__c.<field>` 表記でプレフィックスが異なる)。`<params><name>co</name><value>1</value></params>` が付随
- **クロスフィルター**(⑤ 内見ゼロ)は Property$Unit タイプで `primaryTableColumn=CHILD_ID`(部屋 ID)+ `relatedTable=ViewingReservation__c` + `relatedTableJoinColumn=Unit__c`、operation=without。サブ条件の相対日付は **`THIS_MONTH`(アンダースコア)** — `THIS MONTH`(空白)は「サブ条件にエラー」で拒否される
- FlexTable の `flexTableSortInfo.sortOrder` は **1 のみ有効**(-1 は「値を入力してください: [SortBy]」でデプロイ失敗)

### 10-3. 検証結果サマリ

- Apex: 全 **116 テスト PASS**(ベースライン 108 + 新規 8。リグレッションなし)・Org カバレッジ **96%** 維持・ViewingCalendarController 100%
- LWC Jest: 全 **7 テスト PASS**(既存 imageGallery 3 + 新規 viewingCalendar 4)
- ダッシュボード: 6/6 コンポーネント Analytics API 実行成功(値は §10-2 の表のとおり実データと SOQL 突合一致)

### 10-4. 本体起案との関係

- 本フェーズは既存 5 項目スキーマ(Unit__c / Broker__c / ReservedAt__c / Status__c 3 値 / KeyHandover__c)前提。§3-1 の項目拡張(EndAt__c・Status 4 値化等)が将来承認された場合、カレンダーの 1 時間ブロック想定を EndAt__c 実値に、レポートのステータスフィルタ値を新 4 値に更新する(§7-1 の追随修正リストに本ダッシュボード 6 コンポーネントを追加)

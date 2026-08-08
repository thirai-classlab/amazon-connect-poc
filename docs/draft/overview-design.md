# 概要設計: 管理会社 CRM + AI 問い合わせボット PoC

- ステータス: **起案(承認待ち)** rev.3
- 起案日: 2026-08-07(rev.2: Salesforce 機能設計を追加、問い合わせカテゴリを拡充 / rev.3: SMS フォローアップ送付を追加)
- 根拠調査: Amazon Connect 徹底調査 / 国内賃貸管理システム機能調査(本文中に出典リンク)

## 1. 目的

1. Salesforce 上に賃貸管理会社の CRM を構築する
2. Amazon Connect + AI ボットで、顧客(**仲介業者** / **入居者**)からの電話・チャット問い合わせに一次応答し、Salesforce の CRM データを参照・更新する

## 2. 問い合わせカテゴリ体系

管理会社への問い合わせは多様なため、カテゴリを体系化し「ボット完結 / ボット受付 → 人間 / 即時人間転送」の 3 段階で設計する。

### 入居者からの問い合わせ

| 大分類 | 中分類 | ボット対応 | 対応内容 |
|---|---|---|---|
| 生活ルール | **ゴミ出し**(収集曜日・分別・粗大ゴミ) | ◎ 完結 | 物件別ルール(PropertyRule__c)を照会して案内。粗大ゴミは自治体窓口案内 |
| 生活ルール | 駐車場・駐輪場(空き・契約・違法駐車) | ○ 受付 | 空き照会は完結、契約希望・違法駐車通報は Case 起票 |
| 生活ルール | ペット・楽器・民泊等の可否 | ◎ 完結 | 物件別ルール照会 |
| 鍵・入退室 | **オートロック解除・締め出し・鍵紛失** | △ 受付+転送 | **本人確認(氏名・物件・部屋・生年月日等の複数照合)を必須**とした上で、解錠手順の案内 or 緊急駆けつけ窓口へ即時転送。なりすまし防止のため暗証番号の直接回答はしない |
| 設備・修繕 | **修繕依頼**(水回り・電気・ガス・エアコン・給湯器) | ○ 受付 | 設備区分・症状の構造化ヒアリング → 一次対処案内(ブレーカー確認等)→ Case 起票・受付番号発行 |
| 設備・修繕 | 共用部不具合(エレベーター・照明・オートロック故障) | ○ 受付 | 場所・症状受付 → Case 起票。エレベーター閉じ込めは即時転送 |
| 設備・修繕 | インターネット・TV 接続 | ◎/○ | 物件の設備情報(回線種別)案内、不通は Case 起票 |
| 緊急 | **漏水・ガス漏れ・火災・閉じ込め** | ✕ 即時転送 | 緊急ワード検知で即時に緊急窓口へ転送(営業時間外は緊急業者) |
| 近隣 | 騒音・ゴミ・マナー等のクレーム | ○ 受付 | 種別・発生状況の構造化受付 → Case 起票 → 標準対応(注意文書掲示)案内 |
| 契約 | 更新手続き・更新料 | ○ 受付 | 契約満了日・更新料照会、更新意思受付 → Case 起票 |
| 契約 | **解約・退去**(予告・立会・精算) | ○ 受付 | 解約予告ルール案内 → 退去予定日受付 → Case 起票 + 契約ステータス更新 |
| 契約 | 名義変更・同居人追加・車両変更 | ○ 受付 | 必要書類の案内 → Case 起票 |
| 契約 | 書類再発行(契約書控え・領収書) | ○ 受付 | Case 起票 → 郵送/電子交付の案内 |
| 金銭 | **家賃・引き落とし確認**・振込先案内 | ◎ 完結 | 本人特定 → 当月請求・入金ステータス・振込先の照会 |
| 金銭 | 滞納・分割相談 | ✕ 転送 | 督促・与信に関わるため人間対応 |
| 金銭 | 火災保険・保証会社の更新 | ○ 受付 | 満期案内・手続き窓口案内 → Case 起票 |

### 仲介業者からの問い合わせ

| 大分類 | 中分類 | ボット対応 | 対応内容 |
|---|---|---|---|
| 物確 | **空室確認**・賃料・入居可能日・AD 条件 | ◎ 完結 | Unit__c 照会で即答(市場実績: ぶっかくん月間 70 万コール) |
| 内見 | **内見予約**・鍵の借用・キーボックス | ○ 受付 | 空き枠提示 → 予約作成 → 鍵受取方法案内 |
| 募集資料 | 図面(マイソク)・写真の請求 | ○ 受付 | 送付先受付 → Case 起票(将来: 自動送付) |
| 申込 | **申込状況・審査進捗の確認** | ○ 照会 | 申込照合 → ステータス回答。**否決理由は必ず人間**(非開示) |
| 条件 | 賃料交渉・AD 増額・フリーレント | ✕ 転送 | 営業判断のため人間対応 |

**共通原則**: (1) ボットは「本人/業者特定 → CRM 照会 → 定型回答 or Case 起票」まで。判断・交渉・例外・緊急は人間へ。(2) 緊急ワード(漏水・ガス・火事・閉じ込め)は即時転送。(3) 全対話は Case として記録。(4) 鍵・入退室系は本人確認を強化し、機微情報(暗証番号・否決理由・滞納状況)はボットから開示しない。

### SMS フォローアップ送付(電話問い合わせの補完)

電話は口頭説明に限界があるため(設備の操作手順・分別表・書類の書き方等)、**通話中にボットが「SMS でご案内を送付しますか?」と提案し、承諾されたら SMS で URL を送付**する:

1. 対象コンテンツ: 設備マニュアル(給湯器・エアコン・インターホン等)、ゴミ分別表、解約・名義変更等の手続き案内、振込先案内。S3 に PDF/ページを配置し**署名付き URL(期限付き)**で送付
2. 送付先判定: 発信者番号が携帯(070/080/090)ならその番号へ送付確認のみ。固定電話・非通知の場合は携帯番号をヒアリング(音声認識 + 復唱確認)
3. 送信: Lambda → AWS End User Messaging SMS(送信者 ID 方式・片方向)
4. 記録: 送付内容・送付先・結果を Case に記録(個人情報保護のため URL は期限切れで無効化)
5. チャットの場合は SMS 不要(チャット内に URL をそのまま提示)

## 3. 全体アーキテクチャ

```mermaid
flowchart LR
    subgraph Customer["顧客"]
        BR["仲介業者"] & TN["入居者"]
    end
    subgraph AWS["AWS (ap-northeast-1)"]
        NUM["050番号"] --> CN["Amazon Connect<br/>コンタクトフロー"]
        WG["チャットWidget"] --> CN
        CN --> LEX["Lex V2 (ja-JP)<br/>ASR/TTS + 一次インテント分類"]
        LEX --> LMB["Lambda<br/>(対話オーケストレーション)"]
        LMB --> BR2["Bedrock (Claude)<br/>自由対話・FAQ応答"]
        LMB <--> DDB["DynamoDB<br/>(非同期応答受け渡し)"]
        LMB --> SMS["End User Messaging SMS<br/>(マニュアル等のURL送付)"]
        SMS --> TN
        S3["S3<br/>(マニュアルPDF・署名付きURL)"] --> LMB
        CN --> Q["キュー → 有人対応"]
    end
    subgraph SF["Salesforce"]
        API["REST API<br/>(Connected App + JWT Bearer)"]
        CRM["CRM<br/>Account/Contact/Case<br/>物件/部屋/契約/請求/ルール"]
        POP["CTI Adapter<br/>(有人時の画面ポップ)"]
    end
    BR --> NUM
    TN --> WG
    LMB --> API --> CRM
    Q -.-> POP
```

### 技術選定(調査に基づく決定)

| 論点 | 採用 | 理由 |
|---|---|---|
| AI ボット方式 | **Lex V2 + Lambda → Bedrock (Claude)** | Lex の生成 AI 機能・Q in Connect は日本語対応が不完全。Bedrock 方式は日本語品質を完全制御でき、東京リージョンで完結し、タイムアウト回避含む実装パターンが確立([AWS 公式ブログ](https://aws.amazon.com/jp/blogs/news/deploy-generative-ai-voice-bot-agents-in-your-contact-center-jp/)) |
| Salesforce 連携 | **Lambda → REST API 直結**(Connected App + JWT Bearer、Secrets Manager) | 追加ライセンス費ゼロ。ボット(無人)からの CRM 参照はこの方式でしか実現不可。Service Cloud Voice(6,000 円/人/月 + Service Cloud EE 前提)は本番化フェーズの検討事項 |
| 有人転送デモ | CTI Adapter(AppExchange 無償) | Salesforce 画面内ソフトフォン + 着信画面ポップ |
| LLM タイムアウト対策 | 非同期起動 + DynamoDB ポーリング | Lex/Lambda の同期待ちで会話が切れる既知問題の確立済み回避策 |
| 電話番号 | 050 DID | 0800/0120 は受電単価($0.08/分)が高い。**法人 KYC 書類 3 点の審査が必要 → 初日に申請** |
| **SMS 送付** | **AWS End User Messaging SMS(送信者 ID 方式)** | 日本向けは申請・費用不要で即日利用可、ブランド名表示可。$0.07451/パート(日本語は約 70 文字/パート)。双方向(返信受付)はショートコード審査 1〜3 ヶ月 + 固定費のため PoC 対象外([解説](https://qiita.com/miruky/items/9c38108e61062301630c)、[料金](https://dev.classmethod.jp/articles/aws-end-user-messaging-sms-japanese-message-parts-pricing/)) |
| IaC | Terraform(instance/queue/Lambda/IAM/DynamoDB)。**コンタクトフローと Lex 詳細は GUI 作成 + JSON export を Git 管理** | Lex の Terraform リソースは成熟度が低い。Connect キューは API 削除不可のため destroy 手順に注意 |

### コスト見込み

月 300 件(電話 150 × 4 分、チャット 150 × 20 msg)で **AWS 側は月 $50〜80(約 1 万円)**。SMS 送付(月 100 通 × 2 パート想定)は +$15 程度。固定ライセンス費なし。

## 4. Salesforce データモデル

```mermaid
erDiagram
    Account_Owner ||--o{ Property__c : "所有"
    Property__c ||--o{ Unit__c : "主従"
    Property__c ||--o{ PropertyRule__c : "生活ルール(主従)"
    Account_Broker ||--o{ Application__c : "申込仲介"
    Unit__c ||--o{ Application__c : ""
    Account_Broker ||--o{ ViewingReservation__c : "予約"
    Unit__c ||--o{ ViewingReservation__c : ""
    Contact_Tenant ||--o{ LeaseContract__c : "契約者"
    Unit__c ||--o{ LeaseContract__c : ""
    LeaseContract__c ||--o{ RentInvoice__c : "主従"
    Contact_Tenant ||--o{ Case : ""
    Unit__c ||--o{ Case : "参照"
```

| 優先度 | オブジェクト | 役割 |
|---|---|---|
| P0 | Account(RT: 仲介業者/オーナー/法人契約者)、Contact(入居者・仲介担当)、Case(RT: 修繕/クレーム/鍵・入退室/更新・解約/家賃/物確・内見/その他) | 本人特定と全問い合わせ記録の基盤 |
| P0 | Property__c(建物: 共用設備〔オートロック有無・エレベーター・回線種別〕、緊急連絡先) | 物件情報・設備案内の照会起点 |
| P0 | Unit__c(部屋: 空室ステータス・募集条件・鍵管理方法) | 物確・内見・修繕の照会起点 |
| P0 | **PropertyRule__c(物件別生活ルール・案内資料)**: 種別(ゴミ出し/駐車場/ペット/**設備マニュアル**/手続き案内/その他)× ルール本文・収集曜日・**資料 URL(S3 キー)**。**FAQ 型応答と SMS 送付資料のソース** | ボットが Bedrock 応答に埋め込む知識 + SMS 送付コンテンツ |
| P0 | LeaseContract__c(賃貸契約: 期間・賃料・更新料・解約予告・ステータス) | 入居者系問い合わせの照会起点 |
| P1 | RentInvoice__c(月次請求・入金ステータス)、ViewingReservation__c、Application__c(審査ステータス) | 家賃照会・仲介系ユースケース |
| P2(PoC 外) | MaintenanceRequest__c 分離、OwnerRemittance__c、督促・送金・帳票・電子契約 | ボット応答に不要。Case 項目で代替 |

ボットからの主要クエリ: ①電話番号 → Contact → LeaseContract__c / RentInvoice__c 照会、②物件名+部屋番号 → Unit__c 照会、③Property__c → PropertyRule__c 照会(ゴミ出し等)、④Case 起票。

## 5. Salesforce 機能設計

### 5-1. アプリケーション構成(Lightning アプリ)

| アプリ | 対象ユーザー | 内容 |
|---|---|---|
| **管理会社コンソール**(Service Console) | 管理会社スタッフ | Case 中心のコンソール。着信時に CTI Adapter が Contact/Case を画面ポップ。タブ: Case / 物件 / 部屋 / 契約 / 請求 / レポート |
| 物件管理アプリ(標準 Lightning アプリ) | 管理会社スタッフ | Property__c / Unit__c / PropertyRule__c / Application__c / ViewingReservation__c のマスタ管理 |

### 5-2. 画面設計(主要レコードページ)

| 画面 | 主要コンポーネント |
|---|---|
| Case レコードページ | ハイライト(種別・緊急度・受付チャネル)、関連 Unit__c / LeaseContract__c、対話ログ(ボットの会話履歴を Case Comments/説明に転記)、ナレッジ推奨(将来) |
| Unit__c レコードページ | 空室ステータスパス(Path)、募集条件、内見予約関連リスト、**LWC: 空室ボード**(建物内の部屋一覧をステータス色分け表示) |
| Contact(入居者)ページ | 契約・請求・Case の関連リスト、電話番号(Connect 照合キー)の重複管理 |
| Property__c ページ | 共用設備、PropertyRule__c 関連リスト(ゴミ出し等)、所属 Unit 一覧 |

### 5-3. 自動化(Flow / トリガー)

| 自動化 | 種別 | 内容 |
|---|---|---|
| 申込承認 → 契約生成 | レコードトリガー Flow | Application__c が「承認」になったら LeaseContract__c の下書きを自動生成し Unit__c を「申込中→入居中」へ |
| 解約受付 → 退去タスク | レコードトリガー Flow | 解約 Case 起票時に LeaseContract__c を「解約予告」へ更新し、立会調整タスクを担当者へ割当 |
| 更新期限アラート | スケジュールトリガー Flow | 契約満了 90/60 日前に更新案内タスク生成(+ 将来: 入居者へ通知) |
| 緊急 Case エスカレーション | レコードトリガー Flow + Case エスカレーションルール | 緊急度=高の Case を専用キューへ割当・通知 |
| Case 自動ルーティング | オムニチャネル or キュー + 割当ルール | RT/種別ごとの担当キュー(修繕班/契約班/経理班)へ振り分け |

### 5-4. Apex(ボット連携 API)

Lambda からの REST 呼び出しは標準 REST(SOQL/sObject API)を基本とし、複合処理のみ Apex REST で提供する:

| Apex REST | 処理 |
|---|---|
| `POST /bot/identify` | 電話番号/氏名照合による本人・業者特定(あいまい一致 + 複数照合の本人確認ロジック) |
| `POST /bot/case` | 会話サマリ付き Case 起票(受付番号採番、緊急判定、ルーティング) |
| `GET /bot/unit-availability` | 物件名ゆらぎ吸収(カナ/略称)込みの空室照会 |
| `POST /bot/sms-log` | SMS 送付履歴の Case への記録(送付資料・送付先・送信結果) |

※ Apex は TDD(Probity 強制)で実装し、カバレッジ 80% 以上(本番 deploy 要件 75% を上回る基準)。

### 5-5. 権限設計

| プロファイル/権限セット | 対象 | 権限 |
|---|---|---|
| 管理会社スタッフ(プロファイル + 権限セット) | 社内ユーザー | 全オブジェクト CRUD、コンソール利用 |
| **Integration User(ボット専用)** | Lambda からの API 接続 | Minimum Access プロファイル + 権限セットで必要オブジェクトのみ(Unit/Contact/LeaseContract/RentInvoice/PropertyRule: Read、Case/ViewingReservation: Create/Read/Update)。**機微項目(滞納メモ・審査否決理由)は FLS で遮断** |
| オーナー/仲介向けポータル | (PoC 外) | Experience Cloud は本番化フェーズで検討 |

### 5-6. レポート・ダッシュボード

- 問い合わせダッシュボード: チャネル別件数、カテゴリ別件数、**ボット完結率 / エスカレーション率**、平均処理時間
- 空室ダッシュボード: 空室率、内見 → 申込コンバージョン
- Case 受付チャネル(電話/チャット)・ボット対応フラグをカスタム項目で記録し、PoC の効果測定を可能にする

## 6. PoC スコープとフェーズ

### 対応ユースケース(優先順)

| # | ユースケース | 実証ポイント |
|---|---|---|
| 1 | 空室確認(仲介・電話) | 市場実績が最も厚い。CRM 照会即答 |
| 2 | 修繕依頼受付(入居者) | 構造化ヒアリング + Case 起票 + 緊急転送 |
| 3 | **ゴミ出し等の生活ルール案内(入居者)** | PropertyRule__c × Bedrock の FAQ 型応答 |
| 4 | **オートロック締め出し対応(入居者)** | 本人確認強化フロー + 緊急転送の実証 |
| 5 | 内見予約(仲介) | ボットによるレコード作成 |
| 6 | 家賃・引き落とし確認(入居者) | 本人特定 + 機微情報の開示制御 |
| 7 | 解約申請受付(入居者) | CRM 更新 + Flow 連動(解約予告ステータス) |
| 8 | **マニュアル等の SMS 送付(入居者・電話)** | 通話中の送付提案 → End User Messaging SMS → Case 記録 |

### フェーズ計画

| フェーズ | 内容 | 備考 |
|---|---|---|
| Phase 0 | **050 番号の KYC 申請(初日)**、Salesforce オブジェクト・機能構築(§4・§5)+ サンプルデータ、Terraform 基盤 | 番号審査(数日〜週単位)がクリティカルパス |
| Phase 1 | **チャットボット先行**: Widget + Lex + Lambda + Bedrock + Salesforce 照会/起票(UC1・2・3・6) | 番号審査と並行 |
| Phase 2 | 電話チャネル接続: 音声展開、Polly Neural・カスタム語彙調整、有人転送 + CTI Adapter、**SMS フォローアップ送付**(UC4・5・7・8 含む全 UC) | |
| Phase 3(任意) | Q in Connect 比較検証、Connect ネイティブ AI エージェント(日本語 GA 確認後)、SCV 移行判断 | |

## 7. リスク・制約

| リスク | 対策 |
|---|---|
| 電話番号審査の遅延(法人 KYC 3 点) | 初日申請 + チャット先行開発 |
| Lex 日本語 NLU の発話ゆれ | インテントは最小限の用件分類に留め、自由発話は Bedrock で解釈。物件名はカスタム語彙登録 |
| Bedrock 応答遅延で通話切断 | 非同期 + DynamoDB ポーリング +「お調べしています」即答 |
| **なりすまし(オートロック解除・鍵)** | 複数項目の本人確認必須 + 暗証番号は非開示 + 解錠は駆けつけ/有人承認経由 |
| チャット Widget が表示されない | 許可ドメイン(localhost 含む)の事前登録 |
| Terraform destroy 失敗 | Connect キュー等は `terraform state rm` 手順を README に明記 |
| 個人情報(審査否決理由・滞納) | Integration User の FLS で物理的に遮断 + ボット応答ポリシーで非開示 |

## 8. 承認後の次アクション

1. Salesforce 詳細設計(項目定義・レコードタイプ・Flow 仕様・Apex REST 仕様)→ `docs/draft/salesforce-detail-design.md`
2. コンタクトフロー / Lex ボット対話設計(カテゴリ体系 → インテント・スロット・エスカレーション条件)→ `docs/draft/bot-conversation-design.md`
3. E2E テストカタログ初期化(`salesforce-e2e-testing` スキル準拠)→ `docs/test-catalog/`
4. Phase 0 実装着手(TDD: Probity 強制下)

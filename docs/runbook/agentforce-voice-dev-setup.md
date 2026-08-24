# Salesforce Agentforce Voice(日本語 GA 版)Developer 環境 試用 Runbook

- 対象: 管理者(Salesforce org 所有者)と作業委譲先(Claude)
- 目的の全体像: 本 PoC の現行音声経路(**Amazon Connect agentic voice + Q in Connect + MCP → Salesforce**)と比較するため、**Salesforce ネイティブの Agentforce Voice(日本語 GA 版)を最短・低コストで体験**する。まずは**電話回線・SIP 不要でブラウザのマイクから対話できるルート A(Enhanced Chat v2)**を推奨し、実電話(ルート B)は要件・参考リンクに留める。
- プラットフォーム: **Salesforce**(本 PoC の CRM 側 org = `connect-poc`。ただし Agentforce Voice 検証は**別の専用 Developer 環境 / Trailhead Playground を推奨** — 後述 §3)。**本 runbook は Salesforce 側の手動手順に集中**する(AWS 側は [`aws-phase0-setup.md`](./aws-phase0-setup.md) / [`ses-email-setup.md`](./ses-email-setup.md))
- 最終更新: **2026-08-19(新規作成)** — 全手順を「**目的 / 場所 / 実行 / 完了確認**」の 4 点セットで記載し、末尾で「前提・必要ライセンス」と「ユーザ手動残作業チェックリスト」を分離
- **重要な前提**: 日本語 Agentforce Voice は **2026-08-07 に GA**([Salesforce 公式プレスリリース](https://www.salesforce.com/jp/news/press-releases/2026/08/07/agentforcevoice-japan-ga/))。ただし**顧客環境へは順次ロールアウト**のため、**対象 org で機能が有効化されているかは要確認**(§3・§7)。Developer Edition には後述の既知制限がある(§4-6)

> **このドキュメントの読み方**
> - **§1 ゴールと 2 つの試用ルート**: まず読む。A(Web/マイク)を推奨・B(実電話)は概要のみ
> - **§2 前提・必要ライセンス**: Agentforce / Service Cloud Voice・Developer Edition の制限・日本語ボイス GA の順次提供
> - **§3 org 準備**: Agentforce 有効の org 取得と Einstein/Agentforce の有効化
> - **§4 ルート A(Web/マイク)手順**: エージェント作成 → Enhanced Chat v2 に音声搭載 → ブラウザのマイクで対話
> - **§5 アクション定義**: Prompt/Flow/Apex + **External Service で本 PoC の Apex REST `/bot/*` を再利用**する構成例
> - **§6 ルート B(実電話)概要**: Service Cloud Voice + テレフォニー連携の要件と参考リンク(Dev では重い)
> - **§7 日本語音声(Koto)確認**: Voice Settings で日本語ボイスが選べるか・未提供時の扱い
> - **§8 本 PoC との比較観点メモ**: [`agentforce-vs-connect-comparison.md`](../draft/agentforce-vs-connect-comparison.md) へのリンク
> - **§9 チェックリスト**(前提 / ルート A / ルート B を分離)

---

## 1. ゴールと 2 つの試用ルート

- **目的**: Agentforce Voice を「どの入口で」体験するかを最初に決める。Dev 環境で最短・低コストなのは **ルート A(Web/マイク)**
- **場所**: 概念整理(操作なし)
- **実行(2 ルートの比較)**:

  | | **ルート A(推奨)Web/マイク** | ルート B 実電話 |
  |---|---|---|
  | 入口 | **Enhanced Chat v2(Messaging for Web)+ 音声**。ブラウザのマイクから対話 | 電話番号への受電(PSTN/050 等) |
  | 追加要件 | **電話回線・SIP・テレフォニー連携が不要**([出典: Salesforce Admins 紹介記事](https://admin.salesforce.com/blog/2026/introducing-agentforce-voice)/ [note 拡張チャット v2 手順](https://note.com/nobuyukiwatanabe/n/n321dc86d1235)) | **Service Cloud Voice + テレフォニー(Genesys / Comdesign CT-e1・SaaS、または Amazon Connect BYOA 等)+ 電話番号** |
  | 提供時期 | **2026-06(Summer '26)で Enhanced Chat v2 に Agentforce Voice 搭載可能に**([出典: Summer '26 リリース](https://www.salesforce.com/products/innovation/releases/)) | 従来から(テレフォニー整備が前提) |
  | Dev での重さ | 軽い(org 内設定のみ) | 重い(外部 CTI・番号取得・審査) |
  | 本 runbook での扱い | **§4・§5 で手順化** | **§6 で概要+要件+参考リンクのみ** |

  - **テキストと音声を同一会話でシームレスに切替できる**のが Enhanced Chat v2 の特徴([出典: Enhanced Chat v2 開発者ガイド](https://developer.salesforce.com/docs/ai/agentforce/guide/get-started-enhanced-chat.html))
- **完了確認**: 「まず**ルート A(Web/マイク)で最短体験** → 必要なら §6 のルート B(実電話)を検討」という順序を意思決定できていること

---

## 2. 前提・必要ライセンス

### 2-1. 必要ライセンス(Agentforce + Service Cloud Voice)

- **目的**: Agentforce Voice が動く org の条件を把握する(**ライセンス不足だと Setup に該当画面が出ない**)
- **場所**: 概念整理 + 自 org のライセンス確認(設定 → 会社の情報 → 使用ライセンス)
- **実行(公式の条件)**:
  - **Agentforce ライセンス**(AI エージェント本体)+ **Service Cloud Voice ライセンス**(音声基盤)の**両方が必要**([出典: Absyz セットアップガイド](https://www.absyz.com/agentforce-voice-agent-setup-in-salesforce-from-prerequisites-to-talking-with-the-agent/))
  - **Agentforce Voice は Salesforce Voice(Service Cloud Voice)が土台**。レガシーテレフォニーの上に後付けする機能ではない(同出典)。ただし**ルート A(Enhanced Chat v2)はテレフォニー番号の配線までは不要**(§4)
  - Summer '26 の音声機能は **Enterprise / Performance / Unlimited / Developer Edition(Foundations または Agentforce 1 Editions 付き)**で利用可(要検証: Edition ごとの機能差。[出典: Absyz](https://www.absyz.com/agentforce-voice-agent-setup-in-salesforce-from-prerequisites-to-talking-with-the-agent/))
- **完了確認**: 対象 org に Agentforce と Service Cloud Voice のライセンスが割り当たっていること。なければ §3 の Agentforce 有効 Dev 環境を取得(または Salesforce の担当 AE に有効化を依頼 — Dev で Voice が出ない場合の一次対処)

### 2-2. Developer Edition の既知制限

- **目的**: 無料 Dev 環境で「なぜ会話がチャット欄に出ないか」等の制限を事前に知り、切り分けできるようにする
- **場所**: 概念整理
- **実行(既知の制限)**:
  - **無料の開発環境(Developer Edition with Agentforce and Data 360)では、音声による会話はできるが、その内容がチャット画面へ表示されない場合がある**。**SDO / SDO Lite 環境ではこの問題は発生しない**([出典: note 拡張チャット v2 手順](https://note.com/nobuyukiwatanabe/n/n321dc86d1235))。→ **Salesforce パートナーは SDO / SDO Lite の利用が推奨**(同出典)
  - 一部資料では「Agentforce Voice は当面 **Voice Preview ウィンドウでのみテスト可**」「Digital Channel 連携は Coming Soon」と記載されるが([出典: Absyz](https://www.absyz.com/agentforce-voice-agent-setup-in-salesforce-from-prerequisites-to-talking-with-the-agent/))、**これは記事執筆時点の情報**であり、**2026-06(Summer '26)で Enhanced Chat v2 への音声搭載が可能**になっている([出典: Summer '26 リリース](https://www.salesforce.com/products/innovation/releases/))。→ **時点差**として扱い、実 org の Setup 表示を正とする(**要検証**)
- **完了確認**: 「Dev Edition では音声は動くが会話ログがチャット欄に出ないことがある(=バグではなく既知制限)」「本命は SDO/SDO Lite」を認識できていること

### 2-3. 日本語ボイス GA の順次提供

- **目的**: 日本語ボイス(Koto)の提供が**順次ロールアウト**である点を理解し、未提供時の待ち/申請を想定する
- **場所**: 概念整理。出典: [Salesforce 公式プレスリリース(2026-08-07)](https://www.salesforce.com/jp/news/press-releases/2026/08/07/agentforcevoice-japan-ga/)
- **実行(事実)**:
  - **日本語 Agentforce Voice は 2026-08-07 GA**。音声基盤は **Kotoba Technologies の音声基盤モデル「Koto」**(日本語/韓国語/中国語向けの低遅延 ASR・TTS。**敬語・話し言葉・文脈依存のニュアンス**に対応)を採用([出典: とれまがニュース](https://news.toremaga.com/release/others/4215116.html)/ [IBTimes](https://jp.ibtimes.com/salesforce-launches-japan-agentforce-voice-kotoba-technology-103514))
  - **顧客環境へは順次ロールアウト**([出典: プレスリリース](https://www.salesforce.com/jp/news/press-releases/2026/08/07/agentforcevoice-japan-ga/))。→ **自 org の Voice Settings に日本語ボイスが出ているかは §7 で実確認**(未提供の可能性あり=**要確認**)
- **完了確認**: 「日本語ボイスは GA 済みだが org への反映は順次。実 org で選べるか §7 で確認する」という前提を持てていること

---

## 3. org 準備(Agentforce 有効環境の取得と有効化)

- **目的**: Agentforce / Einstein / Digital Experiences が有効な検証 org を用意する(**本 PoC の `connect-poc` 本番検証 org を汚さないため、専用 Dev 環境の利用を推奨**)
- **場所**: Salesforce 環境取得ページ + 設定(Setup)画面
- **実行**:
  1. **環境取得(いずれか)**:
     - **Developer Edition with Agentforce and Data 360**(無料。§2-2 の制限あり)を取得
     - または **Trailhead Playground**(Agentforce モジュール用)
     - パートナーは **SDO / SDO Lite** を推奨(§2-2)
  2. **有効化(設定 → クイック検索)**:
     - **設定 → Einstein Setup**(Einstein 設定)で Einstein を有効化
     - **設定 → Agentforce Agents**(エージェント設定)で Agentforce を有効化
     - **設定 → デジタルエクスペリエンス(Digital Experiences)** を有効化(Messaging for Web の埋め込みに必要)
     - 参考手順([note 拡張チャット v2](https://note.com/nobuyukiwatanabe/n/n321dc86d1235))
  3. 導入前に **Trailhead「Agentforce Voice Quick Look」**で全体像を把握([モジュール](https://trailhead.salesforce.com/content/learn/modules/agentforce-voice-quick-look/meet-agentforce-voice))
- **完了確認**: 設定のクイック検索で **Einstein Setup / Agentforce(Agent Builder)/ メッセージング設定 / オムニチャネル設定**が表示され、いずれも有効。**Agentforce Voice Setup** 画面が存在すること(なければライセンス不足 §2-1)

---

## 4. ルート A(Web/マイク)手順 — Enhanced Chat v2 に Agentforce Voice を搭載

> 目標: **ブラウザのマイクで日本語音声対話**できる状態にする(電話回線・SIP 不要)。手順の骨子は [note 拡張チャット v2 手順](https://note.com/nobuyukiwatanabe/n/n321dc86d1235) と [Medium: Enable Agentforce Voice in Enhanced Chat v2](https://medium.com/@marketingcloudtips/agentforce-trying-the-voice-enabled-agent-agentforce-voice-637c53685782)、[Enhanced Chat v2 開発者ガイド](https://developer.salesforce.com/docs/ai/agentforce/guide/get-started-enhanced-chat.html) に準拠。

### 4-1. サービスエージェントの作成(トピック)

- **目的**: 音声を載せる土台となる Agentforce Service Agent を作る
- **場所**: 設定 → **Agentforce Studio / Agent Builder**(Agentforce Builder)
- **実行**:
  1. Agent Builder →「新規エージェント」→ **Agentforce Service Agent** を選択
  2. **トピック(Topic)**を定義(例: 物件確認・内見予約・家賃照会 など。本 PoC の業務に合わせる)。会話の指示(Agent Script / instructions)を記述しコミット
  3. **アクティベート**(有効化)
- **完了確認**: エージェントが「アクティブ」状態。Agent Builder のプレビュー(テキスト)で日本語応答が返ること

### 4-2. チャネル(Enhanced Chat v2)と音声の有効化

- **目的**: Messaging for Web を Enhanced Chat v2 にし、Agentforce Voice を許可する
- **場所**: 設定 → オムニチャネル設定 / ルーティング設定 / キュー / メッセージング設定 / 組み込みサービスデプロイ
- **実行**([note 手順](https://note.com/nobuyukiwatanabe/n/n321dc86d1235)):
  1. **設定 → オムニチャネル設定**: オムニチャネル有効化 + **拡張ルーティング(Enhanced Omni-Channel Routing)**を有効化
  2. **設定 → ルーティング設定**: 新規作成(メッセージング用)
  3. **設定 → キュー**: メッセージングセッションに対応したキューを作成
  4. **設定 → メッセージング設定(Messaging Settings)**: **拡張チャット(Enhanced Chat)を選択**し、**「Allow Agentforce Voice calls in Enhanced Chat」(拡張チャットで Agentforce Voice を許可)を有効化**
  5. **設定 → 組み込みサービスデプロイ(Embedded Service Deployment)**: **V2 に切替**
- **完了確認**: メッセージングチャネルが Enhanced Chat **v2** で、Agentforce Voice 許可が ON。組み込みサービスデプロイが V2

### 4-3. エージェントへの音声接続と Voice Settings

- **目的**: エージェントに Enhanced Chat v2 接続と音声ペルソナを紐付ける
- **場所**: Agentforce Builder → **Connections(接続)** / **Voice Settings**
- **実行**([note 手順](https://note.com/nobuyukiwatanabe/n/n321dc86d1235)):
  1. Agentforce Builder で**新バージョンを作成**
  2. **Connections** に **Enhanced Chat v2** を追加
  3. **Voice Settings** でペルソナ・**速度(speed)・安定性(stability)**等を設定(日本語ボイスの選択可否は §7)
  4. バージョンをアクティベート
- **完了確認**: エージェントの Connections に Enhanced Chat v2、Voice Settings が保存済み

### 4-4. デプロイしてブラウザのマイクで対話

- **目的**: 実際に音声で対話し、Agentforce Voice を体験する
- **場所**: 組み込みサービスデプロイのプレビュー / スニペット埋め込みページ、または Voice Preview
- **実行**:
  - **最短**: 拡張チャット v2 の**リリース内容プレビューで右側の「音声」ボタンをクリック** → **マイク使用許可** → シームレスに音声会話へ切替([note](https://note.com/nobuyukiwatanabe/n/n321dc86d1235))
  - **埋め込み**: 組み込みサービスデプロイのスニペットを検証用 HTML/サイトへ貼り(**HTTPS 必須・マイク許可のため**)、チャット窓の音声ボタンから対話
  - 併用可: Agent Builder の **Voice Preview**(入力を「Voice Mode」に切替)でも音声テスト可([Absyz](https://www.absyz.com/agentforce-voice-agent-setup-in-salesforce-from-prerequisites-to-talking-with-the-agent/))
- **完了確認**: ブラウザのマイク許可後、**日本語で発話 → エージェントが日本語音声で応答**すること。**Dev Edition では会話テキストがチャット欄に出ないことがある**(§2-2 の既知制限。音声が返れば成功扱い)

---

## 5. アクション定義 — 本 PoC の Apex REST `/bot/*` を External Service で再利用

- **目的**: 物確・内見・資料送付・家賃照会などの実処理を、Agentforce エージェントの**アクション**として呼べるようにする。**本 PoC の既存 Apex REST `/bot/*` を External Service アクションとして再利用**し、Amazon Connect 版とロジックを共有する
- **場所**: 設定 → 名前付き資格情報 / External Services、Agent Builder のアクション追加
- **実行(アクションの 3 タイプ)**:
  - **アクションは Salesforce ネイティブで定義**: **Prompt / Flow / Apex(@InvocableMethod)/ External Service / MuleSoft**([出典: Salesforce Developers「Invoke Agentforce Agents with Apex and Flow」](https://developer.salesforce.com/blogs/2025/04/invoke-agentforce-agents-with-apex-and-flow))
  - **本 PoC の再利用ルート = External Service(OpenAPI)**([出典: Salesforce Developers「Call Third-Party APIs with External Service Actions」](https://developer.salesforce.com/blogs/2025/05/call-third-party-apis-from-an-agent-with-external-service-actions)):
    1. **認証**: 外部資格情報 + 名前付き資格情報を作成(呼び先の認証。本 PoC の `/bot/*` は同一 org の Apex REST のため、**同一 org 呼び出しなら Named Credential を `https://<myDomain>/services/apexrest` 相当に向ける**構成が要検証。**別 org 実装(Connect 版の `connect-poc`)を叩くなら JWT/OAuth の Named Credential が必要**)
    2. **External Service 作成**: **OpenAPI(OAS)ドキュメントを External Services へインポート** → 公開する操作を選択
    3. **External Service アクション作成**: エージェントのアクション追加で **「API」タイプ**を選び、対象操作を選択 → 説明・入出力パラメータを確認
    4. **トピックへ割当**: 作成したアクションを関連トピックに追加(ノーコードでエージェントが呼べる)
  - **本 PoC 側の対象エンドポイント**(`salesforce/.../BotRestApi.cls`、`@RestResource(urlMapping='/bot/*')`、`POST /services/apexrest/bot/{action}`、統一エンベロープ `{ success, data, error }`):
    `identify` / `unit-availability` / `create-case` / `send-doc` / `rent-status` / `property-rule` / `viewing-slots` / `create-viewing`(ほか `link-email` / `log-email`)
  - **要注意(要検証)**: **External Service には OpenAPI 定義が必要**だが、本 PoC の `/bot/*` は Lambda(MCP)向けに実装され、**現状リポジトリに OAS ドキュメントは未整備**(`aws/lambda/mcp-server/tool-schema.json` は MCP ツールスキーマであって OAS ではない)。→ **`/bot/*` の OAS(OpenAPI 3.x)を新規作成する作業が別途必要**。あるいは Apex を **@InvocableMethod でラップして「Apex」アクション**として直接公開する代替も可(External Service を挟まない分シンプル。どちらが最短かは要検証)
- **完了確認**: エージェントのトピックにアクションが 1 つ以上追加され、プレビューで「空室照会」等の発話に対し**実データ(または 400/エラーの適切な応答)**が返ること

---

## 6. ルート B(実電話)概要 — Service Cloud Voice + テレフォニー

> **Dev では重い**ため、本章は**概要+要件+参考リンク**に留める。実施判断は本 PoC の本番移行検討時。

- **目的**: 実電話(受電)で Agentforce Voice を動かす場合の要件を把握する
- **場所**: 設定 → Agentforce Voice Setup / Service Cloud Voice / テレフォニー設定
- **実行(要件と骨子。詳細は [Absyz 10 ステップ](https://www.absyz.com/agentforce-voice-agent-setup-in-salesforce-from-prerequisites-to-talking-with-the-agent/))**:
  1. **ライセンス**: Agentforce + **Service Cloud Voice**(§2-1)。権限セット: Service Cloud Voice User / Contact Center Admin / Contact Center Agent(Partner Telephony)
  2. **音声機能有効化**: 設定 → **Agentforce Voice Setup** で「Connect Related Voice Calls」「Record Voice Calls with Agents」等を有効化
  3. **テレフォニー連携**(いずれか):
     - **日本**: **Genesys** または **Comdesign CT-e1 / SaaS**(Salesforce が日本向けに連携提供。[出典: プレスリリース](https://www.salesforce.com/jp/news/press-releases/2026/08/07/agentforcevoice-japan-ga/))
     - **グローバル/ネイティブ**: **Amazon Connect(BYOA)** または CCaaS パートナー(例: NICE CXone)を **Partner Telephony** で接続([参考: SCV Partner Telephony Quickstart(GitHub)](https://github.com/salesforce/scv-partner-telephony-quickstart))
  4. **ルーティング/エスカレーション Flow**: Omni-Channel の受電ルーティングを AI エージェントへ、フォールバックは人間キューへ
  5. **電話番号取得 + 音声チャネル有効化**: テレフォニー設定で番号を取得し、受電ルーティングに紐付け
  6. **テスト**: 取得番号へ架電、または Voice Preview
- **完了確認(実施する場合)**: 取得番号への架電でエージェントが日本語音声応答。**Dev での番号取得・CTI 連携は重いため、本 PoC では原則ルート A で代替**

---

## 7. 日本語音声(Koto)確認

- **目的**: 自 org の Voice Settings に**日本語ボイスが出ているか**を実確認し、未提供時の扱いを決める
- **場所**: Agentforce Builder → **Voice Settings**(§4-3)
- **実行**:
  1. Voice Settings のボイス(ペルソナ)一覧に**日本語ボイス**が選べるか確認(**Koto** ベース。§2-3)
  2. **選べる場合**: 日本語ボイスを選択し、§4-4 で発話 → 応答の音声品質・敬語表現・レイテンシを体感(比較観点は §8)
  3. **選べない場合(未提供)**: **順次ロールアウトのため未反映の可能性**(§2-3)。対処は **(a) 数日〜数週間待つ**、**(b) 担当 AE / Salesforce サポートへ有効化を確認**、**(c) SDO/SDO Lite 環境で試す**(**どの経路が最短かは要確認**)
- **完了確認**: 日本語ボイスで音声応答が返る(=日本語 GA が当 org で有効)、または「未提供のため待ち/申請」の状態を切り分けできていること

---

## 8. 本 PoC との比較観点メモ

- **目的**: Agentforce Voice(SF ネイティブ)と本 PoC の Amazon Connect agentic voice を同じ観点で比較し、意思決定材料にする
- **場所**: 比較の正 = [`docs/draft/agentforce-vs-connect-comparison.md`](../draft/agentforce-vs-connect-comparison.md)
- **実行(比較観点の例。詳細・結論は上記ドキュメントに集約)**:
  - **レイテンシ**: 発話終了 → 応答開始(本 PoC の目標はツールなしターン 2 秒台。[`voice-latency-aws-deep-dive.md`](../draft/voice-latency-aws-deep-dive.md))vs Agentforce Voice(Koto の低遅延 ASR/TTS)
  - **日本語品質**: 敬語・相槌・受付番号読み上げ等(本 PoC は AI プロンプトで調整 / Agentforce は Koto ネイティブ)
  - **アクション連携**: 本 PoC = MCP(AgentCore Gateway)→ Lambda → Apex REST `/bot/*` vs Agentforce = ネイティブ Apex/Flow/External Service(§5。**ロジックの共有可否**が要点)
  - **入口の柔軟性**: Connect(電話中心)vs Agentforce(**Enhanced Chat v2 で Web/マイクも同一会話で切替**)
  - **コスト/ライセンス**: Connect(従量。$0.038/分 等)vs Agentforce(Agentforce + Service Cloud Voice ライセンス)
  - **本番テレフォニー**: 双方とも日本は 050 KYC / CTI(Genesys・Comdesign)等の整備が必要
- **完了確認**: 上記観点で A/B の所感を [`agentforce-vs-connect-comparison.md`](../draft/agentforce-vs-connect-comparison.md) に追記できる状態

---

## 9. チェックリスト

### 9-1. 前提(ライセンス・環境)

- [ ] **Agentforce ライセンス**が対象 org に割当済み(§2-1)
- [ ] **Service Cloud Voice ライセンス**が割当済み(§2-1。ルート A でも土台として必要)
- [ ] Developer Edition の**既知制限(会話がチャット欄に出ないことがある)を認識**(§2-2)。パートナーは SDO/SDO Lite 検討
- [ ] **本 PoC の `connect-poc` 本番検証 org とは別の Dev/Playground を使う**(汚染回避。§3)
- [ ] Einstein / Agentforce / Digital Experiences を有効化(§3)

### 9-2. ルート A(Web/マイク)手動手順

- [ ] Agentforce Service Agent を作成・トピック定義・アクティベート(§4-1)
- [ ] オムニチャネル + 拡張ルーティング + ルーティング設定 + キューを作成(§4-2)
- [ ] メッセージング設定で **拡張チャット選択 + 「Allow Agentforce Voice calls in Enhanced Chat」有効化**(§4-2)
- [ ] 組み込みサービスデプロイを **V2** に切替(§4-2)
- [ ] エージェントの Connections に **Enhanced Chat v2** を追加 + Voice Settings 設定(§4-3)
- [ ] プレビュー/埋め込みページで**マイク許可 → 日本語音声対話**を確認(§4-4。HTTPS 必須)
- [ ] (任意)**アクションを追加**: `/bot/*` の **OAS 作成 → External Service 登録**、または **@InvocableMethod で Apex アクション化**(§5。**OAS は未整備 = 新規作成が必要**)
- [ ] **日本語ボイス(Koto)が Voice Settings に出るか確認**。未提供なら待ち/申請(§7。**要確認**)

### 9-3. ルート B(実電話)追加要件(実施する場合のみ)

- [ ] Service Cloud Voice 有効化 + 権限セット付与(§6)
- [ ] Agentforce Voice Setup で音声機能を有効化(§6)
- [ ] テレフォニー連携(日本 = Genesys / Comdesign CT-e1・SaaS、グローバル = Amazon Connect BYOA 等)(§6)
- [ ] 受電ルーティング/エスカレーション Flow の作成(§6)
- [ ] 電話番号取得 + 音声チャネル有効化 + 架電テスト(§6。**Dev では重い**)

### 9-4. 完了後

- [ ] 体験結果(レイテンシ・日本語品質・アクション連携・コスト)を [`agentforce-vs-connect-comparison.md`](../draft/agentforce-vs-connect-comparison.md) に追記(§8)
- [ ] 必要に応じて [`PROJECT-STATE.md`](../PROJECT-STATE.md) に検証メモを反映

---

## 参考出典(主要)

- [Salesforce 公式プレスリリース: Agentforce Voice 日本語版 GA(2026-08-07)](https://www.salesforce.com/jp/news/press-releases/2026/08/07/agentforcevoice-japan-ga/)
- [とれまがニュース: Kotoba「Koto」採用](https://news.toremaga.com/release/others/4215116.html) / [IBTimes: Kotoba technology](https://jp.ibtimes.com/salesforce-launches-japan-agentforce-voice-kotoba-technology-103514)
- [Salesforce Summer '26 リリース(Enhanced Chat v2 に音声搭載)](https://www.salesforce.com/products/innovation/releases/)
- [Enhanced Chat v2 開発者ガイド](https://developer.salesforce.com/docs/ai/agentforce/guide/get-started-enhanced-chat.html)
- [note: 拡張チャット v2 にボイス機能を搭載する方法](https://note.com/nobuyukiwatanabe/n/n321dc86d1235)
- [Medium: How to Enable Agentforce Voice in Enhanced Chat v2](https://medium.com/@marketingcloudtips/agentforce-trying-the-voice-enabled-agent-agentforce-voice-637c53685782)
- [Absyz: Agentforce Voice Agent Setup(前提〜対話)](https://www.absyz.com/agentforce-voice-agent-setup-in-salesforce-from-prerequisites-to-talking-with-the-agent/)
- [Salesforce Admins: Introducing Agentforce Voice](https://admin.salesforce.com/blog/2026/introducing-agentforce-voice)
- [Trailhead: Agentforce Voice Quick Look](https://trailhead.salesforce.com/content/learn/modules/agentforce-voice-quick-look/meet-agentforce-voice)
- [Salesforce Developers: Invoke Agentforce Agents with Apex and Flow](https://developer.salesforce.com/blogs/2025/04/invoke-agentforce-agents-with-apex-and-flow)
- [Salesforce Developers: Call Third-Party APIs with External Service Actions](https://developer.salesforce.com/blogs/2025/05/call-third-party-apis-from-an-agent-with-external-service-actions)
- [SCV Partner Telephony Quickstart(GitHub, ルート B 参考)](https://github.com/salesforce/scv-partner-telephony-quickstart)

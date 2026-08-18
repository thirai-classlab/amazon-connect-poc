# 通話レイテンシ改善 — 実装優先度つきレバー・カタログ

作成日: 2026-08-17 / ステータス: 調査・起案(未承認)
対象問題: 発話終了 → 応答開始が **3〜8 秒**(体感「遅すぎる」)
本書の位置づけ: `docs/draft/voice-latency-aws-deep-dive.md`(2026-08-10, 以下 **deep-dive**)の続編。deep-dive が「AWS 純正で到達できる限界値」を確定したのに対し、本書は **「明日から順に着手する実装カタログ」**(実測インパクト × 実装容易性で優先度づけ)にフォーカスする。各項目に deep-dive との関係(既出/新規/更新)を明記した。

> **重要な事実訂正(コード実査 2026-08-17)**
> 本タスクの前提「SF アクセストークンを一切キャッシュしていない」は **不正確**。実際には `aws/lambda/mcp-server/salesforce-client.mjs` が **セッション(accessToken + instanceUrl)を closure で 10 分 TTL キャッシュ**し、`index.mjs` の `defaultClient` は **モジュールレベル singleton**(L31–38)として warm コンテナ間で再利用される。`qconnect-client.mjs` の `sdkClient` も同様に singleton(L41)。
> → **warm コンテナが 10 分以内に再呼びされる限り、Secrets Manager 取得も SF トークン往復も走らない**。`getSalesforceAccessToken`(shared/salesforce-auth.mjs)自体にキャッシュが無いのは事実だが、キャッシュは呼び出し側が持っている。
> したがってツール層の残レバーは「キャッシュ新設」ではなく、**(a) cold start と (b) 10 分ごとの再認証と (c) 256MB の低 CPU** の 3 点に集約される(下記 T1–T5)。

---

## 即実装すべき Top 5(実測ボトルネック直撃・低リスク)

現行の実測ボトルネックは **(1) ツール実行 0.3–8s(Lambda avg 1.5s / max 4.4s、主因は Salesforce Apex REST 応答)**、**(2) LLM 2–6s**、**(3) 無音検知 1–2s**。この 3 つに最短で効き、かつ回帰リスクが小さい順:

| # | 施策 | 期待効果 | 難易度 | コスト | deep-dive 比 |
|---|---|---|---|---|---|
| **1** | **可観測性を先に立てる**(AI agent traces + Lambda `InitDuration`/`Duration` 分解 + Gateway `TargetExecutionTime`)。cold vs 認証 vs SF-Apex vs LLM を **ms で分解**してから投資判断する | 直接の短縮 0ms だが、以降の投資を空振りさせない前提条件 | 低 | ほぼ0 | **新規**(AI agent traces は 2026-06 GA) |
| **2** | **ツール実行中の filler audio / filler prompt を有効化**(agentic voice) | 体感で最大の効果。**無音 3–8s → 「確認しています」ナレーション付き待ち**に変換。ツール往復ターンの体感を劇的に改善 | 低 | 0(agentic voice 内包) | 既出(§4-1)を **Top へ格上げ** |
| **3** | **ツール層 quick-win バンドル**: (a) AWS SDK を **static top-level import** 化 (b) メモリ **256→1024MB**(CPU 比例) (c) SF セッション TTL **10→60 分** (d) **keep-warm ping**(EventBridge 1–5 分) | cold + 再認証オーバーヘッドを圧縮。**cold 時 −0.3〜1s、warm 10 分境界の再認証 −0.2〜0.5s** を恒常化 | 低〜中 | メモリ増は duration 短縮でほぼ相殺 / keep-warm 数十円/月 | 大半 **新規**(deep-dive は provisioned concurrency のみ言及) |
| **4** | **orchestration モデルを jp.claude-haiku-4-5 へ切替**(品質再判定つき) | LLM 段 **TTFT 1.6s→0.9s / OTPS 41→89 tok/s → LLM 2–6s をおよそ半減** | 中(回帰 5/5 + 実機再判定が必須) | ほぼ変化なし(Haiku は安価) | 既出(§3)。本書で **Top 施策として再掲・優先度確定** |
| **5** | **ツール往復回数の削減**(複合 Apex / ツール統合 / 不要な Check contact attributes 除去 / 並列呼び出し) | 1 ターンに 2–3 回の SF 往復 → 1 回。**SF-Apex 主因の実測遅延を回数で割り算的に削減**(往復 1 回あたり実測 0.3–8s) | 中 | 0 | 部分的に **新規**(deep-dive §5 は隠蔽=filler 中心) |

> **Top の考え方**: #2 は「遅さを消す」のではなく「遅さを気づかせない」施策で、ROI 最大。#1・#3・#4・#5 が実レイテンシを削る。**まず #1 で計測 → #2 で体感を底上げ → #3/#4/#5 で実測を削る**、の順で着手すると空振りが無い。#3 と #4 は独立に並行可能。

---

## 詳細カタログ(観点別)

### 1. ツール層(最重要・実測ボトルネック)

現行: `amazon-connect-poc-mcp-server` = 256MB / arm64 / nodejs22 / provisioned concurrency 無し / 実行 avg 1.5s・max 4.4s。経路は AgentCore Gateway → Lambda → Salesforce Apex REST。

| ID | レバー | 概要 | 期待効果(ms 目安) | 難易度 | 2026-08 可否 | コスト | リスク | deep-dive 比 |
|---|---|---|---|---|---|---|---|---|
| **T1** | **AWS SDK の static import 化** | `salesforce-client.mjs`/`qconnect-client.mjs`/`ses-client.mjs` は `@aws-sdk/*` を **handler 内 `await import()`**(dynamic)している。これを **モジュール top-level の static import** に変えると、SDK ロード(数百 ms)が **Lambda INIT フェーズ**(cold 時に CPU バースト・請求外の枠)に移り、**最初の warm 呼び出しのクリティカルパスから消える** | 初回呼び出し **−0.1〜0.3s/コンテナ**。cold start の体感も改善 | 低(数行の import 移動) | ○ | 0 | 依存が INIT で常時ロードされ init 時間微増(トレードオフは小) | **新規** |
| **T2** | **メモリ 256→1024/1536MB** | Lambda の CPU はメモリに **線形比例**。**1,769MB でちょうど 1 vCPU**、256MB は約 0.14 vCPU。Node 初期化・**JWT RS256 署名(CPU 律速)**・JSON パース・TLS ハンドシェイクが全て低速。1024MB(≈0.58 vCPU)〜1536MB(≈0.87 vCPU)で cold init と署名が短縮 | cold init **−0.2〜0.6s**、JWT 署名 **−数十〜百 ms** | 低(terraform 1 行) | ○ | 単価は GB-s 比例で上がるが **duration 短縮でほぼ相殺**(高メモリで速く終わる)。arm64 は元々 −20% | ほぼ無し(単価計算のみ) | **新規**(deep-dive は PC のみ) |
| **T3** | **SF セッション TTL 10→60〜90 分** | `SESSION_TTL_MS = 10*60*1000`。SF JWT Bearer セッションは org のセッションタイムアウト(既定 2 時間)まで有効。10 分ごとに **Secrets 取得 + JWT 署名 + SF `/token` 往復** が warm でも走る。TTL を 60–90 分へ延ばせば再認証頻度が 6–9 分の 1 に。401 時の 1 回再認証フォールバックが既にあるため安全 | 10 分境界での **−0.2〜0.5s**(再認証往復の除去) | 低(定数変更) | ○ | 0 | TTL 中に org 側でセッション失効すると 1 回 401→再認証(既存フォールバックで吸収) | **新規** |
| **T4** | **keep-warm ping(EventBridge Scheduler 1–5 分)** | cold start(Node + SDK init)を回避する軽量策。既存の日次 faq-sync ルール(lambda.tf L189)と同型で、mcp-server に warm-up event を定期送出(handler 冒頭で warm ping を早期 return) | cold 発生率を実質ゼロへ。cold 1 回あたり **−0.3〜1s** を回避 | 低(ルール + handler 数行) | ○ | 数十円/月(1–5 分間隔の invoke) | 過剰 warm はコスト微増。並行 cold は 1 ping では埋められない(PC の代替にはならない) | **新規**(deep-dive は PC を言及、keep-warm ping は本書追加) |
| **T5** | **provisioned concurrency(PC)** | cold を構造的に排除。PC=1〜2 で常時 warm 化 | cold 除去 **−0.3〜1s**。並行時も安定 | 中(terraform + alias/version) | ○ | **常時課金**(PC は確保分を常時請求)。PoC 規模では割高 | 使用ゼロ時間も課金。**まず T4 で足りるか実測**してから | 既出(§5)。**T4 を下位互換の先行策として追加** |
| **T6** | **Secrets Manager を Parameters and Secrets Lambda Extension でキャッシュ** | 拡張レイヤが secret をローカルキャッシュ(TTL 既定 300s)。SDK 初期化(平均 −134ms)と API 往復を回避 | 再認証時の secret 取得 **−0.05〜0.15s** | 中(レイヤ追加 + HTTP 取得へ書換) | ○ | レイヤ無料(実行時間分のみ) | **現状 T3 で secret 取得頻度が既に低い**ため効果は限定的。T3 実施後は費用対効果が薄い | **新規**(だが T3 とほぼ代替。優先度低) |
| **T7** | **Lambda response streaming** | ストリーム応答で TTFB 短縮 | — | — | ✗ | — | AgentCore Gateway の Lambda target は **同期 invoke で結果を丸ごと返す**ため効果なし | 既出(§5・**不可を再確認**) |
| **T8** | **SnapStart** | スナップショット復元で cold 短縮 | — | — | ✗ | — | **Node.js 非対応**(Java/Python/.NET のみ、2026-08 時点)。当 Lambda は nodejs22 のため使えない | **新規に確認 →不可** |
| **T9** | **Salesforce 側最適化**(SF が実測主因) | (a) `/bot/*` Apex の SOQL を **selective query**(インデックス項目で WHERE・`LIMIT`)化 (b) 1 ツール = 複数 SOQL を **1 往復に集約**(複合レスポンス) (c) 書き込みは **Composite/Batch API** で往復削減 (d) Apex REST の処理自体を軽量化(不要な describe/クエリ除去) | SF-Apex 応答が主因のため **最大効果**。往復 1 回 0.3–8s のうち SOQL 非選択・多段が効いている分を削減 | 中〜高(Apex 改修 + テスト) | ○ | 0 | Apex 回帰(BotUnitService/BotViewingService のテスト)必須。振る舞い不変を担保 | 既出(§5 で「主因は SF 応答」と明記)を **具体レバーに展開(新規)** |
| **T10** | **Gateway→Lambda オーバーヘッド計測と MCP セッション再利用** | AgentCore Gateway の `Latency`/`TargetExecutionTime` で「Gateway 分 vs ツール実体」を分離。同一 MCP セッション 2 回目以降の初期化省略は **Runtime host target** で効くが当構成は **Lambda target** のため限定的 | Gateway 分は通常小。分離計測で投資先を確定 | 低(メトリクス確認) | ○ | 0 | なし | 既出(§5) |

**arm64 / 依存削減 / init 移動**: 当 Lambda は既に arm64(−20% 単価・良好)。依存は AWS SDK のみで最小。init 移動は T1 が該当。

---

### 2. LLM / オーケストレーション

| ID | レバー | 概要 | 期待効果 | 難易度 | 2026-08 可否 | コスト | リスク | deep-dive 比 |
|---|---|---|---|---|---|---|---|---|
| **L1** | **orchestration モデル → jp.claude-haiku-4-5** | QiC の AI prompt でモデル選択可。Haiku 4.5 は日本 geo クロスリージョンで利用可 | **LLM 2–6s を約半減**(TTFT 1.6→0.9s / OTPS 41→89) | 中 | ○ | ほぼ変化なし(安価) | v8 旧モデルで応答途切れ・番号捏造の前歴 → **回帰 5/5 + 実機で品質再判定必須** | 既出(§3)。**Top4** |
| **L2** | **ツール呼び出し回数の削減・並列化** | system プロンプト/ツール設計を見直し、1 ターンの MCP 往復を最小化。独立ツールは並列指示 | 往復 1 回 = 実測 0.3–8s。**回数削減が最も直接的** | 中 | ○ | 0 | ツール統合で粒度が粗くなると誤用リスク。回帰で担保 | 部分 **新規**(T5 と対) |
| **L3** | **出力トークン削減 + ストリーミング応答** | 音声向けに簡潔な発話を強制(冗長な列挙を避ける)。agentic voice はストリーミングで文単位先行再生 | 出力短縮で **発話完了まで −0.3〜1s**。TTFB は TTS ストリーミングで前倒し | 低(プロンプト調整) | ○ | 0 | 情報欠落に注意(必要事項は保持) | 部分 **新規** |
| **L4** | **Bedrock prompt caching(system/固定部)** | 4,096 トークン以上のプレフィックスを再計算スキップ → TTFT 短縮 + input コスト減。Sonnet 4.5 / Haiku 4.5 対応 | TTFT 短縮(固定 system が大きいほど効く) | — | **△ QiC 経由は不可** | — | **QiC の AI prompt は cachePoint を露出していない**(内部利用は非公開)。直接 Converse 呼び出しに移行しない限り制御不能 | 既出(§3・**QiC 経由不可を再確認**) |
| **L5** | **Latency-optimized inference / Priority tier / Prompt routing** | Bedrock の低レイテンシ推論系 | — | — | ✗/△ | — | 対象モデル・リージョン・**QiC 非露出**のいずれかで当構成に不適(§3 詳細) | 既出(§3・不可) |
| **L6** | **クロスリージョン推論(jp.)** | Tokyo/Osaka 内ルーティング | 導入済み | — | ○(済) | — | — | 既出(§3・**済**) |

---

### 3. ASR / EOT(無音検知 1–2s の直撃)

| ID | レバー | 概要 | 期待効果 | 難易度 | 2026-08 可否 | コスト | リスク | deep-dive 比 |
|---|---|---|---|---|---|---|---|---|
| **A1** | **agentic voice Advanced ASR へ移行**(本命) | 無音待ちでなく **発話内容から EOT を予測**。既定 EOT confidence 0.7 / silence timeout **640ms** | **無音検知 1–2s → 0.6〜1s**(最大の EOT 短縮) | 中(Connect Customer 有効化 + ボット設定) | ○(日本語対応済・東京) | +$0.038/分(AI 込み) | 料金体系変化はユーザー承認事項。早すぎる打切りの再評価 | 既出(§4-1・**本命**) |
| **A2** | **EOT パラメータ調整** | `end-confidence-threshold`(0.5–0.9)/ `end-timeout-ms`(500–10,000)/ `allow-interrupt`(バージイン)をセッション属性で調整 | timeout を詰めるほど短縮(精度トレードオフ) | 低(属性設定) | ○(A1 前提) | 0 | 詰めすぎると相槌で打切り(v10 で対策した問題の再燃)。実機で調整 | 既出(§4-1) |
| **A3** | **現行 Lex の no-input/silence タイムアウト調整** | agentic voice 移行前の暫定。Lex slot の無音タイムアウト・`speechDetectionSensitivity` を調整 | 無音検知を数百 ms 単位で短縮できる可能性 | 低 | ○ | 0 | 短縮しすぎで誤打切り。移行までの繋ぎ | 部分 **新規**(暫定策) |

---

### 4. TTS

| ID | レバー | 概要 | 期待効果 | 難易度 | 2026-08 可否 | コスト | リスク | deep-dive 比 |
|---|---|---|---|---|---|---|---|---|
| **S1** | **agentic voice 表現力 TTS(Aiko/Ren/Yumiko)+ 文単位ストリーミング先行再生** | Polly Kazuha より読み精度高・フレーズ間ギャップ短。ストリーミングで文単位先行再生 | TTS 初動の **短ギャップ化**(第三者確認) | 中(A1 と同時) | ○ | 0(内包) | やや早口 → `<speed ratio="0.8〜0.9"/>` で調整 | 既出(§4-1/§4-4) |
| **S2** | **speech controls タグ** | `<speed>`/`<volume>`/`<break>`/`<emotion>` をトランスクリプト内に記述 | 体感の自然さ・テンポ最適化 | 低 | ○ | 0 | 過剰調整で不自然 | 既出(§4-1) |
| **S3** | **ツール実行中 filler audio** | ツール往復中に「確認しています」等を再生。バージイン維持 | **無音 0.3–8s → ナレーション付き待ち**(体感最大) | 低 | ○ | 0 | filler が長引くと逆効果。適切な文言選定 | 既出(§4-1)。**Top2** |

---

### 5. フロー / 構成

| ID | レバー | 概要 | 期待効果 | 難易度 | 2026-08 可否 | コスト | リスク | deep-dive 比 |
|---|---|---|---|---|---|---|---|---|
| **F1** | **filler prompt(「少々お待ちください」)** | 長時間ツール前に案内音声 | 体感改善 | 低 | ○ | 0 | 冗長化に注意 | 既出(§4-1) |
| **F2** | **不要ブロック除去 / Check contact attributes 削減** | フロー内の同期処理・属性チェックを整理し無駄な待ちを除去 | 数十〜数百 ms | 低〜中 | ○ | 0 | フロー回帰で担保 | 部分 **新規** |
| **F3** | **リージョン最適化** | 全経路(Connect/Lex/Bedrock/Lambda/Gateway/Secrets)を **東京集約**でリージョン跨ぎ RTT を排除 | 跨ぎがあれば数十 ms/往復 | 低(構成確認) | ○ | 0 | 既に東京集約なら効果なし(要確認) | 部分 **新規** |

---

### 6. その他 AWS 新機能(2026 What's New)

| ID | レバー | 概要 | 期待効果 | 2026-08 可否 | deep-dive 比 |
|---|---|---|---|---|---|
| **N1** | **AI agent traces(self-service voice)** | AI エージェントの **推論・ツール呼び出し・タイムアウトを step-by-step で可視化**(Connect web UI + トランスクリプト)。「どの段で詰まったか」を実測分解できる | 直接短縮 0ms、だが **投資先特定の前提**。Top1 | ○(2026-06 GA) | **新規** |
| **N2** | **agentic voice の response pacing / turn-taking 改善** | 2026-07 更新で「自然な間を埋める応答ペーシング」「話者かぶり回避」。体感の滑らかさ向上 | 体感改善(A1 に内包) | ○ | 既出(§4-1)を **更新反映** |
| **N3** | **Nova 2 Sonic S2S(将来の 1 秒台)** | S2S で平均知覚レイテンシ 1.09s。**日本語ボイス未提供のため現時点不可**。agentic voice 移行済みなら日本語対応発表時に Speech model 切替のみ | 将来 〜1.1s(日本語対応待ち) | ✗(日本語) | 既出(§2/§4-2・**ウォッチ**) |
| **N4** | **Bedrock 低レイテンシ推論の進展** | latency-optimized inference / Priority tier の対象拡大をウォッチ。ただし **QiC 経由では API パラメータ非露出**のため、直接 Converse へ移行しない限り当構成では不可 | 将来(QiC 露出 or 直接呼び出し次第) | △ | 既出(§3)を **ウォッチ項目化** |

---

## 中期 / 将来

- **中期(設計変更を伴う本命)**: **agentic voice 移行(A1/A2/S1/S2/S3/F1)** = deep-dive の推奨構成そのもの。無音検知と TTS ギャップに構造的に効き、体感 2 秒台の唯一の現実解。Connect Customer 有効化(**料金 $0.038/分**をユーザー承認事項)+ ボット/Set Voice 設定 + AI プロンプト音声フォーマット追記 + SP 再関連付け。QiC agent v11・MCP 8 ツール・フローは再利用。実施手順は deep-dive §7 に確定済み(Set Voice の `TextToSpeechEngine=connect:agentic` / Voice=`AIKO`は API/Terraform 管理可)。
- **将来(ウォッチ)**: **Nova 2 Sonic の日本語対応**(N3)発表で 1 秒台前半へ。agentic voice 移行済みなら Speech model 切替のみ。**Bedrock 低レイテンシ推論の QiC 露出**(N4)、**QiC の prompt caching 露出**(L4)も待ち。
- **非推奨(deep-dive §1 で結論済)**: 自前 S2S スタック(Transcribe→Converse→Polly)や Chime SDK 経由は、Connect に音声を戻せない/資産を捨てるため PoC には過大。agentic voice が同等以下のレイテンシをゼロ運用で提供。

---

## 推奨着手順(まとめ)

1. **今週(計測 + 体感)**: N1(AI agent traces)+ T10(Gateway メトリクス)+ Lambda `InitDuration`/`Duration` で **cold/認証/SF-Apex/LLM を ms 分解**。並行して agentic voice の filler audio(S3/F1)を先行有効化して体感を底上げ。
2. **次(実測を削る・低リスク)**: T1(static import)+ T2(メモリ 1024)+ T3(TTL 60分)+ T4(keep-warm)を **1 デプロイでまとめて**。Lambda 回帰(index.test.mjs)で担保。
3. **並行(LLM)**: L1(Haiku 4.5)+ L2/L3(往復削減・出力短縮)を回帰 5/5 + 実機で品質再判定しつつ導入。
4. **本命(設計変更)**: agentic voice 移行(A1/A2/S1/S2)を Phase 2 として起案 → 承認 → 実施。
5. **SF 主因の深掘り**: T9(Apex/SOQL 最適化)を計測結果で優先度確定。
6. **ウォッチ**: N3/N4/L4。

---

## 出典(2026-08-17 確認 / deep-dive §8 と重複しない新規分)

- AWS Lambda SnapStart 対応ランタイム(Java/Python/.NET のみ・Node.js 非対応): https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html / (Node.js 22/24 ランタイム) https://aws.amazon.com/about-aws/whats-new/2025/11/aws-lambda-nodejs-24
- Lambda メモリ↔CPU(1,769MB=1 vCPU・線形比例): https://docs.aws.amazon.com/lambda/latest/dg/foundation-arch.html / 実務解説 https://www.codegenes.net/blog/aws-lambda-memory-vs-cpu-configuration/
- Lambda arm64 Graviton(単価 −20%・最大 34% 価格性能): https://serverlessland.com/content/service/lambda/guides/cost-optimization/2-graviton
- Parameters and Secrets Lambda Extension(secret キャッシュ・SDK 初期化 平均 −134ms 回避・TTL 既定 300s): https://aws.amazon.com/about-aws/whats-new/2022/10/aws-parameters-secrets-lambda-extension/ / https://aws.amazon.com/blogs/compute/using-the-aws-parameter-and-secrets-lambda-extension-to-cache-parameters-and-secrets/
- Connect Customer AI agent traces(self-service voice・step-by-step 可視化, 2026-06): https://aws.amazon.com/about-aws/whats-new/2026/06/amazon-connect-ai-agent-traces/
- Connect agentic voice(50+ 言語・response pacing・turn-taking・speech controls, 2026-07): https://aws.amazon.com/about-aws/whats-new/2026/07/amazon-connect-agentic-voice/
- (既出・再掲)agentic voice ベストプラクティス(EOT/バージイン/filler): https://docs.aws.amazon.com/connect/latest/adminguide/agentic-voice-best-practices.html
- (既出・再掲)Lambda provisioned concurrency: https://docs.aws.amazon.com/lambda/latest/dg/provisioned-concurrency.html
- (既出・再掲)AgentCore Gateway observability(Latency/TargetExecutionTime): https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/observability-gateway-metrics.html

> deep-dive §8 の出典(agentic voice / Nova Sonic / Bedrock 高速化 / 自前スタック)は本書でも有効。重複は再掲しない。

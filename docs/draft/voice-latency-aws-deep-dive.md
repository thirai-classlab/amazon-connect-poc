# 通話レイテンシ改善 — AWS ネイティブ機能 徹底調査(Deep Dive)

作成日: 2026-08-10 / ステータス: 調査完了・起案(未承認)
調査範囲: **AWS 純正機能のみ**(サードパーティ S2S・外部 TTS/ASR は対象外)
裏取り: 2026-08 時点の AWS 公式ドキュメント・What's New・価格ページ + 第三者検証(URL を各所に付記、§8 に一覧)

## 0. 前提と結論サマリ

### 現行構成と実測

- Amazon Connect(東京)+ Q in Connect AI agent v11(Claude Sonnet 4.5 / jp. クロスリージョン)+ Lex V2(ja_JP ASR)+ Polly Kazuha(Neural)
- 実測: **発話終了 → 応答開始 3〜8 秒**(内訳: 無音検知 1-2s / LLM 2-6s / MCP ツール 0.3-8s / TTS 〜1s)

### 結論(先出し)

| 問い | 答え |
|---|---|
| AWS だけで体感 2 秒台は可能か | **可能**。ただし現行の Lex 標準 ASR + Polly 経路の延長では不可。**Amazon Connect agentic voice(Connect Customer)への移行が必須**。EOT(発話終了検知)デフォルト 640ms + ストリーミング応答で、ツール呼び出しなしターンは 1.5〜3 秒目線に入る |
| AWS だけで 1 秒未満は可能か | **日本語では不可(2026-08 時点)**。1 秒未満を実現する唯一の AWS 手段は S2S モデル(Nova 2 Sonic、平均知覚レイテンシ 1.09 秒 ≒ 英語)だが、**Nova 2 Sonic に日本語ボイスが存在しない**。日本語 S2S が出るまで構造的に不可能 |
| 推奨構成 | **案 B: Connect Customer を有効化し agentic voice へ移行**(§7)。QiC AI agent v11・MCP ツール・コンタクトフローは**ほぼ全て再利用**できる |

---

## 1. AWS 内製「リアルタイム音声スタック」案(自前 S2S 相当構成)

Transcribe streaming(partial results)→ Bedrock ConverseStream → 文単位 Polly streaming をパイプライン化する案の実現性。

### 1-1. 各段の公称/実測レイテンシ

| 段 | 見込み | 根拠 |
|---|---|---|
| 発話終了検知(VAD/EOT) | 0.5〜1.0s(自前実装のしきい値次第) | Transcribe streaming は音声チャンク 50〜200ms 送信が推奨。EOT 判定は自前ロジック([streaming-partial-results](https://docs.aws.amazon.com/transcribe/latest/dg/streaming-partial-results.html)) |
| ASR 確定(partial → stabilized) | 0.2〜0.5s | partial results stabilization(High 設定で早期安定・精度トレードオフ)が公式提供([What's New 2021-05](https://aws.amazon.com/about-aws/whats-new/2021/05/amazon-transcribe-improves-live-subtitling-partial-results-stabilization))。公式の ms 数値は非公表 |
| LLM TTFT(ConverseStream) | Sonnet 4.5: 〜1.6s / Haiku 4.5: 〜0.9s | 第三者ベンチマーク(非 reasoning、[Artificial Analysis](https://artificialanalysis.ai/models/comparisons/claude-4-5-haiku-vs-claude-4-5-sonnet))。OTPS は Haiku 88.5 tok/s vs Sonnet 41.1 tok/s |
| 文単位 TTS(Polly) | 0.3〜0.5s(初動) | Polly はストリーミング合成(generative エンジンは「incremental, streamable」と公式明記。[generative-voices](https://docs.aws.amazon.com/polly/latest/dg/generative-voices.html))。公式 ms 数値は非公表 |
| **合計(ツールなしターン)** | **約 2.0〜3.5s** | 上記合算。プロンプトキャッシュ + Haiku 4.5 + 文単位 TTS 先行再生で 1.5〜2.5s まで詰める余地 |

参考: Polly には **双方向ストリーミング API(StartSpeechSynthesisStream)** が generative エンジン向けに新設されたが、対象リージョンに**東京は含まれず**、そもそも日本語 generative ボイスが存在しない([generative-voices](https://docs.aws.amazon.com/polly/latest/dg/generative-voices.html))。

### 1-2. 致命的な制約: Connect からの実現性

- **Connect の KVS メディアストリーミングは一方向(通話 → KVS)**。通話音声の取り出しは公式サポートだが(customer audio / what the customer hears の 2 トラック)、**外部から通話へ音声を注入する公式手段は存在しない**([customer-voice-streams](https://docs.aws.amazon.com/connect/latest/adminguide/customer-voice-streams.html)、[AWS re:Post 公式回答](https://repost.aws/questions/QUD2IUv0eIRluiFsqtdWbT-w/can-aws-connect-have-bi-directional-communication-over-kinesis-video-stream-with-an-external-application))
- 2026-08 時点でこの制約を解く What's New は確認できない(逆に AWS は Connect ネイティブの agentic voice / Nova Sonic S2S 統合を公式経路として整備した — §4)
- **Chime SDK 経由なら可能**: 電話 →(SIP)→ 自前アプリケーションサーバが双方向ストリームを保持する構成は公式ガイドあり([Nova telephony integrations](https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-integrations.html)、[Pipecat + AgentCore Runtime blog 2026-03](https://aws.amazon.com/blogs/machine-learning/deploy-voice-agents-with-pipecat-and-amazon-bedrock-agentcore-runtime-part-1/))。ただしこれは **Connect の外に電話基盤をもう 1 系統作る**ことを意味する

### 1-3. Connect 資産との共存性(Chime SDK 案の代償)

- Connect のキュー転送・録音・Contact Lens・コンタクト属性・CRM 記録(ConnectContactId 連携)が**すべて使えない/自前再実装**になる
- エスカレーション(人へ転送)は SIP ブリッジで Connect に「架け直す」実装が必要
- 構築・運用工数: メディアサーバ(またはPipecat 等のフレームワーク + AgentCore Runtime)+ SIP 終端 + 監視 + スケーリングの常時運用。PoC 規模に対して過大

### 1-4. 評価

**非推奨**。ツールなしターンで 2〜3 秒台には入るが、後述の agentic voice(§4)が**同等以下のレイテンシを Connect ネイティブ・ゼロ運用**で提供するため、自前スタックの優位性は「モデル/ASR/TTS を完全に自由に選べる」ことのみ。AWS 限定の本調査ではその自由度も活きない。

---

## 2. Amazon Nova Sonic 深掘り(AWS 純正 S2S)

### 2-1. モデルと API

| 項目 | Nova Sonic(v1) | Nova 2 Sonic |
|---|---|---|
| モデル ID | amazon.nova-sonic-v1:0 | amazon.nova-2-sonic-v1:0 |
| ライフサイクル | **Legacy・EOL 2026-09-14** | Active(2025-12-02 launch) |
| API | InvokeModelWithBidirectionalStream(HTTP/2 双方向) | 同左。context 1M / max output 64K |
| 東京(ap-northeast-1) | in-region 提供 | **in-region 提供** |
| サービスティア | Standard のみ | Standard のみ(Priority 不可) |

出典: [Nova Sonic model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-sonic.html) / [Nova 2 Sonic model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-sonic.html)

### 2-2. 日本語対応 — **未対応(最重要事実)**

Nova 2 Sonic のボイス一覧: en-US/en-GB/en-AU/en-IN/fr-FR/it-IT/de-DE/es-US/pt-BR/hi-IN のみ。**ja-JP ボイスは存在しない**。polyglot ボイス(Tiffany/Matthew)の対応言語にも日本語は含まれない([公式言語サポート表](https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-language-support.html))。

→ **東京リージョンでモデル自体は使えるが、日本語の通話には使えない**。

### 2-3. レイテンシと価格

- 公式技術レポート: **平均知覚レイテンシ 1.09 秒**(GPT-4o 系より高速と主張。[Amazon Science technical report](https://www.amazon.science/publications/amazon-nova-sonic-technical-report-and-model-card))
- 事例: [Loka 社の Nova 2 Sonic ボイスエージェント構築 blog](https://aws.amazon.com/blogs/machine-learning/how-loka-built-a-natural-low-latency-voice-agent-with-amazon-nova-2-sonic/)
- 価格(speech トークン、第三者集計。正は [Bedrock pricing](https://aws.amazon.com/bedrock/pricing/)): v1 = $3.40/1M 入力・$13.60/1M 出力、Nova 2 = $3.00/1M 入力・$12.00/1M 出力

### 2-4. 電話への接続手段

1. **Connect ネイティブ統合(公式)**: Conversational AI bot の Speech model を「Speech-to-Speech / Amazon Nova Sonic」に設定([Connect 公式手順](https://docs.aws.amazon.com/connect/latest/adminguide/nova-sonic-speech-to-speech.html))。ただし対応ボイスは Matthew/Amy/Olivia/Lupe(en/es 系)のみ = **日本語不可**。re:Invent 2025 発表([第三者解説](https://dev.classmethod.jp/en/articles/aws-reinvent-amazon-connect-supports-nova-sonic/)、[What's New 2025-11](https://aws.amazon.com/about-aws/whats-new/2025/11/amazon-connect-agentic-self-service))
2. **Telephony 直結(Connect 外)**: SIP 直結 / Vonage / Twilio / Genesys、Pipecat / LiveKit フレームワーク([公式統合ガイド](https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-integrations.html)、[telephony integration blog](https://aws.amazon.com/blogs/machine-learning/building-ai-powered-voice-applications-amazon-nova-sonic-telephony-integration-guide))

### 2-5. 評価

日本語ボイスが出た時点で「1 秒台前半」の本命になる(Connect 統合の受け皿=agentic voice 基盤も既に東京にある)。**現時点では日本語不可のため採用不能。ウォッチ対象**。v1 は EOL 間近のため、検証するなら必ず Nova 2 Sonic で。

---

## 3. Bedrock の高速化機能群 — 当構成(QiC 経由)での利用可否

| 機能 | 内容 | 東京/Sonnet 4.5 対応 | QiC 経由で使えるか | 判定 |
|---|---|---|---|---|
| [Latency-optimized inference](https://docs.aws.amazon.com/bedrock/latest/userguide/latency-optimized-inference.html) | performanceConfig latency=optimized。TTFT 最大 -51%(3.5 Haiku 実測) | ✗ 対象は Claude **3.5 Haiku** / Llama 3.1 / Nova Pro、**us-east-2 / us-west-2 のみ**(preview) | ✗ | **利用不可** |
| [Prompt caching](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html) | キャッシュ済みプレフィックスの再計算スキップ → TTFT 短縮 + input コスト減 | ○ Sonnet 4.5 / Haiku 4.5 対応(**最低 4,096 トークン/checkpoint**、TTL 5m/1h、ConverseStream 可) | △ QiC の AI prompt には cachePoint 設定が露出されていない(内部利用の有無は非公開) | **直接呼び出し時のみ有効** |
| [サービスティア Priority](https://aws.amazon.com/about-aws/whats-new/2025/11/amazon-bedrock-priority-flex-inference-service-tiers)([docs](https://docs.aws.amazon.com/bedrock/latest/userguide/service-tiers-inference.html)) | 優先処理で OTPS 最大 +25%(価格 +75%) | △ 対応モデルは OpenAI/DeepSeek/Qwen/Nova 中心。東京は一部モデルのみ。Claude Sonnet 4.5 の Priority は model card 上で要確認 | ✗ ティア指定は API パラメータ(QiC 非露出) | **当構成では実質不可** |
| [Intelligent Prompt Routing](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-routing.html)([GA 2025-04](https://aws.amazon.com/about-aws/whats-new/2025/04/amazon-bedrock-intelligent-prompt-routing-generally-available)) | プロンプト難易度で 2 モデルへ振り分け(ルータ自体のオーバーヘッド 〜85ms P90) | △ 対応は Claude 3.5 系/Llama/Nova 世代。レイテンシ改善は最大 〜10% と限定的 | ✗ | **不可・効果も小** |
| Application inference profiles | コスト配賦・トラッキング用 | ○ | — | **レイテンシ効果なし**(誤解注意) |
| Provisioned Throughput | 旧来の専用スループット購入 | △ 対象モデル限定・高額 | ✗ | 現在は Reserved ティアに整理。PoC 規模で不適 |
| クロスリージョン推論(jp.) | Tokyo/Osaka 内ルーティング([公式 blog 2025-10](https://aws.amazon.com/blogs/machine-learning/introducing-amazon-bedrock-cross-region-inference-for-anthropics-claude-sonnet-4-5-and-haiku-4-5-in-japan-and-australia/)) | ○ **導入済み**(v9 以降) | ○ | 済 |

### QiC 経由で今すぐ効く唯一のレバー: **orchestration モデルの変更**

QiC は AI prompt でモデル選択が可能([What's New 2025-09](https://aws.amazon.com/about-aws/whats-new/2025/09/amazon-q-connect-selecting-llms-connect-web-ui))。**jp.anthropic.claude-haiku-4-5** は 2025-10 から日本 geo で利用可([公式 blog](https://aws.amazon.com/blogs/machine-learning/introducing-amazon-bedrock-cross-region-inference-for-anthropics-claude-sonnet-4-5-and-haiku-4-5-in-japan-and-australia/))。

- 期待効果: TTFT 1.60s → 0.89s、OTPS 41 → 89 tok/s(第三者実測、[Artificial Analysis](https://artificialanalysis.ai/models/comparisons/claude-4-5-haiku-vs-claude-4-5-sonnet))→ **LLM 段 2-6s をおよそ半減できる可能性**
- リスク: v8(旧モデル)で応答途切れ・受付番号捏造が頻発し **Sonnet 4.5 に強化して解消した経緯**(PROJECT-STATE 2026-08-10)。Haiku 4.5 は 3.5 世代より大幅に賢いが、**回帰ハーネス 5 シナリオ + 音声実弾で品質再判定が必須**。Sonnet 4.6 比較(v12)と同じ手順で安全に試せる

---

## 4. Connect / Lex / Polly の未活用機能 — **本命: agentic voice**

### 4-1. Amazon Connect agentic voice(Connect Customer)— 2026-07 に日本語対応済み

タイムライン:
- 2025-11(re:Invent): agentic self-service 発表。S2S(Nova Sonic)は en/es、us-east-1/us-west-2([What's New](https://aws.amazon.com/about-aws/whats-new/2025/11/amazon-connect-agentic-self-service))
- 2026-04-20: S2S を 3 リージョン(ソウル/シンガポール/フランクフルト)+ 10 ロケールへ拡大(**日本語・東京は含まれず**、[What's New](https://aws.amazon.com/about-aws/whats-new/2026/04/amazon-connect-aws/))
- **2026-07-20: agentic voice が 50+ 言語(日本語含む)・100+ ボイス・speech controls(速度/音量/感情)対応**([What's New](https://aws.amazon.com/about-aws/whats-new/2026/07/amazon-connect-agentic-voice/))
- 東京での動作は第三者が実機検証済み(ap-northeast-1・「日本語(日本)」設定・公式リージョン表にプレビュー制限なしで記載と報告。[Qiita 検証記事 2026-07](https://qiita.com/yosuke-suzuki/items/912583b37b9bba364403))

実体は 2 コンポーネント([設定ガイド](https://docs.aws.amazon.com/connect/latest/adminguide/agentic-voice-configuration-guide.html)):

1. **Advanced ASR**(ストリーミング認識器): 無音待ちではなく**発話内容から終了(EOT)を予測**。デフォルト = EOT confidence 0.7 / silence timeout **640ms**(現行実測の「無音検知 1-2s」を直接置き換える)。セッション属性で調整可: `x-amz-lex:audio:end-confidence-threshold`(0.5–0.9)/ `end-timeout-ms`(500–10,000ms)/ `allow-interrupt`(バージイン)([best practices](https://docs.aws.amazon.com/connect/latest/adminguide/agentic-voice-best-practices.html))
2. **表現力 TTS エンジン**: **日本語ボイス Aiko / Ren / Yumiko**(Polly にも Nova Sonic にもない新ボイス)+ 日本語対応 polyglot ボイス(Katie/Blake/Brooke/Ronald/Gemma)。speech control タグ(`<speed>` `<volume>` `<break>` `<spell>` `<emotion>`)をトランスクリプト内に直接記述。第三者評価: Polly Kazuha より読み精度が高い(「方は」を正しく「かたは」と読む)・フレーズ間ギャップが短い・やや早口(`<speed ratio="0.8"/>` で調整可)([Qiita](https://qiita.com/yosuke-suzuki/items/912583b37b9bba364403))

**長時間ツール呼び出しの公式対策**(現行の「ツール 0.3-8s」問題に直接効く): filler prompt(「少々お待ちください…」)/ ツール実行中の filler audio 有効化 / バージイン維持、が公式ベストプラクティスとして提供([best practices](https://docs.aws.amazon.com/connect/latest/adminguide/agentic-voice-best-practices.html))。

**現資産の再利用性(高い)**: agentic self-service は QiC の orchestrator AI agent + MCP ツール + Return to Control(Escalate/Complete)+ Get customer input ブロック + Check contact attributes、という**現在の Phase 1 構成そのもの**([agentic-self-service docs](https://docs.aws.amazon.com/connect/latest/adminguide/agentic-self-service.html))。差分は:

- インスタンスで **Connect Customer を有効化**(コンソール操作 1 回。[手順](https://docs.aws.amazon.com/connect/latest/adminguide/enable-nextgeneration-amazonconnect.html)。※新規インスタンスはデフォルトで Customer。2026-08-09 作成の当インスタンスの状態は要コンソール確認)
- ボットの Speech-to-Text を「Amazon Connect agentic voice / Advanced」に変更
- Set Voice ブロックを「Amazon Connect agentic voice + 日本語ボイス(Aiko 等)」に変更(現在の `UpdateContactTextToSpeechVoice`(Kazuha/Neural)+ `LanguageCode ja-JP` を置換)
- AI プロンプトに音声出力フォーマット指示(公式テンプレートあり)を追記

**料金**: Connect Customer の voice service **$0.038/分**(秒課金・最低 10 秒)に agentic voice・Polly generative・Nova Sonic アクセス・会話分析等が**追加料金なしで包含**。通話料(telephony)は別途従来どおり([pricing appendix](https://aws.amazon.com/products/connect/customer/pricing/appendix/))。※現行の従量モデルからの料金体系変化に注意(音声セルフサービス分数 × $0.038 が新たに乗る)。

**国内処理**: 東京リージョン提供のため国内処理が前提だが、**agentic voice の音声処理リージョンを明示する公式記述は未確認**(要: 有効化前に AWS へ確認)。

### 4-2. Nova Sonic S2S in Connect

§2-4 のとおり日本語ボイス非対応のため現時点は不可。agentic voice 移行後、日本語対応が発表され次第 Speech model を S2S へ切り替えるだけの構造になる(将来の 1 秒台への布石)。

### 4-3. Lex V2 streaming conversation API

StartConversation(HTTP/2 双方向)は**自前クライアント向け** API であり、Connect のフロー内から開発者が直接利用する経路はない(Connect が Lex 統合の音声ストリーミングを管理)。Connect 内でその効果を得る公式手段が **agentic voice の Advanced ASR**(4-1)。単体での深掘りは不要。

### 4-4. Polly generative voices

**日本語ボイスなし**(2026-08 時点、43 ボイス中 ja-JP ゼロ。ko-KR Seoyeon はあるが日本語は未提供)。generative エンジン自体は東京リージョンで利用可能だが日本語には使えない([公式ボイス一覧](https://docs.aws.amazon.com/polly/latest/dg/generative-voices.html))。→ Polly 継続なら Kazuha(Neural)のまま。日本語の上位品質・低ギャップ TTS は agentic voice(Aiko/Ren/Yumiko)が唯一の AWS 選択肢。

---

## 5. ツール層の高速化(AWS 機能)

現行実測「ツール 0.3-8s」の内訳は Gateway → Lambda → Salesforce REST。AWS 側で押せるレバー:

| 機能 | 効果 | 当構成での適用 |
|---|---|---|
| [Lambda provisioned concurrency](https://docs.aws.amazon.com/lambda/latest/dg/provisioned-concurrency.html) | コールドスタート排除(Node.js の init 数百 ms〜1s+ を定数化) | ○ mcp-server に有効。PoC ではコスト($ 発生・常時確保)と頻度を見て判断。まず CloudWatch で InitDuration の発生率を実測してから |
| [Lambda response streaming](https://docs.aws.amazon.com/lambda/latest/dg/configuration-response-streaming.html) | TTFB 短縮(ストリーム応答) | ✗ AgentCore Gateway の Lambda target は同期 invoke でツール結果を丸ごと返すため効果なし |
| AgentCore Gateway の計測 | Latency / TargetExecutionTime メトリクスで「Gateway オーバーヘッド vs ツール実体」を分離計測([observability docs](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/observability-gateway-metrics.html)) | ○ 既に Gateway メトリクスを障害調査で活用済み。レイテンシ予算化に使う |
| Gateway の MCP セッション | 同一セッション内 2 回目以降のツール呼び出しで初期化(接続確立・capabilities 交渉)を省略 | △ 効果があるのは Runtime ホストの MCP server target。当構成は Lambda target のため限定的 |
| 実装側(済) | fetch 9s タイムアウト + 残時間予算付き 1 回再試行(2026-08-10 実装済み) | 済 |

**本質**: ツール層の遅さの主因は Salesforce REST の応答時間で、AWS 機能では隠蔽(filler audio、§4-1)が最も費用対効果が高い。Connect 側の MCP 30 秒タイムアウト制約は不変。

---

## 6. AWS だけで到達できる限界値(結論)

### レイテンシ・スタック比較(発話終了 → 応答開始、ツールなしターン)

| 構成 | 無音/EOT 検知 | LLM | TTS 初動 | 合計見込み |
|---|---|---|---|---|
| A. 現行(Lex 標準 + QiC Sonnet 4.5 + Polly) | 1〜2s | 2〜6s | 〜1s | **3〜8s(実測どおり)** |
| A'. 現行 + Haiku 4.5 化のみ | 1〜2s | 1〜3s | 〜1s | 2.5〜5s |
| B. **agentic voice(Advanced ASR + 新 TTS)+ QiC** | **0.6〜1s**(EOT 640ms 既定) | 1〜3s(ストリーミング) | 短ギャップ(第三者確認) | **1.5〜3s ≒ 体感 2 秒台** |
| C. Nova 2 Sonic S2S | (S2S 一体) | — | — | **〜1.1s。ただし日本語不可** |

- **体感 2 秒台: 可能** — 案 B(agentic voice 移行)。根拠: EOT 既定 640ms(公式)+ ストリーミング応答・低ギャップ TTS(公式設計 + 第三者検証)+ LLM TTFT 0.9〜1.6s(第三者実測)。ツール呼び出しターンは +0.3〜8s が乗るが、filler audio(公式機能)で「無音の 8 秒」を「案内音声つき待ち」に変換できる
- **1 秒未満: 不可(日本語)** — 1 秒未満はカスケード(ASR→LLM→TTS)では構造的に困難で S2S モデルが必須。AWS の S2S(Nova 2 Sonic、平均 1.09s)は**日本語ボイス未提供**。かつ 1.09s は「1 秒未満」ですらない。よって AWS 単独・日本語での 1 秒未満は現時点で到達不能。英語なら案 C で 1 秒台前半まで
- 自前スタック(§1)は Connect に音声を戻せないため Connect 構成では成立せず、Chime SDK 系で作り直しても案 B を下回るリターンしかない

### 評価軸マトリクス

| 評価軸 | A' 現行+チューニング | **B agentic voice(推奨)** | C 自前 S2S(Chime SDK + Nova 2 Sonic) |
|---|---|---|---|
| レイテンシ見込み | 2.5〜5s | **1.5〜3s** | 〜1.1s(英語のみ) |
| 日本語品質 | Kazuha Neural(読み誤りあり) | **Aiko/Ren/Yumiko(読み精度向上を第三者確認)** | ✗ 日本語不可 |
| 国内処理 | ○ 東京 | ○ 東京(音声処理リージョンの明文は要確認) | ○ 東京(Nova 2 Sonic in-region) |
| 運用負担 | 変化なし | ほぼ変化なし(マネージド) | 大(メディアサーバ/SIP/監視を常時運用) |
| コスト | 変化なし | +$0.038/分(AI 込み) | Bedrock speech トークン + 基盤運用費 |
| 現資産再利用性 | 100% | **高(QiC agent v11・MCP・フロー再利用。Set Voice/ボット設定と AI プロンプト追記のみ)** | 低(Connect 資産ほぼ全滅) |
| 移行工数 | 極小 | **小(設定変更中心 + 回帰・実機再検証)** | 大 |

---

## 7. 推奨構成(1 つ)

**Connect Customer を有効化し、音声経路を agentic voice へ移行する**(チャット経路・QiC AI agent v11・MCP 8 ツール・Escalate ルーティングは現状のまま)。

> **【2026-08-10 実機確定・重要】agentic voice のフロー JSON パラメータは API/Terraform で管理可能**
> Set Voice ブロックの agentic voice 化は「未公開の新フィールド」ではなく、**既存の `UpdateContactTextToSpeechVoice` の値違い**だった(コンソールで設定 → `describe-contact-flow` で export して確定):
> ```json
> { "Type": "UpdateContactTextToSpeechVoice",
>   "Parameters": { "TextToSpeechVoice": "AIKO", "TextToSpeechEngine": "connect:agentic" } }
> ```
> - ボイス名は **大文字**(`AIKO` / `REN` / `YUMIKO`)。エンジン値 `connect:agentic` が公式ドキュメント未掲載だっただけ。
> - 言語属性 `UpdateContactData { "LanguageCode": "ja-JP" }` は agentic voice でも**引き続き必須**(非 multilingual 日本語ボイスの要件)。
> - コンソール編集時、音声/言語アクションの Identifier は再生成される(deterministic な `...011`/`...012` → ランダム UUID)。加えて `UpdateContactData { WisdomSessionArn }` が 1 つ自動挿入されるが無害。
> - **次回以降は完全に API/Terraform で実施可能**: `aws/connect/*.json` の該当ブロックを上記 2 値へ書き換えて `terraform apply`(flows.tf が `file()` で参照)。コンソール操作・再 export は不要。**poc-voice-broker-entry は本 2 値へ変更済み・公開済み・repo JSON 反映済み(terraform plan No changes)**。

実施ステップ(Phase 2 の一部として起案 → 承認後に実施。本ドキュメントは調査であり未実施):

1. コンソールで当インスタンスの Connect Customer 状態を確認 → 未有効なら有効化([手順](https://docs.aws.amazon.com/connect/latest/adminguide/enable-nextgeneration-amazonconnect.html))。**料金体系の変化($0.038/分)をユーザー承認事項とする**
2. poc-selfservice-bot の Speech-to-Text を「Amazon Connect agentic voice / Advanced」へ変更
3. poc-voice-entry / poc-voice-broker-entry の音声設定を agentic voice + 日本語ボイス(Aiko/Ren/Yumiko を試聴して 1 つ選定)へ変更。現行の Kazuha/Neural + ja-JP 設定を置換
4. AI プロンプト(poc-self-service-orchestration-claude)に公式の Speech Output Formatting テンプレート + `<speed ratio="0.9">` 等の日本語向け調整を追記 → AI agent 新版公開 + **SP 再関連付け(運用ルールどおり)**
5. ツール実行中の filler audio を有効化(「ツール 0.3-8s」の体感対策)
6. EOT チューニング: 既定(0.7 / 640ms)から開始し、実機架電で早すぎる打ち切り(v10 で対策した相槌バージイン問題の再評価を含む)を確認しながら調整
7. 検証: チャット回帰ハーネス 5/5 + 実機架電で発話終了→応答開始を計測(目標: ツールなしターン 2 秒台)
8. (任意・別トラック)orchestration モデル jp.claude-haiku-4-5 の品質/レイテンシ比較を v12(Sonnet 4.6)と同じ手順で実施
9. (ウォッチ)Nova 2 Sonic の日本語対応発表 → Speech model を S2S へ切替えて 1 秒台を狙う(agentic voice 移行済みなら設定変更のみ)

---

## 8. 出典一覧(2026-08-10 確認)

### Connect agentic voice / Connect Customer
- What's New 2025-11 agentic self-service: https://aws.amazon.com/about-aws/whats-new/2025/11/amazon-connect-agentic-self-service
- What's New 2026-04 S2S 3 リージョン+10 ロケール: https://aws.amazon.com/about-aws/whats-new/2026/04/amazon-connect-aws/
- What's New 2026-07 50+ 言語(日本語含む)+speech controls: https://aws.amazon.com/about-aws/whats-new/2026/07/amazon-connect-agentic-voice/
- agentic voice 設定ガイド: https://docs.aws.amazon.com/connect/latest/adminguide/agentic-voice-configuration-guide.html
- agentic voice ベストプラクティス(EOT/バージイン/filler/タグ/多言語): https://docs.aws.amazon.com/connect/latest/adminguide/agentic-voice-best-practices.html
- agentic self-service(orchestrator/MCP/Return to Control): https://docs.aws.amazon.com/connect/latest/adminguide/agentic-self-service.html
- Connect Customer 有効化/Basic 切替: https://docs.aws.amazon.com/connect/latest/adminguide/enable-nextgeneration-amazonconnect.html
- Connect Customer 料金付録: https://aws.amazon.com/products/connect/customer/pricing/appendix/
- Nova Sonic S2S in Connect 設定: https://docs.aws.amazon.com/connect/latest/adminguide/nova-sonic-speech-to-speech.html
- 第三者検証(東京・日本語ボイス Aiko/Ren/Yumiko・Kazuha 比較): https://qiita.com/yosuke-suzuki/items/912583b37b9bba364403
- 第三者解説(re:Invent 2025 Connect×Nova Sonic): https://dev.classmethod.jp/en/articles/aws-reinvent-amazon-connect-supports-nova-sonic/

### Nova Sonic
- Nova Sonic model card(v1・Legacy/EOL): https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-sonic.html
- Nova 2 Sonic model card(東京 in-region): https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-sonic.html
- Nova 2 Sonic 言語サポート(日本語なし): https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-language-support.html
- Telephony 統合: https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-integrations.html
- 技術レポート(平均知覚レイテンシ 1.09s): https://www.amazon.science/publications/amazon-nova-sonic-technical-report-and-model-card
- 事例(Loka × Nova 2 Sonic): https://aws.amazon.com/blogs/machine-learning/how-loka-built-a-natural-low-latency-voice-agent-with-amazon-nova-2-sonic/
- 価格: https://aws.amazon.com/bedrock/pricing/

### Bedrock 高速化
- Latency-optimized inference: https://docs.aws.amazon.com/bedrock/latest/userguide/latency-optimized-inference.html
- Prompt caching: https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html
- サービスティア: https://docs.aws.amazon.com/bedrock/latest/userguide/service-tiers-inference.html / What's New 2025-11: https://aws.amazon.com/about-aws/whats-new/2025/11/amazon-bedrock-priority-flex-inference-service-tiers
- Intelligent Prompt Routing: https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-routing.html / GA 2025-04: https://aws.amazon.com/about-aws/whats-new/2025/04/amazon-bedrock-intelligent-prompt-routing-generally-available
- jp クロスリージョン(Sonnet 4.5/Haiku 4.5): https://aws.amazon.com/blogs/machine-learning/introducing-amazon-bedrock-cross-region-inference-for-anthropics-claude-sonnet-4-5-and-haiku-4-5-in-japan-and-australia/
- QiC LLM 選択: https://aws.amazon.com/about-aws/whats-new/2025/09/amazon-q-connect-selecting-llms-connect-web-ui
- TTFT/OTPS 第三者実測(Haiku 4.5 vs Sonnet 4.5): https://artificialanalysis.ai/models/comparisons/claude-4-5-haiku-vs-claude-4-5-sonnet

### 自前スタック関連
- Connect KVS メディアストリーミング(一方向): https://docs.aws.amazon.com/connect/latest/adminguide/customer-voice-streams.html
- KVS 双方向不可(re:Post): https://repost.aws/questions/QUD2IUv0eIRluiFsqtdWbT-w/can-aws-connect-have-bi-directional-communication-over-kinesis-video-stream-with-an-external-application
- Transcribe streaming partial results: https://docs.aws.amazon.com/transcribe/latest/dg/streaming-partial-results.html / stabilization: https://aws.amazon.com/about-aws/whats-new/2021/05/amazon-transcribe-improves-live-subtitling-partial-results-stabilization
- Polly generative(日本語なし・双方向 API): https://docs.aws.amazon.com/polly/latest/dg/generative-voices.html
- Pipecat + AgentCore Runtime(2026-03): https://aws.amazon.com/blogs/machine-learning/deploy-voice-agents-with-pipecat-and-amazon-bedrock-agentcore-runtime-part-1/

### ツール層
- Lambda provisioned concurrency: https://docs.aws.amazon.com/lambda/latest/dg/provisioned-concurrency.html
- Lambda response streaming: https://docs.aws.amazon.com/lambda/latest/dg/configuration-response-streaming.html
- AgentCore Gateway observability(Latency/TargetExecutionTime): https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/observability-gateway-metrics.html

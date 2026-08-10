# 通話レイテンシ改善の選択肢 網羅調査(2026-08)

- **目的**: ボイスボットの「発話終了 → 応答開始 3〜8 秒」を改善する手段を網羅し、意思決定できる状態にする
- **結論(エグゼクティブサマリ)**: **AWS 内で完結する Connect agentic voice への移行が本命**(2026-07-20 に日本語対応。体感 2 秒台・国内処理・現資産ほぼ再利用・追加ベンダーなし・voice $0.038/分)。**1 秒未満は Nova 2 Sonic の日本語対応待ち**(agentic voice 移行を先に済ませておけば Speech model を S2S に載せ替えるだけの構造になる)。**外部 S2S(gpt-realtime 等)はデータ所在(国外処理)の社内合意が前提の対抗案**
- **調査方式**: 4 レーン並行調査(A: 現行 Connect スタック内高速化 / B: Speech-to-Speech モデル / C: マネージド音声基盤・接続パターン / D: AWS ネイティブ機能徹底調査)の統合。2026-08 時点の公式ソース(ドキュメント・価格ページ)裏取り済み。裏取り不能な数値は **要検証** / **要実測** と明記。レーン D の詳細は別紙 [voice-latency-aws-deep-dive.md](./voice-latency-aws-deep-dive.md)(付録 D 参照)
- **前提システム**: Amazon Connect(東京)+ Q in Connect AI agent(Claude Sonnet 4.5)+ Lex(ASR)+ Polly Kazuha(TTS)+ AgentCore Gateway → Lambda → Salesforce。月 300 通話規模の PoC
- **ステータス**: 調査のみ(コード・インフラ・AI 変更なし)

---

## 1. 現状のレイテンシ分解と目標設定

### 1-1. 実測の分解(発話終了 → 応答開始: 3〜8 秒)

| 区間 | 実測 | 主因 |
|---|---|---|
| 無音検知(発話終了判定) | 1〜2s | Lex の end-timeout(デフォルト 600ms)+ VAD。設定値が実測と乖離しており **要実測** |
| LLM 推論(Q in Connect / Sonnet 4.5) | 2〜6s | プロンプト長・出力長・モデル速度 |
| ツール実行(AgentCore Gateway → Lambda → Salesforce) | 0.3〜8s | Lambda コールドスタート・Salesforce 認証・Apex/SOQL |
| TTS(Polly Kazuha) | 〜1s | ニューラル TTS 合成(ストリーミング返却は有効) |

上振れ(8 秒)の主犯は「ツール実行の上振れ + LLM 上振れの重なり」。下振れ(3 秒)でも無音検知 + LLM だけで 3 秒に達する。

### 1-2. 目標 2 レベル

| レベル | 目標 | 到達手段 |
|---|---|---|
| **レベル 1: 体感 2 秒台** | ツールなしターン実 1.5〜3s + filler prompt / filler audio でツール待ちの体感をゼロに近づける | **agentic voice 移行(推奨②)で到達見込み**(レーン D)。現行の Lex 標準 ASR + Polly Kazuha 経路の延長(推奨①のみ)では 2〜5s 止まり |
| **レベル 2: voice-to-voice 1 秒未満** | 実レイテンシ自体をサブ秒〜1s 級へ | **S2S モデルへの乗り換えでのみ到達可能**(現行のカスケード構成 ASR→LLM→TTS では構造的に不可)。AWS 内は Nova 2 Sonic(平均知覚 1.09s・**日本語対応待ち**)、外部 S2S は国外処理 |

---

## 2. 全手段の比較マトリクス

### 2-1. アーキテクチャ候補 × 7 評価軸(乗り換え判断用)

①応答レイテンシ ②日本語品質 ③データ所在(国内処理) ④運用負担 ⑤概算コスト/通話(5 分想定) ⑥現資産再利用性 ⑦移行工数

| 候補 | ① | ② | ③ | ④ | ⑤ | ⑥ | ⑦ |
|---|---|---|---|---|---|---|---|
| **現構成 + 推奨①実施**(凍結非抵触チューニングのみ) | 実 2〜5s(推定・**要実測**) | 現行同等(Sonnet 4.5 + Kazuha) | **可**(東京。Sonnet 4.5 は jp CRIS 維持) | 現行同等 | 現行 + PC 数百円/月規模 | 100% | 小 |
| **Connect agentic voice 移行**(推奨②・**本命**、レーン D) | **ツールなしターン 1.5〜3s ≒ 体感 2 秒台**(EOT 既定 640ms + ストリーミング応答。推定・**要実測**)。ツールターンは filler prompt / filler audio(公式機能)で体感解消 | **向上見込み**(日本語ボイス Aiko/Ren/Yumiko。Kazuha より読み精度高・低ギャップの第三者実機検証) | **可の見込み**(東京提供。音声処理リージョンの明文は未確認 → 有効化前に AWS へ確認) | ほぼ現行同等(マネージド) | 現行 + **voice $0.038/分**(agentic voice・会話分析込み。月 300 通話 × 5 分 ≒ $57/月) | **高**(QiC AI agent・MCP ツール・フロー再利用。Connect Customer 有効化 + ボット/ボイス設定 + AI プロンプト追記のみ) | **小**(設定変更中心 + 回帰・実機再検証) |
| **Amazon Nova 2 Sonic × Connect ネイティブ**(将来本命) | **平均知覚レイテンシ 1.09s**(公式技術レポート・英語) | **現時点日本語非対応**(en/fr/it/de/es/pt-BR/hi のみ。ja ボイスなし) | **可**(Bedrock 東京 In-Region 提供済み。ただし Connect 統合は米 2 リージョンのみ) | 低(フルマネージド) | speech in $3/M・out $12/M(第三者集計・**要検証**) | **最高**(Connect フロー・Lambda・キュー転送・CRM 記録ほぼ全部残る。async tool calling。**agentic voice 移行済みなら Speech model 切替のみ**) | **小**(日本語 + 東京対応後) |
| **OpenAI gpt-realtime-2.1**(SIP コネクタ) | 実測 0.5〜1s 級(第三者・**要検証**) | 高評判(公式 ja ベンチなし・**要検証**) | **不可**(推論は米国。日本は保存データ residency のみ) | 低 | $0.25〜2.3/通話(実測レンジ・**要検証**。mini なら 1/3) | ツール層 Lambda は function calling 経由で再利用可。SIP transfer で Connect キューへ人転送可 | 中(SIP トランク新設) |
| **Azure OpenAI gpt-realtime** | 同上 | 同上 | **不可**(Japan East 提供なし。APAC は South India のみ、2026-07-24 版公式表) | 低 | OpenAI 同等 | 同上 | 中 |
| **Google Gemini Live API** | サブ秒級(**要検証**) | 対応(70+ 言語に ja・公式) | **不可**(US/EU マルチリージョンのみ・**要検証**) | 中(電話接続が第三者依存) | $0.1〜0.2/通話(試算・**要検証**)最安級 | Lambda 再利用可。電話経路は全面新設 | 大(Twilio/LiveKit 等経由) |
| **ElevenLabs Agents** | 〜1s 級(**要検証**) | 対応(74 言語に ja 明記・公式) | **不可**(US/EU/India/Singapore) | **最低**(電話まで一体) | $0.4〜0.5/通話 + 電話代(第三者・**要検証**) | server tools で既存 API 呼び出し可。Connect は置換 | 中 |
| **Deepgram Voice Agent** | 公称なし(低遅延訴求) | STT ja 対応。TTS ja は**要検証** | **不可**(米国) | 低 | **公式 $0.075/分** → 約 $0.38/通話 | BYO LLM + function calling で Lambda 再利用可 | 中〜大 |
| **Retell AI**(SaaS) | 公称 620〜800ms voice-to-voice(ベンダー値。日本からは往復遅延加算・**要実測**) | 対応(55 言語に ja 明記) | **不可**(米国 AWS 上。SOC2/HIPAA/GDPR) | **最低** | 実質 $0.13〜0.31/分 → **$0.65〜1.55/通話** | Webhook/API ツールで既存 API 呼び出し可。Connect は置換 or 転送連携 | 中 |
| **Vapi**(SaaS) | サブ秒級公称(**要検証**) | 構成次第(公式明記なし・**要検証**) | **不可**(米国。residency は Enterprise) | 低 | $0.07〜0.25+/分 | BYO キー・自前ツールサーバ | 中 |
| **Bland**(SaaS) | サブ秒級公称(**要検証**) | 対応(40+ 言語に ja) | **不可**(米国) | 低 | $0.11〜0.14/分 | Webhook | 中 |
| **Twilio ConversationRelay**(STT/TTS + BYO LLM) | STT/TTS はマネージド低遅延、LLM は自前次第 | 対応(Twilio STT/TTS の ja) | **一部可**(LLM を Bedrock 東京にでき、会話ロジックと主要データを国内に置ける。音声経路は Twilio 米国主体) | 中 | $0.07/分 + 通話料 + LLM 実費 | LLM・ツール層は自前 = Lambda 再利用可 | 中〜大 |
| **国内 SaaS(IVRy / commubo / ekubot)** | 数秒級(実測情報なし・**要検証**) | ネイティブ | 国内事業者(LLM 推論先は非公開・**要検証**) | 最低 | IVRy: 基本 3,300 円/月〜 + 従量 | API/Webhook 連携が限定的(**要検証**)。Connect は置換 | 中 |

主要出典: [Nova Sonic](https://aws.amazon.com/ai/generative-ai/nova/speech/) / [OpenAI 価格](https://openai.com/api/pricing/) / [OpenAI Realtime SIP](https://platform.openai.com/docs/guides/realtime-sip) / [Gemini Live](https://ai.google.dev/gemini-api/docs/live) / [Retell 料金](https://www.retellai.com/pricing)・[compliance](https://docs.retellai.com/general/compliance)・[カスタムテレフォニー](https://docs.retellai.com/deploy/custom-telephony) / [Vapi 料金](https://vapi.ai/pricing) / [Twilio Conversational AI pricing](https://www.twilio.com/en-us/products/conversational-ai/pricing) / [IVRy](https://ivry.jp/)・[プラン刷新プレス](https://prtimes.jp/main/html/rd/p/000000203.000056805.html) / [Claude Haiku 4.5(Anthropic)](https://www.anthropic.com/news/claude-haiku-4-5)・[Bedrock モデルカード](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-4-5.html)

### 2-2. Connect 内高速化施策(現構成のまま実施する手段)

凍結制約 = 「AI 側(AI プロンプト / AI エージェント)変更禁止」。Lex・コンタクトフロー・Lambda・インフラ側は抵触なし。

| 施策 | 期待短縮 | 工数 | AI 凍結抵触 | 出典 |
|---|---|---|---|---|
| Lex 無音検知短縮(`x-amz-lex:audio:end-timeout-ms`、デフォルト 600ms・下限 500ms)— **現行 Lex 標準 ASR でも有効** | 実測「無音検知 1-2s」が設定超過なら最大 ~1.5s。**要実測** | 小(フローのセッション属性 1 行) | なし | [Lex timeouts](https://docs.aws.amazon.com/lexv2/latest/dg/session-attribs-speech.html) |
| Advanced ASR の EOT confidence(`x-amz-lex:audio:end-confidence-threshold`、デフォルト 0.7 / silence timeout 640ms)— 無音タイマーを待たずモデルが話し終わりを予測。**agentic voice 移行が前提**(Advanced ASR は agentic voice の構成要素) | 無音待ち分(最大 ~1s)を先取り終了。**ja-JP は 2026-07-20 対応済み・東京動作は第三者実機検証あり**(レーン D) | 小〜中(agentic voice 有効化前提) | なし | [Agentic voice best practices](https://docs.aws.amazon.com/connect/latest/adminguide/agentic-voice-best-practices.html) |
| Audio filler(つなぎ音、Lex ロケール設定 `audioFillerSettings`)— unifiedSpeechSettings 構成ロケール前提のため **実質 agentic voice(unified speech)側の機能**。現行 Lex 標準 ASR 経路での ja-JP 可用性は**要検証** | **体感短縮のみ**(実レイテンシ不変)。startDelay デフォルトは 1,000ms(レーン A)/ 2,500ms(公式ページ 2026-08 取得)で情報齟齬 → **両論併記・有効化時に実値確認**(§2-3 照合 2)。minimumPlayDuration が長いと逆に遅延追加(公式明記) | 小 | なし | [Audio filler](https://docs.aws.amazon.com/lexv2/latest/dg/customizing-speech-audio-filler.html) |
| Barge-in 維持(`x-amz-lex:allow-interrupt`、デフォルト true) | 待ちの打ち切り(体感) | 小 | なし | 同上 best practices |
| **Lambda provisioned concurrency**(2 桁 ms 応答・公式。$LATEST 不可) | コールドスタート排除 0.5〜2s。月 300 通話の低頻度ではコールド率が高く**効果大**(要実測)。512MB×1 常時で月数百円規模 | 小(Terraform 数行) | なし | [Provisioned concurrency](https://docs.aws.amazon.com/lambda/latest/dg/provisioned-concurrency.html) |
| JWT トークン事前更新(Gateway egress / Salesforce 認証) | 数百 ms〜1s(要実測) | 小〜中 | なし | プロジェクト内実装 |
| Apex 応答短縮(SOQL 削減・同期処理短縮) | ツール 0.3〜8s の上振れ側を圧縮(要実測) | 中 | なし | — |
| Gateway オーバーヘッド計測(CloudWatch `Latency` − `TargetExecutionTime`) | 計測手段(公式数値未公表) | 小 | なし | AgentCore 公式メトリクス |
| **interim message(つなぎ発話)** — ツール呼び出し前に `<message>` で即時応答。**agentic voice 移行(推奨②)の filler prompt / filler audio に包含・代替される** | ツール 0.3〜8s の**体感待ちをほぼ解消**(最大効果の UX 施策) | 小 | **あり**(AI プロンプト変更 → 再承認要) | [Prompt best practices](https://docs.aws.amazon.com/connect/latest/adminguide/agentic-self-service-prompt-best-practices.html) |
| プロンプトキャッシュ最適化(静的部分を変数より前へ。Q in Connect はデフォルト有効。Sonnet 4.5 は checkpoint 最低 4,096 トークン) | AWS 公式クレーム: レイテンシ最大 85% 減(長大プロンプト時)。LLM の入力処理分に効く | 中 | **あり** | [Bedrock prompt caching](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html) |
| 応答長制御(「簡潔に・音声向けに」指示) | 生成トークン減 → 数百 ms〜1s(要実測) | 小 | **あり** | 同上 prompt best practices |
| モデル変更(Haiku 4.5 / Nova Pro) | LLM 2-6s → TTFT 1.60s → 0.89s・OTPS 41 → 89 tok/s(第三者実測)で**およそ半減の可能性** | 小 | **あり** + **データ所在に重大な注意**(§2-3 照合 1: jp Haiku の custom prompt 指定可否は要実機検証) | [Haiku 4.5](https://www.anthropic.com/news/claude-haiku-4-5) / [TTFT 実測](https://artificialanalysis.ai/models/comparisons/claude-4-5-haiku-vs-claude-4-5-sonnet) |
| SnapStart / EventBridge ウォーマー | PC の代替(低コスト側)。SnapStart は **Node.js 非対応**。ウォーマーは効果非保証 | 小〜中 | なし | [SnapStart](https://docs.aws.amazon.com/lambda/latest/dg/snapstart.html) |

補足(追加余地なしと確認済みのもの): Connect↔Lex は既にストリーミング API で発話自動検出(チューニング項目非公開)。Polly SynthesizeSpeech のストリーム返却も Connect 経由で既に有効。

**前提の区別(レーン D 統合による整理・§2-3 照合 3)**: 上表のうち **現行 Lex 標準 ASR 経路のままで効く**のは、無音検知短縮(`end-timeout-ms`)・barge-in・Lambda PC・JWT 事前更新・Apex 短縮・Gateway 計測・SnapStart/ウォーマー。**agentic voice 移行後に有効になる(または実質前提とする)**のは、EOT confidence(Advanced ASR)・Audio filler / filler prompt・ストリーミング TTS(新エンジン)。interim message・プロンプトキャッシュ・応答長制御・モデル変更は AI プロンプト側の施策で経路を問わないが、推奨②(agentic voice 移行)に統合して一括起案する。

### 2-3. レーン間の照合(レーン D 統合時に検出した齟齬と整理)

| # | 論点 | 統合版(レーン A 系)の記述 | レーン D の記述 | 整理 |
|---|---|---|---|---|
| 1 | **Haiku 4.5 の国内処理可否** | 公式の custom prompt 対応表(ap-northeast-1)では Haiku 4.5 は **global CRIS のみ** = 国内処理不可 | システムプロンプト表には **jp.anthropic.claude-4-5-haiku が存在**(2025-10 から日本 geo 提供・Bedrock 公式 blog)。QiC は AI prompt でモデル選択可 | どちらも公式ソースで矛盾が残る。**QiC の custom prompt で jp Haiku を指定できるかは「要実機検証」**。指定可なら「モデル変更 = 国内処理不可」の前提は崩れるが、その場合も品質再判定(回帰ハーネス 5 シナリオ + 音声実弾。v8 で旧モデルの品質問題 → Sonnet 4.5 強化で解消した経緯)が必須 |
| 2 | **Audio filler の startDelay 既定値** | 1,000ms(レーン A 報告) | —(統合版が公式ページ 2026-08 取得で 2,500ms を確認) | ドキュメント版差の可能性。**両論併記のまま維持**し、有効化時に実値を確認して確定する |
| 3 | **レーン A の Lex チューニングの前提** | 「Connect 内高速化施策」として一括記載 | Advanced ASR(EOT confidence / silence 640ms)・新 TTS・filler audio は **agentic voice(Connect Customer)の構成要素** | 施策ごとに前提を明記(§2-2 末尾の区別)。`end-timeout-ms` / barge-in は現行 Lex でも有効、EOT confidence / Audio filler / ストリーミング TTS は agentic voice 移行後の施策 |

---

## 3. 推奨 3 段構え(一本化)

### ① いま: 凍結非抵触の「実レイテンシ削減パック」(AI 側変更なし)

実施順(効果/工数比の高い順):

1. **Lambda provisioned concurrency**(ツール層全 Lambda にバージョン/エイリアス + PC=1)— コールド率の高い月 300 通話規模で最も確実な 0.5〜2s 短縮
2. **Lex 無音検知の実測と短縮**(`end-timeout-ms` の現在値確認 → 500〜600ms へ)— 実測「1-2s」と設定値の乖離を潰す。現行 Lex 標準 ASR のままで有効
3. **JWT トークン事前更新** + **Apex 応答短縮**(ツール上振れ 8s 側の圧縮)
4. **計測基盤**: Gateway オーバーヘッド(CloudWatch)+ 区間別レイテンシの継続実測(以降の全判断の物差し)
5. (準備)当インスタンスの **Connect Customer 有効化状態の確認と料金試算**(②の前提。voice $0.038/分 × 想定分数)

**期待値: 3〜8s → 2〜5s(推定・要実測)。コスト増は月数百円規模。ただしこの延長では体感 2 秒台に届かない(レーン D 結論)。**

### ② 次: Connect agentic voice への移行(本命・承認 1 回にまとめて起案)

レーン D の中心結論(詳細: 付録 D / 別紙 deep-dive)。**agentic voice は 2026-07-20 に日本語対応済み**(50+ 言語・日本語ボイス Aiko/Ren/Yumiko・speech controls。東京での動作は第三者実機検証あり)。現行の「Lex 標準 ASR + Polly Kazuha」経路の延長では体感 2 秒台に届かず、**agentic voice 移行が AWS 内で体感 2 秒台に到達する唯一の経路**。現 Phase 1 構成(QiC orchestrator AI agent + MCP ツール + Return to Control)はそのまま受け皿になるため移行は設定変更中心。

移行内容(Phase 2 の一部として起案 → 承認後に実施):

1. **Connect Customer の有効化**(コンソール 1 回)。**voice $0.038/分(秒課金・agentic voice / 会話分析込み)への料金体系変化をユーザー承認事項とする**
2. ボットの Speech-to-Text を「agentic voice / **Advanced ASR**」へ変更 — 無音待ちでなく発話内容から EOT を予測(既定 confidence 0.7 / silence 640ms)。現行実測「無音検知 1〜2s」を直接置き換える
3. Set Voice を agentic voice + **日本語ボイス(Aiko/Ren/Yumiko から試聴選定)**へ変更(Kazuha/Neural を置換。読み精度向上・フレーズ間ギャップ短縮を第三者確認) 
4. AI プロンプトに **Speech Output Formatting テンプレート(公式)+ 応答長制御(音声向け簡潔応答)+ 静的部分の前置**を追記 → AI agent 新版公開 + SP 再関連付け(運用ルールどおり)
5. **filler prompt / ツール実行中 filler audio を有効化** — 旧推奨②の interim message(つなぎ発話)は agentic voice のこの公式機能に**包含・代替**される(ツール 0.3〜8s の「無音の待ち」を「案内音声つき待ち」に変換)
6. EOT チューニング + 検証: 回帰ハーネス 5/5 + 実機架電で発話終了→応答開始を計測(目標: ツールなしターン 2 秒台。相槌バージイン問題の再評価含む)

旧推奨②(AI 側チューニング)との関係の整理:

- **interim message** → ステップ 5(filler prompt / filler audio)に包含
- **応答長制御** → ステップ 4 に統合(同一の AI プロンプト改訂で実施)
- **プロンプトキャッシュ最適化** → レーン A は「QiC でデフォルト有効」、レーン D は「AI prompt に cachePoint 非露出・内部利用は非公開」。静的部分の前置は無害なのでステップ 4 で併せて実施するが、**効果は保証しない**(優先度降格)
- **モデルは Sonnet 4.5 維持を推奨** — jp Haiku の custom prompt 指定可否は要実機検証(§2-3 照合 1)。指定可でも品質再判定必須のため、v12(Sonnet 4.6 比較)と同じ手順の**別トラック(任意)**とする

**期待値: ツールなしターン 1.5〜3s ≒ 体感 2 秒台(レベル 1 到達)。追加コストは voice $0.038/分(月 300 通話 × 5 分 ≒ $57/月)。**

### ③ 将来: レベル 2「1 秒未満」は Nova 2 Sonic の日本語対応待ち(「待ち構え」戦略で一本化)

**2026-08 時点で「国内(東京)処理 × 日本語 × S2S」を同時に満たす選択肢は存在しない**(レーン B/D 一致)。AWS 唯一の S2S = Nova 2 Sonic は平均知覚レイテンシ 1.09s(公式技術レポート)だが**日本語ボイス未提供**。よって:

- **本命: 「待ち構え」— ② の agentic voice 移行を先に済ませ、Nova 2 Sonic の日本語対応が発表され次第 Speech model を S2S に切り替えるだけの構造を作っておく**
  - 理由: ③データ所在で唯一国内処理可能な S2S(Bedrock 東京 In-Region 提供済み)/ ⑥現資産再利用性最高(Connect フロー・キュー人転送・ツール層 Lambda・CRM 記録がほぼ無傷。async tool calling あり)/ ⑦移行工数最小(Connect ネイティブ統合が既に存在、現在は us-east-1/us-west-2・en/es GA。**agentic voice 基盤 = S2S 統合の受け皿が既に東京にある**)
  - リスク: **日本語対応時期が未定**。gen1→gen2 でも ja は追加されなかった。なお検証は EOL 間近の v1 でなく必ず Nova 2 Sonic で行う
- **対抗: OpenAI gpt-realtime-2.1(SIP コネクタ経由)**
  - 理由: ①実測サブ秒級の報告(要検証)/ ②日本語品質の評判最高 / ⑥function calling で既存 Lambda 再利用可・公式 SIP transfer で Connect キューへの人転送を維持可(Connect を「人対応 + 電話番号」として残せる)
  - 制約: **推論は米国 = 国内処理不可**。PoC 前に「通話音声・会話内容の国外処理可否」の社内整理が必須
  - 構成 1 行: Twilio SIP トランク(or Chime SDK Voice Connector)→ OpenAI SIP コネクタ → gpt-realtime-2.1(tools → API Gateway → 既存 Lambda → Salesforce、有人時は SIP transfer で Connect キューへ)
  - 参考(次点): Retell AI — 最速立ち上げのフルマネージド SaaS(公称 620〜800ms・ja 対応・不動産管理ユースケース公式)。「まず S2S の体感を最小工数で確かめる」用途なら PoC 第一歩に使える
- **PoC 計画(対抗)**: 番号 1 本 + 限定カテゴリ(個人情報を扱わない FAQ 系)で 2 週間。計測: voice-to-voice 実測(日本からの往復遅延込み)・日本語誤認識率・ツール呼び出し成功率・$/通話。並行して本命(Nova Sonic ja)の発表監視を継続

---

## 4. 意思決定のための判断ポイント(何が確定したら動くか)

| # | トリガー | アクション |
|---|---|---|
| 1 | **Nova 2 Sonic の日本語対応**(+ Connect ネイティブ統合の東京 or ja 提供)が発表 | 全てに優先して Connect 内 S2S へ移行検討。**agentic voice 移行済みなら Speech model を S2S に切り替えるだけ**(移行工数最小・国内処理維持) |
| 2 | **②の承認**: Connect Customer 有効化(voice $0.038/分への料金体系変化)+ AI プロンプト改訂(凍結解除・再承認) | 承認され次第 ②(agentic voice 移行一式)を実施 — 体感 2 秒台の最短経路 |
| 3 | ②実施後の実測が **3s 超のまま**、かつ filler prompt / filler audio でも放棄率・CSAT が未達 | 対抗(OpenAI gpt-realtime)PoC に着手 |
| 4 | **データ所在の確定**: (a) agentic voice の音声処理リージョン(国内処理)の公式確認 — 明文未確認のため②有効化前に AWS へ確認 (b) 通話音声・会話内容の国外処理が許容されるか | (a) 国内処理が確認できない場合は②を再評価。(b) 不可 → S2S は本命(Nova Sonic ja)待ち一択。可 → 対抗 PoC の制約が外れる |
| 5 | **コスト上限の確定**: agentic voice は +$0.038/分(月 300 通話 × 5 分 ≒ $57/月)。外部 S2S 化は $0.4〜2.3/通話 | 上限内なら移行判断へ |
| 6 | Connect との接続方式(外部 S2S 採用時): external voice transfer は **$100/日(≒$3,000/月)or コネクタ $3,100/月**で月 300 通話 PoC には過大 | PoC は「番号ごと外部 + 人転送のみ PSTN で Connect に戻す」方式を採用(レーン C 結論) |

**結論の一文**: いま①で実レイテンシを 2〜5s に圧縮し、承認後②の **agentic voice 移行**で体感 2 秒台(レベル 1)を達成する。1 秒未満(レベル 2)は Nova 2 Sonic の日本語対応を待ち、**agentic voice 上で Speech model を切り替えるだけで S2S に移行できる構造を先に作っておく**(待ち構え)。外部 S2S(OpenAI gpt-realtime 等)は国外処理の社内合意が取れた場合のみの対抗 PoC とする。

---

## 5. 付録: 各レーン詳細

> 注: レーン A の原文は「5. Polly」以降、レーン C の原文は「2.(b) external voice transfer」の途中以降が受領時に欠落。欠落部の要点は本文 2 章・4 章に反映済みの範囲のみ。

### 付録 A: レーン A(Connect 内高速化)詳細

前提実測: 発話終了→応答開始 3〜8 秒(無音検知 1-2s / LLM 2-6s / ツール 0.3-8s / TTS 〜1s)。凍結制約 =「AI 側(AI プロンプト/AI エージェント)変更禁止」と解釈。

**1. Lex V2 応答高速化**
- 無音検知短縮: セッション属性 `x-amz-lex:audio:end-timeout-ms`(デフォルト 600ms、advanced ASR では 640ms・範囲 500–10,000ms)。デフォルト運用なら短縮余地 ~0.1s、設定超過なら最大 ~1.5s。要実測
- Advanced ASR の EOT confidence 方式: `x-amz-lex:audio:end-confidence-threshold`(デフォルト 0.7、範囲 0.5–0.9)。短い応答スロットは 0.5/500ms 推奨と公式記載。東京・ja-JP 可用性は要検証
- VAD 感度 `speechDetectionSensitivity`: 主に誤検知防止で短縮効果は限定的
- ストリーミング会話 API: 追加余地なし(Connect↔Lex は既にストリーミング)
- Audio filler: 体感短縮のみ。minimumPlayDuration が長いと逆に遅延追加(公式明記)。unifiedSpeechSettings 構成ロケール前提 → ja-JP 対応要検証。startDelay デフォルト値はレーン A 報告(1,000ms)と公式ページ 2026-08 取得値(2,500ms)で齟齬 → 要検証

**2. Q in Connect**
- プロンプトキャッシュ: デフォルト有効。最適化 = 静的部分前置 + プレフィックス最低トークン充足(Sonnet 4.5 / Haiku 4.5 は checkpoint あたり 4,096 トークン、TTL 5 分/1h)。公式クレーム: レイテンシ最大 85% 減・コスト最大 90% 減(長大プロンプト時)
- モデル変更: 米国の SelfServiceOrchestration システムデフォルトは Claude Haiku 4.5。ap-northeast-1 デフォルトは Nova Pro(apac CRIS)。Haiku 4.5 は「Sonnet 4 同等性能・1/3 コスト・2 倍超の速度」(Anthropic 公式。Sonnet 4.5 比ではない)。**custom prompt 対応表(ap-northeast-1)上は Haiku 4.5 は Global CRIS のみだが、システムプロンプト表には jp.anthropic.claude-4-5-haiku が存在 — jp Haiku を custom prompt で指定可能かは要実機検証(§2-3 照合 1)。Sonnet 4.5 は jp CRIS で国内維持可(確定)**
- 応答長制御・Nova Pro 使い分け(「Nova Pro = より速い応答時間」と AWS 公式)はいずれも AI プロンプト変更 = 凍結抵触

**3. agentic voice 固有**
- interim message: ツール呼び出し前に `<message>` で即時応答(公式ベストプラクティス「Provide intermediate messages for long-running tool calls」)。ツール待ちの体感をほぼ解消
- Audio filler × interim message 連携: filler の startDelay は interim message 終了時点から計時(公式)
- Barge-in: `x-amz-lex:allow-interrupt`(デフォルト true)。filler/interim 中も有効維持が公式推奨
- ストリーミング TTS(agentic voice エンジン): **日本語専用ボイス Aiko/Ren/Yumiko + 日本語対応 polyglot ボイス(Katie/Blake/Brooke/Ronald/Gemma)**。東京での動作は第三者実機検証済み・料金は Connect Customer voice $0.038/分に包含(レーン D で確定。付録 D)

**4. ツール層**
- Lambda provisioned concurrency: 2 桁 ms 応答(公式)。$LATEST 不可。0.5〜2s 短縮見込み(要実測)
- SnapStart: Java 11+ / Python 3.12+ / .NET 8+ のみ(Node.js 非対応)。PC と併用不可
- EventBridge ウォーマー: 効果非保証・実質無料
- JWT トークン事前更新: 数百 ms〜1s(要実測)
- Apex 応答短縮: ツール上振れ側の圧縮(要実測)
- Gateway オーバーヘッド: 公式数値未公表。CloudWatch `Latency` − `TargetExecutionTime` で自前計測可

### 付録 B: レーン B(S2S モデル)詳細

**結論: 2026-08 時点で「国内(東京)処理 × 日本語対応 × S2S」を同時に満たす選択肢は存在しない。**

- 国内処理可能な S2S は Amazon Nova 2 Sonic(Bedrock 東京)のみだが日本語非対応(公式言語リストに ja なし)
- 日本語対応の S2S(OpenAI gpt-realtime / Gemini Live / ElevenLabs 等)はすべて米国等の海外処理

各候補の要点(比較表は本文 2-1):

1. **OpenAI Realtime API(gpt-realtime-2.1 / 2.1-mini、2026-07-07 版)**: audio in $32/M(cached $0.40)・out $64/M、mini は $10/$0.30/$20。公式 SIP コネクタ(accept/reject/**transfer**/hangup)+ Twilio Elastic SIP Trunking 公式ガイド。日本は保存データ residency のみで**推論は米国**
2. **Azure OpenAI gpt-realtime**: gpt-realtime 系列は 2.1 まで提供だが **Japan East 提供なし**(APAC は South India のみ、2026-07-24 版公式表)。国内処理の解にならず OpenAI 直との差別化薄
3. **Amazon Nova 2 Sonic(amazon.nova-2-sonic-v1:0、2025-12-02 GA)**: **東京 In-Region 提供**(us-east-1 / us-west-2 / ap-northeast-1)。1M コンテキスト、`InvokeModelWithBidirectionalStream`、async tool calling。**言語は en(4 変種)/fr/it/de/es/pt-BR/hi のみで日本語なし**。Connect ネイティブ統合が 2025-11 発表済み(Connect の us-east-1/us-west-2・en/es GA・fr/it/de preview)。他に Twilio/Vonage/AudioCodes/LiveKit/Pipecat/AgentCore 統合が公式
4. **Google Gemini Live API**(gemini-2.5-flash-native-audio): ja 対応(70+ 言語)。Vertex 残置は US/EU のみ(要検証)。audio in $3/M・out $12/M(公式)で最安級だが電話経路は全面新設(Twilio/Voximplant/LiveKit)
5. **ElevenLabs Agents**: ja 対応(v3 74 言語)。ASR+LLM+TTS+電話まで一体で運用負担最低。US/EU/India/Singapore インフラ
6. **Deepgram Voice Agent**: 公式 $0.075/分(BYO LLM $0.050〜)。STT Nova-3 は ja 対応、TTS Aura-2 の ja は要検証
7. **Cartesia(Sonic-3 + Line)**: TTS 単体 40〜100ms 公称。パイプライン型で E2E は構成次第
8. **新顔(参考)**: Hume EVI / Kyutai Moshi(full-duplex 〜200ms 公称)/ xAI Grok Voice / Sesame — 日本語電話業務の実績情報なし、PoC 優先度低

### 付録 C: レーン C(基盤・接続パターン)詳細

**1. フルマネージド音声エージェント SaaS**(比較表は本文 2-1。以下要点)

- **Retell AI**: 番号 $2/月・SIP 持込可・Webhook/API ツール・warm/cold transfer・録音。ja 対応(55 言語)。実質 $0.13〜0.31/分。米国 AWS 上(SOC2 Type1/2・HIPAA・GDPR、国内リージョンなし)。公称 620〜800ms voice-to-voice(日本からは往復遅延加算・要実測)。[不動産管理向けユースケースを公式に持つ](https://www.retellai.com/use-cases/ai-for-property-management)
- **Vapi**: BYO キー可・$0.05/分 + 実費。ja は構成次第(公式明記なし・要検証)。residency は Enterprise
- **Bland**: 自社インフラ縦統合。$0.11〜0.14/分(2025-12 改定)。ja 含む 40+ 言語
- **Twilio ConversationRelay**: STT→BYO LLM→TTS($0.07/分 + 通話料 + LLM 実費)。**LLM を Bedrock 東京にでき、会話ロジックとデータの主要部を国内に置ける**唯一の中間解
- **国内勢**: IVRy(基本 3,300 円/月〜、2025-11 改定で AI 対話を全プラン標準化。API/Webhook 連携は限定的・要検証)/ commubo(同時 100 通話実績・要問合せ)/ ekubot(BPO 込み・要問合せ)。いずれもレイテンシ実測情報なし・LLM 推論先非公開(要検証)

**2. Connect × 外部音声 AI の接続パターン**

- **(a) KVS メディアストリーミング: ボット用途不可**。[公式](https://docs.aws.amazon.com/connect/latest/adminguide/customer-voice-streams.html)の通り音声キャプチャ(取得)のみで、外部生成音声を通話へ注入する経路がない。リアルタイム分析・録音用途限定
- **(b) External voice transfer**: Connect から SIP(暗号化・SBC 宛)で外部音声システムへ通話 + メタデータを転送。東京対応済み([ドキュメント](https://docs.aws.amazon.com/connect/latest/adminguide/setup-external-voice-transfer.html)・[5 リージョン追加](https://aws.amazon.com/about-aws/whats-new/2025/06/amazon-connect-external-voice-transfers-five-regions/))。価格: **コネクタ $3,100/月 または $100/日**(2025-07 新設)+ SBC 運用 → 月 300 通話 PoC には過大
- **(c) 番号ごと外部へ移し、人転送のみ PSTN で Connect へ戻す**: PoC 現実解(レーン C 結論)
- **(d) Connect 内ハイブリッド**(Lex Wait&Continue + Lambda 直 Bedrock ストリーミング): 移行工数最小・現資産 100% 再利用。トークン単位ストリーミング再生は不可だが、進捗発話 + 短文化で 2〜4 秒圏(推定・要実測)
- **(e) Connect ネイティブ Nova Sonic S2S**: 登場済みだが日本語未対応。東京 In-Region 提供済みのため日本語対応時が Connect 内 S2S の本命

### 付録 D: レーン D(AWS ネイティブ機能 徹底調査)要点

> 詳細(自前リアルタイム音声スタック案の棄却理由 / Bedrock 高速化機能群の QiC 利用可否表 / agentic voice 移行手順 / 出典一覧)は別紙: [voice-latency-aws-deep-dive.md](./voice-latency-aws-deep-dive.md)。本文には結論のみ統合済み。

- **最重要発見: Connect agentic voice が 2026-07-20 に日本語対応**(50+ 言語・100+ ボイス・speech controls)。日本語ボイス **Aiko/Ren/Yumiko**(Polly にも Nova Sonic にもない新ボイス)。東京(ap-northeast-1)での動作は第三者が実機検証済み(Kazuha より読み精度高・フレーズ間ギャップ短)
- **Advanced ASR**: 無音待ちではなく発話内容から EOT(発話終了)を予測。既定 = EOT confidence 0.7 / silence timeout **640ms**(現行実測「無音検知 1〜2s」を直接置き換える)
- **filler prompt / ツール実行中 filler audio が公式ベストプラクティス** — 「ツール 0.3〜8s」の体感対策として interim message を包含・代替
- **現資産再利用性が高い**: agentic self-service = QiC orchestrator AI agent + MCP ツール + Return to Control という現 Phase 1 構成そのもの。差分は Connect Customer 有効化・ボット STT 変更・Set Voice 変更・AI プロンプト追記のみ
- **料金**: Connect Customer voice **$0.038/分**(秒課金・最低 10 秒)に agentic voice・Polly generative・Nova Sonic アクセス・会話分析を包含(telephony 別)。国内処理は東京提供が前提だが音声処理リージョンの明文は未確認(有効化前に AWS へ確認)
- **AWS だけの限界値**: agentic voice でツールなしターン 1.5〜3s(体感 2 秒台)まで。**1 秒未満は日本語では不可**(Nova 2 Sonic 平均 1.09s だが ja ボイスなし。かつ 1.09s は 1 秒未満ですらない)
- **Bedrock 高速化機能群は QiC 経由では実質利用不可**(latency-optimized inference: 対象モデル/リージョン外・Priority tier / prompt routing: QiC 非露出)。QiC で今すぐ効く唯一のレバーは orchestration モデル変更(ただし §2-3 照合 1 の要実機検証と品質再判定が前提)
- **自前ストリーミングスタック(Transcribe + Bedrock ConverseStream + Polly)は非推奨**: Connect の KVS は一方向(通話 → KVS)で外部生成音声を通話へ注入できず Connect 構成では不成立。Chime SDK で別基盤を建てても agentic voice を下回るリターン

---

## 出典一覧(本文で参照した主な公式ソース)

| 対象 | URL |
|---|---|
| Lex V2 タイムアウト設定 | https://docs.aws.amazon.com/lexv2/latest/dg/session-attribs-speech.html |
| Lex V2 Audio filler | https://docs.aws.amazon.com/lexv2/latest/dg/customizing-speech-audio-filler.html |
| Connect agentic voice best practices | https://docs.aws.amazon.com/connect/latest/adminguide/agentic-voice-best-practices.html |
| Connect AI agent プロンプト best practices | https://docs.aws.amazon.com/connect/latest/adminguide/agentic-self-service-prompt-best-practices.html |
| Connect agentic voice 概要 | https://docs.aws.amazon.com/connect/latest/adminguide/agentic-voice.html |
| Lambda provisioned concurrency | https://docs.aws.amazon.com/lambda/latest/dg/provisioned-concurrency.html |
| Lambda SnapStart | https://docs.aws.amazon.com/lambda/latest/dg/snapstart.html |
| Bedrock prompt caching | https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html |
| Claude Haiku 4.5 | https://www.anthropic.com/news/claude-haiku-4-5 / https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-4-5.html |
| Nova Sonic | https://aws.amazon.com/ai/generative-ai/nova/speech/ |
| Connect agentic self-service(Nova Sonic 統合) | https://aws.amazon.com/about-aws/whats-new/2025/11/amazon-connect-agentic-self-service |
| OpenAI Realtime SIP / 価格 | https://platform.openai.com/docs/guides/realtime-sip / https://openai.com/api/pricing/ |
| Gemini Live API | https://ai.google.dev/gemini-api/docs/live |
| Connect KVS ストリーミング | https://docs.aws.amazon.com/connect/latest/adminguide/customer-voice-streams.html |
| Connect external voice transfer | https://docs.aws.amazon.com/connect/latest/adminguide/setup-external-voice-transfer.html |
| **agentic voice 日本語対応(What's New 2026-07)** | https://aws.amazon.com/about-aws/whats-new/2026/07/amazon-connect-agentic-voice/ |
| agentic voice 設定ガイド | https://docs.aws.amazon.com/connect/latest/adminguide/agentic-voice-configuration-guide.html |
| Connect Customer 有効化 / 料金付録($0.038/分) | https://docs.aws.amazon.com/connect/latest/adminguide/enable-nextgeneration-amazonconnect.html / https://aws.amazon.com/products/connect/customer/pricing/appendix/ |
| Nova 2 Sonic model card / 言語サポート(ja なし) | https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-sonic.html / https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-language-support.html |
| Nova Sonic 技術レポート(平均知覚レイテンシ 1.09s) | https://www.amazon.science/publications/amazon-nova-sonic-technical-report-and-model-card |
| jp クロスリージョン(Sonnet 4.5 / Haiku 4.5) | https://aws.amazon.com/blogs/machine-learning/introducing-amazon-bedrock-cross-region-inference-for-anthropics-claude-sonnet-4-5-and-haiku-4-5-in-japan-and-australia/ |
| TTFT/OTPS 第三者実測(Haiku 4.5 vs Sonnet 4.5) | https://artificialanalysis.ai/models/comparisons/claude-4-5-haiku-vs-claude-4-5-sonnet |
| 第三者実機検証(東京・agentic voice 日本語) | https://qiita.com/yosuke-suzuki/items/912583b37b9bba364403 |
| Retell / Vapi / Twilio / IVRy ほか | 本文 2-1 の出典リンク参照 |
| レーン D 全出典 | 別紙 [voice-latency-aws-deep-dive.md](./voice-latency-aws-deep-dive.md) §8 |

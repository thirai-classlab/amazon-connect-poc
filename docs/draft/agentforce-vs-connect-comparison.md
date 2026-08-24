# Amazon Connect 現行構成 vs Salesforce Agentforce Voice 比較調査

- ステータス: **未承認起案(調査ドキュメント)** — 2026-08-19 作成
- 目的: 本 PoC の現行アーキ(Amazon Connect agentic voice + Q in Connect AI agent + AgentCore Gateway/MCP → Salesforce)と、Salesforce Agentforce(特に **Agentforce Voice / Service Cloud Voice**)を、公式情報で裏取りして比較し、賃貸管理・日本語音声・SF が CRM という本 PoC 要件にとっての適合を判断する
- 調査手法: WebSearch / WebFetch による公式ドキュメント・公式ブログ・一次報道の実査。各主張に出典 URL を明記。確証が持てない点は「要検証」と明記
- 現行アーキの正: [`docs/PROJECT-STATE.md`](../PROJECT-STATE.md) / [`docs/draft/bot-architecture-2026.md`](./bot-architecture-2026.md)

---

## 要約(結論)

- **日本語で「電話を自律応対」するボットは、2026-08 時点で両者とも実運用可能**。本 PoC の Connect agentic voice(TTS=`connect:agentic`/AIKO・ASR=Lex Advanced・ja-JP)は稼働中。Salesforce も **2026-08-07 に日本語版 Agentforce Voice を GA**(音声基盤は Kotoba Technologies「Koto」・低レイテンシ日本語 STT/TTS)。日本語音声はもはや Connect 側の専売ではない。
- **決定的な差はテレフォニーと音声モデルの担い手**。Connect 構成は AWS が電話・ASR/TTS・AI オーケストレーション・ツール実行まで一気通貫(Salesforce は CRM=真実源に専念)。Agentforce Voice は **Salesforce が AI・音声(Kotoba)・アクションを担い、電話回線は SIP 経由の外部テレフォニー**(グローバルは Amazon Connect / Genesys / Five9 等、**日本 GA は Genesys + Comdesign CT-e1/SaaS を名指し**)。
- **アクション/ツールの実装コストは Agentforce が有利**。SF ネイティブ(Apex/Flow/Prompt/External Services/MuleSoft)で完結でき、本 PoC の Lambda + AgentCore Gateway + MCP + Apex REST という 3 層配線が不要になる。データも SF 内(Einstein Trust Layer)で完結しガバナンスが単純。
- **本 PoC(賃貸管理・SF が CRM・日本語音声)には、中長期は Agentforce 寄りが素直**。ただし現時点は「Connect で受電 + アクション/CRM を SF 側」のハイブリッド、あるいは Agentforce Voice への移行を、**日本での Connect テレフォニー対応可否・実測レイテンシ・Flex Credits 課金の総額**を検証したうえで判断するのが妥当。PoC 資産(Apex REST `/bot/*`)は Agentforce の External Service アクションとして概ね再利用できる。

---

## 1. 比較表(観点 × 現行 Connect 構成 × Salesforce Agentforce Voice)

| 観点 | 現行 Connect 構成(本 PoC) | Salesforce Agentforce Voice |
|---|---|---|
| **電話受電(テレフォニー)** | Amazon Connect が回線を保有(東京・Customer プラン)。PoC は米国 DID 2 本、本番は 050/0120 を Connect で取得 | Salesforce は回線を持たず、**SIP トランク経由で外部テレフォニーに接続**。パートナー: Amazon Connect / Five9 / NICE / Vonage / Genesys。PSTN・SIP で自律インバウンド/アウトバウンド対応 [S2]。**日本 GA では Genesys + Comdesign CT-e1/SaaS を名指し**(既存 IVR への"ネイティブ音声レイヤー")[S3] |
| **音声品質 / ASR・TTS** | TTS=`connect:agentic`(Amazon 提供・日本語ボイス AIKO/REN/YUMIKO)、ASR=Lex V2 Advanced(ja_JP)。ノイズ耐性は Lex `speechDetectionSensitivity=HighNoiseTolerance` で調整 | **Kotoba Technologies「Koto」音声基盤モデル**が担う。日本語/韓国語/中国語向けの超低レイテンシ STT/TTS、敬語・話し言葉・文脈依存ニュアンスに対応と説明 [S3]。声のトーン/速度/固有語の発音もカスタム可 [S2] |
| **日本語音声対応** | 稼働中(agentic voice 移行完了)。日本語 S2S(Nova Sonic)は未対応のため agentic voice を採用 | **2026-08-07 に日本語版 Agentforce Voice を GA**(顧客環境へ順次展開)[S3]。テキスト版は 2026-06-20 に日本語 GA 済み [S4] |
| **日本語テキスト(チャット)** | Connect チャット + QiC AI agent(日本語)。Widget/persistent chat | Agentforce(Default)が英・仏・独・伊・**日**・葡・西をサポート [S4]。日本語ローンチ後 5 万件超・解決率 77% と公表 [S4] |
| **AI モデル / オーケストレーション** | Q in Connect orchestrator AI agent = **Claude Sonnet 4.5**(Bedrock・日本語クロスリージョン)。agentic self-service | **Atlas Reasoning Engine**(reason-act-learn ループ、Topic/Subagent へ分類→アクション計画)[S5][S8]。既定は OpenAI GPT-4o、OpenAI/Anthropic(Claude 各種)/Google Gemini を選択可、Subagent 単位でモデル上書き、LLM Open Connector で BYOM [S6]。※音声版が使う具体モデルは JP 発表では非明示(要検証)[S3] |
| **アクション定義 / ツールモデル** | **外部 3 層**: Bedrock AgentCore Gateway(MCP)→ Lambda(mcp-server, 14 ツール)→ Salesforce Apex REST `/bot/*`。ツール追加は tool-schema→Gateway apply→セキュリティプロファイル→agent config→SP 関連付けの多段 | **SF ネイティブで完結**: Topic に Apex / Flow / **Prompt Template** / External Services(OpenAPI REST)/ **MuleSoft** をアクションとして紐付け。自然言語の説明文で Atlas が呼び出し判断 [S5][S7] |
| **外部連携** | Lambda から任意の外部 API 呼び出し可(現状は Salesforce のみ)。AWS 側で自由に拡張 | External Services / MuleSoft / Apex コールアウトで外部 REST 呼び出し。MuleSoft Agent Fabric で企業内 API 群を統合 [S7] |
| **データ所在 / ガバナンス** | AI・ツール層は **AWS 側**(Bedrock/Lambda/QiC KB=S3・Wisdom)。CRM 真実源は Salesforce。FAQ は S3 へ同期 | **SF 内で処理**。Einstein Trust Layer(ゼロデータ保持・PII マスキング・毒性検出・動的グラウンディング)、Data 360 のポリシーガバナンス、実行ユーザー権限の継承。グラウンディングは Data Cloud RAG [S9] |
| **レイテンシ** | 実測: 発話終了→応答開始 **3〜8s**(LLM 2〜6s が支配的)。改善余地は Lambda 認証の INIT 移動 + keep-warm | Koto は「超低レイテンシ」と称するが**公表実測値なし(要検証)**[S3]。参考: 2026 の Atlas 再設計で初回トークンまでの LLM 呼び出しを 4→2 に削減、プラットフォーム全体で 70% レイテンシ削減と公表(テキスト基準)[S6] |
| **料金モデル** | Connect Customer: **音声 $0.038/分・チャット $0.01/msg**(agentic セルフサービス等の AI 込み)+ Bedrock トークン + Lambda + KMS 等 [本PoC設計 §6] | **3 モデル**: ①$2/会話(2024 ローンチ時)②**Flex Credits**($500/10 万クレジット。標準アクション 20cr=$0.10、**音声アクション 30cr=$0.15**)③ユーザー課金 $125/月〜。2026 初頭は新規は Flex Credits 推奨 [S1]。**別途テレフォニー費用**(Connect/Genesys 等の分単価)が上乗せ |
| **構築 / 運用** | **AWS + SF 横断エンジニアリング**。Terraform / boto3 / Lambda / Apex / Connect フロー JSON / AI agent 版上げ・セキュリティプロファイル再関連付け等の多技術運用 | **SF 管理者中心(宣言的)**。Agent Builder で Topic/Action/Instruction を設定。開発者は Apex/Flow/Prompt を追加。テレフォニー側の設定は別途必要 |
| **ベンダーロックイン** | AWS(Connect/Bedrock/Lambda)+ SF の二重。ただし各層は疎結合で AI モデルは Bedrock 内で差替可 | Salesforce 中心(Atlas/Trust Layer/Data Cloud)。モデルは BYOM で選択自由だが、プラットフォーム自体は SF 依存。テレフォニーは SIP パートナー選択で分散可 |

---

## 2. 各論(裏取り要点)

### 2-1. Agentforce 全体像
Atlas Reasoning Engine が「reason-act-learn」ループで動作し、ユーザー入力と Topic Classification Description から使う **Topic(現 Subagent)** を選び、その Topic に紐づく **Action(Apex / Flow / Prompt Template)** を自然言語の説明文に従って計画・実行する [S5][S8]。アクションは Apex/Flow/Prompt に加え **External Services(OpenAPI REST)/ MuleSoft** で外部 API も呼べる [S7]。モデルは既定 GPT-4o、OpenAI/Anthropic Claude/Google Gemini を選択可、Subagent ごとにモデル上書き、LLM Open Connector で任意モデルを接続できる [S6]。

### 2-2. 音声対応(Agentforce Voice / Service Cloud Voice)
- **Agentforce Voice**: 2025-10(Dreamforce)発表、**Winter '26 で GA**。PSTN・SIP で自律的なインバウンド/アウトバウンド通話を処理。テレフォニーパートナーは **Amazon Connect / Five9 / NICE / Vonage / Genesys**(SIP トランク)。グローバル既定は英語(US/UK)[S2]。割り込み(バージイン)・自動会話ログ・エスカレーション時のコンテキスト引き継ぎに対応 [S2]。
- **Service Cloud Voice**: 2020-07 に Amazon Connect 連携で GA(人のエージェント向けにリアルタイム文字起こし・感情分析・支援)[S10]。**Salesforce Contact Center with Amazon Connect(SCC-AC)** は 2025-03 GA [S11]。2025-11-30 に Connect が SCC-AC 向けに **AI agent assistance + 要約**を追加: Connect の AI agent が SF CRM の顧客情報・KB を自動参照し、①自律 AI エージェント ②人手エスカレーション時のリアルタイム支援 の 2 モードで動作、通話後要約を SF ケースへ反映 [S12]。→ この形態は「**Connect が音声・チャネル・ルーティング、Agentforce/SF が CRM データ・AI 支援**」という役割分担(＝本 PoC が採らなかった "Contact Center with Amazon Connect" 路線)。
- **「電話で自律応対できるか」**: 両者とも Yes。ただし **Agentforce Voice は回線を持たず SIP 経由**、Connect は回線自体を保有、という提供形態の違いが本質。

### 2-3. 日本語対応(2026 時点)
- 日本語テキスト: Agentforce(Default)で GA(2026-06-20 日本語ローンチ)[S4]。
- **日本語音声: 2026-08-07 に日本語版 Agentforce Voice を GA**。音声基盤は **Kotoba Technologies「Koto」**(Salesforce Ventures 出資先)で、日本語/韓国語/中国語向けの超低レイテンシ STT/TTS、敬語・話し言葉・文脈依存に対応。**日本の初期展開パートナーは Genesys と Comdesign CT-e1/SaaS**(既存 IVR へのネイティブ音声レイヤー)、初期導入 5 社 [S3]。
  - 注意: この JP 発表では **Amazon Connect をテレフォニーとして名指ししていない**。日本での Agentforce Voice × Amazon Connect 組み合わせの可否は**要検証**(グローバルの SIP パートナーには Connect が含まれる [S2])。

### 2-4. アクション/ツールモデルの差
- 本 PoC: **外部 3 層**(AgentCore Gateway/MCP → Lambda → Apex REST)。ツール追加が多段運用で重い。
- Agentforce: **SF 内で完結**(Apex/Flow/Prompt/External Services/MuleSoft)。本 PoC の Apex REST `/bot/*`(identify / unit-availability / create-case / rent-status / property-rule / viewing-slots / create-viewing / faq-search / send-doc / link-email 等)は、Agentforce の **External Service(OpenAPI)アクション**または Apex アクションとしてほぼそのまま再利用できる見込み(Lambda/Gateway/MCP 層が不要になる)。

### 2-5. データ所在 / ガバナンス
- 本 PoC: AI・KB・ツール層が AWS 側、真実源は SF。二重管理。
- Agentforce: Einstein Trust Layer(ゼロデータ保持・マスキング・毒性検出・動的グラウンディング)、Data 360 ポリシーガバナンス、実行ユーザー権限継承で **SF 内完結**。CRM データが SF にある本 PoC ではガバナンスが単純化する [S9]。

### 2-6. 料金
- 本 PoC: Connect Customer 音声 $0.038/分・チャット $0.01/msg(AI 込み)+ Bedrock トークン + Lambda 等。
- Agentforce: Flex Credits($500/10 万クレジット。標準 20cr、**音声 30cr=$0.15/アクション**)を基本に、**テレフォニー費用が別途**(Connect なら $0.038/分等が上乗せ)[S1]。会話あたりの総額は「アクション回数 × クレジット + 分課金」の合算になるため、**トラフィック前提を置いた実額試算が必要(要検証)**。

### 2-7. レイテンシ / モデル
- 本 PoC: 3〜8s(LLM 支配)。Claude Sonnet 4.5 固定。
- Agentforce: 2026 Atlas 再設計で LLM 呼び出し 4→2・70% 削減(テキスト)[S6]、音声は Koto が「超低レイテンシ」。**ただし音声の公表実測値は見当たらず要検証** [S3]。

### 2-8. 運用 / 構築
- 本 PoC: AWS + SF 横断のエンジニアリング(Terraform/boto3/Lambda/Apex/フロー JSON/AI agent 版上げ)。
- Agentforce: SF 管理者中心の宣言的構築(Agent Builder)+ 開発者の Apex/Flow/Prompt。テレフォニー設定は別レイヤー。

---

## 3. 本 PoC(賃貸管理・日本語音声・SF が CRM)にとっての含意

### 3-1. 適合の方向性
- **CRM が Salesforce に集約**され、AI が触れるデータ(物件/部屋/契約/Case/EmailLog/FAQ)がすべて SF にある本 PoC の性質上、**AI・アクション・データを SF 内で完結できる Agentforce は構造的に相性が良い**。現行の「AWS 側に AI/ツール、SF に CRM」という二層分離が、AgentCore Gateway・MCP・Lambda・S3 KB 同期・セキュリティプロファイル再関連付けといった運用負荷の主因になっている。
- 一方で、**日本語音声のテレフォニーは現行 Connect の実績が確か**(agentic voice で受電・日本語 ASR/TTS・ノイズ調整まで実機検証の道筋)。Agentforce Voice の日本語 GA は 2026-08-07 と新しく、**日本での Amazon Connect テレフォニー対応可否・実測レイテンシ・総額課金**が未確認。

### 3-2. 現実的な選択肢(推奨の優先順)
1. **短期(現行維持 + 部分ハイブリッド)**: 受電・日本語音声は現行 Connect agentic voice を維持。Salesforce Contact Center with Amazon Connect の "AI agent assistance + 要約"[S12] を評価し、**通話要約の SF ケース自動反映**など SF 側の価値を取り込む。PoC の学習資産(フロー・Lex・AI agent 版上げ運用)を毀損しない。
2. **中期(アクション/CRM を SF ネイティブへ寄せる)**: `/bot/*` Apex REST を Agentforce の External Service/Apex アクションとして再利用し、**ツール層を SF 内へ移設**。MCP/Gateway/Lambda の 3 層運用を削減。まずはチャットで Agentforce(日本語テキスト GA 済み)を試し、Atlas のアクション実行品質・レイテンシを実測。
3. **中長期(Agentforce Voice への移行検討)**: 日本語 Agentforce Voice(Koto)の①日本での Connect テレフォニー対応可否 ②実測音声レイテンシ(現行 3〜8s との比較)③Flex Credits + テレフォニーの総額 を検証し、Connect agentic voice からの移行是非を判断。移行時は敬語・賃貸ドメイン語彙(物件名 did-you-mean 等)の音声認識精度が判断材料。

### 3-3. 判断のための未確認事項(要検証)
- 日本での **Agentforce Voice × Amazon Connect** テレフォニー組み合わせの可否(JP GA 発表は Genesys/Comdesign を名指し)[S3][S2]。
- Agentforce Voice(Koto)の**日本語音声レイテンシ実測値**と、賃貸ドメイン固有名詞の ASR 精度 [S3]。
- 想定トラフィックでの **Flex Credits + テレフォニー分課金の月額総額**([S1] の単価に本 PoC の会話回数・アクション回数を当てて試算)。
- Agentforce Voice の会話生成に使われる**具体 LLM**(JP 発表は非明示。既定 GPT-4o/Claude 選択可 [S6] だが音声版の既定は未確認)。

---

## 出典(URL)

- [S1] Agentforce 料金(Flex Credits・$2/会話・音声 30 クレジット): https://coworker.ai/blog/salesforce-agentforce-pricing / https://enterprisedreamin.org/articles/agentforce-pricing-explained-2026/ / https://www.jitendrazaa.com/blog/salesforce/salesforce-agentforce-credits-cost-model-complete-guide-2026/
- [S2] Agentforce Voice(GA Winter '26・PSTN/SIP・テレフォニーパートナー Amazon Connect/Five9/NICE/Vonage/Genesys・英語): https://www.cnbc.com/2025/10/13/salesforce-adds-voice-to-agentforce-ai-customer-service-software.html / https://www.salesforceben.com/salesforce-launches-agentforce-voice-with-agents-that-understand-emotion/ / https://www.salesforce.com/agentforce/voice/
- [S3] 日本語版 Agentforce Voice GA(2026-08-07・Kotoba「Koto」・Genesys + Comdesign CT-e1/SaaS): https://www.byteseu.com/2260655/ / https://jp.ibtimes.com/salesforce-launches-japan-agentforce-voice-kotoba-technology-103514
- [S4] Agentforce 日本語テキスト GA(2026-06-20・対応言語): https://www.salesforce.com/blog/support-requests-agentforce/ / https://www.salesforce.com/blog/multi-language-guide/
- [S5] Atlas Reasoning Engine / Topic / Action(Apex・Flow・Prompt Template): https://www.salesforce.com/agentforce/what-is-a-reasoning-engine/atlas/ / https://www.salesforceben.com/ultimate-guide-to-creating-ai-agents-in-salesforce/
- [S6] Agentforce 使用モデル(既定 GPT-4o・OpenAI/Anthropic/Gemini・BYOM/LLM Open Connector・Subagent モデル上書き・2026 Atlas 70% レイテンシ削減): https://www.constellationr.com/blog-news/insights/salesforce-google-comingle-agentforce-360-gemini-models / https://developer.salesforce.com/docs/einstein/genai/guide/supported-models.html / https://developer.salesforce.com/blogs/2024/10/build-generative-ai-solutions-with-llm-open-connector
- [S7] アクションの外部連携(External Services/MuleSoft): https://architect.salesforce.com/docs/architect/fundamentals/guide/mulesoft-architecting-agentic-enterprise.html / https://www.salesforce.com/agentforce/how-it-works/
- [S8] Agentforce の内部動作(reason-act-learn): https://www.salesforceben.com/how-does-salesforces-agentforce-work/ / https://nectarinnovations.com/blog/inside-the-agent-how-salesforce-agentforce-works-under-the-hood
- [S9] Einstein Trust Layer / データガバナンス / グラウンディング: https://help.salesforce.com/s/articleView?id=ai.generative_ai_trust_arch.htm&language=en_US&type=5 / https://www.salesforce.com/agentforce/how-it-works/ / https://atlan.com/know/ai-agent/ai-agent-applications/agentforce-data-governance/
- [S10] Service Cloud Voice with Amazon Connect(2020-07 GA): https://aws.amazon.com/about-aws/whats-new/2020/07/amazon-connect-now-supports-integration-with-salesforce-service-cloud-voice
- [S11] Salesforce Contact Center with Amazon Connect(2025-03 GA): https://aws.amazon.com/about-aws/whats-new/2025/03/salesforce-contact-center-amazon-connect-available/
- [S12] Connect AI agent assistance + 要約 for Agentforce Service(2025-11-30): https://aws.amazon.com/about-aws/whats-new/2025/11/amazon-connect-ai-agent-assistance-summarization-agentforce-service/

### 本 PoC 現行アーキの根拠(社内)
- [`docs/PROJECT-STATE.md`](../PROJECT-STATE.md)(agentic voice=TTS `connect:agentic`/AIKO・ASR Lex Advanced ja_JP、AI agent=Claude Sonnet 4.5、MCP 14 ツール、実測 3〜8s)
- [`docs/draft/bot-architecture-2026.md`](./bot-architecture-2026.md)(§1 前提・§2 全体アーキ・§6 コスト、Connect Customer 音声 $0.038/分・チャット $0.01/msg)

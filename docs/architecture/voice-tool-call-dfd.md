# 音声受電 → Salesforce ツール呼び出し → 回答:概要図 / DFD

対象: 「簡単な受電(例: 空室照会)を受けて、AI が Salesforce のツールを呼び、音声で回答する」までの一連。
構成の正: [bot-architecture-2026.md](../draft/bot-architecture-2026.md)(承認済み rev.6)。本書はその実装フローの可視化。

- リージョン: ap-northeast-1 / アカウント 350655711289
- 音声: **agentic voice**(TTS=`connect:agentic` + Voice `AIKO` / ASR=Lex V2 Advanced)
- 現行デフォルト AI agent: `:24`(prompt `:13`・14 ツール)

---

## 1. シーケンス図(受電〜回答の 1 ターン)

```mermaid
sequenceDiagram
  autonumber
  actor C as 発信者<br/>(入居者 / 仲介)
  participant CN as Amazon Connect<br/>コンタクトフロー
  participant AV as agentic voice<br/>(Lex Advanced ASR / AIKO TTS)
  participant QIC as Q in Connect<br/>AI agent(Claude Sonnet 4.5)
  participant KB as FAQ KB<br/>(S3 / Wisdom)
  participant GW as AgentCore Gateway<br/>(MCP)
  participant L as Lambda<br/>mcp-server
  participant SM as Secrets Manager<br/>(SF JWT)
  participant SF as Salesforce<br/>Apex REST /bot/*

  Note over C,CN: 着信(入居者 +1 402… / 仲介 +1 347…)
  C->>CN: 発信
  CN->>CN: Set Voice(AIKO / connect:agentic)+ LanguageCode ja-JP
  CN->>QIC: CreateWisdomSession
  CN->>L: qic-session-data<br/>(callerPhoneNumber / channelMode をセッション登録)
  CN->>C: 受電挨拶「お問い合わせありがとうございます。デモ管理会社です」

  loop 会話ターンごと
    C->>AV: 発話「サンライズ渋谷の空室は?」
    AV->>QIC: ASR で文字起こし
    QIC->>QIC: オーケストレーション判断<br/>(セッションの callerPhoneNumber / channelMode を参照)
    alt FAQ 系(社内規定・一般質問)
      QIC->>KB: faq_search(QueryAssistant)
      KB-->>QIC: 回答スニペット
    else CRM データ系(物確・内見・資料・家賃 等)
      QIC->>GW: MCP tool call(例: unit_availability)
      GW->>L: InvokeTarget
      L->>SM: 初回 / TTL 切れのみ: JWT secret 取得
      L->>SF: 初回のみ: JWT Bearer 認証 → access_token<br/>(10 分キャッシュ・warm 再利用)
      L->>SF: POST /bot/unit-availability {propertyName}
      SF->>SF: SOQL(Property__c → Unit__c)
      SF-->>L: {success, data:{units[…]}}
      L-->>GW: tool result(JSON)
      GW-->>QIC: tool result
    end
    QIC->>QIC: 回答生成<br/>(音声は受付番号/メールを <spell> で読み上げ)
    QIC->>AV: 応答テキスト(+ speech controls)
    AV->>C: TTS 音声「101 号室が空室で、賃料は…」
  end

  opt 有人対応が必要
    QIC->>CN: Return to Control(Escalate category=repair/accounting/…)
    CN->>C: 対応キューへ転送(修繕班 / 経理班 …)
  end
```

---

## 2. DFD(コンポーネント間のデータフロー)

```mermaid
flowchart LR
  caller(["発信者 電話"]):::ext

  subgraph CONNECT["Amazon Connect ap-northeast-1"]
    flow["コンタクトフロー<br/>poc-voice-entry・broker-entry"]
    av["agentic voice<br/>ASR Lex Advanced<br/>TTS AIKO connect:agentic"]
  end

  subgraph QICBOX["Q in Connect QiC"]
    agent["orchestrator AI agent :24<br/>Claude Sonnet 4.5"]
    kb[("FAQ KB<br/>S3・Wisdom")]:::store
  end

  gw["AgentCore Gateway MCP"]

  subgraph LAMBDAS["AWS Lambda"]
    sess["qic-session-data<br/>発信者番号・channelMode"]
    mcp["mcp-server<br/>11 MCP ツール<br/>SF セッション 10分キャッシュ"]
  end

  sm[("Secrets Manager<br/>SF JWT")]:::store
  sf[("Salesforce connect-poc<br/>Apex REST bot 配下<br/>Property・Unit・Case ほか")]:::store

  caller <-->|音声| av
  av <--> flow
  flow -->|CreateWisdomSession| agent
  flow -->|Invoke| sess
  sess -->|UpdateSessionData| agent
  av <-->|発話・応答| agent
  agent <-->|FAQ 照会| kb
  agent -->|MCP tool call| gw
  gw -->|InvokeTarget| mcp
  mcp -->|secret 取得 初回| sm
  mcp <-->|JWT認証 + POST| sf
  mcp -->|tool result| gw
  gw -->|tool result| agent
  agent -->|Return to Control| flow
  flow -->|Escalate 転送| caller

  classDef ext fill:#eef,stroke:#557;
  classDef store fill:#efe,stroke:#575;
```

---

## 3. 各段の役割と「データ」

| # | コンポーネント | 入力データ | 出力データ | 備考 |
|---|---|---|---|---|
| 1 | コンタクトフロー | 着信(番号) | 音声設定 / セッション | 番号で入居者/仲介を分岐(channelMode) |
| 2 | qic-session-data(Lambda) | `$.CustomerEndpoint.Address` | Custom.callerPhoneNumber / channelMode | AI が本人特定・モード判定に使用 |
| 3 | agentic voice | 発話音声 | 文字起こし / 合成音声 | ASR=Advanced、TTS=AIKO |
| 4 | AI agent(QiC) | 文字起こし + セッション | ツール呼び出し or 回答文 | ルーティング判断・回答生成 |
| 5 | AgentCore Gateway | MCP tool call | Lambda 呼び出し | ツール権限は SP `poc-ai-agent` |
| 6 | mcp-server(Lambda) | tool 引数 | Apex への POST / 整形結果 | SF セッションを 10 分キャッシュ |
| 7 | Salesforce Apex REST | `/bot/{action}` + payload | `{success,data,error}` | SOQL 実データ |

---

## 4. レイテンシ実測(発話終了 → 応答開始)

deep-dive 計測 + 本リポジトリの CloudWatch 実測(mcp-server, 256MB 時)。

| 段 | 実測 / 目安 | 主因か |
|---|---|---|
| 無音検知(EOT) | 1〜2s | △ |
| **LLM(Sonnet 4.5)** | **2〜6s** | ◎ 最大 |
| ツール(Gateway→Lambda→SF) | **Lambda Duration p50 = 553ms / p90 = 3036ms / cold init = 121ms** | △(中央は速い・裾は SF Apex) |
| TTS(agentic) | 〜1s | △ |
| **合計** | **約 3〜8s** | |

改善カタログ: [voice-latency-optimization-plan.md](../draft/voice-latency-optimization-plan.md)。
実測の結論: **ボトルネックは LLM(2〜6s)**。最大の一手は orchestration を **Haiku 4.5** へ(−1〜3s)、次点で EOT チューニング。メモリは 256→1536MB へ増強済み。cold start は 121ms のため keep-warm の効果は小さい。

---

## 5. S2S(Nova Sonic speech-to-speech)に変更した場合の性能見込み

> ⚠️ **現時点(2026-08)は日本語ボイス非対応のため採用不可**。以下は「日本語が対応された場合」の見込み値(将来の布石)。詳細と出典: [voice-latency-optimization-plan.md](../draft/voice-latency-optimization-plan.md) / [voice-latency-aws-deep-dive.md](../draft/voice-latency-aws-deep-dive.md) §2。

### なぜ速くなるか(アーキの違い)
現行 agentic voice は **ASR(Lex)→ LLM(オーケストレーション)→ TTS** の 3 段直列。S2S(Nova Sonic)は **音声入力→音声出力を単一モデルで処理**し、無音検知・文字起こし・生成・合成の段間ギャップが消える(ストリーミング前提)。ツール(function calling)は S2S でも利用可のため、ツール往復(Lambda→SF)は残る。

### 定量比較(発話終了 → 応答開始)
| ケース | 現行 agentic voice(実測) | S2S(Nova 2 Sonic・日本語対応時の見込み) | 短縮 |
|---|---|---|---|
| **ツールなしターン**(雑談・確認) | 3〜5s | **約 1.0〜1.5s**(Nova 2 Sonic の平均知覚レイテンシ ≒ 1.09s※英語ベンチ) | **−2〜3.5s** |
| **ツールありターン**(物確・内見・資料 等) | 4〜8s | **約 1.5〜2.5s**(S2S 1s + ツール往復 Lambda p50 0.5s〜) | **−2.5〜5.5s** |

※ Nova 2 Sonic の平均知覚レイテンシ 1.09s は[モデルカード](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-sonic.html)の英語計測値。日本語ボイスが提供されれば同水準が期待値。

### 効果の要点
- **無音検知(現行 1〜2s)+ 段間ギャップが実質ゼロ**になり、体感は「**待たされない**(1〜2 秒台前半)」に変わる。現行の「プツプツ/待ち」の多くは S2S 化で解消が見込める。
- ただし **ツール往復(Lambda→SF)は S2S でも残る**ため、CRM 照会ターンはツール層の最適化(メモリ増・複合 API 等)が引き続き有効。
- **切替コストは小さい**: Connect の Conversational AI bot の Speech model を「S2S / Nova Sonic」に変更するだけ。QiC AI agent・MCP ツール・コンタクトフローは再利用できる([Connect 公式手順](https://docs.aws.amazon.com/connect/latest/adminguide/nova-sonic-speech-to-speech.html))。

### 現時点の結論
**日本語ボイスが AWS から提供された時点で S2S へ切替 = 体感 1〜2 秒台の本命**。それまでは agentic voice のまま、LLM(Haiku 4.5)・EOT・ツール層で詰める。日本語対応の What's New を継続ウォッチ。

# チャット多言語対応 + LINE 連携 計画(起案)

- ステータス: **起案(未承認)**。CLAUDE.md の「起案 → 承認 → 実装」に従い、承認後に実装着手。
- 対象: **フェーズ1 = チャットのみ多言語対応(音声は日本語のまま)** / **フェーズ2 = LINE 連携**
- 関連: [bot-architecture-2026.md](./bot-architecture-2026.md) / [voice-tool-call-dfd](../architecture/voice-tool-call-dfd.md)

---

## 前提(現状アーキ)
- チャット: HostedWidget → `poc-selfservice-entry` フロー → **QiC orchestrator AI agent(Claude Sonnet 4.5)** → MCP ツール → Salesforce。
- 音声: agentic voice(AIKO・ja-JP)+ Lex Advanced ASR。
- **同一 AI agent が音声・チャット両方を担う**。`{{$.Custom.callerPhoneNumber}}` が「音声=値あり / チャット=空」で分岐可能(既存実装済み)。
- KB(FAQ)・SF データは**日本語**。

---

## フェーズ1:チャット多言語対応(音声は日本語)

### 方針
チャットはテキストで Lex ASR を通らず、AI(Claude)は多言語対応。よって**主にプロンプトで実現**する:
- **チャット(callerPhoneNumber 空)**: 顧客の**入力言語を検出し、その言語で応答**。日本語の KB/ツールデータは AI が翻訳して案内。
- **音声(callerPhoneNumber あり)**: 従来どおり**日本語のみ**(agentic voice は日本語ボイスのため)。

### タスク
1. **プロンプト改訂(agent 版上げ)**
   - チャット時: 「顧客の言語を検出し同一言語で応答。日本語の FAQ/ツール結果はその言語へ翻訳して伝える」を追加。音声時は日本語厳守を明記。
   - 受付番号・日付・エスカレーション文言・確認文言も顧客言語で(受付番号自体は英数字のまま)。
   - 対応言語は「顧客が使った言語に追従」(明示リスト運用も可: 日/英/中/韓 等)。
2. **チャット初回挨拶の多言語化**(`poc-selfservice-entry` の MessageParticipant)
   - 案A: 日本語のまま(顧客の初回発話で AI が言語切替)= 最小
   - 案B: 短いバイリンガル挨拶(日/英)で言語選択を促す(推奨)
3. **did-you-mean / 物件名照合の非日本語入力対応(要検証)**
   - 非日本語ユーザはローマ字/英語で物件名を入力しうる。現行 fuzzy(Name/NameKana)でヒットしない場合、AI が意図する日本語物件名へマッピング、または候補提示で吸収。必要なら unit-availability の照合強化。
4. **FAQ KB**: 当面は日本語のまま AI 翻訳で運用(将来: 多言語 FAQ 追加は別起案)。
5. **回帰テスト**: 既存 ja シナリオ + **英語・中国語等のチャットシナリオ**を追加(AI が同一言語で応答 + ツール実データ取得を検証)。音声シナリオは日本語のまま。
6. **ゲート**: 回帰(ja + 多言語チャット)PASS + 音声タグ 0。

### スコープ外(フェーズ1)
- 音声の多言語化(agentic voice は日本語ボイス。多言語音声は別途 ASR/TTS 検討)。
- デモサイトの静的 UI 文言の i18n(必要なら別タスク)。
- 有人転送先スタッフの言語(日本語運用。非日本語顧客のエスカレーション時の言語ギャップは要運用検討)。

### リスク/検証
- 日本語データの AI 翻訳品質(Claude は概ね良好・要抜き取り確認)。
- 物件名の非日本語入力照合(上記3)。
- 応答レイテンシ(翻訳分の増加は軽微)。

---

## フェーズ2:LINE 連携(多言語はフェーズ1を継承)

### 論点
Amazon Connect は LINE をネイティブチャネルに持たない。**LINE ↔ 既存 AI をどう橋渡しするか**が本質。

### アーキ候補
| 案 | 概要 | 長所 | 短所 |
|---|---|---|---|
| **A. LINE→Lambda→Connect チャット(StartChatContact)** | LINE Messaging API webhook を Lambda で受け、Connect のチャット(QiC AI agent)へ中継。応答を LINE へ push/reply | 既存の QiC agent・MCP ツール・エスカレーションをそのまま再利用 | LINE↔Connect のセッション対応表(DynamoDB)・双方向中継の実装 |
| **B. LINE→Lambda→Bedrock/QiC 直叩き** | Connect を介さず Lambda が AI とツールを直接オーケストレーション | 軽量・Connect 依存なし | agent ループ/エスカレーションを再実装、資産再利用が減る |
| **C. Salesforce Messaging for LINE / Agentforce** | SF ネイティブの LINE メッセージングチャネル(Agentforce 方向と整合) | SF 内完結・[Agentforce 比較](./agentforce-vs-connect-comparison.md)の方向と一致 | Agentforce/Service Cloud ライセンス・別アーキへの移行 |

**推奨**: 現行資産を活かすなら **案A**。Agentforce 移行を見据えるなら **案C**。まず案A で PoC 化し、Agentforce 方針が固まれば C へ寄せる。

### タスク(案A ベース・概要)
1. **LINE 公式アカウント + Messaging API チャネル**作成(Developer Console)。
2. **Webhook Lambda**: 署名検証 → LINE user ↔ Connect chat セッションのマッピング(DynamoDB)→ StartChatContact / SendMessage で QiC へ、応答を LINE reply/push で返す。reply token(30 秒)超過は push に切替。
3. **多言語**: フェーズ1 の多言語プロンプトをそのまま適用(LINE 顧客の言語に追従)。
4. **リッチメッセージ**(資料リンク・クイックリプライ)対応は任意。
5. **回帰/実機**: LINE 実機で物確・FAQ・資料送付・エスカレーションを検証。

### 要検証(フェーズ2)
- 案A の Connect チャット外部中継の可否・制約(公式手順の裏取り)。
- LINE の利用規約・同意・push メッセージ課金。
- セッション永続化・タイムアウト設計。

---

## 進め方(提案)
1. 本起案を**承認** → フェーズ1(チャット多言語)実装 → ゲート → デプロイ。
2. フェーズ1 完了後にフェーズ2(LINE・案A/C 選択)を別起案で詳細化 → 実装。

**確認したい点**: フェーズ1 の初回挨拶(案A: 日本語のまま / 案B: バイリンガル)、対応言語の運用(追従 or 明示リスト)、フェーズ2 のアーキ(案A 再利用 / 案C Agentforce 寄せ)。

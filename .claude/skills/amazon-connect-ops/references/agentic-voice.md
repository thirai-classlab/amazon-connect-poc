# §2 agentic voice(音声)移行 — 全手順

> [SKILL.md](../SKILL.md) §2 の深掘り。音声経路を Amazon Connect agentic voice(Connect Customer)へ移行する手順。チャット経路・QiC AI エージェント・MCP ツール・Escalate ルーティングは**無変更で再利用**する。
> 根拠: `docs/draft/voice-latency-aws-deep-dive.md`(§4・§7・2026-08-10 追記)/ `docs/runbook/aws-phase0-setup.md`(§3-1・§2-10)/ memory `agentic-voice-flow-params.md`。

## 目的

発話終了 → 応答開始のレイテンシを改善する(ツールなしターン 2 秒台が目標)。agentic voice の Advanced ASR は無音待ちではなく**発話内容から終了(EOT)を予測**し、既定 EOT confidence 0.7 / silence timeout 640ms。日本語ボイス Aiko / Ren / Yumiko は Polly Kazuha より読み精度が高くフレーズ間ギャップが短い。

## 場所・前提

- **Connect Customer(次世代)の有効化はコンソールのみ・API 不可**。料金体系の変化(**音声 $0.038/分**・秒課金/最低 10 秒。agentic voice・Polly generative・Nova Sonic・会話分析を追加料金なしで包含)は**ユーザー承認事項**。
- フロー音声設定は `aws/connect/*.json` を編集 → `aws/terraform`(flows.tf が `file()` 参照)で `terraform apply`。**コンソール操作・再 export は不要**(下記 Set Voice の実値が確定済みのため)。
- Lex STT の Advanced 化は scratchpad venv boto3(`lexv2-models`)。
- 現況: `poc-voice-broker-entry` は agentic voice 化**済み**(AIKO / connect:agentic・公開済み・repo JSON 反映済み・plan No changes)。`poc-voice-entry` は現状 **Kazuha / Neural** のまま(移行対象)。

## 実行

### (0)前提: Connect Customer 有効化

コンソールで当インスタンスの Connect Customer 状態を確認 → 未有効なら有効化(コンソールのみ)。※新規インスタンスは既定で Customer。2026-08-09 作成の当インスタンスの状態は要コンソール確認。

### (1)Set Voice(フロー)の agentic voice 化 — API/Terraform 管理

**2026-08-10 実機確定**: agentic voice 化は「未公開の新フィールド」ではなく、既存 `UpdateContactTextToSpeechVoice` の**値違い**だった(コンソール設定 → `describe-contact-flow` export で判明)。フロー JSON の該当アクションを下記 2 値へ書き換える:

```json
{ "Type": "UpdateContactTextToSpeechVoice",
  "Parameters": { "TextToSpeechVoice": "AIKO", "TextToSpeechEngine": "connect:agentic" } }
```

- **ボイス名は大文字**: `AIKO` / `REN` / `YUMIKO`(日本語ボイス)。試聴して 1 つ選定。エンジン値 `connect:agentic` が公式 docs 未掲載だっただけ。
- 言語属性は agentic voice でも**引き続き必須**(非 multilingual 日本語ボイスの要件):

  ```json
  { "Type": "UpdateContactData", "Parameters": { "LanguageCode": "ja-JP" } }
  ```

- 現行の Kazuha/Neural + ja-JP 設定を、上記 AIKO/connect:agentic + ja-JP へ置換する(`poc-voice-entry` が対象。`poc-voice-broker-entry` は反映済み・雛形として参照可)。
- 手順: `aws/connect/poc-voice-entry.json` の該当ブロックを書き換え → `cd aws/terraform && terraform plan`(意図した差分のみ)→ `terraform apply`。

**コンソール編集時の注意**(API 運用なら不要): 音声/言語アクションの Identifier がランダム UUID に再生成される + `UpdateContactData { WisdomSessionArn }` が 1 つ自動挿入されるが無害。

### (2)Lex STT の Advanced 化(ボット poc-selfservice-bot / FCXLJXQJRZ)

`poc-selfservice-bot` の Speech-to-Text を「Amazon Connect agentic voice / Advanced」へ変更する。API は `lexv2-models update_bot_locale` の `speechRecognitionSettings.speechModelPreference='Advanced'`。

```python
# venv boto3。lexv2-models。update_bot_locale は置換系 API のため現行値を全再指定する
lex = boto3.client("lexv2-models", region_name="ap-northeast-1")
cur = lex.describe_bot_locale(botId="FCXLJXQJRZ", botVersion="DRAFT", localeId="ja_JP")
lex.update_bot_locale(
    botId="FCXLJXQJRZ", botVersion="DRAFT", localeId="ja_JP",
    nluIntentConfidenceThreshold=cur["nluIntentConfidenceThreshold"],
    voiceSettings=cur.get("voiceSettings"),          # ← 現行値を必ず再指定(置換される)
    speechRecognitionSettings={"speechModelPreference": "Advanced"},
    # 他に現行にある設定があればすべて再指定する
)
```

- **置換系 API の落とし穴**: `update_bot_locale` は指定しなかったフィールドを消す。`describe_bot_locale` で現行 `voiceSettings` / `nluIntentConfidenceThreshold` 等を取得し、**全部を再指定**すること。
- 変更後: `build_bot_locale`(ja_JP)→ `create_bot_version`(新 version)→ `update_bot_alias`(alias `live` = `D0ZBE2JO8B` を新 version へ)。ロケール en_US も有効なままにする(Connect は言語未設定だと en_US で呼ぶ)。
- ボットバージョンは roleArn をスナップショットするため、実行ロール(`poc-selfservice-lex-role`)変更時も新版 + alias 付け替えが必要。

### (3)EOT チューニング(Lex セッション属性)

Connect フロー(Get customer input / セッション属性設定)で以下の Lex セッション属性を渡して調整する。既定から始め、実機架電で早すぎる打ち切り(v10 で対策した相槌バージイン問題の再評価を含む)を見ながら調整:

| セッション属性キー | 範囲 | 既定 | 意味 |
|---|---|---|---|
| `x-amz-lex:audio:end-confidence-threshold` | 0.5–0.9 | 0.7 | EOT 予測の確信度しきい値 |
| `x-amz-lex:audio:end-timeout-ms` | 500–10000 | 640 | 無音打ち切りまでの ms |
| `x-amz-lex:audio:allow-interrupt` | — | — | バージイン(顧客が被せて話せる)可否 |

### (4)AI プロンプト・filler audio

- AI プロンプト(`poc-self-service-orchestration-claude` / `600084be-…`)に公式の Speech Output Formatting テンプレート + `<speed ratio="0.9">` 等の日本語向け調整を追記 → **AI エージェント新版公開 + SP 再関連付け**(SKILL.md §3 → §4 → §5 の標準手順)。
  - ⚠ 音声用タグ(`<speed>` `<volume>` `<break>` `<spell>` `<emotion>`)命令は**チャット応答に混入させない**(チャット回帰のタグ grep で検出。SKILL.md §7 / §8)。
- 長時間ツール呼び出し対策(「ツール 0.3-8s」の体感): **ツール実行中の filler audio を有効化**(「少々お待ちください…」)+ バージイン維持が公式ベストプラクティス。

## 完了確認

- 変更後フローを export し `aws/connect/` に保存 → `terraform plan` No changes。
- チャット回帰 6/6 ALL PASS(退行なし。SKILL.md §7)。
- 実機架電で発話終了 → 応答開始を計測(目標: ツールなしターン 2 秒台)。音声実弾は Test & Simulate では日本語判定不可のため実機のみ。

## 不明時の調べ方

- 未知の音声/言語パラメータは **コンソールで 1 度設定 → 公開 → `describe-contact-flow` export** で実キー・実値を確定(SKILL.md §9 ②。`connect:agentic` はこの方法で判明)。
- Lex の Advanced 設定の enum・形状は botocore の `lexv2-models` service model を grep(SKILL.md §9 ①)。CFN の Allowed values も裏付けになる。
- 提供状況・料金は AWS 公式 docs / What's New を WebFetch(出典は voice-latency-aws-deep-dive §8)。

## 実施 9 ステップ(runbook §3-1 準拠)

1. Connect Customer 状態確認 → 未有効なら有効化(料金 $0.038/分 = ユーザー承認)
2. `poc-selfservice-bot` の STT を agentic voice / Advanced へ
3. `poc-voice-entry` / `poc-voice-broker-entry` を agentic voice + 日本語ボイス(Aiko/Ren/Yumiko)へ(Kazuha/Neural 置換 → export 保存)
4. AI プロンプトに Speech Output Formatting + 日本語調整を追記 → 新版公開 + SP 再関連付け(§3–§5)
5. ツール実行中の filler audio を有効化
6. EOT チューニング(既定 0.7 / 640ms から開始)
7. 検証: チャット回帰 6/6 + 実機架電で応答開始を計測
8. (任意)orchestration モデル `jp.claude-haiku-4-5` の品質/レイテンシ比較(v12 と同手順)
9. (ウォッチ)Nova 2 Sonic の日本語対応発表 → Speech model を S2S へ切替(agentic voice 移行済みなら設定変更のみ)

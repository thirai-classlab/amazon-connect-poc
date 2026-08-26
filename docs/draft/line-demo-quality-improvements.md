# LINE デモ品質向上 統合レポート（6次元レビュー統合・意思決定版）

> 出典: マルチエージェント監査(2026-08-26)。会話品質 / 信頼性・アーキテクチャ / 多言語 / セキュリティ・プライバシー / レイテンシ・コスト / デモUX・LINE機能 の6次元アナリスト(各 opus・実コード裏取り)+ 統合。

## 実装ステータス(2026-08-26 更新)

**実装・デプロイ・検証済み(P0 全部 + P1 の大半)**:
- P0-1 フォールバック push / P0-2 keep-warm(4分 warm ping)/ P0-3 ローディングアニメ / P0-4 友だち追加ウェルカム
- 完了アクション(✅解決しました→コンタクト停止+セッション削除+締め)
- P1-5 言語判定是正(漢字のみ→ja・簡体字のみ zh)+ セッション言語永続化(`lang`)
- P1-6 翻訳での URL・受付番号保全(分割翻訳方式)/ P1-7 en でもフロー日本語文を翻訳
- P1-8(部分)AI「おつなぎ」前置きの LINE 抑制(文言は電話折り返し維持=ユーザー指定)
- P1-9 WS open タイムアウト(8s)/ P1-13 relay memory 1024 / P1-14 回答後クイックリプライ(解決/メニュー)
- P1-15 資料の Flex カード化 / P1-16 画像・スタンプへの案内
- P1-12(部分)CloudWatch Errors アラーム(relay/webhook)

**未実装(要フォロー)**:
- P1-10 webhook 冪等化 / P1-11 連投直列化 … デモでのリスクは中・実装は DynamoDB 拡張が必要。次バッチ候補。
- P1-12 の DLQ 本体 … terraform_user に `sqs:CreateQueue` 権限が無く未導入(Errors アラームで代替中)。権限付与後に追加。
- P1-8 恒久策(プロンプトで channel=line 分岐)/ P3-33 LINE 専用トーン … 共有プロンプト変更=再承認要。
- P2/P3 の各項目(進捗メッセージ抑制・5000字分割・仲介メニュー・繁体字・WAF 等)は未着手。

---


## 1. 現状評価サマリ

### 強み（既に堅い基盤）
- **アーキテクチャの骨格**: webhook 即200 + 非同期 worker + WS 同期1ターンで、LINE タイムアウトと AI レイテンシを正しく分離。応答は届き次第逐次 push。
- **会話の「うるさくしない」工夫**: greeting 抑制・フィラー dedup・retry-on-empty・継続コンタクト失効フェイルオーバー。
- **多言語の最低成立**: script ヒューリスティック判定 + Translate 往復（zh/ko）、ja/en passthrough。
- **セキュリティ基礎**: HMAC-SHA256 署名検証（timingSafeEqual + 長さ事前チェック）、概ね最小権限 IAM、DynamoDB SSE+PITR、ログの lineUserId マスク、secret TTL キャッシュ、webhook の reserved concurrency=10。
- **UX 素地**: 入居者リッチメニュー5タイル、AI 生成画像、多言語翻訳まで実装済みでテキスト往復デモは成立。

### 弱み（デモ事故に直結する共通の穴）
6次元すべてが**同じ2つの根本問題**を別角度から指摘している。ここに投資が集中すべき。

1. **「沈黙（無音）」を生む経路が塞がれていない** — line-relay の catch が `{statusCode:500}` を返すだけで push しない／retry-on-empty 後 0件でも無音／WS open タイムアウト無し（最大45s ハング）／Translate 例外でターン全落ち。これがデモ最悪の見え方。
2. **「間（初回体感）」の演出が皆無** — keep-warm 無しのコールドスタート、ローディング表示無し、follow（友だち追加）無反応。QR を読んだ直後の第一印象がゼロ応答になる。

加えて、**漢字のみ日本語の zh 誤判定**（日本語で聞いたのに中国語で返る）が3次元で重複指摘されており、多言語デモの信頼性を壊す地雷。**冪等性・連投直列化・DLQ/アラーム欠如**は運用の観測性・堅牢性の穴。

---

## 2. 改善ロードマップ（重複排除・統合済み）

優先度は「複数次元での P0/P1 集中度」と「デモ事故直結度」で再統合した。凡例: 工数 S/M/L、対象は主要ファイル。

### P0 — デモ前必須（無音撲滅 + 第一印象）

#### P0-1. 全失敗経路にユーザー向けフォールバック push を必ず入れる（沈黙の撲滅）
- **統合元**: [会話品質 P0][信頼性 P0][多言語 P1(Translate失敗)]
- **工数**: S
- **対象/手段**: `chat-turn.mjs`（runChatTurn を try/catch でラップ、`replies.length===0` 時と例外時）、`line-relay/index.mjs`（catch 節でも push）
- **内容**: 例外時・全リトライ後0件時・翻訳失敗時のいずれでも、loadSecrets 済み token で定型文（例「申し訳ございません、ただいまうまく応答できませんでした。もう一度お送りいただけますか。」）を必ず1通 push。isFiller 判定は不要（常に送る）。needTranslate 時は元言語へ翻訳。contactId 未確定でも lineUserId は既知なので push 可能。
- **デモ効果**: 「送ったのに無反応」というデモ最悪事故を根絶。プレゼン中の心理的安全性が最も上がる修正。
- **依存**: これが P1-9(WS タイムアウト)・P1-10(冪等化) の最終受け皿。**最優先で入れる**。

#### P0-2. デモ前・デモ中の keep-warm（初回コールドスタート撲滅）
- **統合元**: [レイテンシ P0][信頼性 P2]
- **工数**: S
- **対象/手段**: `line.tf`（EventBridge Scheduler で4分間隔 `{warmup:true}` invoke）、`line-relay/index.mjs`（handler 冒頭で warmup 判定→SDK 空 import→即 return、StartChatContact を発生させない）
- **内容**: 最小案=4分 warm ping（relay/webhook 両方）。確実版=`aws_lambda_provisioned_concurrency_config` を alias 経由で 1〜2（デモ窓のみ apply）。**Node は SnapStart 非対応**のため温めはこの2択のみ（runbook 明記）。
- **デモ効果**: 1問目が warm 相当の体感になり「最初だけ無反応」を回避。属人化しない。

#### P0-3. LINE ローディングアニメーションで待ち時間を埋める
- **統合元**: [会話品質 P0][UX P1]
- **工数**: S
- **対象/手段**: `line-client.mjs` に `startLoadingAnimation({chatId, loadingSeconds})` 追加（POST `/v2/bot/chat/loading/start`、最大60s・5秒刻み）、`line-webhook/index.mjs` で worker dispatch 直前に呼ぶ（userId と accessToken を既に保持、Connect 応答を待たず即発火）
- **内容**: loadingSeconds=20〜30 で1回。応答 push 到達で LINE 側が自動消去。フィラー「お待ちください」は抑制/削減してよい。
- **デモ効果**: 送信直後に純正「入力中」演出。体感レイテンシのネガを大幅緩和。

#### P0-4. 友だち追加（follow）時のウェルカム/オンボーディング
- **統合元**: [UX P0][会話品質 P1][多言語 P2]
- **工数**: M
- **対象/手段**: `parse.mjs`（follow イベントを `{type:'follow'}` として正規化）、`line-webhook/index.mjs`（Connect を経由せず即 pushMessage）
- **内容**: 追加直後に会社名・AI対応・対応業務の箇条書き・使い方・多言語対応の一言 + 主要3導線の quickReply を push。Connect コンタクトは作らず `line-client.pushMessage` 直呼び（即時・低コスト）。冪等に（再追加でも安全に）。
- **デモ効果**: QR 読み取り直後にブランド挨拶とメニュー誘導。デモの「最初の一手」が生まれる。

---

### P1 — デモ品質を大きく左右

#### P1-5. 漢字のみ日本語の zh 誤判定是正 + 言語のセッション永続化（統合）
- **統合元**: [会話品質 P1][多言語 P1 ×2][security P2]（4箇所で重複指摘＝最重要 P1）
- **工数**: M
- **対象/手段**: `chat-turn.mjs:68-74 detectLang`、`session-store.mjs`（lang 属性追加）、`putSession/getSessionByUserId`
- **内容**: (a) detectLang を「漢字のみは既定 ja、簡体字専用字（过/时/说/东/请 等）が出たときのみ zh」に厳格化。円(U+5186)等の誤判定も解消。(b) session に `lang` をピン留め。検出結果が en(自信低)かつ既存 lang があれば session 言語を優先。明示的に別スクリプトを検出したときのみ更新。**detectLang は純関数なので単体テストを先に追加（TDD）**。
- **デモ効果**: 『契約更新』『3万円で』等の漢字短文が日本語で正しく返る。多ターンで数字・相槌を挟んでも言語が崩れない。
- **注記**: security 次元は「不要な PII 往復の削減」効果も指摘。1つの修正で会話品質・多言語・セキュリティを同時に改善。

#### P1-6. Translate 経路で URL・受付番号・金額を保全
- **統合元**: [多言語 P1] / **工数**: M / **対象**: `chat-turn.mjs onReply`
- **内容**: 翻訳前に URL(`/https?:\/\/\S+/`)・受付番号(`/R\d+/`)を placeholder へ退避→translate→復元。または URL 含む応答は原文+短い訳注にフォールバック。物件名等の固有名詞は将来 Custom Terminology（P3）。
- **デモ効果**: zh/ko ユーザーでも資料リンク(`/u/:unitId`)がクリック可能・受付番号が SF の `ReceiptNumber__c` と一致。

#### P1-7. en passthrough でもフロー生成の固定日本語文を翻訳
- **統合元**: [多言語 P1] / **工数**: M / **対象**: `chat-turn.mjs onReply`
- **内容**: 軽量案B: `userLang!=ja かつ detectLang(rawText)==ja なら translate` を passthrough でも適用。英語ユーザーにエスカレーション固定文が日本語のまま届く穴を塞ぐ。AI が稀に日本語へ滑った場合の保険にも。
- **依存**: P1-8 と同じ終端文言対象のため文言確定後に。

#### P1-8. エスカレーション文言のチャネル中立化 + 「おつなぎ」二重の解消
- **統合元**: [会話品質 P1 ×2][UX] / **工数**: S（文言）+ M（前置き抑制）
- **対象/手段**: `poc-selfservice-entry.json` node ...0021 の Text 編集 → Connect import → export を `aws/connect/` 保存。`chat-turn.mjs onReply`（channel=line 時のポストフィルタ）
- **内容**: (a) 「担当者より折り返しお電話いたします」→「担当者が確認し、こちらのトークにて改めてご連絡いたします」。電話前提を排除。(b) AI 前置き「おつなぎします」系の短文を line では抑制。恒久策は共有プロンプト :15 に channel=line 分岐（bot-architecture-2026 改訂＝**再承認が必要**）。
- **デモ効果**: 「LINE なのに電話?」のツッコミと矛盾した2連発を解消。

#### P1-9. WebSocket open にタイムアウト（最大45s ハング回避）
- **統合元**: [信頼性 P1][レイテンシ P2] / **工数**: S / **対象**: `chat-turn.mjs defaultConnectSocket`
- **内容**: open 待ち Promise に `Promise.race` で connectTimeoutMs（5〜8s）。超過で reject→既存の継続失効フォールバックで新規1回リトライ→それも失敗なら P0-1。maxTimer は WS open 後にしか作られず open ハングを救えない＝別建て必須。

#### P1-10. LINE webhook 再送・同一メッセージの冪等化
- **統合元**: [信頼性 P1][security P1] / **工数**: M / **対象**: `parse.mjs`, `session-store.mjs`(putIfAbsent), webhook 側
- **内容**: `webhookEventId`（無ければ `hash(lineUserId+message.id)`）を条件付き PutItem(`attribute_not_exists`)で記録、既存ならスキップ。TTL 数分。secret 取得失敗時の 500→LINE 再送・非同期 invoke の AWS 再試行・実連打の三重処理を防止。
- **デモ効果**: 回線不安定・連打でも二重回答・二重 Case 起票が出ない。

#### P1-11. 同一ユーザー連投時のセッション/コンタクト競合を直列化
- **統合元**: [信頼性 P1][security P1][会話品質 P2] / **工数**: M / **対象**: `session-store.mjs`, `chat-turn.mjs`
- **内容**: 最小策=putSession を条件付き（contactId 未確定時のみ新規許可）にして二重 StartChatContact を潰す。完全策=lineUserId 単位の楽観ロックで後続ターンを待機/デバウンス。
- **依存**: P1-10 と同じ DynamoDB 拡張基盤。まとめて実装が効率的。

#### P1-12. line-relay の DLQ + CloudWatch アラーム
- **統合元**: [信頼性 P1][レイテンシ P1] / **工数**: S / **対象**: `line.tf`(SQS DLQ + event_invoke_config), `iam.tf`, metric_alarm
- **内容**: **前提**: P0-1 実装後、回復不能な障害は re-throw して非同期リトライ/DLQ に載せる。現状は全例外 catch→`{statusCode:500}` で成功扱いになり DLQ が一切発火しない。
- **依存**: P0-1 と順序依存（フォールバック push を先に入れてから re-throw 方針へ）。

#### P1-13. line-relay のメモリ 512→1024MB
- **統合元**: [レイテンシ P1] / **工数**: S / **対象**: `line.tf memory_size`
- **内容**: relay は webhook より多くの SDK を import し WS/翻訳の CPU も乗るのに 512 のまま。memory 比例で CPU 増。runbook に「デモ=1024、本番コスト最適化時は要再検討（WS アイドル占有×倍額）」注記。

#### P1-14. AI 回答後のクイックリプライ（次の一手）
- **統合元**: [会話品質 P1][UX P1] / **工数**: M / **対象**: `line-client.mjs pushMessage`(quickReply 透過), `chat-turn.mjs onReply`(最終メッセージのみ付与)
- **内容**: 最小=全ターン共通の汎用4ボタン（FAQ/資料送付/担当者相談/メニュー）。action:message で定型文発火（既存リッチメニューと同経路）。多言語時はラベルも translate。逐次 push 方式と両立（最後の1通のみ）。
- **デモ効果**: ワンタップで機能巡回（FAQ→資料→Case→エスカレーション）。司会操作が最小化。

#### P1-15. 資料送付の Flex カード化
- **統合元**: [UX P1] / **工数**: M / **対象**: `chat-turn.mjs onReply`(`/u/` materialUrl 検出→Flex bubble)
- **内容**: 物件名/部屋番号ヘッダ + 「募集図面・マイソクを見る」ボタン(action:uri)。`line-client.mjs` は messages 配列を通すので追加改修不要。将来は send-doc が構造化 payload を返すと更に綺麗。
- **デモ効果**: 資料送付が物件名入りカードで映える（デモのクライマックス）。

#### P1-16. 非テキスト（画像・スタンプ）への応答
- **統合元**: [会話品質 P1][UX P2] / **工数**: S / **対象**: `parse.mjs`(非text→`type:'unsupported'`), `line-webhook`(即push)
- **内容**: 「画像・スタンプには現在対応していません。状況を文章でお知らせください（例:『◯◯号室で台所が水漏れ』）」を quickReply 付きで push。将来は image を Case 添付へ。

---

### P2 — 品質・運用の底上げ

| # | 項目 | 統合元 | 工数 | 対象/手段 | デモ効果 |
|---|---|---|---|---|---|
| P2-17 | 進捗メッセージ（「照会いたします」等）の吹き出し過多抑制 | 会話品質P2/レイテンシP2 | M | `chat-turn.mjs onReply` に isProgress 判定（数値・円・受付番号・http・号室 含む文は常に通す保守ロジック）。翻訳発火前に落とすと Translate も節約 | 1問1答が締まり、多言語で push/翻訳回数も減る |
| P2-18 | LINE 応答本文の長さ上限(5000字)分割 | 会話品質P2/多言語P3 | S | `chat-turn.mjs`（formatReplyText 後、空行境界で5000字未満チャンクに分割、1push最大5メッセージ） | 長文 FAQ/一覧でメッセージ欠落(400)を防ぐ |
| P2-19 | line-relay の reserved concurrency + Connect スロットル退避 | 信頼性P2/security P1/レイテンシP2 | S | `line.tf`（reserved_concurrent_executions=20〜30）、startNew/createParticipantConnection の ThrottlingException バックオフ | ブース展示・連投で枯渇せず課金暴走も抑制 |
| P2-20 | Case 起票確認をクイックリプライ化（はい/修正） | 会話品質P2/UX | M | 復唱直後に quickReply（P1-14 基盤流用） | 修繕 Case 起票が2タップで軽快 |
| P2-21 | quietMs=9s の適応化 | レイテンシP2 | M | 長文かつ非フィラー受信時に quiet を4〜5s に再arm | worker 課金・concurrency 占有削減 |
| P2-22 | Connect コンタクト属性の lineUserId 平文格納を HMAC 擬似ID化 | securityP2 | M | `chat-turn.mjs`（HMAC ハッシュ化）、逆引きは DynamoDB のみ。runbook 明記 | CTR/エクスポートに PII 平文が残らない |
| P2-23 | Amazon Translate opt-out + 送信前トランケート | securityP2 | M | Organizations の AI services opt-out policy(translate) 有効化、翻訳前に MAX_CONTENT_LENGTH で切詰め | 機微データ外部送信を最小化。10,000バイト超エラー回避 |
| P2-24 | unfollow（ブロック/退出）時のセッション削除 | securityP2 | S | `parse.mjs`(unfollow 抽出)、`line-relay` から `deleteSession` 呼び出し | 忘れられる権利。無駄な Connect/Translate 消費も削減 |
| P2-25 | 監査・異常検知アラーム（署名失敗スパイク/コンタクト生成レート/エラー率） | securityP2/レイテンシP2 | M | CloudWatch メトリクスフィルタ+アラーム+SNS。ダッシュボード化 | 攻撃/濫用・障害を早期検知 |
| P2-26 | デモ用 CloudWatch ダッシュボード | レイテンシP2 | M | Invocations/Errors/Throttles/Duration p95/ConcurrentExecutions/DLQ 深さ を1枚に | デモ席で1画面監視、赤で司会フォロー判断 |
| P2-27 | 繁体字(zh-TW)対応 | 多言語P2 | M | `detectLang` に繁体字小集合分岐、translate target zh-TW | 台湾/香港ユーザーで文字体系一致 |
| P2-28 | 多言語リッチメニュー + 初回ローカライズ挨拶 | 多言語P2/UXP2 | L | Rich Menu Alias + 言語切替タイル(postback で userLang 確定)、follow で言語選択 push | 非日本語ユーザーの入口を自言語化 |
| P2-29 | 混在文・非CJK言語カバレッジ（auto 検出） | 多言語P2 | M | 受信判定を Comprehend DetectDominantLanguage / Translate SourceLanguageCode='auto' に置換、script は高速パス併用 | 物件名混在文・タイ語/欧州語でも破綻しない |
| P2-30 | 仲介向けメニュー + リッチメニュー切替 | UXP2 | L | `richmenu-broker.json` 新設 + richMenuAlias + richmenuswitch、`create-richmenu.sh` 拡張 | 入居者⇔仲介の2ペルソナを1タップ切替 |
| P2-31 | 空室照会のカルーセル化 | UXP2 | L | unit-availability/create-viewing が構造化 JSON(rooms[]) を返す設計に寄せ、Flex カルーセルへマップ | 空室が横スクロールカード+内見予約直結 |
| P2-32 | LINE デモ台本ドキュメント | UXP2 | S | `docs/runbook` または `docs/test-catalog` に `line-demo-script.md`（操作順・期待表示・司会トーク） | 誰でも3分で全機能を映える順に見せられる |

---

### P3 — 将来対応（本番/成熟度）

| # | 項目 | 統合元 | 工数 | メモ |
|---|---|---|---|---|
| P3-33 | LINE 専用トーン（簡潔・チャット口調）のプロンプト分岐 | 会話品質P3 | L | channel=line でトーン切替。bot-architecture-2026 改訂→再承認 |
| P3-34 | 物件名/ブランド語の Custom Terminology 登録 | 多言語P3 | M | do-not-translate 化。SF マスタから CSV 生成を IaC 化 |
| P3-35 | esbuild バンドルで relay コールドスタート短縮 | レイテンシP3 | M | keep-warm 導入後の追加保険 |
| P3-36 | 公開 Function URL の WAF/レート制限（DoS ハードニング） | securityP2/P3/信頼性P3 | L | CloudFront+WAF 前段。暫定=署名検証後に secret 取得を遅延 |
| P3-37 | シークレット自動ローテーション + recovery_window≥7 | securityP3 | M | `line.tf` recovery_window_in_days=0 の誤削除保護 |
| P3-38 | DynamoDB のベアラートークン読取り境界の明文化 | securityP3 | S | connectionToken 保存要否再検討・TTL 短縮・runbook 明記 |
| P3-39 | セッション TTL 短縮(30-45分)で Connect アイドルとの乖離縮小 | 信頼性P3 | S | 死にコンタクト再利用を減らす |
| P3-40 | WS アイドル待機のアーキ的オフロード | レイテンシP3 | L | participant streaming(SNS/SQS) / Fargate 常駐。コスト閾値超で着手 |
| P3-41 | イメージマップ / LIFF は当面不要と固定 | UXP3 | S | `line-integration-plan.md` に判断を明記し論点固定（YAGNI） |

---

## 3. デモ当日の推奨構成/運用

### 設定（デモ窓で apply、終了後 revert 可）
- **温め**: line-relay/line-webhook に 4分間隔 warm ping（P0-2）。または provisioned_concurrency=1〜2。**Node は SnapStart 非対応**を前提に。
- **メモリ**: line-relay=1024MB（P1-13）。
- **タイムアウト**: WS open connectTimeout=5〜8s（P1-9）。maxWaitMs は Lambda 45s から逆算し 35s 程度に。
- **同時実行**: line-relay に reserved_concurrent_executions=20〜30（P2-19）。
- **フォールバック push を必ず有効化**（P0-1）— これが無い状態でデモしてはいけない。
- **ローディング**: loadingSeconds=20〜30（P0-3）。
- **監視**: デモ席に CloudWatch ダッシュボード（P2-26）を開いておく。DLQ 深さ・Errors・p95 を注視。

### デモ台本の勘所（映える順）
1. **QR で友だち追加** → 即ウェルカム + quickReply（P0-4）で掴む。
2. **リッチメニュー5タイル**を1つタップ → FAQ 実データ回答（ローディング演出で待ちを演出）。
3. **フリーテキストで漢字短文**（『契約更新』）→ 日本語で正しく返る（P1-5 の見せ場）。
4. **資料送付**（『サンライズ渋谷101の資料を送って』）→ Flex カードが届く（P1-15、クライマックス）。
5. **修繕 Case 起票** → クイックリプライで2タップ承諾（P2-20）→ 受付番号提示。
6. **多言語**（英語/中国語で空室照会）→ URL・受付番号が壊れず届く（P1-6/7）。
7. **エスカレーション**（『担当者と話したい』）→ チャネル中立文言で終端（P1-8）。
8. 各回答後の quickReply で次シナリオへワンタップ遷移（P1-14）。
- 想定外操作（連投・画像送信）でも破綻しない（P1-11/16）ことが安心材料。異常時は司会が「少し時間がかかっています」でフォロー。

---

## 4. テスト実施項目チェックリスト（統合）

凡例: **[自動]**=`aws/tests/chat-regression` 等で自動化推奨（純関数・inbound/outbound の決定的挙動）、**[手動]**=LINE 実機/AWS 注入が必要。

### A. 会話品質
| # | 操作 → 期待結果 | 優先 | 自動/手動 |
|---|---|---|---|
| A1 | Connect 到達不能/0件応答を注入 → 完全無音でなくフォールバック文言が必ず push（元言語翻訳込み） | P0 | [手動]注入 |
| A2 | 新規セッションで初回送信 → 直後にローディング表示、回答到達で消える | P0 | [手動] |
| A3 | ツール実行質問 → 「お待ちください」は1ターン1つ、進捗の複数バブル乱立なし、実回答は必ず届く | P2 | [自動]dedup + [手動] |
| A4 | 5000字超の回答を誘発 → 400 欠落せず段落分割で全文届く | P2 | [自動]分割ロジック |

### B. 多言語
| # | 操作 → 期待結果 | 優先 | 自動/手動 |
|---|---|---|---|
| B1 | **detectLang 純関数**（ja/en/zh/ko/繁体/漢字のみ/混在/数字/絵文字）→ 各期待コード。特に「漢字のみ→ja」「繁体→zh-TW」「混在→顧客言語」回帰固定 | P1 | **[自動]必須** |
| B2 | 漢字のみ『契約更新』『3万円で』→ 日本語で応答（zh 誤判定しない） | P1 | [自動] |
| B3 | 中国語開始→部屋番号『101』/相槌『好的』→ session 言語(zh)維持、en に戻らない | P1 | [自動]lang永続化 |
| B4 | zh/ko で資料送付 → materialUrl が壊れずクリック可能 | P1 | [自動]マスク + [手動] |
| B5 | zh で Case 起票 → 受付番号が ReceiptNumber__c と完全一致（全角化・分割なし） | P1 | [手動] |
| B6 | 英語でエスカレーション → 終端文言が英語で届く（日本語混在なし） | P1 | [自動]後段ガード |
| B7 | Translate を失敗注入 → 無言落ちせず原文フォールバック + ログ | P1 | [手動]注入 |
| B8 | 簡体/英/韓 正常系（空室照会・FAQ）→ 各言語一貫で実データ返る | P0-P1 | [自動]scenarios |
| B9 | 繁体字入力 → 繁体字で応答 | P2 | [自動] |
| B10 | 混在文『请问 サンライズ渋谷 有空房吗』→ zh 判定 | P2 | [自動] |

### C. 信頼性
| # | 操作 → 期待結果 | 優先 | 自動/手動 |
|---|---|---|---|
| C1 | 新規/継続ターン正常系 → 新規は StartChatContact 1回、継続は contactId 再利用、greeting は push されない | P0 | [自動]+[手動] |
| C2 | relay 内で StartChatContact/翻訳/WS 例外注入 → フォールバック push が届く、CloudWatch/DLQ に記録 | P0 | [手動]注入 |
| C3 | 死んだ継続コンタクト → retry-on-empty で新規1回、なお0件ならフォールバック push | P0 | [手動] |
| C4 | 200ms 間隔で2連投 → StartChatContact 1回のみ、順序保持、孤児コンタクトなし | P1 | [手動] |
| C5 | 同一 webhookEventId 2回配信 → 2回目スキップ、二重回答・二重 Case なし | P1 | [自動]冪等 + [手動] |
| C6 | LINE push を 429(Retry-After)/一時500 モック → バックオフ最大2-3回で配信 | P1 | [自動]モック |
| C7 | WS が open もエラーも返さない注入 → connectTimeout で見切り→新規1回→失敗ならフォールバック、45s ハングしない | P1 | [手動]注入 |
| C8 | 遅いツール(~25-30s) → maxWait/quiet 窓内で取りこぼさず push | P2 | [手動] |

### D. セキュリティ
| # | 操作 → 期待結果 | 優先 | 自動/手動 |
|---|---|---|---|
| D1 | 正しい署名の POST → 200、text 分だけ relay invoke、ログに本文なし・userId は ***xxxx | P0 | [自動] |
| D2 | 署名欠落/空/別鍵/1バイト改竄 → 401 invalid-signature、worker 未 invoke、長さ不一致でも throw しない | P0 | [自動] |
| D3 | 署名正・不正JSON/events欠落/非text → 200 かつ invoke 0件、例外にならない | P1 | [自動] |
| D4 | 1ユーザーから数十通連投 → スロットルで超過分処理せず（上限通知1回）、StartChatContact 制限、account 枠を食い潰さない | P1 | [手動]負荷 |
| D5 | ログ確認 → 本文・token・生 lineUserId が出ない | P0 | [自動]+[手動] |
| D6 | CTR/コンタクト属性 → lineUserId 平文が残らない（HMAC 化後） | P2 | [手動] |
| D7 | unfollow 後 → deleteSession でセッション即削除 | P2 | [手動] |
| D8 | IAM 許可外操作（DeleteItem/StartOutboundVoiceContact/PutSecretValue 等）→ AccessDenied | P1 | [自動]境界 |
| D9 | channelSecret ローテ後、旧鍵署名 → キャッシュTTL(10分)後 401、新鍵 200 | P2 | [手動] |

### E. レイテンシ・コスト
| # | 操作 → 期待結果 | 優先 | 自動/手動 |
|---|---|---|---|
| E1 | 全 line-* を冷やして初回送信 → Init Duration/初回 push 到達を計測、warm 効果の基準化 | P0 | [手動]計測 |
| E2 | warm ping 導入後10分放置→1通 → 初回でも warm 相当、`{warmup:true}` は runChatTurn 呼ばず StartChatContact なし | P0 | [手動] |
| E3 | relay 失敗注入 → DLQ に入りアラーム発火、無言で消えない | P1 | [手動] |
| E4 | FAQ 1ターンの Billed Duration ≈ AI思考+quietMs、適応化後は短縮 | P2 | [手動]計測 |
| E5 | relay を5〜15本同時起動 → reserved 上限で頭打ち、account 枠を守る | P2 | [手動]負荷 |
| E6 | 多言語1通の Translate 回数（受信1+返信数）計測、ja/en は0回 | P2 | [手動]計測 |

### F. UX・リッチメニュー
| # | 操作 → 期待結果 | 優先 | 自動/手動 |
|---|---|---|---|
| F1 | 別アカウントで友だち追加 → ウェルカム+quickReply が Connect 経由せず数百ms で届く | P0 | [手動] |
| F2 | 追加後リッチメニュー自動表示、chatBarText『メニュー』、画像1MB以内で正常描画 | P0 | [手動] |
| F3 | 5タイルを順にタップ → 各定型文送信→対応実データ回答、タップ領域と見た目が一致 | P0 | [手動] |
| F4 | 回答直後の quickReply をタップ → 締めメッセージの後にボタン、最後の1通のみに付与 | P1 | [手動] |
| F5 | 資料リンク要求 → Flex カード + ボタンから /u/:id が開く | P1 | [手動] |
| F6 | 画像・スタンプ送信 → 受領 acknowledgment(+quickReply)、500/重複起動なし | P2 | [自動]parse + [手動] |
| F7 | メニュー連続タップ(3-4連打) → 逐次処理・取り違えなし、締めは最後1回に集約 | P2 | [手動] |
| F8 | (実装後) 入居者⇔仲介タブ切替 → richmenuswitch で即切替、仲介シナリオ発火 | P2 | [手動] |

### G. 回帰（既存ハーネスで固定すべき）
- **[自動]** detectLang 全パターン（B1）、フィラー/進捗 dedup（A3）、URL/受付番号マスク（B4）、en 後段ガード（B6）、冪等スキップ（C5）、署名検証（D1-D3）、IAM 境界（D8）、長文分割（A4）、非text parse（F6）、warm 分岐（E2）。
- **[手動]** 実機 LINE 表示（Flex/quickReply/ローディング/リッチメニュー）、AWS 障害注入（C2/C3/C7、E3）、負荷（D4/E5）、計測（E1/E4/E6）。

---

## 5. 網羅性チェック（6次元で扱えていない残リスク）

1. **Salesforce 側の整合・冪等性**: Case 二重起票の抑止は LINE/冪等層で語られるが、SF 側（Apex Trigger の重複 Case ガード、send-doc の materialUrl 生成の実データ一致、ReceiptNumber 採番の一意性）のテストが本レビューに無い。バックエンド真値の検証が薄い。
2. **Connect コンタクトフロー本体のバージョン管理・回帰**: JSON 編集(P1-8)後の import で他分岐が壊れないかの回帰、export 差分レビュー手順が未整備。フロー変更の CI が無い。
3. **AI 応答の内容品質（ハルシネーション・実データ逸脱）**: 6次元は「間・言語・配送」に集中し、AI が誤った家賃/空室/規約を答える事故（KB 検索精度、プロンプト遵守）を扱っていない。デモで最も信頼を損なうのは「もっともらしい誤答」。
4. **LINE 公式アカウント運用制約**: Push メッセージの**月間無料通数上限**とデモ連投時の課金/上限到達、`multicast/broadcast` 制限、応答モード設定、Messaging API のレート（push は毎秒制限あり）— コスト次元は AWS 側のみでこれらが漏れている。
5. **Webhook 到達性・LINE Platform 側障害**: LINE Platform の webhook 遅延/障害、公式アカウント検証済みステータス切れ、証明書。自前 Lambda の外の依存が未検討。
6. **アクセシビリティ / 表示互換**: 絵文字・機種依存文字、iOS/Android の Flex レンダリング差、ダークモード、文字サイズ設定での崩れ。
7. **データ保持・法令の全体像**: 保持期間ポリシー全体（CTR/Kinesis/S3/DynamoDB/CloudWatch ログの一貫した TTL 設計）、越境データ移転（Translate/Bedrock リージョン）、同意取得フロー（友だち追加時の利用規約提示）が体系化されていない。
8. **障害時の人手フォールバック（有人）**: エスカレーションが「後で連絡」で終端する設計だが、実際に担当者が LINE で返信する運用導線（オペレーター UI、SLA、通知）が PoC に無い。
9. **リリース/ロールバック手順**: keep-warm・provisioned・memory・reserved concurrency をデモ窓だけ apply→revert する運用の手順化と、失敗時の即時ロールバックが未整備。
10. **負荷試験の定量基準**: 「バースト」「連投」の期待は定性的で、目標 RPS・同時ユーザー数・p95 SLO・コスト上限の数値が未定義。合否判定の閾値が無い。

---

**実装順の推奨**: P0-1（フォールバック push）→ P0-2/3/4（温め・ローディング・ウェルカム）を最優先。次に P1-5（言語判定、TDD 純関数から）と P1-10/11（冪等+ロック、DynamoDB 基盤まとめて）、P1-12（DLQ、P0-1 の後）。UX 系 P1-14/15（quickReply/Flex）はデモ映えの本命として並行。相反・依存は各項目の「依存」注記を参照（特に P0-1→P1-12、P1-8→P1-7）。

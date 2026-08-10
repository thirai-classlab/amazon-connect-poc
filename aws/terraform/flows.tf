# コンタクトフロー(チャット / Q in Connect agentic self-service 入口)
#
# poc-selfservice-entry:
#   ログ有効化 → Amazon Q in Connect(CreateWisdomSession、アシスタント指定)
#   → Get customer input(Lex V2 ボット poc-selfservice-bot / AMAZON.QInConnectIntent。
#     Lex セッション属性 x-amz-lex:q-in-connect:session-arn = $.Wisdom.SessionArn を必ず渡す —
#     渡さないと「Amazon Lex needs active session for Q In Connect」で即エラーになる)
#   → Lex セッション属性 Tool で分岐(Complete → 切断 / Escalate → カテゴリ別キューへ転送)
#   → Escalate 時はさらに Lex セッション属性 category(Escalate ツールの入力パラメータ。
#     Return to Control ツールの入力はセッション属性として Connect に渡る — 公式仕様)で
#     設計書 §3-3 の転送表どおり 5 キューへ振り分け:
#       emergency → 緊急対応 / repair → 修繕班 / contract → 契約班 /
#       accounting → 経理班 / brokerage → 仲介対応 / それ以外・属性なし → BasicQueue
#     ※ category 属性は AI agent の Escalate ツール inputSchema に category(enum)を
#       追加すると渡ってくる(未追加の間は常に BasicQueue = 従来動作)。
#     あわせて reason / category を contact attributes(escalationReason /
#     escalationCategory)へコピーし、エージェント画面・ウィスパーで参照可能にする
#
# 依存(Terraform 管理外・boto3 で構築済み。runbook §2-1 参照):
#   - Lex V2 ボット poc-selfservice-bot(botId: FCXLJXQJRZ / alias: live D0ZBE2JO8B → version 3)
#     * ロケール: ja_JP + en_US 両方有効(Connect はコンタクト言語未設定だと en_US で呼ぶため両方必須)
#     * 実行ロール: poc-selfservice-lex-role(wisdom 権限。SLR は Lex が自動権限付与せず失敗した)
#     * Lex V2 の bot association は aws_connect_bot_association 非対応(V1 のみ)のため
#       connect associate-bot(boto3)で関連付け済み
#   - Q in Connect アシスタント 39192a4e-2f38-436a-b26d-9c5733915323(デフォルト self-service
#     AI エージェント poc-self-service v2)
#   - エスカレーション先キュー: カテゴリ別 5 本は aws_connect_queue.category(Terraform 管理)、
#     BasicQueue はインスタンス既定キュー(Terraform 管理外)。いずれもフロー JSON の規約
#     (公開中フローと同一内容で差分管理)に従い ARN をフロー JSON に直接記載
#
# フロー JSON は aws/connect/poc-selfservice-entry.json(= 公開中フローの内容と同一で
# 差分管理する。ARN 等は本 PoC インスタンス固定値)。

resource "aws_connect_contact_flow" "selfservice_entry" {
  instance_id = aws_connect_instance.poc.id
  name        = "poc-selfservice-entry"
  description = "Q in Connect AI エージェント(agentic self-service)チャット入口フロー。Escalate 時は category 属性で §3-3 のカテゴリ別キューへ有人転送(属性なしは BasicQueue)"
  type        = "CONTACT_FLOW"
  content     = file("${path.module}/../connect/poc-selfservice-entry.json")
}

# poc-voice-entry(音声専用入口フロー — チャット入口と完全分離。Phase 2 先行検証):
#   チャット入口(poc-selfservice-entry)と同一の QiC ルーティングに、音声チャネル必須の
#   2 アクションを先頭へ追加したもの:
#   1. UpdateContactTextToSpeechVoice(Kazuha / Neural)— フロー内の全 TTS(Lex ボット
#      応答含む。flow action 公式仕様)を日本語ニューラルボイスにする。未設定だと
#      既定 Joanna(en-US)で日本語が読めない
#   2. UpdateContactData(LanguageCode: ja-JP)— コンサ Set voice の「Set language
#      attribute」相当。Lex V2 は非 en-US ボイスでこれが無いと Get customer input が
#      エラーになる(公式)。これで Connect が Lex を ja_JP ロケールで呼び、日本語 ASR になる
#   Lex ボット / alias / AI エージェントはチャットと共用・無変更(agentic self-service は
#   音声・チャット同一 AI agent が公式構成)。
#   電話番号 +1 402-810-7536(PhoneNumberId 52f1f8c9-…)は Terraform 管理外のため、
#   本フローへの紐付けは connect associate-phone-number-contact-flow(API)で実施
#   (aws_connect_phone_number を import すると destroy 時に番号 release リスクがあるため不採用)
#
#   発信者番号の配線(Phase 1.5): CreateWisdomSession 直後に InvokeLambdaFunction
#   (qic-session-data)を挿入し、$.CustomerEndpoint.Address を Q in Connect セッションデータ
#   (UpdateSessionData / namespace=Custom / key=callerPhoneNumber)へ登録する。
#   AI プロンプト(poc-self-service-orchestration-claude)が {{$.Custom.callerPhoneNumber}} で
#   参照し、identify ツールの入力に使う(公式仕様: adminguide/ai-agent-session.html)。
#   Lambda の失敗・スキップ時も Lex へ進む(番号なし = チャットと同じ応対にフォールバック)
resource "aws_connect_contact_flow" "voice_entry" {
  instance_id = aws_connect_instance.poc.id
  name        = "poc-voice-entry"
  description = "agentic voice(音声)入口フロー。Kazuha Neural + ja-JP 言語属性を設定し、発信者番号を QiC セッションデータへ登録して AI エージェントに接続。Escalate 時はチャットと同一のカテゴリ別キュー転送"
  type        = "CONTACT_FLOW"
  content     = file("${path.module}/../connect/poc-voice-entry.json")

  # フロー内の Lambda 参照は関連付け済みであることが保存時に検証される
  depends_on = [aws_connect_lambda_function_association.qic_session_data]
}

# poc-voice-broker-entry(仲介業者向け・物確専用の音声入口フロー):
#   poc-voice-entry と同構成(Kazuha Neural / ja-JP / qic-session-data / QiC /
#   Lex / Escalate カテゴリ分岐)をベースに、仲介専用ダイヤル向けの差分 3 点のみ:
#   1. 挨拶 TTS: 「お電話ありがとうございます。物件確認専用ダイヤルです。
#      ご確認されたい物件名をお話しください。」
#   2. コンタクト属性 channelMode=broker を CreateWisdomSession 前に設定
#      (将来の分析・AI 仲介モード特化用タグ。qic-session-data Lambda は
#      callerPhoneNumber 固定実装のためセッションデータへは渡さない —
#      Lambda コード変更が必要になるため凍結方針に従いフロー属性のみ)
#   3. Escalate の既定キュー(カテゴリ不明・属性なし)は BasicQueue ではなく
#      仲介対応キュー(仲介専用ダイヤルのため)。カテゴリ明示時は §3-3 どおり
#   Lex ボット / alias / AI エージェントは入居者用と共用・無変更(凍結中)。
#   仲介専用番号は Terraform 管理外のため、本フローへの紐付けは
#   connect associate-phone-number-contact-flow(API)で実施(release リスク回避)
resource "aws_connect_contact_flow" "voice_broker_entry" {
  instance_id = aws_connect_instance.poc.id
  name        = "poc-voice-broker-entry"
  description = "仲介業者向け(物確専用)音声入口フロー。poc-voice-entry と同構成に channelMode=broker 属性を付与し、Escalate のカテゴリ不明時は仲介対応キューへ転送"
  type        = "CONTACT_FLOW"
  content     = file("${path.module}/../connect/poc-voice-broker-entry.json")

  # フロー内の Lambda 参照は関連付け済みであることが保存時に検証される
  depends_on = [aws_connect_lambda_function_association.qic_session_data]
}

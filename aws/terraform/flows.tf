# コンタクトフロー(チャット / Q in Connect agentic self-service 入口)
#
# poc-selfservice-entry:
#   ログ有効化 → Amazon Q in Connect(CreateWisdomSession、アシスタント指定)
#   → Get customer input(Lex V2 ボット poc-selfservice-bot / AMAZON.QInConnectIntent。
#     Lex セッション属性 x-amz-lex:q-in-connect:session-arn = $.Wisdom.SessionArn を必ず渡す —
#     渡さないと「Amazon Lex needs active session for Q In Connect」で即エラーになる)
#   → Lex セッション属性 Tool で分岐(Complete → 切断 / Escalate → BasicQueue へ転送)
#
# 依存(Terraform 管理外・boto3 で構築済み。runbook §2-1 参照):
#   - Lex V2 ボット poc-selfservice-bot(botId: FCXLJXQJRZ / alias: live D0ZBE2JO8B → version 3)
#     * ロケール: ja_JP + en_US 両方有効(Connect はコンタクト言語未設定だと en_US で呼ぶため両方必須)
#     * 実行ロール: poc-selfservice-lex-role(wisdom 権限。SLR は Lex が自動権限付与せず失敗した)
#     * Lex V2 の bot association は aws_connect_bot_association 非対応(V1 のみ)のため
#       connect associate-bot(boto3)で関連付け済み
#   - Q in Connect アシスタント 39192a4e-2f38-436a-b26d-9c5733915323(デフォルト self-service
#     AI エージェント poc-self-service v2)
#   - エスカレーション先キュー: BasicQueue(インスタンス既定キュー。Terraform 管理外のため
#     ARN をフロー JSON に直接記載)
#
# フロー JSON は aws/connect/poc-selfservice-entry.json(= 公開中フローの内容と同一で
# 差分管理する。ARN 等は本 PoC インスタンス固定値)。

resource "aws_connect_contact_flow" "selfservice_entry" {
  instance_id = aws_connect_instance.poc.id
  name        = "poc-selfservice-entry"
  description = "Q in Connect AI エージェント(agentic self-service)チャット入口フロー。Escalate 時は BasicQueue へ有人転送"
  type        = "CONTACT_FLOW"
  content     = file("${path.module}/../connect/poc-selfservice-entry.json")
}

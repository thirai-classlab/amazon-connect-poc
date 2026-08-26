/**
 * LINE ↔ Amazon Connect チャットのセッション対応表(DynamoDB)。
 *
 * line-webhook が新規/継続の判定に、line-relay が Connect からの出力(contactId)を
 * LINE 利用者(lineUserId)へ戻すために使う。
 *
 * テーブル設計(terraform aws/terraform/line.tf):
 *   - hash key: lineUserId (S)
 *   - TTL 属性: expiresAt(エポック秒)。無操作セッションは自動失効する
 *
 * doc は @aws-sdk/lib-dynamodb の DynamoDBDocument 互換オブジェクト。テストでは fake を注入する。
 */

let defaultDoc = null;

/** 既定の DynamoDBDocument を lazy に生成する(ランタイム同梱 SDK v3) */
async function resolveDefaultDoc() {
  if (defaultDoc) return defaultDoc;
  const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
  const { DynamoDBDocument } = await import("@aws-sdk/lib-dynamodb");
  defaultDoc = DynamoDBDocument.from(new DynamoDBClient({}));
  return defaultDoc;
}

/**
 * セッションストアを生成する。
 *
 * @param {{ doc?: object, tableName: string }} params doc 未指定時は既定の DynamoDBDocument を lazy 生成
 */
export function createSessionStore({ doc, tableName } = {}) {
  if (!tableName) throw new Error("createSessionStore: tableName が必要です");
  const getDoc = async () => doc ?? (await resolveDefaultDoc());

  return {
    /**
     * セッションを保存(upsert)。
     * @param {{ lineUserId: string, contactId: string, participantToken?: string, connectionToken: string, expiresAt: number }} item
     */
    async putSession(item) {
      const client = await getDoc();
      await client.put({ TableName: tableName, Item: { ...item } });
    },

    /** lineUserId でセッションを引く(無ければ null) */
    async getSessionByUserId(lineUserId) {
      const client = await getDoc();
      const result = await client.get({ TableName: tableName, Key: { lineUserId } });
      return result?.Item ?? null;
    },

    /** セッションを削除する(終了/タイムアウト時) */
    async deleteSession(lineUserId) {
      const client = await getDoc();
      await client.delete({ TableName: tableName, Key: { lineUserId } });
    },
  };
}

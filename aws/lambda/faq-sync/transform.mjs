/**
 * Faq__c レコード → KB ドキュメント(S3 用 Markdown)整形。
 *
 * 副作用のない純関数のみを置くモジュール。I/O(Salesforce / S3)は index.mjs 側。
 */

const KB_KEY_PREFIX = "faq/";
const DEFAULT_CATEGORY = "未分類";
const DEFAULT_AUDIENCE = "共通";
const MARKDOWN_CONTENT_TYPE = "text/markdown; charset=utf-8";

/**
 * 1 件の Faq__c レコードを KB ドキュメントに整形する。
 *
 * @param {object} record Faq__c レコード(Id / Category__c / Question__c / Answer__c / Audience__c / LastModifiedDate)
 * @returns {{ key: string, content: string, contentType: string }}
 * @throws {Error} 必須フィールド(Id / Question__c / Answer__c)欠落時
 */
export function toKbDocument(record) {
  if (!record || typeof record !== "object") {
    throw new TypeError("record must be an object");
  }
  if (!record.Id) {
    throw new Error("Faq__c record is missing required field: Id");
  }
  if (!record.Question__c) {
    throw new Error(`Faq__c ${record.Id} is missing required field: Question__c`);
  }
  if (!record.Answer__c) {
    throw new Error(`Faq__c ${record.Id} is missing required field: Answer__c`);
  }

  const category = record.Category__c || DEFAULT_CATEGORY;
  const audience = record.Audience__c || DEFAULT_AUDIENCE;
  const updatedAt = record.LastModifiedDate || "";

  const content = [
    "---",
    `id: ${record.Id}`,
    `category: ${category}`,
    `audience: ${audience}`,
    `updatedAt: ${updatedAt}`,
    "---",
    "",
    `# Q. ${record.Question__c}`,
    "",
    record.Answer__c,
    "",
  ].join("\n");

  return {
    key: `${KB_KEY_PREFIX}${record.Id}.md`,
    content,
    contentType: MARKDOWN_CONTENT_TYPE,
  };
}

/**
 * Faq__c レコード配列を KB ドキュメント配列へ変換する。
 *
 * - 非公開(IsPublished__c falsy)は静かに除外(仕様: 公開のみ同期)
 * - 必須フィールド欠落は skipped に理由付きで収集し、バッチ全体は続行する
 *
 * @param {object[]} records
 * @returns {{ documents: Array<{key: string, content: string, contentType: string}>, skipped: Array<{id: string|null, reason: string}> }}
 */
export function faqRecordsToKbDocuments(records) {
  if (!Array.isArray(records)) {
    throw new TypeError("records must be an array");
  }

  return records.reduce(
    (acc, record) => {
      if (!record?.IsPublished__c) {
        return acc;
      }
      try {
        return {
          ...acc,
          documents: [...acc.documents, toKbDocument(record)],
        };
      } catch (error) {
        return {
          ...acc,
          skipped: [
            ...acc.skipped,
            { id: record?.Id ?? null, reason: error.message },
          ],
        };
      }
    },
    { documents: [], skipped: [] },
  );
}

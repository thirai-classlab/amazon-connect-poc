/**
 * transform.mjs の単体テスト(node:test)
 *
 * 実行: node --test aws/lambda/faq-sync/
 *
 * Faq__c レコード → KB ドキュメント(S3 に置くプレーンテキスト)整形の純関数を検証する。
 * Q in Connect の KB インポート対象は .pdf/.txt/.docx/.html のみのため、
 * 出力キーは faq/<Id>.txt(text/plain)であること。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { toKbDocument, faqRecordsToKbDocuments } from "./transform.mjs";

const PUBLISHED_RECORD = {
  Id: "a00XX0000001AbCdE",
  Category__c: "契約",
  Question__c: "更新料はいくらですか?",
  Answer__c: "新賃料の 1 ヶ月分です。",
  Audience__c: "入居者",
  IsPublished__c: true,
  LastModifiedDate: "2026-08-01T12:34:56.000+0000",
};

describe("toKbDocument", () => {
  test("公開レコードを faq/<Id>.txt キーのプレーンテキストドキュメントに整形する", () => {
    // Arrange
    const record = PUBLISHED_RECORD;

    // Act
    const doc = toKbDocument(record);

    // Assert
    assert.equal(doc.key, "faq/a00XX0000001AbCdE.txt");
    assert.equal(doc.contentType, "text/plain; charset=utf-8");
    assert.match(doc.content, /^---\n/, "frontmatter で始まる");
    assert.match(doc.content, /id: a00XX0000001AbCdE/);
    assert.match(doc.content, /category: 契約/);
    assert.match(doc.content, /audience: 入居者/);
    assert.match(doc.content, /updatedAt: 2026-08-01T12:34:56\.000\+0000/);
    assert.match(doc.content, /# Q\. 更新料はいくらですか?/);
    assert.match(doc.content, /新賃料の 1 ヶ月分です。/);
  });

  test("カテゴリ・対象が未設定でもプレースホルダで整形できる", () => {
    // Arrange
    const record = {
      ...PUBLISHED_RECORD,
      Category__c: null,
      Audience__c: undefined,
    };

    // Act
    const doc = toKbDocument(record);

    // Assert
    assert.match(doc.content, /category: 未分類/);
    assert.match(doc.content, /audience: 共通/);
  });

  test("Id が無いレコードはエラーになる", () => {
    // Arrange
    const record = { ...PUBLISHED_RECORD, Id: undefined };

    // Act & Assert
    assert.throws(() => toKbDocument(record), /Id/);
  });

  test("質問または回答が無いレコードはエラーになる", () => {
    // Arrange
    const noQuestion = { ...PUBLISHED_RECORD, Question__c: "" };
    const noAnswer = { ...PUBLISHED_RECORD, Answer__c: null };

    // Act & Assert
    assert.throws(() => toKbDocument(noQuestion), /Question__c/);
    assert.throws(() => toKbDocument(noAnswer), /Answer__c/);
  });
});

describe("faqRecordsToKbDocuments", () => {
  test("公開済みレコードのみドキュメント化し、非公開は除外する", () => {
    // Arrange
    const records = [
      PUBLISHED_RECORD,
      { ...PUBLISHED_RECORD, Id: "a00XX0000002AbCdE", IsPublished__c: false },
    ];

    // Act
    const result = faqRecordsToKbDocuments(records);

    // Assert
    assert.equal(result.documents.length, 1);
    assert.equal(result.documents[0].key, "faq/a00XX0000001AbCdE.txt");
    assert.equal(result.skipped.length, 0, "非公開はエラーではなく静かに除外");
  });

  test("不正レコードは skipped に理由付きで収集し、他レコードは処理を続行する", () => {
    // Arrange
    const records = [
      PUBLISHED_RECORD,
      { ...PUBLISHED_RECORD, Id: "a00XX0000003AbCdE", Answer__c: "" },
    ];

    // Act
    const result = faqRecordsToKbDocuments(records);

    // Assert
    assert.equal(result.documents.length, 1);
    assert.equal(result.skipped.length, 1);
    assert.equal(result.skipped[0].id, "a00XX0000003AbCdE");
    assert.match(result.skipped[0].reason, /Answer__c/);
  });

  test("空配列は空の結果を返す", () => {
    // Act
    const result = faqRecordsToKbDocuments([]);

    // Assert
    assert.deepEqual(result, { documents: [], skipped: [] });
  });

  test("配列以外の入力はエラーになる", () => {
    // Act & Assert
    assert.throws(() => faqRecordsToKbDocuments(null), TypeError);
    assert.throws(() => faqRecordsToKbDocuments("not-an-array"), TypeError);
  });
});

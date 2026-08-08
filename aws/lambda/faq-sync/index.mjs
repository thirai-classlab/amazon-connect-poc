/**
 * faq-sync Lambda: Salesforce Faq__c → S3 KB バケット同期。
 *
 * EventBridge スケジュール(1 日 1 回)で起動し、
 *   1. Secrets Manager から Salesforce JWT シークレットを取得
 *   2. JWT Bearer フローでアクセストークンを取得(../shared/salesforce-auth.mjs)
 *   3. Faq__c(公開のみ)を SOQL で取得
 *   4. transform.mjs の純関数でプレーンテキスト(faq/<Id>.txt)ドキュメントへ整形
 *   5. S3(faq/ プレフィックス)へ書き込み・生成キー集合に無いオブジェクト(旧 .md 含む)を掃除
 *
 * 必要な環境変数: SALESFORCE_SECRET_ARN / KB_BUCKET_NAME
 * 依存 SDK は Lambda ランタイム(nodejs22.x)同梱の AWS SDK v3 のみ。
 */
import {
  S3Client,
  PutObjectCommand,
  ListObjectsV2Command,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import {
  SecretsManagerClient,
  GetSecretValueCommand,
} from "@aws-sdk/client-secrets-manager";

import { getSalesforceAccessToken } from "../shared/salesforce-auth.mjs";
import { faqRecordsToKbDocuments } from "./transform.mjs";

const SF_API_VERSION = "v62.0";
const KB_PREFIX = "faq/";
const FAQ_SOQL =
  "SELECT Id, Category__c, Question__c, Answer__c, Audience__c, IsPublished__c, LastModifiedDate " +
  "FROM Faq__c WHERE IsPublished__c = true";

const s3 = new S3Client({});
const secretsManager = new SecretsManagerClient({});

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

async function fetchSecret(secretArn) {
  const { SecretString } = await secretsManager.send(
    new GetSecretValueCommand({ SecretId: secretArn }),
  );
  if (!SecretString) {
    throw new Error("Salesforce JWT secret has no SecretString value");
  }
  return JSON.parse(SecretString);
}

async function queryFaqRecords({ accessToken, instanceUrl }) {
  const records = [];
  let url = `${instanceUrl}/services/data/${SF_API_VERSION}/query?q=${encodeURIComponent(FAQ_SOQL)}`;

  while (url) {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Faq__c query failed (${response.status}): ${body}`);
    }
    const page = await response.json();
    records.push(...(page.records ?? []));
    url = page.nextRecordsUrl ? `${instanceUrl}${page.nextRecordsUrl}` : null;
  }
  return records;
}

async function listExistingKeys(bucket) {
  const keys = [];
  let continuationToken;
  do {
    const page = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: KB_PREFIX,
        ContinuationToken: continuationToken,
      }),
    );
    keys.push(...(page.Contents ?? []).map((object) => object.Key));
    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (continuationToken);
  return keys;
}

async function syncDocuments(bucket, documents) {
  for (const doc of documents) {
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: doc.key,
        Body: doc.content,
        ContentType: doc.contentType,
      }),
    );
  }
}

async function deleteStaleObjects(bucket, existingKeys, currentKeys) {
  const current = new Set(currentKeys);
  const staleKeys = existingKeys.filter((key) => !current.has(key));
  for (const key of staleKeys) {
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }
  return staleKeys.length;
}

export const handler = async () => {
  const secretArn = requireEnv("SALESFORCE_SECRET_ARN");
  const bucket = requireEnv("KB_BUCKET_NAME");

  const secret = await fetchSecret(secretArn);
  const session = await getSalesforceAccessToken(secret);
  const records = await queryFaqRecords(session);

  const { documents, skipped } = faqRecordsToKbDocuments(records);
  if (skipped.length > 0) {
    console.warn("Skipped invalid Faq__c records:", JSON.stringify(skipped));
  }

  const existingKeys = await listExistingKeys(bucket);
  await syncDocuments(bucket, documents);
  const deletedCount = await deleteStaleObjects(
    bucket,
    existingKeys,
    documents.map((doc) => doc.key),
  );

  const result = {
    fetched: records.length,
    synced: documents.length,
    skipped: skipped.length,
    deleted: deletedCount,
  };
  console.log("faq-sync completed:", JSON.stringify(result));
  return result;
};

/**
 * AWS SESv2(@aws-sdk/client-sesv2)クライアント。
 *
 * send-doc が資料表示ページの URL(materialUrl)を宛先メールへ実送信するために
 * SendEmail を呼ぶ。送信元(FromEmailAddress)は env SES_SENDER、任意で
 * ConfigurationSetName(env SES_CONFIGURATION_SET)を指定する(呼び出し側 tools.mjs が組み立てる)。
 *
 * AWS SDK(@aws-sdk/client-sesv2)は qconnect-client.mjs と同方針で、
 * Lambda ランタイム(nodejs22.x)同梱の SDK v3 を動的 import で使う(bundle 不要・リージョンは
 * 実行環境の AWS_REGION から解決)。テストでは tools.mjs の deps.sendEmail に
 * モックを注入するため、この既定実装は呼ばれない(グローバル汚染しない)。
 */

let sesClient = null;

/**
 * SendEmail を送出する既定実装(コンテナ生存中はクライアントを再利用)。
 *
 * @param {object} input SendEmailCommand の入力
 *   (FromEmailAddress / Destination / Content / ConfigurationSetName など)
 * @returns {Promise<object>} SendEmail の応答
 */
export async function defaultSendEmail(input) {
  const sdk = await import("@aws-sdk/client-sesv2");
  sesClient ??= new sdk.SESv2Client({});
  return sesClient.send(new sdk.SendEmailCommand(input));
}

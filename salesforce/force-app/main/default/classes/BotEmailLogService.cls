/**
 * /bot/log-email — 資料メール送信ログサービス
 * send-doc の SES 送信成功時に Lambda(mcp-server)から best-effort で呼ばれ、
 * 送信内容を EmailLog__c に 1 件記録する。デモの「メールボックス」表示(demo-data-api /data/emails)の元データ。
 * 記録は補助的なため、各項目は BotParams.optString で寛容に受け取る(欠落しても起票を止めない)。
 */
public with sharing class BotEmailLogService {
    public static Map<String, Object> logEmail(Map<String, Object> params) {
        EmailLog__c log = new EmailLog__c(
            To__c = BotParams.optString(params, 'to'),
            Subject__c = BotParams.optString(params, 'subject'),
            MaterialUrl__c = BotParams.optString(params, 'materialUrl'),
            PropertyName__c = BotParams.optString(params, 'propertyName'),
            Status__c = BotParams.optString(params, 'status'),
            SentAt__c = resolveSentAt(BotParams.optString(params, 'sentAt'))
        );
        insert log;
        return new Map<String, Object>{
            'logged' => true,
            'id' => log.Id
        };
    }

    /** sentAt(ISO8601)を採用。省略・解釈不能なら送信時刻として System.now() を使う */
    private static Datetime resolveSentAt(String raw) {
        if (raw == null) {
            return System.now();
        }
        try {
            return (Datetime) JSON.deserialize('"' + raw + '"', Datetime.class);
        } catch (Exception e) {
            return System.now();
        }
    }
}

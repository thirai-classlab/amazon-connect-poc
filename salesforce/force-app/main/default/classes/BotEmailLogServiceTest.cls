/**
 * BotEmailLogService のテスト
 * /bot/log-email — 資料メール送信ログ(EmailLog__c)の 1 件 insert
 */
@IsTest
private class BotEmailLogServiceTest {
    @IsTest
    static void logEmailInsertsRecordWithAllFields() {
        Datetime sentAt = Datetime.newInstanceGmt(2026, 8, 18, 1, 0, 0);
        Map<String, Object> params = new Map<String, Object>{
            'to' => 'okyakusama@example.com',
            'subject' => '【デモ管理会社】ご依頼の資料のご案内',
            'materialUrl' => 'https://pmc-poc-demo.vercel.app/u/a01XX0000001BBB',
            'propertyName' => 'サンプルコート',
            'status' => 'sent',
            'sentAt' => '2026-08-18T01:00:00Z'
        };

        Test.startTest();
        Map<String, Object> data = BotEmailLogService.logEmail(params);
        Test.stopTest();

        System.assertEquals(true, data.get('logged'), 'logged:true が返ること');
        System.assertNotEquals(null, data.get('id'), '作成した EmailLog の Id が返ること');
        EmailLog__c created = [
            SELECT To__c, Subject__c, MaterialUrl__c, PropertyName__c, Status__c, SentAt__c
            FROM EmailLog__c
            WHERE Id = :(Id) data.get('id')
        ];
        System.assertEquals('okyakusama@example.com', created.To__c, '送信先');
        System.assertEquals('【デモ管理会社】ご依頼の資料のご案内', created.Subject__c, '件名');
        System.assertEquals('https://pmc-poc-demo.vercel.app/u/a01XX0000001BBB', created.MaterialUrl__c, '資料URL');
        System.assertEquals('サンプルコート', created.PropertyName__c, '物件名');
        System.assertEquals('sent', created.Status__c, 'ステータス');
        System.assertEquals(sentAt, created.SentAt__c, '送信日時(明示指定を採用)');
    }

    @IsTest
    static void logEmailWithMinimalParamsDefaultsSentAt() {
        Datetime before = Datetime.now();
        Map<String, Object> params = new Map<String, Object>{
            'to' => 'a@example.com',
            'subject' => '資料のご案内'
        };

        Test.startTest();
        Map<String, Object> data = BotEmailLogService.logEmail(params);
        Test.stopTest();

        System.assertEquals(true, data.get('logged'), '必須最小(to/subject)で logged:true');
        EmailLog__c created = [
            SELECT To__c, Subject__c, SentAt__c
            FROM EmailLog__c
            WHERE Id = :(Id) data.get('id')
        ];
        System.assertEquals('a@example.com', created.To__c, '送信先');
        System.assertEquals('資料のご案内', created.Subject__c, '件名');
        System.assertNotEquals(null, created.SentAt__c, 'sentAt 省略時は System.now() で補完');
        // DateTime 項目は永続化時にミリ秒が切り捨てられるため、秒単位の許容(±2秒)で近傍を確認する
        System.assert(created.SentAt__c >= before.addSeconds(-2), '補完された送信日時は呼び出し時刻の近傍(下限)');
        System.assert(created.SentAt__c <= Datetime.now().addSeconds(2), '補完された送信日時は呼び出し時刻の近傍(上限)');
    }
}

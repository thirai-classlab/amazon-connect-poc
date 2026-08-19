/**
 * BotRestApi のテスト
 * POST /services/apexrest/bot/{action} のディスパッチとエンベロープ { success, data, error }
 */
@IsTest
private class BotRestApiTest {
    private static final String TENANT_MOBILE = '09011112222';
    private static final String TENANT_E164 = '+819011112222';

    @TestSetup
    static void setup() {
        Account ownerAccount = BotTestDataFactory.createOwnerAccount('テストオーナー');
        Property__c property = BotTestDataFactory.createProperty('サンプルレジデンス', 'サンプルレジデンス', ownerAccount.Id);
        Unit__c unit = BotTestDataFactory.createUnit(property.Id, '101', '空室');
        unit.MaisokuUrl__c = 'https://example.com/maisoku/101.pdf';
        update unit;
        BotTestDataFactory.createTenantContact('入居者テスト', TENANT_MOBILE);
    }

    private static Map<String, Object> invokePost(String action, String body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/bot/' + action;
        req.httpMethod = 'POST';
        req.requestBody = Blob.valueOf(body);
        RestContext.request = req;
        RestContext.response = new RestResponse();
        BotRestApi.doPost();
        return (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
    }

    @IsTest
    static void doPostIdentifyReturnsSuccessEnvelope() {
        Test.startTest();
        Map<String, Object> envelope = invokePost('identify', '{ "phoneE164": "' + TENANT_E164 + '" }');
        Test.stopTest();

        System.assertEquals(200, RestContext.response.statusCode, 'HTTP 200');
        System.assertEquals(true, envelope.get('success'), 'success=true');
        System.assertEquals(null, envelope.get('error'), 'error は null');
        Map<String, Object> data = (Map<String, Object>) envelope.get('data');
        System.assertEquals(true, data.get('found'), '入居者が特定されること');
    }

    @IsTest
    static void doPostUnitAvailabilityReturnsUnits() {
        Test.startTest();
        Map<String, Object> envelope = invokePost('unit-availability', '{ "propertyName": "サンプルレジデンス" }');
        Test.stopTest();

        System.assertEquals(true, envelope.get('success'), 'success=true');
        Map<String, Object> data = (Map<String, Object>) envelope.get('data');
        System.assertEquals(1, ((List<Object>) data.get('units')).size(), '部屋一覧が返ること');
    }

    @IsTest
    static void doPostCreateCaseReturnsReceiptNumber() {
        Test.startTest();
        Map<String, Object> envelope = invokePost(
            'create-case',
            '{ "connectContactId": "test-contact-1", "recordType": "修繕", "subject": "REST 経由起票" }'
        );
        Test.stopTest();

        System.assertEquals(true, envelope.get('success'), 'success=true');
        Map<String, Object> data = (Map<String, Object>) envelope.get('data');
        System.assertNotEquals(null, data.get('receiptNumber'), '受付番号が返ること');
        System.assertNotEquals(null, data.get('caseNumber'), 'CaseNumber が返ること');
    }

    @IsTest
    static void doPostSendDocReturnsDocuments() {
        Test.startTest();
        Map<String, Object> envelope = invokePost(
            'send-doc',
            '{ "propertyName": "サンプルレジデンス", "roomNumber": "101" }'
        );
        Test.stopTest();

        System.assertEquals(true, envelope.get('success'), 'success=true');
        Map<String, Object> data = (Map<String, Object>) envelope.get('data');
        System.assertEquals(1, ((List<Object>) data.get('documents')).size(), 'マイソクが返ること');
    }

    @IsTest
    static void doPostRentStatusWithoutContactIdReturns400() {
        Test.startTest();
        Map<String, Object> envelope = invokePost('rent-status', '{}');
        Test.stopTest();

        System.assertEquals(400, RestContext.response.statusCode, 'contactId 未指定は 400(特定済み顧客専用)');
        System.assertEquals(false, envelope.get('success'), 'success=false');
        System.assert(String.valueOf(envelope.get('error')).contains('contactId'), 'エラーメッセージ: ' + envelope.get('error'));
    }

    @IsTest
    static void doPostRentStatusReturnsInvoices() {
        Contact tenant = [SELECT Id FROM Contact WHERE LastName = '入居者テスト' LIMIT 1];
        Unit__c unit = [SELECT Id FROM Unit__c LIMIT 1];
        LeaseContract__c lease = BotTestDataFactory.createLease(tenant.Id, unit.Id, '契約中');
        BotTestDataFactory.createInvoice(lease.Id, '2026-02', '未入金');

        Test.startTest();
        Map<String, Object> envelope = invokePost(
            'rent-status',
            '{ "contactId": "' + tenant.Id + '", "billingMonth": "2026-02" }'
        );
        Test.stopTest();

        System.assertEquals(true, envelope.get('success'), 'success=true');
        Map<String, Object> data = (Map<String, Object>) envelope.get('data');
        System.assertEquals(true, data.get('found'), '請求が見つかること');
        System.assertEquals(1, ((List<Object>) data.get('invoices')).size(), '請求 1 件');
    }

    @IsTest
    static void doPostPropertyRuleReturnsRules() {
        Property__c property = [SELECT Id FROM Property__c LIMIT 1];
        BotTestDataFactory.createPropertyRule(property.Id, 'ゴミ出しルール', 'ゴミ出し', '可燃ごみは指定袋で出してください。', '可燃: 月木');

        Test.startTest();
        Map<String, Object> envelope = invokePost('property-rule', '{ "propertyId": "' + property.Id + '" }');
        Test.stopTest();

        System.assertEquals(true, envelope.get('success'), 'success=true');
        Map<String, Object> data = (Map<String, Object>) envelope.get('data');
        System.assertEquals(1, ((List<Object>) data.get('rules')).size(), 'ルールが返ること');
    }

    @IsTest
    static void doPostViewingSlotsReturnsDays() {
        Unit__c unit = [SELECT Id FROM Unit__c LIMIT 1];
        Date target = Date.today().addDays(10);
        String dateParam = Datetime.newInstanceGmt(target, Time.newInstance(0, 0, 0, 0)).formatGmt('yyyy-MM-dd');

        Test.startTest();
        Map<String, Object> envelope = invokePost(
            'viewing-slots',
            '{ "unitId": "' + unit.Id + '", "date": "' + dateParam + '" }'
        );
        Test.stopTest();

        System.assertEquals(true, envelope.get('success'), 'success=true');
        Map<String, Object> data = (Map<String, Object>) envelope.get('data');
        System.assertEquals(true, data.get('found'), '部屋が特定されること');
        System.assertEquals(1, ((List<Object>) data.get('days')).size(), '指定日 1 日分の空き枠が返ること');
    }

    @IsTest
    static void doPostCreateViewingReturnsReservationNumber() {
        Unit__c unit = [SELECT Id FROM Unit__c LIMIT 1];
        Date target = Date.today().addDays(10);
        String startAt = Datetime.newInstanceGmt(target, Time.newInstance(15, 0, 0, 0))
            .addHours(-9)
            .formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\'');

        Test.startTest();
        Map<String, Object> envelope = invokePost(
            'create-viewing',
            '{ "unitId": "' + unit.Id + '", "startAt": "' + startAt + '", "visitorName": "REST テスト", "channel": "chat" }'
        );
        Test.stopTest();

        System.assertEquals(true, envelope.get('success'), 'success=true');
        Map<String, Object> data = (Map<String, Object>) envelope.get('data');
        System.assertEquals(true, data.get('created'), '仮予約が作成されること');
        System.assert(String.valueOf(data.get('reservationNumber')).startsWith('VR-'), '予約番号: ' + data.get('reservationNumber'));
    }

    @IsTest
    static void doPostLogEmailRecordsEmailLog() {
        Test.startTest();
        Map<String, Object> envelope = invokePost(
            'log-email',
            '{ "to": "okyakusama@example.com", "subject": "資料のご案内", "materialUrl": "https://pmc-poc-demo.vercel.app/u/a01XX0000001BBB", "propertyName": "サンプルコート", "status": "sent" }'
        );
        Test.stopTest();

        System.assertEquals(true, envelope.get('success'), 'success=true');
        Map<String, Object> data = (Map<String, Object>) envelope.get('data');
        System.assertEquals(true, data.get('logged'), 'logged:true');
        System.assertEquals(1, [SELECT COUNT() FROM EmailLog__c WHERE To__c = 'okyakusama@example.com'], 'EmailLog が 1 件作成される');
    }

    @IsTest
    static void doPostUnknownActionReturnsError() {
        Test.startTest();
        Map<String, Object> envelope = invokePost('unknown-action', '{}');
        Test.stopTest();

        System.assertEquals(400, RestContext.response.statusCode, 'HTTP 400(500 にしない)');
        System.assertEquals(false, envelope.get('success'), 'success=false');
        System.assert(String.valueOf(envelope.get('error')).contains('不明'), 'エラーメッセージ: ' + envelope.get('error'));
    }

    @IsTest
    static void doPostInvalidJsonReturnsError() {
        Test.startTest();
        Map<String, Object> envelope = invokePost('identify', '{ broken json');
        Test.stopTest();

        System.assertEquals(400, RestContext.response.statusCode, 'HTTP 400(500 にしない)');
        System.assertEquals(false, envelope.get('success'), 'success=false');
        System.assertNotEquals(null, envelope.get('error'), 'エラーメッセージあり');
    }

    @IsTest
    static void doPostValidationErrorReturnsSuccessFalse() {
        Test.startTest();
        Map<String, Object> envelope = invokePost('identify', '{}');
        Test.stopTest();

        System.assertEquals(400, RestContext.response.statusCode, '必須項目欠落は 400(500 にしない)');
        System.assertEquals(false, envelope.get('success'), 'success=false');
        System.assert(String.valueOf(envelope.get('error')).contains('phoneE164'), '明確なエラーメッセージ: ' + envelope.get('error'));
    }
}

/**
 * BotIdentifyService のテスト
 * /bot/identify — E.164 発信者特定(tenant / broker / unknown)+ 契約・未クローズ Case の一括返却
 */
@IsTest
private class BotIdentifyServiceTest {
    private static final String TENANT_MOBILE = '09011112222';
    private static final String TENANT_E164 = '+819011112222';
    private static final String BROKER_MOBILE = '08033334444';
    private static final String BROKER_E164 = '+818033334444';
    private static final String BROKER_ACCOUNT_PHONE = '0355556666';
    private static final String BROKER_ACCOUNT_E164 = '+81355556666';
    private static final String LANDLINE = '0312345678';
    private static final String LANDLINE_E164 = '+81312345678';
    private static final String DUAL_MOBILE = '08099990000';

    @TestSetup
    static void setup() {
        Account ownerAccount = BotTestDataFactory.createOwnerAccount('テストオーナー');
        Property__c property = BotTestDataFactory.createProperty('サンプルレジデンス', 'サンプルレジデンス', ownerAccount.Id);
        Unit__c unit = BotTestDataFactory.createUnit(property.Id, '101', '入居中');
        Contact tenant = BotTestDataFactory.createTenantContact('入居者テスト', TENANT_MOBILE);
        BotTestDataFactory.createLease(tenant.Id, unit.Id, '契約中');
        Id repairRtId = Schema.SObjectType.Case.getRecordTypeInfosByDeveloperName().get('Repair').getRecordTypeId();
        insert new Case(
            Subject = '水漏れ確認中',
            ContactId = tenant.Id,
            RecordTypeId = repairRtId,
            BotHandled__c = true
        );
        Account brokerAccount = BotTestDataFactory.createBrokerAccount('テスト仲介', BROKER_ACCOUNT_PHONE);
        BotTestDataFactory.createBrokerContact('仲介担当テスト', BROKER_MOBILE, brokerAccount.Id);
        // フォールバック検証用: MobilePhone と Phone が異なる番号(E164 は MobilePhone 優先で採番される)
        insert new Contact(LastName = '固定電話テスト', MobilePhone = DUAL_MOBILE, Phone = LANDLINE);
    }

    @IsTest
    static void identifyReturnsTenantContextForE164Match() {
        Test.startTest();
        Map<String, Object> data = BotIdentifyService.identify(
            new Map<String, Object>{ 'phoneE164' => TENANT_E164 }
        );
        Test.stopTest();

        System.assertEquals(true, data.get('found'), '入居者が特定されること');
        System.assertEquals('tenant', data.get('callerType'), '呼者区分は tenant');
        Map<String, Object> contactData = (Map<String, Object>) data.get('contact');
        System.assertNotEquals(null, contactData, 'Contact 情報が返ること');
        System.assert(String.valueOf(contactData.get('name')).contains('入居者テスト'), '氏名が返ること');
        List<Object> leases = (List<Object>) data.get('activeLeases');
        System.assertEquals(1, leases.size(), '有効契約が 1 件返ること');
        Map<String, Object> lease = (Map<String, Object>) leases[0];
        System.assertEquals('契約中', lease.get('status'), '契約ステータス');
        System.assertEquals('サンプルレジデンス', lease.get('propertyName'), '物件名が返ること');
        System.assertEquals('101', lease.get('roomNumber'), '部屋番号が返ること');
        List<Object> openCases = (List<Object>) data.get('openCases');
        System.assertEquals(1, openCases.size(), '未クローズ Case が 1 件返ること');
        Map<String, Object> openCase = (Map<String, Object>) openCases[0];
        System.assertEquals('水漏れ確認中', openCase.get('subject'), 'Case 件名');
        System.assertNotEquals(null, openCase.get('ownerId'), '前回対応者 OwnerId が返ること(再入電ルーティング用)');
    }

    @IsTest
    static void identifyReturnsBrokerForBrokerRoleContact() {
        Test.startTest();
        Map<String, Object> data = BotIdentifyService.identify(
            new Map<String, Object>{ 'phoneE164' => BROKER_E164 }
        );
        Test.stopTest();

        System.assertEquals(true, data.get('found'), '仲介担当者が特定されること');
        System.assertEquals('broker', data.get('callerType'), '呼者区分は broker');
        Map<String, Object> accountData = (Map<String, Object>) data.get('account');
        System.assertNotEquals(null, accountData, '所属 Account が返ること');
        System.assertEquals('テスト仲介', accountData.get('name'), '仲介会社名');
    }

    @IsTest
    static void identifyMatchesAccountPhoneWhenNoContact() {
        Test.startTest();
        Map<String, Object> data = BotIdentifyService.identify(
            new Map<String, Object>{ 'phoneE164' => BROKER_ACCOUNT_E164 }
        );
        Test.stopTest();

        System.assertEquals(true, data.get('found'), 'Account 代表番号で特定されること');
        System.assertEquals('broker', data.get('callerType'), 'Broker RT の Account は broker 区分');
        System.assertEquals(null, data.get('contact'), 'Contact は未特定');
    }

    @IsTest
    static void identifyFallsBackToRawPhoneMatch() {
        Test.startTest();
        Map<String, Object> data = BotIdentifyService.identify(
            new Map<String, Object>{ 'phoneE164' => LANDLINE_E164 }
        );
        Test.stopTest();

        System.assertEquals(true, data.get('found'), 'E164 不一致でも Phone 生値で特定されること');
        Map<String, Object> contactData = (Map<String, Object>) data.get('contact');
        System.assert(String.valueOf(contactData.get('name')).contains('固定電話テスト'), 'フォールバックで固定電話契約者に一致');
    }

    @IsTest
    static void identifyReturnsUnknownWhenNoMatch() {
        Test.startTest();
        Map<String, Object> data = BotIdentifyService.identify(
            new Map<String, Object>{ 'phoneE164' => '+819099999999' }
        );
        Test.stopTest();

        System.assertEquals(false, data.get('found'), '未登録番号は found=false');
        System.assertEquals('unknown', data.get('callerType'), '呼者区分は unknown');
        System.assertEquals(0, ((List<Object>) data.get('activeLeases')).size(), '契約は空');
        System.assertEquals(0, ((List<Object>) data.get('openCases')).size(), 'Case は空');
    }

    @IsTest
    static void identifyRejectsMissingPhone() {
        try {
            BotIdentifyService.identify(new Map<String, Object>());
            System.assert(false, 'BotValidationException が発生すること');
        } catch (BotValidationException e) {
            System.assert(e.getMessage().contains('phoneE164'), 'エラーメッセージに項目名を含む: ' + e.getMessage());
        }
    }

    @IsTest
    static void identifyRejectsMalformedPhone() {
        try {
            BotIdentifyService.identify(new Map<String, Object>{ 'phoneE164' => '090-1111-2222' });
            System.assert(false, 'BotValidationException が発生すること');
        } catch (BotValidationException e) {
            System.assert(e.getMessage().contains('E.164'), 'E.164 形式エラーである: ' + e.getMessage());
        }
    }
}

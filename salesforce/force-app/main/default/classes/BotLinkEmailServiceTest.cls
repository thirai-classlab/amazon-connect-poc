/**
 * BotLinkEmailService(/bot/link-email)のテスト。
 * 電話番号 ↔ メールの紐づけ upsert:既存 Contact は Email 更新、未登録は見込み客 Contact を新規作成。
 */
@IsTest
private class BotLinkEmailServiceTest {
    private static final String EXISTING_PHONE = '+819011112222';
    // PhoneE164__c は MobilePhone から自動導出される(直接セット不可)ため、MobilePhone を与えて導出させる
    private static final String EXISTING_MOBILE = '090-1111-2222';

    @TestSetup
    static void setup() {
        // メール未設定の既存 Contact(発信者番号のみ登録済み。PhoneE164__c は MobilePhone から導出)
        insert new Contact(LastName = '既存太郎', MobilePhone = EXISTING_MOBILE);
    }

    @IsTest
    static void linkEmailUpdatesExistingContactEmail() {
        Test.startTest();
        Map<String, Object> data = BotLinkEmailService.linkEmail(
            new Map<String, Object>{ 'phoneE164' => EXISTING_PHONE, 'email' => 'tenant@example.com' }
        );
        Test.stopTest();

        System.assertEquals(true, data.get('linked'), '紐づけ成功');
        System.assertEquals(false, data.get('created'), '既存 Contact なので新規作成しない');
        Contact updated = [SELECT Email FROM Contact WHERE PhoneE164__c = :EXISTING_PHONE LIMIT 1];
        System.assertEquals('tenant@example.com', updated.Email, '既存 Contact の Email が更新されること');
        System.assertEquals(1, [SELECT COUNT() FROM Contact WHERE PhoneE164__c = :EXISTING_PHONE], 'Contact は増えない');
    }

    @IsTest
    static void linkEmailCreatesProspectWhenPhoneUnknown() {
        String newPhone = '+819033334444';
        Test.startTest();
        Map<String, Object> data = BotLinkEmailService.linkEmail(
            new Map<String, Object>{ 'phoneE164' => newPhone, 'email' => 'prospect@example.com' }
        );
        Test.stopTest();

        System.assertEquals(true, data.get('created'), '未登録の発信者は Contact を新規作成する');
        List<Contact> created = [SELECT Email, MobilePhone FROM Contact WHERE Email = 'prospect@example.com'];
        System.assertEquals(1, created.size(), '見込み客 Contact が 1 件作成される');
        System.assertEquals('prospect@example.com', created[0].Email, 'メールが保存される');
    }
}

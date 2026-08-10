/**
 * BotRentStatusService のテスト
 * /bot/rent-status — contactId(必須)から有効契約経由で RentInvoice__c を照会する。
 * contactId 未指定・不明は 400(identify で特定済みの顧客のみ応答 — 設計 §3-2 個人情報保護)
 */
@IsTest
private class BotRentStatusServiceTest {
    private static final String JST_TIME_ZONE = 'Asia/Tokyo';

    private static String currentMonthJst() {
        return Datetime.now().format('yyyy-MM', JST_TIME_ZONE);
    }

    @TestSetup
    static void setup() {
        Account ownerAccount = BotTestDataFactory.createOwnerAccount('テストオーナー');
        Property__c property = BotTestDataFactory.createProperty('サンプルレジデンス', 'サンプルレジデンス', ownerAccount.Id);
        Unit__c unit = BotTestDataFactory.createUnit(property.Id, '101', '入居中');
        Contact tenant = BotTestDataFactory.createTenantContact('入居者テスト', '09011112222');
        LeaseContract__c lease = BotTestDataFactory.createLease(tenant.Id, unit.Id, '契約中');
        BotTestDataFactory.createInvoice(lease.Id, currentMonthJst(), '未入金');
        BotTestDataFactory.createInvoice(lease.Id, '2026-01', '入金済');
        // 有効契約のない入居者(請求は返さない)
        BotTestDataFactory.createTenantContact('契約なしテスト', '09033334444');
    }

    private static Contact tenant() {
        return [SELECT Id FROM Contact WHERE LastName = '入居者テスト' LIMIT 1];
    }

    @IsTest
    static void missingContactIdThrowsValidationError() {
        Boolean thrown = false;
        Test.startTest();
        try {
            BotRentStatusService.getRentStatus(new Map<String, Object>());
        } catch (BotValidationException e) {
            thrown = true;
            System.assert(e.getMessage().contains('contactId'), 'エラーメッセージに contactId を含む: ' + e.getMessage());
        }
        Test.stopTest();
        System.assertEquals(true, thrown, 'contactId 未指定は BotValidationException(HTTP 400)');
    }

    @IsTest
    static void malformedContactIdThrowsValidationError() {
        Boolean thrown = false;
        Test.startTest();
        try {
            BotRentStatusService.getRentStatus(new Map<String, Object>{ 'contactId' => 'not-an-id' });
        } catch (BotValidationException e) {
            thrown = true;
        }
        Test.stopTest();
        System.assertEquals(true, thrown, '不正な contactId は BotValidationException(HTTP 400)');
    }

    @IsTest
    static void unknownContactIdThrowsValidationError() {
        Id missingId = '003000000000001AAA';
        Boolean thrown = false;
        Test.startTest();
        try {
            BotRentStatusService.getRentStatus(new Map<String, Object>{ 'contactId' => String.valueOf(missingId) });
        } catch (BotValidationException e) {
            thrown = true;
            System.assert(e.getMessage().contains('見つかりません'), 'エラーメッセージ: ' + e.getMessage());
        }
        Test.stopTest();
        System.assertEquals(true, thrown, '実在しない contactId は BotValidationException(HTTP 400)');
    }

    @IsTest
    static void invalidBillingMonthFormatThrowsValidationError() {
        Boolean thrown = false;
        Test.startTest();
        try {
            BotRentStatusService.getRentStatus(new Map<String, Object>{
                'contactId' => String.valueOf(tenant().Id),
                'billingMonth' => '2026/08'
            });
        } catch (BotValidationException e) {
            thrown = true;
            System.assert(e.getMessage().contains('billingMonth'), 'エラーメッセージ: ' + e.getMessage());
        }
        Test.stopTest();
        System.assertEquals(true, thrown, 'billingMonth の書式不正は BotValidationException(HTTP 400)');
    }

    @IsTest
    static void defaultsToCurrentMonthJstAndReturnsInvoiceFields() {
        Test.startTest();
        Map<String, Object> result = BotRentStatusService.getRentStatus(new Map<String, Object>{
            'contactId' => String.valueOf(tenant().Id)
        });
        Test.stopTest();

        System.assertEquals(true, result.get('found'), '当月請求が見つかること');
        System.assertEquals(currentMonthJst(), result.get('billingMonth'), '省略時は JST 当月');
        List<Object> invoices = (List<Object>) result.get('invoices');
        System.assertEquals(1, invoices.size(), '当月の請求 1 件');
        Map<String, Object> invoice = (Map<String, Object>) invoices[0];
        System.assert(String.valueOf(invoice.get('invoiceNumber')).startsWith('INV-'), 'invoiceNumber は AutoNumber INV-');
        System.assertEquals(currentMonthJst(), invoice.get('billingMonth'), 'billingMonth');
        System.assertEquals(90000, invoice.get('amount'), 'amount');
        System.assertNotEquals(null, invoice.get('dueDate'), 'dueDate');
        System.assertEquals('未入金', invoice.get('paymentStatus'), 'paymentStatus');
        System.assertEquals(null, invoice.get('paidDate'), '未入金は paidDate なし');
        System.assertEquals('サンプルレジデンス', invoice.get('propertyName'), '契約物件名');
        System.assertEquals('101', invoice.get('roomNumber'), '部屋番号');
    }

    @IsTest
    static void explicitBillingMonthReturnsThatMonth() {
        Test.startTest();
        Map<String, Object> result = BotRentStatusService.getRentStatus(new Map<String, Object>{
            'contactId' => String.valueOf(tenant().Id),
            'billingMonth' => '2026-01'
        });
        Test.stopTest();

        System.assertEquals(true, result.get('found'), '指定月の請求が見つかること');
        List<Object> invoices = (List<Object>) result.get('invoices');
        System.assertEquals(1, invoices.size(), '指定月の請求 1 件');
        Map<String, Object> invoice = (Map<String, Object>) invoices[0];
        System.assertEquals('2026-01', invoice.get('billingMonth'), 'billingMonth');
        System.assertEquals('入金済', invoice.get('paymentStatus'), 'paymentStatus');
    }

    @IsTest
    static void noActiveLeaseReturnsNotFound() {
        Contact noLease = [SELECT Id FROM Contact WHERE LastName = '契約なしテスト' LIMIT 1];
        Test.startTest();
        Map<String, Object> result = BotRentStatusService.getRentStatus(new Map<String, Object>{
            'contactId' => String.valueOf(noLease.Id)
        });
        Test.stopTest();

        System.assertEquals(false, result.get('found'), '有効契約なしは found=false');
        System.assertEquals(0, ((List<Object>) result.get('invoices')).size(), '請求は空');
        System.assertNotEquals(null, result.get('message'), '案内メッセージあり');
    }

    @IsTest
    static void noInvoiceForMonthReturnsNotFound() {
        Test.startTest();
        Map<String, Object> result = BotRentStatusService.getRentStatus(new Map<String, Object>{
            'contactId' => String.valueOf(tenant().Id),
            'billingMonth' => '2020-01'
        });
        Test.stopTest();

        System.assertEquals(false, result.get('found'), '該当月の請求なしは found=false');
        System.assertEquals(0, ((List<Object>) result.get('invoices')).size(), '請求は空');
        System.assertNotEquals(null, result.get('message'), '案内メッセージあり');
    }
}

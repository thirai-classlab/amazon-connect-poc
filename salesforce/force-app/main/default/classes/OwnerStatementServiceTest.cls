/**
 * OwnerStatementService のテスト
 */
@IsTest
private class OwnerStatementServiceTest {

    private static final String TARGET_MONTH = '2030-01';

    /** オーナー + 物件 + 部屋 + 契約を一式作成して契約を返す */
    private static LeaseContract__c setupOwnerWithLease(String ownerName, String phone) {
        Account owner = BotTestDataFactory.createOwnerAccount(ownerName);
        Property__c prop = BotTestDataFactory.createProperty(
            ownerName + '物件', 'テストブッケン', owner.Id);
        Unit__c unit = BotTestDataFactory.createUnit(prop.Id, '101', '入居中');
        Contact tenant = BotTestDataFactory.createTenantContact(ownerName + '入居者', phone);
        return BotTestDataFactory.createLease(tenant.Id, unit.Id, '契約中');
    }

    private static RentInvoice__c buildInvoice(
        Id leaseId, String billingMonth, Decimal amount, String paymentStatus) {
        return new RentInvoice__c(
            LeaseContract__c = leaseId,
            BillingMonth__c = billingMonth,
            Amount__c = amount,
            DueDate__c = Date.newInstance(2030, 1, 27),
            PaymentStatus__c = paymentStatus
        );
    }

    @IsTest
    static void calculatesMonthlyAggregatesPerOwner() {
        // Arrange
        LeaseContract__c lease = setupOwnerWithLease('集計オーナー', '09022220001');
        Id propertyId = [SELECT Unit__r.Property__c FROM LeaseContract__c WHERE Id = :lease.Id]
            .Unit__r.Property__c;
        Id ownerId = [SELECT Owner__c FROM Property__c WHERE Id = :propertyId].Owner__c;

        // 対象月: 入金済 90,000 + 一部入金 50,000 = 140,000(未入金 30,000 は除外)
        // 他月: 入金済 80,000 は除外
        insert new List<RentInvoice__c>{
            buildInvoice(lease.Id, TARGET_MONTH, 90000, '入金済'),
            buildInvoice(lease.Id, TARGET_MONTH, 50000, '一部入金'),
            buildInvoice(lease.Id, TARGET_MONTH, 30000, '未入金'),
            buildInvoice(lease.Id, '2029-12', 80000, '入金済')
        };

        // 対象月完了の修繕 20,000(翌月完了・未完了は除外)
        insert new List<MaintenanceTask__c>{
            new MaintenanceTask__c(
                Property__c = propertyId, TaskType__c = '修繕工事', Status__c = '完了',
                ScheduledDate__c = Date.newInstance(2030, 1, 10),
                CompletedDate__c = Date.newInstance(2030, 1, 15), Cost__c = 20000),
            new MaintenanceTask__c(
                Property__c = propertyId, TaskType__c = '修繕工事', Status__c = '完了',
                ScheduledDate__c = Date.newInstance(2030, 2, 1),
                CompletedDate__c = Date.newInstance(2030, 2, 1), Cost__c = 99999),
            new MaintenanceTask__c(
                Property__c = propertyId, TaskType__c = '定期清掃', Status__c = '予定',
                ScheduledDate__c = Date.newInstance(2030, 1, 20), Cost__c = 5000)
        };

        // Act
        Test.startTest();
        List<OwnerStatement__c> results = OwnerStatementService.generateForMonth(TARGET_MONTH);
        Test.stopTest();

        // Assert
        System.assertEquals(1, results.size(), 'オーナー 1 名分の報告書が生成される');
        OwnerStatement__c saved = [
            SELECT Owner__c, StatementMonth__c, RentIncome__c, ManagementFee__c,
                   MaintenanceCost__c, RemittanceAmount__c, FeeRate__c, Status__c, UniqueKey__c
            FROM OwnerStatement__c
            WHERE Owner__c = :ownerId AND StatementMonth__c = :TARGET_MONTH
        ];
        System.assertEquals(140000, saved.RentIncome__c, '賃料収入 = 入金済 + 一部入金の合計');
        System.assertEquals(7000, saved.ManagementFee__c, '管理手数料 = 賃料収入 × 5%');
        System.assertEquals(20000, saved.MaintenanceCost__c, '修繕費 = 対象月完了タスクの費用合計');
        System.assertEquals(113000, saved.RemittanceAmount__c, '送金額 = 収入 - 手数料 - 修繕費');
        System.assertEquals(5.0, saved.FeeRate__c, '管理料率 5.0% が記録される');
        System.assertEquals('作成済', saved.Status__c, '初期ステータスは作成済');
        System.assertEquals(ownerId + '-' + TARGET_MONTH, saved.UniqueKey__c,
            'UniqueKey は OwnerId-YYYY-MM');
    }

    @IsTest
    static void skipsOwnersWithoutDataForMonth() {
        // Arrange: オーナーA は対象月の入金あり / オーナーB は物件のみでデータなし
        LeaseContract__c leaseA = setupOwnerWithLease('データありオーナー', '09022220002');
        setupOwnerWithLease('データなしオーナー', '09022220003');
        insert buildInvoice(leaseA.Id, TARGET_MONTH, 90000, '入金済');

        // Act
        Test.startTest();
        List<OwnerStatement__c> results = OwnerStatementService.generateForMonth(TARGET_MONTH);
        Test.stopTest();

        // Assert
        System.assertEquals(1, results.size(), 'データのあるオーナーのみ生成される');
        List<OwnerStatement__c> saved = [
            SELECT Owner__r.Name FROM OwnerStatement__c WHERE StatementMonth__c = :TARGET_MONTH
        ];
        System.assertEquals(1, saved.size(), 'データなしオーナーはスキップされる');
        System.assertEquals('データありオーナー', saved[0].Owner__r.Name,
            '生成されるのはデータありオーナーのみ');
    }

    @IsTest
    static void rerunUpdatesExistingStatementWithoutDuplicates() {
        // Arrange
        LeaseContract__c lease = setupOwnerWithLease('再実行オーナー', '09022220004');
        insert buildInvoice(lease.Id, TARGET_MONTH, 90000, '入金済');

        // Act: 1 回目生成後に入金が増えた状態で再実行する
        Test.startTest();
        OwnerStatementService.generateForMonth(TARGET_MONTH);
        insert buildInvoice(lease.Id, TARGET_MONTH, 50000, '入金済');
        OwnerStatementService.generateForMonth(TARGET_MONTH);
        Test.stopTest();

        // Assert
        List<OwnerStatement__c> saved = [
            SELECT RentIncome__c, ManagementFee__c, RemittanceAmount__c
            FROM OwnerStatement__c WHERE StatementMonth__c = :TARGET_MONTH
        ];
        System.assertEquals(1, saved.size(), '再実行しても同一オーナー × 月は 1 件のまま');
        System.assertEquals(140000, saved[0].RentIncome__c, '再実行で最新の入金額に更新される');
        System.assertEquals(7000, saved[0].ManagementFee__c, '手数料も再計算される');
        System.assertEquals(133000, saved[0].RemittanceAmount__c, '送金額も再計算される');
    }
}

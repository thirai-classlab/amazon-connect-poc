/**
 * OwnerStatementScheduler のテスト
 */
@IsTest
private class OwnerStatementSchedulerTest {

    @IsTest
    static void generatesPreviousMonthStatements() {
        // Arrange: 前月に完了した維持保全タスクを持つオーナー
        Account owner = BotTestDataFactory.createOwnerAccount('スケジューラオーナー');
        Property__c prop = BotTestDataFactory.createProperty(
            'スケジューラ物件', 'スケジューラブッケン', owner.Id);
        Date prevMonthStart = Date.today().toStartOfMonth().addMonths(-1);
        String expectedMonth = String.valueOf(prevMonthStart.year()) + '-'
            + String.valueOf(prevMonthStart.month()).leftPad(2, '0');
        insert new MaintenanceTask__c(
            Property__c = prop.Id,
            TaskType__c = '修繕工事',
            Status__c = '完了',
            ScheduledDate__c = prevMonthStart,
            CompletedDate__c = prevMonthStart.addDays(4),
            Cost__c = 10000
        );

        // Act: 月次スケジュール実行(Test.stopTest で同期実行される)
        Test.startTest();
        System.schedule('OwnerStatementSchedulerTest',
            '0 0 3 1 * ?', new OwnerStatementScheduler());
        Test.stopTest();

        // Assert: 前月 YYYY-MM が算出され Service が呼ばれている
        List<OwnerStatement__c> saved = [
            SELECT StatementMonth__c, ReportPeriodStart__c, ReportPeriodEnd__c,
                   MaintenanceCompletedCount__c
            FROM OwnerStatement__c
            WHERE Owner__c = :owner.Id
        ];
        System.assertEquals(1, saved.size(), 'スケジューラ実行で前月分の報告書が生成される');
        System.assertEquals(expectedMonth, saved[0].StatementMonth__c,
            '対象月は前月の YYYY-MM');
        System.assertEquals(prevMonthStart, saved[0].ReportPeriodStart__c,
            '報告対象期間(自)= 前月月初');
        System.assertEquals(Date.today().toStartOfMonth().addDays(-1),
            saved[0].ReportPeriodEnd__c, '報告対象期間(至)= 前月月末');
        System.assertEquals(1, saved[0].MaintenanceCompletedCount__c,
            '前月完了の維持保全実績が転記される');
    }
}

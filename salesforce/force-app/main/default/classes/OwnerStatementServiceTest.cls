/**
 * OwnerStatementService のテスト
 * 収支集計(既存)+ 業法 20 条対応の転記(維持保全実績・入居者対応実績・報告対象期間)を検証する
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

    private static Id propertyIdOf(LeaseContract__c lease) {
        return [SELECT Unit__r.Property__c FROM LeaseContract__c WHERE Id = :lease.Id]
            .Unit__r.Property__c;
    }

    private static Id ownerIdOf(Id propertyId) {
        return [SELECT Owner__c FROM Property__c WHERE Id = :propertyId].Owner__c;
    }

    private static Id unitIdOf(LeaseContract__c lease) {
        return [SELECT Unit__c FROM LeaseContract__c WHERE Id = :lease.Id].Unit__c;
    }

    private static MaintenanceTask__c buildTask(
        Id propertyId, String taskType, String status, Date completedDate, Decimal cost) {
        return new MaintenanceTask__c(
            Property__c = propertyId,
            TaskType__c = taskType,
            Status__c = status,
            ScheduledDate__c = Date.newInstance(2030, 1, 10),
            CompletedDate__c = completedDate,
            Cost__c = cost
        );
    }

    private static Case buildCase(Id unitId, String rtDeveloperName, String subject) {
        Id rtId = Schema.SObjectType.Case
            .getRecordTypeInfosByDeveloperName().get(rtDeveloperName).getRecordTypeId();
        return new Case(
            RecordTypeId = rtId,
            Subject = subject,
            Status = 'New',
            Origin = 'Phone',
            Unit__c = unitId
        );
    }

    /** テスト用 Case の受付日を対象月内(2030-01)に固定する */
    private static void backdateToTargetMonth(List<Case> cases, Integer dayOfMonth) {
        for (Case c : cases) {
            Test.setCreatedDate(c.Id, Datetime.newInstance(2030, 1, dayOfMonth, 10, 0, 0));
        }
    }

    private static List<OwnerStatement__c> queryStatements(Id ownerId, String month) {
        return [
            SELECT RentIncome__c, ManagementFee__c, MaintenanceCost__c, RemittanceAmount__c,
                   ReportPeriodStart__c, ReportPeriodEnd__c,
                   MaintenanceSummary__c, MaintenanceCompletedCount__c,
                   CaseSummary__c, CaseTotalCount__c, ComplaintCount__c
            FROM OwnerStatement__c
            WHERE Owner__c = :ownerId AND StatementMonth__c = :month
        ];
    }

    private static String currentMonth() {
        Date today = Date.today();
        return String.valueOf(today.year()) + '-' + String.valueOf(today.month()).leftPad(2, '0');
    }

    @IsTest
    static void calculatesMonthlyAggregatesPerOwner() {
        // Arrange
        LeaseContract__c lease = setupOwnerWithLease('集計オーナー', '09022220001');
        Id propertyId = propertyIdOf(lease);
        Id ownerId = ownerIdOf(propertyId);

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
            buildTask(propertyId, '修繕工事', '完了', Date.newInstance(2030, 1, 15), 20000),
            buildTask(propertyId, '修繕工事', '完了', Date.newInstance(2030, 2, 1), 99999),
            buildTask(propertyId, '定期清掃', '予定', null, 5000)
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
        Id propertyId = propertyIdOf(lease);
        insert buildInvoice(lease.Id, TARGET_MONTH, 90000, '入金済');

        // Act: 1 回目生成後に入金・維持保全実績が増えた状態で再実行する
        Test.startTest();
        OwnerStatementService.generateForMonth(TARGET_MONTH);
        insert buildInvoice(lease.Id, TARGET_MONTH, 50000, '入金済');
        insert buildTask(propertyId, '修繕工事', '完了', Date.newInstance(2030, 1, 12), 10000);
        OwnerStatementService.generateForMonth(TARGET_MONTH);
        Test.stopTest();

        // Assert
        List<OwnerStatement__c> saved = [
            SELECT RentIncome__c, ManagementFee__c, RemittanceAmount__c,
                   MaintenanceSummary__c, MaintenanceCompletedCount__c
            FROM OwnerStatement__c WHERE StatementMonth__c = :TARGET_MONTH
        ];
        System.assertEquals(1, saved.size(), '再実行しても同一オーナー × 月は 1 件のまま');
        System.assertEquals(140000, saved[0].RentIncome__c, '再実行で最新の入金額に更新される');
        System.assertEquals(7000, saved[0].ManagementFee__c, '手数料も再計算される');
        System.assertEquals(123000, saved[0].RemittanceAmount__c, '送金額も再計算される');
        System.assertEquals(1, saved[0].MaintenanceCompletedCount__c,
            '再実行で維持保全の完了件数も上書きされる');
        System.assert(saved[0].MaintenanceSummary__c.contains('修繕工事'),
            '再実行で維持保全明細も上書きされる: ' + saved[0].MaintenanceSummary__c);
    }

    @IsTest
    static void transcribesMaintenanceDetailsForMonth() {
        // Arrange: 法定点検(業者・費用あり)+ 一般清掃(業者なし)が対象月に完了
        LeaseContract__c lease = setupOwnerWithLease('維持保全オーナー', '09033330001');
        Id propertyId = propertyIdOf(lease);
        Id ownerId = ownerIdOf(propertyId);
        Account vendor = new Account(Name = 'テスト防災サービス');
        insert vendor;
        MaintenanceTask__c legal =
            buildTask(propertyId, '消防設備点検', '完了', Date.newInstance(2030, 1, 5), 55000);
        legal.IsLegal__c = true;
        legal.Vendor__c = vendor.Id;
        MaintenanceTask__c regular =
            buildTask(propertyId, '定期清掃', '完了', Date.newInstance(2030, 1, 20), 8000);
        insert new List<MaintenanceTask__c>{ legal, regular };

        // Act
        Test.startTest();
        OwnerStatementService.generateForMonth(TARGET_MONTH);
        Test.stopTest();

        // Assert
        List<OwnerStatement__c> saved = queryStatements(ownerId, TARGET_MONTH);
        System.assertEquals(1, saved.size(), '維持保全実績のあるオーナーの報告書が生成される');
        System.assertEquals(2, saved[0].MaintenanceCompletedCount__c,
            '完了件数 = 対象月に完了したタスク数');
        String summary = saved[0].MaintenanceSummary__c;
        System.assert(
            summary.contains('01/05 【法定】消防設備点検|維持保全オーナー物件|完了|テスト防災サービス|¥55,000'),
            '法定点検の明細(日付・法定区分・種別・物件・業者・費用)が転記される: ' + summary);
        System.assert(
            summary.contains('01/20 定期清掃|維持保全オーナー物件|完了|-|¥8,000'),
            '業者未設定は - で転記される: ' + summary);
        System.assert(summary.indexOf('01/05') < summary.indexOf('01/20'),
            '明細は完了日の昇順: ' + summary);
    }

    @IsTest
    static void excludesNonCompletedAndOtherMonthTasks() {
        // Arrange: 完了 1 件のみ対象。手配済・予定・期限超過・期間外完了は転記されない
        LeaseContract__c lease = setupOwnerWithLease('除外検証オーナー', '09033330002');
        Id propertyId = propertyIdOf(lease);
        Id ownerId = ownerIdOf(propertyId);
        insert new List<MaintenanceTask__c>{
            buildTask(propertyId, '修繕工事', '完了', Date.newInstance(2030, 1, 15), 20000),
            buildTask(propertyId, '巡回点検', '手配済', null, null),
            buildTask(propertyId, '定期清掃', '予定', null, null),
            buildTask(propertyId, '受水槽・貯水槽清掃', '期限超過', Date.newInstance(2030, 1, 18), null),
            buildTask(propertyId, '消防設備点検', '完了', Date.newInstance(2029, 12, 31), 30000),
            buildTask(propertyId, 'エレベーター点検', '完了', Date.newInstance(2030, 2, 1), 40000)
        };

        // Act
        Test.startTest();
        OwnerStatementService.generateForMonth(TARGET_MONTH);
        Test.stopTest();

        // Assert
        List<OwnerStatement__c> saved = queryStatements(ownerId, TARGET_MONTH);
        System.assertEquals(1, saved.size(), '報告書が生成される');
        System.assertEquals(1, saved[0].MaintenanceCompletedCount__c,
            '完了件数は対象月完了の 1 件のみ');
        String summary = saved[0].MaintenanceSummary__c;
        System.assert(summary.contains('修繕工事'), '対象月完了タスクは転記される: ' + summary);
        System.assert(!summary.contains('巡回点検'), '手配済は転記されない: ' + summary);
        System.assert(!summary.contains('定期清掃'), '予定は転記されない: ' + summary);
        System.assert(!summary.contains('受水槽・貯水槽清掃'), '期限超過は転記されない: ' + summary);
        System.assert(!summary.contains('消防設備点検'), '前月完了は転記されない: ' + summary);
        System.assert(!summary.contains('エレベーター点検'), '翌月完了は転記されない: ' + summary);
    }

    @IsTest
    static void transcribesCaseSummaryForMonth() {
        // Arrange: 対象月受付の Case 4 件(修繕 2 / 家賃 1 / クレーム 1)+ 期間外 1 件
        LeaseContract__c lease = setupOwnerWithLease('対応集計オーナー', '09033330003');
        Id unitId = unitIdOf(lease);
        Id ownerId = ownerIdOf(propertyIdOf(lease));
        List<Case> inMonth = new List<Case>{
            buildCase(unitId, 'Repair', '水漏れ'),
            buildCase(unitId, 'Repair', 'エアコン故障'),
            buildCase(unitId, 'Rent', '引き落とし日の確認'),
            buildCase(unitId, 'Complaint', '騒音の相談')
        };
        insert inMonth;
        backdateToTargetMonth(inMonth, 12);
        Case outOfMonth = buildCase(unitId, 'Repair', '前月受付の修繕');
        insert outOfMonth;
        Test.setCreatedDate(outOfMonth.Id, Datetime.newInstance(2029, 12, 20, 10, 0, 0));

        // Act
        Test.startTest();
        OwnerStatementService.generateForMonth(TARGET_MONTH);
        Test.stopTest();

        // Assert
        List<OwnerStatement__c> saved = queryStatements(ownerId, TARGET_MONTH);
        System.assertEquals(1, saved.size(), '入居者対応のあるオーナーの報告書が生成される');
        System.assertEquals(4, saved[0].CaseTotalCount__c, '受付総数 = 対象月受付の 4 件');
        System.assertEquals(1, saved[0].ComplaintCount__c, '苦情件数 = Complaint RT の 1 件');
        String summary = saved[0].CaseSummary__c;
        System.assert(summary.contains('【受付件数】'), 'RT 別サマリの見出し: ' + summary);
        System.assert(summary.contains('修繕 2 件'), '修繕の件数: ' + summary);
        System.assert(summary.contains('家賃 1 件'), '家賃の件数: ' + summary);
        System.assert(summary.contains('クレーム 1 件'), 'クレームの件数: ' + summary);
        System.assert(summary.contains('【苦情明細】'), '苦情明細の見出し: ' + summary);
        System.assert(summary.contains('騒音の相談'), '苦情は件名が明細に載る: ' + summary);
        System.assert(!summary.contains('前月受付の修繕'), '期間外 Case は集計されない: ' + summary);
    }

    @IsTest
    static void transcribesComplaintDetailWithResolution() {
        // Arrange: 当月受付の苦情 2 件(解決済 1 / 未解決 1)。解決日数は数式のため当月で検証する
        LeaseContract__c lease = setupOwnerWithLease('苦情明細オーナー', '09033330004');
        Id unitId = unitIdOf(lease);
        Id ownerId = ownerIdOf(propertyIdOf(lease));
        Case resolved = buildCase(unitId, 'Complaint', '共用部の照明不良');
        Case unresolved = buildCase(unitId, 'Complaint', 'ゴミ置き場の使い方');
        insert new List<Case>{ resolved, unresolved };
        resolved.Status = 'Closed';
        update resolved;

        // Act
        Test.startTest();
        OwnerStatementService.generateForMonth(currentMonth());
        Test.stopTest();

        // Assert
        List<OwnerStatement__c> saved = queryStatements(ownerId, currentMonth());
        System.assertEquals(1, saved.size(), '苦情のあるオーナーの報告書が生成される');
        System.assertEquals(2, saved[0].ComplaintCount__c, '苦情件数 = 2');
        String summary = saved[0].CaseSummary__c;
        Date today = Date.today();
        String monthDay = String.valueOf(today.month()).leftPad(2, '0')
            + '/' + String.valueOf(today.day()).leftPad(2, '0');
        System.assert(summary.contains('クレーム 2 件(うち解決済 1 件)'),
            'サマリに解決済件数が併記される: ' + summary);
        System.assert(
            summary.contains(monthDay + ' 共用部の照明不良|Closed|解決日数 0 日'),
            '解決済苦情は受付日・件名・状況・解決日数が転記される: ' + summary);
        System.assert(
            summary.contains(monthDay + ' ゴミ置き場の使い方|New|未解決'),
            '未解決苦情は未解決と転記される: ' + summary);
    }

    @IsTest
    static void excludesBrokerInquiryAndOtherOwners() {
        // Arrange: 対象オーナーの修繕 1 件 / 同オーナーの仲介問い合わせ / 他オーナーの修繕 / 部屋未設定
        LeaseContract__c leaseA = setupOwnerWithLease('対象オーナー', '09033330005');
        LeaseContract__c leaseB = setupOwnerWithLease('他オーナー', '09033330006');
        Id unitA = unitIdOf(leaseA);
        Id unitB = unitIdOf(leaseB);
        Id ownerA = ownerIdOf(propertyIdOf(leaseA));
        Id ownerB = ownerIdOf(propertyIdOf(leaseB));
        List<Case> cases = new List<Case>{
            buildCase(unitA, 'Repair', '対象オーナーの修繕'),
            buildCase(unitA, 'BrokerInquiry', '空室確認'),
            buildCase(unitB, 'Repair', '他オーナーの修繕'),
            buildCase(null, 'Repair', '部屋未設定の修繕')
        };
        insert cases;
        backdateToTargetMonth(cases, 15);

        // Act
        Test.startTest();
        OwnerStatementService.generateForMonth(TARGET_MONTH);
        Test.stopTest();

        // Assert
        List<OwnerStatement__c> savedA = queryStatements(ownerA, TARGET_MONTH);
        List<OwnerStatement__c> savedB = queryStatements(ownerB, TARGET_MONTH);
        System.assertEquals(1, savedA.size(), '対象オーナーの報告書が生成される');
        System.assertEquals(1, savedB.size(), '他オーナーは自分の報告書に集計される');
        System.assertEquals(1, savedA[0].CaseTotalCount__c,
            '仲介問い合わせ・他オーナー分は混入しない');
        System.assert(!savedA[0].CaseSummary__c.contains('物確・内見'),
            'BrokerInquiry は集計から除外される: ' + savedA[0].CaseSummary__c);
        System.assertEquals(1, savedB[0].CaseTotalCount__c, '他オーナーには自分の 1 件のみ');
    }

    @IsTest
    static void includesOwnerWithActivityButNoMoney() {
        // Arrange: 入金・修繕費ゼロだが対象月に入居者対応 Case があるオーナー
        LeaseContract__c lease = setupOwnerWithLease('実績のみオーナー', '09033330007');
        Id unitId = unitIdOf(lease);
        Id ownerId = ownerIdOf(propertyIdOf(lease));
        List<Case> cases = new List<Case>{ buildCase(unitId, 'Repair', '網戸の修理') };
        insert cases;
        backdateToTargetMonth(cases, 8);

        // Act
        Test.startTest();
        OwnerStatementService.generateForMonth(TARGET_MONTH);
        Test.stopTest();

        // Assert
        List<OwnerStatement__c> saved = queryStatements(ownerId, TARGET_MONTH);
        System.assertEquals(1, saved.size(), '金銭ゼロでも実績のあるオーナーは生成対象になる');
        System.assertEquals(0, saved[0].RentIncome__c, '賃料収入 0');
        System.assertEquals(0, saved[0].ManagementFee__c, '管理手数料 0');
        System.assertEquals(0, saved[0].MaintenanceCost__c, '修繕費 0');
        System.assertEquals(0, saved[0].RemittanceAmount__c, '送金額 0');
        System.assertEquals(1, saved[0].CaseTotalCount__c, '入居者対応 1 件が転記される');
    }

    @IsTest
    static void setsReportPeriodBoundaries() {
        // Arrange: うるう年 2 月(2028-02)と 31 日月(2030-01)の完了タスク
        LeaseContract__c lease = setupOwnerWithLease('期間検証オーナー', '09033330008');
        Id propertyId = propertyIdOf(lease);
        Id ownerId = ownerIdOf(propertyId);
        insert new List<MaintenanceTask__c>{
            buildTask(propertyId, '修繕工事', '完了', Date.newInstance(2028, 2, 10), 10000),
            buildTask(propertyId, '修繕工事', '完了', Date.newInstance(2030, 1, 15), 10000)
        };

        // Act
        Test.startTest();
        OwnerStatementService.generateForMonth('2028-02');
        OwnerStatementService.generateForMonth(TARGET_MONTH);
        Test.stopTest();

        // Assert
        List<OwnerStatement__c> feb = queryStatements(ownerId, '2028-02');
        System.assertEquals(1, feb.size(), '2028-02 の報告書が生成される');
        System.assertEquals(Date.newInstance(2028, 2, 1), feb[0].ReportPeriodStart__c,
            '期間(自)= 月初');
        System.assertEquals(Date.newInstance(2028, 2, 29), feb[0].ReportPeriodEnd__c,
            '期間(至)= うるう年 2 月は 29 日');
        List<OwnerStatement__c> jan = queryStatements(ownerId, TARGET_MONTH);
        System.assertEquals(Date.newInstance(2030, 1, 1), jan[0].ReportPeriodStart__c,
            '期間(自)= 月初');
        System.assertEquals(Date.newInstance(2030, 1, 31), jan[0].ReportPeriodEnd__c,
            '期間(至)= 月末');
    }

    @IsTest
    static void rendersPlaceholderWhenNoActivity() {
        // Arrange: 入金のみで維持保全・入居者対応の実績なし
        LeaseContract__c lease = setupOwnerWithLease('実績なしオーナー', '09033330009');
        Id ownerId = ownerIdOf(propertyIdOf(lease));
        insert buildInvoice(lease.Id, TARGET_MONTH, 90000, '入金済');

        // Act
        Test.startTest();
        OwnerStatementService.generateForMonth(TARGET_MONTH);
        Test.stopTest();

        // Assert
        List<OwnerStatement__c> saved = queryStatements(ownerId, TARGET_MONTH);
        System.assertEquals(1, saved.size(), '入金のあるオーナーの報告書が生成される');
        System.assertEquals('該当なし', saved[0].MaintenanceSummary__c,
            '維持保全ゼロは「該当なし」');
        System.assertEquals('該当なし', saved[0].CaseSummary__c,
            '入居者対応ゼロは「該当なし」');
        System.assertEquals(0, saved[0].MaintenanceCompletedCount__c, '完了件数 0');
        System.assertEquals(0, saved[0].CaseTotalCount__c, '受付件数 0');
        System.assertEquals(0, saved[0].ComplaintCount__c, '苦情件数 0');
    }

    @IsTest
    static void truncatesSummaryOverLimit() {
        // Arrange: 長い物件名 × 400 件の完了タスクで 32,768 字を超過させる
        Account owner = BotTestDataFactory.createOwnerAccount('大量実績オーナー');
        String longName = 'あ'.repeat(76) + '物件';
        Property__c prop = BotTestDataFactory.createProperty(longName, 'タイリョウ', owner.Id);
        List<MaintenanceTask__c> tasks = new List<MaintenanceTask__c>();
        for (Integer i = 0; i < 400; i++) {
            tasks.add(buildTask(prop.Id, '修繕工事', '完了',
                Date.newInstance(2030, 1, Math.mod(i, 28) + 1), 20000));
        }
        insert tasks;

        // Act
        Test.startTest();
        OwnerStatementService.generateForMonth(TARGET_MONTH);
        Test.stopTest();

        // Assert
        List<OwnerStatement__c> saved = queryStatements(owner.Id, TARGET_MONTH);
        System.assertEquals(1, saved.size(), '報告書が生成される');
        System.assertEquals(400, saved[0].MaintenanceCompletedCount__c,
            '完了件数は切り詰め前の全件数');
        String summary = saved[0].MaintenanceSummary__c;
        System.assert(summary.length() <= 32768,
            '転記テキストは 32,768 字以内に収まる: ' + summary.length());
        System.assert(summary.contains('※以降'), '切り詰め注記が入る');
        System.assert(summary.contains('件は Salesforce レコードを参照'),
            '参照先の案内が入る: ' + summary.right(100));
    }
}

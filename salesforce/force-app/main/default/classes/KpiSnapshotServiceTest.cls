/**
 * KpiSnapshotService のテスト
 */
@IsTest
private class KpiSnapshotServiceTest {

    private static final String CURRENT_MONTH =
        String.valueOf(Date.today().year()) + '-' +
        (Date.today().month() < 10 ? '0' : '') + String.valueOf(Date.today().month());

    private static void setupKpiData() {
        Account owner = BotTestDataFactory.createOwnerAccount('KPIテストオーナー');
        Property__c prop = BotTestDataFactory.createProperty('KPIテスト物件', 'ケーピーアイテストブッケン', owner.Id);

        // 部屋 5 戸: 入居中 3 / 空室 2 → 稼働率 60.0%
        BotTestDataFactory.createUnit(prop.Id, '101', '入居中');
        BotTestDataFactory.createUnit(prop.Id, '102', '入居中');
        Unit__c unit103 = BotTestDataFactory.createUnit(prop.Id, '103', '入居中');
        BotTestDataFactory.createUnit(prop.Id, '201', '空室');
        BotTestDataFactory.createUnit(prop.Id, '202', '空室');

        Contact tenantA = BotTestDataFactory.createTenantContact('契約テストA', '09011110001');
        Contact tenantB = BotTestDataFactory.createTenantContact('契約テストB', '09011110002');

        Date monthStart = Date.today().toStartOfMonth();

        // 当月開始の契約 → 当月新規契約 = 1
        LeaseContract__c newLease = new LeaseContract__c(
            Tenant__c = tenantA.Id,
            Unit__c = unit103.Id,
            Status__c = '契約中',
            StartDate__c = monthStart,
            EndDate__c = monthStart.addYears(2),
            Rent__c = 90000
        );
        // 当月退去の契約 → 当月解約 = 1
        LeaseContract__c endedLease = new LeaseContract__c(
            Tenant__c = tenantB.Id,
            Unit__c = unit103.Id,
            Status__c = '終了',
            StartDate__c = monthStart.addYears(-2),
            EndDate__c = monthStart,
            MoveOutDate__c = monthStart.addDays(5),
            Rent__c = 80000
        );
        insert new List<LeaseContract__c>{ newLease, endedLease };

        // 当月請求 2 件(未入金 90,000 + 入金済 90,000)→ 当月請求額 = 180,000
        // 前月請求 1 件(滞納 80,000)→ 未収額 = 90,000 + 80,000 = 170,000
        Date prevMonth = monthStart.addMonths(-1);
        String prevMonthStr = String.valueOf(prevMonth.year()) + '-' +
            (prevMonth.month() < 10 ? '0' : '') + String.valueOf(prevMonth.month());
        insert new List<RentInvoice__c>{
            new RentInvoice__c(
                LeaseContract__c = newLease.Id, BillingMonth__c = CURRENT_MONTH,
                Amount__c = 90000, DueDate__c = monthStart.addDays(26), PaymentStatus__c = '未入金'),
            new RentInvoice__c(
                LeaseContract__c = newLease.Id, BillingMonth__c = CURRENT_MONTH,
                Amount__c = 90000, DueDate__c = monthStart.addDays(26), PaymentStatus__c = '入金済'),
            new RentInvoice__c(
                LeaseContract__c = endedLease.Id, BillingMonth__c = prevMonthStr,
                Amount__c = 80000, DueDate__c = prevMonth.addDays(26), PaymentStatus__c = '滞納')
        };

        // 商談: 進行中 5,000,000(パイプライン対象)+ 成立済 3,000,000(対象外)
        insert new List<Opportunity>{
            new Opportunity(
                Name = 'KPIテスト受託A', StageName = 'Prospecting',
                CloseDate = Date.today().addMonths(2), Amount = 5000000),
            new Opportunity(
                Name = 'KPIテスト受託B', StageName = 'Closed Won',
                CloseDate = Date.today().addMonths(-1), Amount = 3000000)
        };
    }

    @IsTest
    static void capturesCurrentMonthAggregates() {
        // Arrange
        setupKpiData();

        // Act
        Test.startTest();
        KpiSnapshot__c snap = KpiSnapshotService.captureCurrentMonth();
        Test.stopTest();

        // Assert
        System.assertEquals(CURRENT_MONTH, snap.SnapshotMonth__c, '対象年月は当月');
        System.assertEquals(5, snap.ManagedUnits__c, '管理戸数 = Unit 総数');
        System.assertEquals(2, snap.VacantUnits__c, '空室数 = 空室ステータスの Unit 数');
        System.assertEquals(60.0, snap.OccupancyRate__c, '稼働率 = (5-2)/5*100');
        System.assertEquals(180000, snap.RentBilled__c, '当月請求額 = 当月請求合計');
        System.assertEquals(170000, snap.DelinquentAmount__c, '未収額 = 入金済以外の合計');
        System.assertEquals(1, snap.NewContracts__c, '当月新規契約数');
        System.assertEquals(1, snap.Terminations__c, '当月退去数');
        System.assertEquals(5000000, snap.PipelineAmount__c, 'パイプライン = 進行中商談の金額合計');

        List<KpiSnapshot__c> saved = [
            SELECT Id, Name FROM KpiSnapshot__c WHERE SnapshotMonth__c = :CURRENT_MONTH
        ];
        System.assertEquals(1, saved.size(), 'スナップショットが 1 件保存される');
        System.assertEquals(CURRENT_MONTH, saved[0].Name, 'Name は対象年月');
    }

    @IsTest
    static void upsertsSameMonthWithoutDuplicates() {
        // Arrange
        setupKpiData();

        // Act: 同月に 2 回実行しても重複せず最新値で更新される
        Test.startTest();
        KpiSnapshotService.captureCurrentMonth();
        KpiSnapshot__c second = KpiSnapshotService.captureCurrentMonth();
        Test.stopTest();

        // Assert
        List<KpiSnapshot__c> saved = [
            SELECT Id, ManagedUnits__c FROM KpiSnapshot__c WHERE SnapshotMonth__c = :CURRENT_MONTH
        ];
        System.assertEquals(1, saved.size(), '同月 2 回実行でもレコードは 1 件(冪等)');
        System.assertEquals(5, second.ManagedUnits__c, '2 回目も最新の集計値を返す');
    }

    @IsTest
    static void schedulerCapturesSnapshot() {
        // Arrange
        setupKpiData();

        // Act: スケジュール実行で当月スナップショットが記録される
        Test.startTest();
        new KpiSnapshotScheduler().execute(null);
        Test.stopTest();

        // Assert
        List<KpiSnapshot__c> saved = [
            SELECT ManagedUnits__c FROM KpiSnapshot__c WHERE SnapshotMonth__c = :CURRENT_MONTH
        ];
        System.assertEquals(1, saved.size(), 'スケジューラ実行でスナップショットが作成される');
        System.assertEquals(5, saved[0].ManagedUnits__c, '集計値が記録される');
    }
}

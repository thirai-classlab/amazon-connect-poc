/**
 * ViewingCalendarController のテスト
 * 月範囲の取得・物件→Unit 絞り込み・境界値・入力検証を検証する。
 */
@IsTest
private class ViewingCalendarControllerTest {
    private static Property__c createPropertyWithOwner(String name, String kana) {
        Account owner = BotTestDataFactory.createOwnerAccount(name + 'オーナー');
        return BotTestDataFactory.createProperty(name, kana, owner.Id);
    }

    private static ViewingReservation__c createReservation(Id unitId, Datetime reservedAt, String status) {
        ViewingReservation__c reservation = new ViewingReservation__c(
            Unit__c = unitId,
            ReservedAt__c = reservedAt,
            EndAt__c = reservedAt.addHours(1),
            Status__c = status
        );
        insert reservation;
        return reservation;
    }

    @IsTest
    static void returnsOnlyTargetPropertyReservations() {
        Property__c propertyA = createPropertyWithOwner('サンライズ渋谷', 'サンライズシブヤ');
        Property__c propertyB = createPropertyWithOwner('メゾン中目黒', 'メゾンナカメグロ');
        Unit__c unitA = BotTestDataFactory.createUnit(propertyA.Id, '101', '空室');
        Unit__c unitB = BotTestDataFactory.createUnit(propertyB.Id, '201', '空室');
        createReservation(unitA.Id, Datetime.newInstance(2026, 8, 15, 10, 0, 0), '仮予約');
        createReservation(unitB.Id, Datetime.newInstance(2026, 8, 15, 10, 0, 0), '仮予約');

        Test.startTest();
        List<ViewingCalendarController.ReservationInfo> results = ViewingCalendarController.getReservations(
            propertyA.Id,
            2026,
            8
        );
        Test.stopTest();

        Assert.areEqual(1, results.size(), '対象物件の予約のみが返ること');
        Assert.areEqual(unitA.Id, results[0].unitId, 'Unit が対象物件のものであること');
        Assert.areEqual('101', results[0].roomNumber, '部屋番号が転記されること');
        Assert.areEqual('仮予約', results[0].status, 'ステータスが転記されること');
    }

    @IsTest
    static void includesMonthBoundariesCorrectly() {
        Property__c prop = createPropertyWithOwner('境界物件', 'キョウカイブッケン');
        Unit__c unit = BotTestDataFactory.createUnit(prop.Id, '101', '空室');
        // 別 Unit(同一物件): 重複防止トリガと干渉せず範囲外レコードを置くため
        Unit__c unitOutside = BotTestDataFactory.createUnit(prop.Id, '102', '空室');
        // 含まれる: 月初 00:00:00 / 月末 23:59:59
        ViewingReservation__c monthStart = createReservation(
            unit.Id, Datetime.newInstance(2026, 8, 1, 0, 0, 0), '仮予約');
        ViewingReservation__c monthEnd = createReservation(
            unit.Id, Datetime.newInstance(2026, 8, 31, 23, 59, 59), '実施済');
        // 含まれない: 前月末 / 翌月初
        createReservation(unitOutside.Id, Datetime.newInstance(2026, 7, 31, 23, 59, 59), '仮予約');
        createReservation(unitOutside.Id, Datetime.newInstance(2026, 9, 1, 0, 0, 0), '仮予約');

        List<ViewingCalendarController.ReservationInfo> results = ViewingCalendarController.getReservations(
            prop.Id,
            2026,
            8
        );

        Assert.areEqual(2, results.size(), '月初 00:00 は含み、翌月初 00:00 は含まないこと');
        Assert.areEqual(monthStart.Id, results[0].id, 'ReservedAt__c 昇順で月初が先頭に来ること');
        Assert.areEqual(monthEnd.Id, results[1].id, '月末 23:59:59 が含まれること');
    }

    @IsTest
    static void handlesDecemberYearRollover() {
        Property__c prop = createPropertyWithOwner('年末物件', 'ネンマツブッケン');
        Unit__c unit = BotTestDataFactory.createUnit(prop.Id, '101', '空室');
        createReservation(unit.Id, Datetime.newInstance(2026, 12, 31, 23, 0, 0), '仮予約');
        createReservation(unit.Id, Datetime.newInstance(2027, 1, 1, 0, 0, 0), '仮予約');

        List<ViewingCalendarController.ReservationInfo> results = ViewingCalendarController.getReservations(
            prop.Id,
            2026,
            12
        );

        Assert.areEqual(1, results.size(), '12 月指定時に翌年 1 月分が混入しないこと');
    }

    @IsTest
    static void returnsAllStatusesWithFieldMapping() {
        Property__c prop = createPropertyWithOwner('全ステータス物件', 'ゼンステータス');
        Unit__c unit = BotTestDataFactory.createUnit(prop.Id, '305', '空室');
        Account broker = BotTestDataFactory.createBrokerAccount('テスト仲介', '03-0000-0000');
        ViewingReservation__c reserved = new ViewingReservation__c(
            Unit__c = unit.Id,
            ReservedAt__c = Datetime.newInstance(2026, 8, 10, 13, 0, 0),
            EndAt__c = Datetime.newInstance(2026, 8, 10, 14, 30, 0),
            Status__c = '仮予約',
            Broker__c = broker.Id,
            KeyHandover__c = '現地キーボックス'
        );
        insert reserved;
        createReservation(unit.Id, Datetime.newInstance(2026, 8, 11, 14, 0, 0), '確定');
        createReservation(unit.Id, Datetime.newInstance(2026, 8, 12, 15, 0, 0), '実施済');
        createReservation(unit.Id, Datetime.newInstance(2026, 8, 13, 16, 0, 0), 'キャンセル');

        List<ViewingCalendarController.ReservationInfo> results = ViewingCalendarController.getReservations(
            prop.Id,
            2026,
            8
        );

        Assert.areEqual(4, results.size(), '仮予約・確定・実施済・キャンセル全ステータスが返ること');
        Assert.areEqual(
            Datetime.newInstance(2026, 8, 10, 14, 30, 0),
            results[0].endAt,
            '終了日時(EndAt__c)が転記されること'
        );
        Assert.areEqual('テスト仲介', results[0].brokerName, '仲介業者名が転記されること');
        Assert.areEqual('現地キーボックス', results[0].keyHandover, '鍵受渡方法が転記されること');
        Assert.areEqual('305', results[0].roomNumber, '部屋番号が転記されること');
        Assert.isNotNull(results[0].name, '予約番号(自動採番)が返ること');
        Assert.isNotNull(results[0].unitName, 'Unit 名が返ること');
        Assert.isNull(results[1].brokerName, 'Broker 未設定時は brokerName が null であること');
    }

    @IsTest
    static void throwsWhenPropertyIdIsNull() {
        try {
            ViewingCalendarController.getReservations(null, 2026, 8);
            Assert.fail('propertyId null で例外が発生すること');
        } catch (AuraHandledException e) {
            Assert.isTrue(true, '期待どおり AuraHandledException');
        }
    }

    @IsTest
    static void throwsWhenYearOrMonthIsNull() {
        Property__c prop = createPropertyWithOwner('検証物件', 'ケンショウブッケン');
        try {
            ViewingCalendarController.getReservations(prop.Id, null, 8);
            Assert.fail('year null で例外が発生すること');
        } catch (AuraHandledException e) {
            Assert.isTrue(true, '期待どおり AuraHandledException');
        }
        try {
            ViewingCalendarController.getReservations(prop.Id, 2026, null);
            Assert.fail('month null で例外が発生すること');
        } catch (AuraHandledException e) {
            Assert.isTrue(true, '期待どおり AuraHandledException');
        }
    }

    @IsTest
    static void throwsWhenMonthOutOfRange() {
        Property__c prop = createPropertyWithOwner('範囲外物件', 'ハンイガイブッケン');
        try {
            ViewingCalendarController.getReservations(prop.Id, 2026, 0);
            Assert.fail('month=0 で例外が発生すること');
        } catch (AuraHandledException e) {
            Assert.isTrue(true, '期待どおり AuraHandledException');
        }
        try {
            ViewingCalendarController.getReservations(prop.Id, 2026, 13);
            Assert.fail('month=13 で例外が発生すること');
        } catch (AuraHandledException e) {
            Assert.isTrue(true, '期待どおり AuraHandledException');
        }
    }

    @IsTest
    static void returnsEmptyListWhenNoReservations() {
        Property__c prop = createPropertyWithOwner('空物件', 'カラブッケン');
        BotTestDataFactory.createUnit(prop.Id, '101', '空室');

        List<ViewingCalendarController.ReservationInfo> results = ViewingCalendarController.getReservations(
            prop.Id,
            2026,
            8
        );

        Assert.areEqual(0, results.size(), '予約が無い場合は空リストが返ること');
    }
}

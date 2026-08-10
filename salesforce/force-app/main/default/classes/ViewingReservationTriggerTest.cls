/**
 * ViewingReservationTrigger(重複防止)のテスト
 * 同一 Unit で時間帯 [開始, 終了) が重なる 仮予約/確定 の insert/update を block することを検証する。
 * EndAt__c 未設定は ReservedAt__c + 1 時間とみなす。バルク・allOrNone=false の部分成功も検証する。
 */
@IsTest
private class ViewingReservationTriggerTest {
    private static final String STATUS_PROVISIONAL = '仮予約';
    private static final String STATUS_CONFIRMED = '確定';
    private static final String STATUS_DONE = '実施済';
    private static final String STATUS_CANCELLED = 'キャンセル';

    private static Unit__c createTestUnit(String propertyName, String roomNumber) {
        Account owner = BotTestDataFactory.createOwnerAccount(propertyName + 'オーナー');
        Property__c prop = BotTestDataFactory.createProperty(propertyName, 'テストブッケン', owner.Id);
        return BotTestDataFactory.createUnit(prop.Id, roomNumber, '空室');
    }

    private static ViewingReservation__c buildReservation(
        Id unitId, Datetime startAt, Datetime endAt, String status
    ) {
        return new ViewingReservation__c(
            Unit__c = unitId,
            ReservedAt__c = startAt,
            EndAt__c = endAt,
            Status__c = status
        );
    }

    @IsTest
    static void blocksOverlappingInsertOnSameUnit() {
        Unit__c unit = createTestUnit('重複物件', '101');
        insert buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 10, 0, 0),
            Datetime.newInstance(2026, 9, 1, 11, 0, 0),
            STATUS_PROVISIONAL
        );

        ViewingReservation__c overlapping = buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 10, 30, 0),
            Datetime.newInstance(2026, 9, 1, 11, 30, 0),
            STATUS_CONFIRMED
        );

        Test.startTest();
        Database.SaveResult result = Database.insert(overlapping, false);
        Test.stopTest();

        Assert.isFalse(result.isSuccess(), '時間帯が重なる insert は block されること');
        Assert.isTrue(
            result.getErrors()[0].getMessage().contains('重なる'),
            '重複を示すエラーメッセージが返ること: ' + result.getErrors()[0].getMessage()
        );
    }

    @IsTest
    static void allowsAdjacentSlotsOnSameUnit() {
        Unit__c unit = createTestUnit('隣接物件', '101');
        insert buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 10, 0, 0),
            Datetime.newInstance(2026, 9, 1, 11, 0, 0),
            STATUS_CONFIRMED
        );

        ViewingReservation__c adjacent = buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 11, 0, 0),
            Datetime.newInstance(2026, 9, 1, 12, 0, 0),
            STATUS_PROVISIONAL
        );

        Test.startTest();
        Database.SaveResult result = Database.insert(adjacent, false);
        Test.stopTest();

        Assert.isTrue(result.isSuccess(), '終了=開始の隣接枠([開始, 終了) 半開区間)は許可されること');
    }

    @IsTest
    static void allowsOverlapWithNonBlockingStatuses() {
        Unit__c unit = createTestUnit('非ブロック物件', '101');
        insert buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 10, 0, 0),
            Datetime.newInstance(2026, 9, 1, 11, 0, 0),
            STATUS_CANCELLED
        );
        insert buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 10, 0, 0),
            Datetime.newInstance(2026, 9, 1, 11, 0, 0),
            STATUS_DONE
        );

        ViewingReservation__c newReservation = buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 10, 0, 0),
            Datetime.newInstance(2026, 9, 1, 11, 0, 0),
            STATUS_PROVISIONAL
        );

        Test.startTest();
        Database.SaveResult result = Database.insert(newReservation, false);
        Test.stopTest();

        Assert.isTrue(result.isSuccess(), 'キャンセル・実施済とは重なっても許可されること');
    }

    @IsTest
    static void allowsNonBlockingNewRecordOverBlockingExisting() {
        Unit__c unit = createTestUnit('キャンセル挿入物件', '101');
        insert buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 10, 0, 0),
            Datetime.newInstance(2026, 9, 1, 11, 0, 0),
            STATUS_CONFIRMED
        );

        ViewingReservation__c cancelled = buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 10, 0, 0),
            Datetime.newInstance(2026, 9, 1, 11, 0, 0),
            STATUS_CANCELLED
        );

        Test.startTest();
        Database.SaveResult result = Database.insert(cancelled, false);
        Test.stopTest();

        Assert.isTrue(result.isSuccess(), '新規側が キャンセル なら重なっても許可されること');
    }

    @IsTest
    static void treatsNullEndAtAsOneHourWindow() {
        Unit__c unit = createTestUnit('EndAtNull物件', '101');
        insert buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 10, 0, 0),
            null,
            STATUS_PROVISIONAL
        );

        ViewingReservation__c inside = buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 10, 59, 0),
            Datetime.newInstance(2026, 9, 1, 11, 59, 0),
            STATUS_PROVISIONAL
        );
        ViewingReservation__c after = buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 11, 0, 0),
            Datetime.newInstance(2026, 9, 1, 12, 0, 0),
            STATUS_PROVISIONAL
        );

        Test.startTest();
        Database.SaveResult insideResult = Database.insert(inside, false);
        Database.SaveResult afterResult = Database.insert(after, false);
        Test.stopTest();

        Assert.isFalse(insideResult.isSuccess(), 'EndAt null は +1 時間とみなし 10:59 開始は block されること');
        Assert.isTrue(afterResult.isSuccess(), '+1 時間ちょうど以降(11:00)は許可されること');
    }

    @IsTest
    static void blocksUpdateMovingIntoConflict() {
        Unit__c unit = createTestUnit('更新競合物件', '101');
        insert buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 10, 0, 0),
            Datetime.newInstance(2026, 9, 1, 11, 0, 0),
            STATUS_CONFIRMED
        );
        ViewingReservation__c movable = buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 13, 0, 0),
            Datetime.newInstance(2026, 9, 1, 14, 0, 0),
            STATUS_PROVISIONAL
        );
        insert movable;

        movable.ReservedAt__c = Datetime.newInstance(2026, 9, 1, 10, 30, 0);
        movable.EndAt__c = Datetime.newInstance(2026, 9, 1, 11, 30, 0);

        Test.startTest();
        Database.SaveResult result = Database.update(movable, false);
        Test.stopTest();

        Assert.isFalse(result.isSuccess(), '競合時間帯への移動 update は block されること');
    }

    @IsTest
    static void allowsSelfUpdateWithoutTimeChange() {
        Unit__c unit = createTestUnit('自己更新物件', '101');
        ViewingReservation__c reservation = buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 10, 0, 0),
            Datetime.newInstance(2026, 9, 1, 11, 0, 0),
            STATUS_PROVISIONAL
        );
        insert reservation;

        reservation.Status__c = STATUS_CONFIRMED;

        Test.startTest();
        Database.SaveResult result = Database.update(reservation, false);
        Test.stopTest();

        Assert.isTrue(result.isSuccess(), '時間帯そのまま(自分自身)の update は自己競合しないこと');
    }

    @IsTest
    static void bulkInsertPartialSuccessWithAllOrNoneFalse() {
        Unit__c unit = createTestUnit('バルク物件', '101');
        insert buildReservation(
            unit.Id,
            Datetime.newInstance(2026, 9, 1, 10, 0, 0),
            Datetime.newInstance(2026, 9, 1, 11, 0, 0),
            STATUS_CONFIRMED
        );

        List<ViewingReservation__c> batch = new List<ViewingReservation__c>{
            buildReservation(
                unit.Id,
                Datetime.newInstance(2026, 9, 1, 10, 30, 0),
                Datetime.newInstance(2026, 9, 1, 11, 30, 0),
                STATUS_PROVISIONAL
            ),
            buildReservation(
                unit.Id,
                Datetime.newInstance(2026, 9, 1, 15, 0, 0),
                Datetime.newInstance(2026, 9, 1, 16, 0, 0),
                STATUS_PROVISIONAL
            )
        };

        Test.startTest();
        List<Database.SaveResult> results = Database.insert(batch, false);
        Test.stopTest();

        Assert.isFalse(results[0].isSuccess(), '競合レコードのみ失敗すること');
        Assert.isTrue(results[1].isSuccess(), 'allOrNone=false では競合しないレコードは保存されること');
    }

    @IsTest
    static void blocksInBatchOverlapWithinSameDml() {
        Unit__c unit = createTestUnit('同時投入物件', '101');
        List<ViewingReservation__c> batch = new List<ViewingReservation__c>{
            buildReservation(
                unit.Id,
                Datetime.newInstance(2026, 9, 1, 10, 0, 0),
                Datetime.newInstance(2026, 9, 1, 11, 0, 0),
                STATUS_PROVISIONAL
            ),
            buildReservation(
                unit.Id,
                Datetime.newInstance(2026, 9, 1, 10, 30, 0),
                Datetime.newInstance(2026, 9, 1, 11, 30, 0),
                STATUS_CONFIRMED
            )
        };

        Test.startTest();
        List<Database.SaveResult> results = Database.insert(batch, false);
        Test.stopTest();

        Assert.isTrue(results[0].isSuccess(), '同一 DML 内では先勝ちで 1 件目は保存されること');
        Assert.isFalse(results[1].isSuccess(), '同一 DML 内の後続重複は block されること');
    }

    @IsTest
    static void allowsSameTimeOnDifferentUnits() {
        Unit__c unitA = createTestUnit('別部屋物件A', '101');
        Unit__c unitB = createTestUnit('別部屋物件B', '201');
        insert buildReservation(
            unitA.Id,
            Datetime.newInstance(2026, 9, 1, 10, 0, 0),
            Datetime.newInstance(2026, 9, 1, 11, 0, 0),
            STATUS_CONFIRMED
        );

        ViewingReservation__c otherUnit = buildReservation(
            unitB.Id,
            Datetime.newInstance(2026, 9, 1, 10, 0, 0),
            Datetime.newInstance(2026, 9, 1, 11, 0, 0),
            STATUS_CONFIRMED
        );

        Test.startTest();
        Database.SaveResult result = Database.insert(otherUnit, false);
        Test.stopTest();

        Assert.isTrue(result.isSuccess(), '別 Unit なら同一時間帯でも許可されること');
    }
}

/**
 * BotViewingService のテスト
 * /bot/viewing-slots(計算型空き枠: 営業時間 10:00-18:00 JST・30 分粒度 − 仮予約/確定)
 * /bot/create-viewing(空き検証 → 仮予約作成・衝突時は前後枠 + 代替枠・同一会話は duplicate)
 * タイムゾーン非依存にするため、日時はすべて GMT 起点(JST = GMT+9)で構築する。
 */
@IsTest
private class BotViewingServiceTest {
    private static final Integer JST_OFFSET_HOURS = 9;
    private static final String STATUS_PROVISIONAL = '仮予約';
    private static final String STATUS_CONFIRMED = '確定';

    @TestSetup
    static void setup() {
        Account owner = BotTestDataFactory.createOwnerAccount('内見テストオーナー');
        Property__c property = BotTestDataFactory.createProperty('内見テストハイツ', 'ナイケンテストハイツ', owner.Id);
        BotTestDataFactory.createUnit(property.Id, '101', '空室');
    }

    /** JST の壁時計(日付 + 時分)を GMT の Datetime に変換する */
    private static Datetime jstDatetime(Date d, Integer hourJst, Integer minuteJst) {
        return Datetime.newInstanceGmt(d, Time.newInstance(hourJst, minuteJst, 0, 0))
            .addHours(-JST_OFFSET_HOURS);
    }

    private static String isoUtc(Datetime gmtInstant) {
        return gmtInstant.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\'');
    }

    private static String formatDate(Date d) {
        return Datetime.newInstanceGmt(d, Time.newInstance(0, 0, 0, 0)).formatGmt('yyyy-MM-dd');
    }

    private static Date futureDay() {
        return Date.today().addDays(10);
    }

    private static Unit__c getUnit() {
        return [SELECT Id, RoomNumber__c FROM Unit__c WHERE RoomNumber__c = '101' LIMIT 1];
    }

    private static List<String> timesOfDay(Map<String, Object> data, Integer index) {
        List<Object> days = (List<Object>) data.get('days');
        Map<String, Object> day = (Map<String, Object>) days[index];
        List<String> results = new List<String>();
        for (Object t : (List<Object>) day.get('times')) {
            results.add((String) t);
        }
        return results;
    }

    // -----------------------------------------------------------------------
    // viewing-slots
    // -----------------------------------------------------------------------

    @IsTest
    static void slotsReturnFullBusinessDayWhenNoReservations() {
        Map<String, Object> data = BotViewingService.getSlots(new Map<String, Object>{
            'unitId' => getUnit().Id,
            'date' => formatDate(futureDay())
        });

        Assert.areEqual(true, data.get('found'), '部屋が特定されること');
        Assert.areEqual(true, data.get('viewable'), '内見可能であること');
        List<String> times = timesOfDay(data, 0);
        Assert.areEqual(16, times.size(), '10:00-18:00 の 30 分粒度は 16 枠');
        Assert.areEqual('10:00', times[0], '先頭は営業開始 10:00');
        Assert.areEqual('17:30', times[times.size() - 1], '最終枠は 17:30 開始');
    }

    @IsTest
    static void slotsExcludeOverlappingBlockingReservations() {
        Unit__c unit = getUnit();
        Date target = futureDay();
        insert new ViewingReservation__c(
            Unit__c = unit.Id,
            ReservedAt__c = jstDatetime(target, 15, 0),
            EndAt__c = jstDatetime(target, 16, 0),
            Status__c = STATUS_CONFIRMED
        );

        Map<String, Object> data = BotViewingService.getSlots(new Map<String, Object>{
            'unitId' => unit.Id,
            'date' => formatDate(target)
        });

        List<String> times = timesOfDay(data, 0);
        Assert.isFalse(times.contains('15:00'), '既存予約と重なる 15:00 は除外');
        Assert.isFalse(times.contains('15:30'), '既存予約と重なる 15:30 は除外');
        Assert.isTrue(times.contains('14:30'), '直前の 14:30 は空き');
        Assert.isTrue(times.contains('16:00'), '終了直後の 16:00 は空き');
        Assert.areEqual(14, times.size(), '16 枠 − 予約 2 枠 = 14 枠');
    }

    @IsTest
    static void slotsResolveUnitByPropertyNameAndRoomNumber() {
        Map<String, Object> data = BotViewingService.getSlots(new Map<String, Object>{
            'propertyName' => '内見テストハイツ',
            'roomNumber' => '101',
            'date' => formatDate(futureDay())
        });

        Assert.areEqual(true, data.get('found'), '物件名 + 部屋番号で特定できること');
        Map<String, Object> unitData = (Map<String, Object>) data.get('unit');
        Assert.areEqual('101', unitData.get('roomNumber'), '101 号室が返ること');
    }

    @IsTest
    static void slotsReturnUnitCandidatesWhenMultipleViewableUnits() {
        Property__c property = [SELECT Id FROM Property__c LIMIT 1];
        BotTestDataFactory.createUnit(property.Id, '102', '空室');

        Map<String, Object> data = BotViewingService.getSlots(new Map<String, Object>{
            'propertyName' => '内見テストハイツ',
            'date' => formatDate(futureDay())
        });

        Assert.areEqual(false, data.get('found'), '部屋が複数のときは絞り込みを促す');
        Assert.areEqual(2, ((List<Object>) data.get('candidates')).size(), '内見可能な 2 部屋が候補で返ること');
    }

    @IsTest
    static void slotsDefaultRangeIsSevenDaysFromToday() {
        Map<String, Object> data = BotViewingService.getSlots(new Map<String, Object>{
            'unitId' => getUnit().Id
        });

        List<Object> days = (List<Object>) data.get('days');
        Assert.areEqual(7, days.size(), '日付省略時は向こう 7 日');
        Datetime nowJstShifted = Datetime.now().addHours(JST_OFFSET_HOURS);
        Date todayJst = nowJstShifted.dateGmt();
        Assert.areEqual(formatDate(todayJst), ((Map<String, Object>) days[0]).get('date'), '先頭は JST の今日');
    }

    @IsTest
    static void slotsEmptyWhenUnitNotViewable() {
        Unit__c unit = getUnit();
        unit.Status__c = '入居中';
        update unit;

        Map<String, Object> data = BotViewingService.getSlots(new Map<String, Object>{
            'unitId' => unit.Id,
            'date' => formatDate(futureDay())
        });

        Assert.areEqual(false, data.get('viewable'), '入居中は内見不可');
        Assert.areEqual(0, ((List<Object>) data.get('days')).size(), '空き枠は返さない');
        Assert.isTrue(String.valueOf(data.get('message')).contains('内見'), 'メッセージ: ' + data.get('message'));
    }

    @IsTest
    static void slotsRespectViewingAvailableFrom() {
        Unit__c unit = getUnit();
        Date target = futureDay();
        unit.ViewingAvailableFrom__c = target.addDays(1);
        update unit;

        Map<String, Object> data = BotViewingService.getSlots(new Map<String, Object>{
            'unitId' => unit.Id,
            'date' => formatDate(target)
        });

        Assert.areEqual(0, timesOfDay(data, 0).size(), '内見可能開始日前は空き枠なし');
        Assert.isTrue(
            String.valueOf(data.get('message')).contains('内見可能開始日'),
            'メッセージ: ' + data.get('message')
        );
    }

    @IsTest
    static void slotsRejectInvalidDateFormat() {
        try {
            BotViewingService.getSlots(new Map<String, Object>{
                'unitId' => getUnit().Id,
                'date' => 'あした'
            });
            Assert.fail('BotValidationException が発生すること');
        } catch (BotValidationException e) {
            Assert.isTrue(e.getMessage().contains('date'), 'メッセージ: ' + e.getMessage());
        }
    }

    @IsTest
    static void slotsRequireUnitOrPropertyInput() {
        try {
            BotViewingService.getSlots(new Map<String, Object>());
            Assert.fail('BotValidationException が発生すること');
        } catch (BotValidationException e) {
            Assert.isTrue(e.getMessage().contains('unitId'), 'メッセージ: ' + e.getMessage());
        }
    }

    // -----------------------------------------------------------------------
    // create-viewing
    // -----------------------------------------------------------------------

    @IsTest
    static void createViewingCreatesProvisionalReservation() {
        Unit__c unit = getUnit();
        Date target = futureDay();
        Datetime startAt = jstDatetime(target, 15, 0);

        Map<String, Object> data = BotViewingService.createViewing(new Map<String, Object>{
            'unitId' => unit.Id,
            'startAt' => isoUtc(startAt),
            'visitorName' => '内見花子',
            'visitorPhone' => '080-1234-5678',
            'channel' => 'voice',
            'connectContactId' => 'conv-create-1'
        });

        Assert.areEqual(true, data.get('created'), '作成されること');
        Assert.areEqual(false, data.get('duplicate'), 'duplicate=false');
        Assert.isTrue(String.valueOf(data.get('reservationNumber')).startsWith('VR-'), '予約番号は VR-xxxx');
        ViewingReservation__c saved = [
            SELECT Status__c, ReservedAt__c, EndAt__c, Channel__c, VisitorName__c, VisitorPhone__c, ConnectContactId__c
            FROM ViewingReservation__c
            WHERE Id = :(Id) data.get('reservationId')
        ];
        Assert.areEqual(STATUS_PROVISIONAL, saved.Status__c, 'ステータスは仮予約');
        Assert.areEqual(startAt, saved.ReservedAt__c, '開始日時');
        Assert.areEqual(startAt.addMinutes(30), saved.EndAt__c, '終了 = 開始 + 30 分');
        Assert.areEqual('bot-voice', saved.Channel__c, 'voice は bot-voice に解決');
        Assert.areEqual('内見花子', saved.VisitorName__c, '予約者名');
        Assert.areEqual('conv-create-1', saved.ConnectContactId__c, '会話 ID');
    }

    @IsTest
    static void createViewingConflictReturnsAlternatives() {
        Unit__c unit = getUnit();
        Date target = futureDay();
        insert new ViewingReservation__c(
            Unit__c = unit.Id,
            ReservedAt__c = jstDatetime(target, 15, 0),
            EndAt__c = jstDatetime(target, 16, 0),
            Status__c = STATUS_PROVISIONAL
        );

        Map<String, Object> data = BotViewingService.createViewing(new Map<String, Object>{
            'unitId' => unit.Id,
            'startAt' => isoUtc(jstDatetime(target, 15, 30))
        });

        Assert.areEqual(false, data.get('created'), '作成しない');
        Assert.areEqual(true, data.get('conflict'), 'conflict=true');
        List<Object> alternatives = (List<Object>) data.get('alternatives');
        Assert.isTrue(alternatives.size() > 0 && alternatives.size() <= 3, '代替枠は 1〜3 件: ' + alternatives.size());
        for (Object alt : alternatives) {
            Map<String, Object> altMap = (Map<String, Object>) alt;
            Boolean isBlockedTime = altMap.get('time') == '15:00' || altMap.get('time') == '15:30';
            Boolean isSameDay = altMap.get('date') == formatDate(target);
            Assert.isFalse(isSameDay && isBlockedTime, '埋まっている枠を代替候補にしない: ' + altMap);
        }
        // 並び順: 先頭は直前(14:30)→直後(16:00)
        Assert.areEqual('14:30', ((Map<String, Object>) alternatives[0]).get('time'), '代替の先頭は直前枠');
        Assert.areEqual('16:00', ((Map<String, Object>) alternatives[1]).get('time'), '代替の 2 件目は直後枠');
        Assert.areEqual(1, [SELECT COUNT() FROM ViewingReservation__c], 'レコードは増えない');
    }

    @IsTest
    static void createViewingConflictReturnsBeforeAndAfter() {
        Unit__c unit = getUnit();
        Date target = futureDay();
        insert new ViewingReservation__c(
            Unit__c = unit.Id,
            ReservedAt__c = jstDatetime(target, 15, 0),
            EndAt__c = jstDatetime(target, 15, 30),
            Status__c = STATUS_CONFIRMED
        );

        Map<String, Object> data = BotViewingService.createViewing(new Map<String, Object>{
            'unitId' => unit.Id,
            'startAt' => isoUtc(jstDatetime(target, 15, 0))
        });

        Assert.areEqual(true, data.get('conflict'), 'conflict=true');
        Map<String, Object> before = (Map<String, Object>) data.get('before');
        Map<String, Object> after = (Map<String, Object>) data.get('after');
        Assert.isNotNull(before, '直前枠が返る');
        Assert.isNotNull(after, '直後枠が返る');
        Assert.areEqual('14:30', before.get('time'), '直前は希望の 30 分前');
        Assert.areEqual('15:30', after.get('time'), '直後は希望の 30 分後');
        Assert.areEqual(formatDate(target), before.get('date'), '直前は同日');
        Assert.areEqual(formatDate(target), after.get('date'), '直後は同日');
        List<Object> alternatives = (List<Object>) data.get('alternatives');
        Assert.areEqual('14:30', ((Map<String, Object>) alternatives[0]).get('time'), '代替の先頭は直前');
        Assert.areEqual('15:30', ((Map<String, Object>) alternatives[1]).get('time'), '代替の 2 件目は直後');
    }

    @IsTest
    static void createViewingConflictBeforeNullWhenNoEarlierSlot() {
        Unit__c unit = getUnit();
        Date target = futureDay();
        insert new ViewingReservation__c(
            Unit__c = unit.Id,
            ReservedAt__c = jstDatetime(target, 10, 0),
            EndAt__c = jstDatetime(target, 10, 30),
            Status__c = STATUS_CONFIRMED
        );

        Map<String, Object> data = BotViewingService.createViewing(new Map<String, Object>{
            'unitId' => unit.Id,
            'startAt' => isoUtc(jstDatetime(target, 10, 0))
        });

        Assert.areEqual(true, data.get('conflict'), 'conflict=true');
        Assert.isNull(data.get('before'), '営業開始 10:00 の前は空きなし → before=null');
        Map<String, Object> after = (Map<String, Object>) data.get('after');
        Assert.isNotNull(after, '直後枠は返る');
        Assert.areEqual('10:30', after.get('time'), '直後は 10:30');
    }

    @IsTest
    static void createViewingConflictAfterNullWhenNoLaterSlot() {
        Unit__c unit = getUnit();
        Date target = futureDay();
        insert new ViewingReservation__c(
            Unit__c = unit.Id,
            ReservedAt__c = jstDatetime(target, 17, 30),
            EndAt__c = jstDatetime(target, 18, 0),
            Status__c = STATUS_CONFIRMED
        );

        Map<String, Object> data = BotViewingService.createViewing(new Map<String, Object>{
            'unitId' => unit.Id,
            'startAt' => isoUtc(jstDatetime(target, 17, 30))
        });

        Assert.areEqual(true, data.get('conflict'), 'conflict=true');
        Assert.isNull(data.get('after'), '最終枠 17:30 の後は空きなし → after=null');
        Map<String, Object> before = (Map<String, Object>) data.get('before');
        Assert.isNotNull(before, '直前枠は返る');
        Assert.areEqual('17:00', before.get('time'), '直前は 17:00');
    }

    @IsTest
    static void createViewingConflictSkipsFilledAdjacentSlots() {
        Unit__c unit = getUnit();
        Date target = futureDay();
        // 14:30-16:00 を予約 → 14:30 / 15:00 / 15:30 が埋まる
        insert new ViewingReservation__c(
            Unit__c = unit.Id,
            ReservedAt__c = jstDatetime(target, 14, 30),
            EndAt__c = jstDatetime(target, 16, 0),
            Status__c = STATUS_CONFIRMED
        );

        Map<String, Object> data = BotViewingService.createViewing(new Map<String, Object>{
            'unitId' => unit.Id,
            'startAt' => isoUtc(jstDatetime(target, 15, 0))
        });

        Assert.areEqual(true, data.get('conflict'), 'conflict=true');
        Map<String, Object> before = (Map<String, Object>) data.get('before');
        Map<String, Object> after = (Map<String, Object>) data.get('after');
        Assert.isNotNull(before, '更に前の空きが返る');
        Assert.isNotNull(after, '更に後の空きが返る');
        Assert.areEqual('14:00', before.get('time'), '隣接 14:30 が埋まっていれば更に前の 14:00');
        Assert.areEqual('16:00', after.get('time'), '隣接 15:30 が埋まっていれば更に後の 16:00');
    }

    @IsTest
    static void createViewingDuplicateSameConversationReturnsExisting() {
        Unit__c unit = getUnit();
        Map<String, Object> params = new Map<String, Object>{
            'unitId' => unit.Id,
            'startAt' => isoUtc(jstDatetime(futureDay(), 11, 0)),
            'connectContactId' => 'conv-dup-1'
        };
        Map<String, Object> first = BotViewingService.createViewing(params);

        Map<String, Object> second = BotViewingService.createViewing(params);

        Assert.areEqual(true, second.get('duplicate'), '同一会話の再送は duplicate=true');
        Assert.areEqual(first.get('reservationNumber'), second.get('reservationNumber'), '既存の予約番号を返す');
        Assert.areEqual(1, [SELECT COUNT() FROM ViewingReservation__c], '二重起票しない');
    }

    @IsTest
    static void createViewingRejectsNonSlotBoundaryStart() {
        try {
            BotViewingService.createViewing(new Map<String, Object>{
                'unitId' => getUnit().Id,
                'startAt' => isoUtc(jstDatetime(futureDay(), 15, 10))
            });
            Assert.fail('BotValidationException が発生すること');
        } catch (BotValidationException e) {
            Assert.isTrue(e.getMessage().contains('30'), 'メッセージ: ' + e.getMessage());
        }
    }

    @IsTest
    static void createViewingRejectsOutsideBusinessHours() {
        for (Integer hourJst : new List<Integer>{ 9, 18 }) {
            try {
                BotViewingService.createViewing(new Map<String, Object>{
                    'unitId' => getUnit().Id,
                    'startAt' => isoUtc(jstDatetime(futureDay(), hourJst, 0))
                });
                Assert.fail('BotValidationException が発生すること: ' + hourJst + '時');
            } catch (BotValidationException e) {
                Assert.isTrue(e.getMessage().contains('営業時間'), 'メッセージ: ' + e.getMessage());
            }
        }
    }

    @IsTest
    static void createViewingRejectsPastStart() {
        try {
            BotViewingService.createViewing(new Map<String, Object>{
                'unitId' => getUnit().Id,
                'startAt' => isoUtc(jstDatetime(Date.today().addDays(-1), 15, 0))
            });
            Assert.fail('BotValidationException が発生すること');
        } catch (BotValidationException e) {
            Assert.isTrue(e.getMessage().contains('過去'), 'メッセージ: ' + e.getMessage());
        }
    }

    @IsTest
    static void createViewingRejectsUnknownChannel() {
        try {
            BotViewingService.createViewing(new Map<String, Object>{
                'unitId' => getUnit().Id,
                'startAt' => isoUtc(jstDatetime(futureDay(), 15, 0)),
                'channel' => 'fax'
            });
            Assert.fail('BotValidationException が発生すること');
        } catch (BotValidationException e) {
            Assert.isTrue(e.getMessage().contains('channel'), 'メッセージ: ' + e.getMessage());
        }
    }

    @IsTest
    static void createViewingRejectsNotViewableUnit() {
        Unit__c unit = getUnit();
        unit.Status__c = '入居中';
        update unit;

        try {
            BotViewingService.createViewing(new Map<String, Object>{
                'unitId' => unit.Id,
                'startAt' => isoUtc(jstDatetime(futureDay(), 15, 0))
            });
            Assert.fail('BotValidationException が発生すること');
        } catch (BotValidationException e) {
            Assert.isTrue(e.getMessage().contains('内見'), 'メッセージ: ' + e.getMessage());
        }
    }

    @IsTest
    static void createViewingRequiresUnitIdAndStartAt() {
        try {
            BotViewingService.createViewing(new Map<String, Object>{ 'startAt' => '2026-09-01T06:00:00Z' });
            Assert.fail('unitId 欠落は BotValidationException');
        } catch (BotValidationException e) {
            Assert.isTrue(e.getMessage().contains('unitId'), 'メッセージ: ' + e.getMessage());
        }
        try {
            BotViewingService.createViewing(new Map<String, Object>{ 'unitId' => getUnit().Id });
            Assert.fail('startAt 欠落は BotValidationException');
        } catch (BotValidationException e) {
            Assert.isTrue(e.getMessage().contains('startAt'), 'メッセージ: ' + e.getMessage());
        }
    }
}

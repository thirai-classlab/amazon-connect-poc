/**
 * /bot/viewing-slots + /bot/create-viewing — 内見予約サービス(設計: docs/draft/viewing-reservation-redesign.md §6)
 *
 * 空き枠は計算型: 営業時間 10:00-18:00 JST・30 分粒度から、同一 Unit の 仮予約/確定 と
 * 重なる枠を除いて導出する(枠オブジェクトなし・§3-2)。判定コア(BLOCKING_STATUSES /
 * effectiveEndAt)は ViewingOverlapService と共有し、DB 層の正はトリガが担う。
 * create-viewing は起票前に同一判定を先行実行し、衝突時は conflict=true + 代替枠を返す。
 * 同一会話(ConnectContactId × Unit × 開始日時)の再送は duplicate=true で既存予約を返す。
 * 注: スタッフ稼働の横断制約(MAX_PARALLEL_VIEWINGS)は PoC では導入しない(§3-2 の任意条件)。
 */
public with sharing class BotViewingService {
    private static final Integer SLOT_MINUTES = 30;
    private static final Integer BUSINESS_START_MINUTES = 600; // 10:00 JST
    private static final Integer BUSINESS_END_MINUTES = 1080; // 18:00 JST
    private static final Integer JST_OFFSET_MINUTES = 540;
    private static final Integer DEFAULT_RANGE_DAYS = 7;
    private static final Integer ALTERNATIVE_LIMIT = 3;
    private static final Integer PROPERTY_CANDIDATE_LIMIT = 10;
    private static final Long SLOT_EPOCH_MS = 30 * 60 * 1000L;
    private static final String STATUS_PROVISIONAL = '仮予約';
    private static final String BUSINESS_HOURS_LABEL = '10:00-18:00';
    private static final Set<String> VIEWABLE_UNIT_STATUSES = new Set<String>{ '空室', '退去予定' };
    private static final Map<String, String> CHANNEL_ALIASES = new Map<String, String>{
        'voice' => 'bot-voice',
        'bot-voice' => 'bot-voice',
        'chat' => 'bot-chat',
        'bot-chat' => 'bot-chat',
        'phone' => 'phone',
        'web' => 'web',
        'manual' => 'manual'
    };

    // -----------------------------------------------------------------------
    // /bot/viewing-slots
    // -----------------------------------------------------------------------

    public static Map<String, Object> getSlots(Map<String, Object> params) {
        String unitId = BotParams.optString(params, 'unitId');
        String propertyId = BotParams.optString(params, 'propertyId');
        String propertyName = BotParams.optString(params, 'propertyName');
        if (unitId == null && propertyId == null && propertyName == null) {
            throw new BotValidationException('unitId、または propertyId / propertyName のいずれかを指定してください。');
        }
        Object resolved = resolveUnit(unitId, propertyId, propertyName, BotParams.optString(params, 'roomNumber'));
        if (resolved instanceof Map<String, Object>) {
            return (Map<String, Object>) resolved; // 未特定(候補一覧 or メッセージ)
        }
        Unit__c unit = (Unit__c) resolved;
        List<Date> days = resolveTargetDays(BotParams.optString(params, 'date'));
        if (!VIEWABLE_UNIT_STATUSES.contains(unit.Status__c)) {
            return buildSlotsResult(unit, false, new List<Object>(),
                'この部屋は現在内見のご案内ができません(募集状況: ' + unit.Status__c + ')。');
        }
        List<ViewingReservation__c> existing = queryBlockingReservations(
            unit.Id,
            jstToGmt(days[0], BUSINESS_START_MINUTES),
            jstToGmt(days[days.size() - 1], BUSINESS_END_MINUTES)
        );
        Datetime nowGmt = Datetime.now();
        Boolean hasAnySlot = false;
        List<Object> dayEntries = new List<Object>();
        for (Date day : days) {
            List<Integer> offsets = freeMinuteOffsets(unit, day, existing, nowGmt);
            hasAnySlot = hasAnySlot || !offsets.isEmpty();
            dayEntries.add(new Map<String, Object>{ 'date' => formatDate(day), 'times' => toTimeLabels(offsets) });
        }
        String message = null;
        Date availableFrom = unit.ViewingAvailableFrom__c;
        if (availableFrom != null && days[days.size() - 1] < availableFrom) {
            message = '内見可能開始日は ' + formatDate(availableFrom) + ' です。それ以降の日付で再照会してください。';
        } else if (!hasAnySlot) {
            message = '指定された期間に空き枠がありません。別の日付で再照会してください。';
        }
        return buildSlotsResult(unit, true, dayEntries, message);
    }

    // -----------------------------------------------------------------------
    // /bot/create-viewing
    // -----------------------------------------------------------------------

    public static Map<String, Object> createViewing(Map<String, Object> params) {
        Id unitId = BotParams.toId(BotParams.requireString(params, 'unitId'), 'unitId');
        Datetime startAt = parseStartAt(BotParams.requireString(params, 'startAt'));
        String channel = resolveChannel(BotParams.optString(params, 'channel'));
        // Lambda 側で qconnect セッションから解決される(create-case と同方式・解決失敗時は null)
        String connectContactId = BotParams.optString(params, 'connectContactId');
        Unit__c unit = findUnitById(unitId);
        if (unit == null) {
            throw new BotValidationException('unitId に該当する部屋が見つかりません: ' + unitId);
        }
        validateStartAt(startAt, unit);
        Datetime endAt = startAt.addMinutes(SLOT_MINUTES);

        Map<String, Object> duplicate = findSameConversationReservation(connectContactId, unit, startAt);
        if (duplicate != null) {
            return duplicate;
        }

        Date targetDay = jstDateOf(startAt);
        List<ViewingReservation__c> existing = queryBlockingReservations(
            unit.Id,
            jstToGmt(targetDay, BUSINESS_START_MINUTES),
            jstToGmt(targetDay.addDays(DEFAULT_RANGE_DAYS - 1), BUSINESS_END_MINUTES)
        );
        if (overlapsAny(existing, startAt, endAt)) {
            return buildConflictResult(unit, targetDay, jstMinutesOfDay(startAt), existing);
        }

        ViewingReservation__c reservation = new ViewingReservation__c(
            Unit__c = unit.Id,
            ReservedAt__c = startAt,
            EndAt__c = endAt,
            Status__c = STATUS_PROVISIONAL,
            VisitorName__c = BotParams.optString(params, 'visitorName'),
            VisitorPhone__c = BotParams.optString(params, 'visitorPhone'),
            Channel__c = channel,
            ConnectContactId__c = connectContactId
        );
        try {
            insert reservation;
        } catch (DmlException e) {
            if (e.getDmlMessage(0).contains('重なる')) {
                // トリガ(DB 層の正)が競合を検出した場合も conflict + 代替枠で応答する
                return buildConflictResult(unit, targetDay, jstMinutesOfDay(startAt),
                    queryBlockingReservations(
                        unit.Id,
                        jstToGmt(targetDay, BUSINESS_START_MINUTES),
                        jstToGmt(targetDay.addDays(DEFAULT_RANGE_DAYS - 1), BUSINESS_END_MINUTES)
                    ));
            }
            throw new BotValidationException('内見予約を作成できませんでした: ' + e.getDmlMessage(0));
        }
        ViewingReservation__c inserted = [
            SELECT Name FROM ViewingReservation__c WHERE Id = :reservation.Id WITH USER_MODE
        ];
        return new Map<String, Object>{
            'created' => true,
            'duplicate' => false,
            'conflict' => false,
            'reservationId' => reservation.Id,
            'reservationNumber' => inserted.Name,
            'unit' => toUnitData(unit),
            'date' => formatDate(targetDay),
            'startTime' => toTimeLabel(jstMinutesOfDay(startAt)),
            'endTime' => toTimeLabel(jstMinutesOfDay(startAt) + SLOT_MINUTES),
            'status' => STATUS_PROVISIONAL,
            'alternatives' => new List<Object>(),
            'message' => '仮予約を受け付けました。担当者が確認のうえ、確定のご連絡をします。'
        };
    }

    // -----------------------------------------------------------------------
    // 部屋の解決(unit-availability と同じ解決系)
    // -----------------------------------------------------------------------

    /** Unit__c を返す。未特定時は応答 Map(found=false の候補一覧 or メッセージ)を返す */
    private static Object resolveUnit(String unitId, String propertyId, String propertyName, String roomNumber) {
        if (unitId != null) {
            Unit__c unit = findUnitById(BotParams.toId(unitId, 'unitId'));
            if (unit == null) {
                throw new BotValidationException('unitId に該当する部屋が見つかりません: ' + unitId);
            }
            return unit;
        }
        List<Property__c> properties = findProperties(propertyId, propertyName);
        if (properties.isEmpty()) {
            return buildUnresolvedResult(new List<Object>(), '該当する物件が見つかりませんでした: ' + (propertyName != null ? propertyName : propertyId));
        }
        if (properties.size() > 1) {
            return buildUnresolvedResult(toPropertyCandidates(properties), '複数の物件が一致しました。候補から物件を特定してください。');
        }
        List<Unit__c> units = findUnits(properties[0].Id, roomNumber);
        if (units.isEmpty()) {
            return buildUnresolvedResult(new List<Object>(), '該当する部屋が見つかりませんでした。');
        }
        if (units.size() == 1) {
            return units[0];
        }
        List<Unit__c> viewableUnits = new List<Unit__c>();
        for (Unit__c unit : units) {
            if (VIEWABLE_UNIT_STATUSES.contains(unit.Status__c)) {
                viewableUnits.add(unit);
            }
        }
        if (viewableUnits.size() == 1) {
            return viewableUnits[0];
        }
        if (viewableUnits.isEmpty()) {
            return buildUnresolvedResult(new List<Object>(), 'この物件に内見可能な部屋がありません。');
        }
        return buildUnresolvedResult(toUnitCandidates(viewableUnits), '内見可能な部屋が複数あります。roomNumber で部屋を特定して再照会してください。');
    }

    private static List<Property__c> findProperties(String propertyId, String propertyName) {
        if (propertyId != null) {
            Id parsed = BotParams.toId(propertyId, 'propertyId');
            return [SELECT Id, Name, Address__c FROM Property__c WHERE Id = :parsed WITH USER_MODE LIMIT 1];
        }
        String likeKey = '%' + propertyName + '%';
        return [
            SELECT Id, Name, Address__c
            FROM Property__c
            WHERE Name LIKE :likeKey OR NameKana__c LIKE :likeKey
            WITH USER_MODE
            ORDER BY Name
            LIMIT :PROPERTY_CANDIDATE_LIMIT
        ];
    }

    private static List<Unit__c> findUnits(Id propertyId, String roomNumber) {
        String query = 'SELECT Id, RoomNumber__c, Status__c, ViewingAvailableFrom__c, Property__r.Name'
            + ' FROM Unit__c WHERE Property__c = :propertyId'
            + (roomNumber == null ? '' : ' AND RoomNumber__c = :roomNumber')
            + ' ORDER BY RoomNumber__c';
        return Database.queryWithBinds(
            query,
            new Map<String, Object>{ 'propertyId' => propertyId, 'roomNumber' => roomNumber },
            AccessLevel.USER_MODE
        );
    }

    private static Unit__c findUnitById(Id unitId) {
        List<Unit__c> units = [
            SELECT Id, RoomNumber__c, Status__c, ViewingAvailableFrom__c, Property__r.Name
            FROM Unit__c
            WHERE Id = :unitId
            WITH USER_MODE
            LIMIT 1
        ];
        return units.isEmpty() ? null : units[0];
    }

    // -----------------------------------------------------------------------
    // 空き枠計算(営業時間 − 仮予約/確定)
    // -----------------------------------------------------------------------

    private static List<ViewingReservation__c> queryBlockingReservations(Id unitId, Datetime rangeStart, Datetime rangeEnd) {
        Set<String> blockingStatuses = ViewingOverlapService.BLOCKING_STATUSES;
        Datetime rangeStartShifted = rangeStart.addHours(-1); // EndAt null は開始 +1 時間の枠とみなす
        return [
            SELECT Id, Name, ReservedAt__c, EndAt__c, Status__c
            FROM ViewingReservation__c
            WHERE Unit__c = :unitId
                AND Status__c IN :blockingStatuses
                AND ReservedAt__c < :rangeEnd
                AND (EndAt__c > :rangeStart OR (EndAt__c = null AND ReservedAt__c > :rangeStartShifted))
            WITH USER_MODE
        ];
    }

    private static List<Integer> freeMinuteOffsets(Unit__c unit, Date day, List<ViewingReservation__c> existing, Datetime nowGmt) {
        List<Integer> offsets = new List<Integer>();
        if (unit.ViewingAvailableFrom__c != null && day < unit.ViewingAvailableFrom__c) {
            return offsets;
        }
        for (Integer m = BUSINESS_START_MINUTES; m <= BUSINESS_END_MINUTES - SLOT_MINUTES; m += SLOT_MINUTES) {
            Datetime slotStart = jstToGmt(day, m);
            if (slotStart <= nowGmt) {
                continue;
            }
            if (!overlapsAny(existing, slotStart, slotStart.addMinutes(SLOT_MINUTES))) {
                offsets.add(m);
            }
        }
        return offsets;
    }

    private static Boolean overlapsAny(List<ViewingReservation__c> existing, Datetime slotStart, Datetime slotEnd) {
        for (ViewingReservation__c reservation : existing) {
            Datetime reservationEnd = ViewingOverlapService.effectiveEndAt(reservation.ReservedAt__c, reservation.EndAt__c);
            if (reservation.ReservedAt__c < slotEnd && reservationEnd > slotStart) {
                return true;
            }
        }
        return false;
    }

    // -----------------------------------------------------------------------
    // create-viewing の検証・重複・衝突
    // -----------------------------------------------------------------------

    private static void validateStartAt(Datetime startAt, Unit__c unit) {
        if (Math.mod(startAt.getTime(), SLOT_EPOCH_MS) != 0) {
            throw new BotValidationException('startAt は 30 分単位の開始時刻(例: 15:00 / 15:30)で指定してください。');
        }
        Integer minutes = jstMinutesOfDay(startAt);
        if (minutes < BUSINESS_START_MINUTES || minutes > BUSINESS_END_MINUTES - SLOT_MINUTES) {
            throw new BotValidationException(
                '営業時間(' + BUSINESS_HOURS_LABEL + ' JST)内の開始時刻を指定してください(最終枠は 17:30 開始)。'
            );
        }
        if (startAt <= Datetime.now()) {
            throw new BotValidationException('過去の日時は指定できません。これからの日時を指定してください。');
        }
        if (!VIEWABLE_UNIT_STATUSES.contains(unit.Status__c)) {
            throw new BotValidationException('この部屋は現在内見のご案内ができません(募集状況: ' + unit.Status__c + ')。');
        }
        if (unit.ViewingAvailableFrom__c != null && jstDateOf(startAt) < unit.ViewingAvailableFrom__c) {
            throw new BotValidationException(
                '内見可能開始日(' + formatDate(unit.ViewingAvailableFrom__c) + ')より前の日時は指定できません。'
            );
        }
    }

    /** 同一会話(ConnectContactId × Unit × 開始日時)の再送なら既存予約を duplicate=true で返す */
    private static Map<String, Object> findSameConversationReservation(String connectContactId, Unit__c unit, Datetime startAt) {
        if (connectContactId == null) {
            return null;
        }
        Set<String> blockingStatuses = ViewingOverlapService.BLOCKING_STATUSES;
        List<ViewingReservation__c> sameConversation = [
            SELECT Id, Name, Status__c
            FROM ViewingReservation__c
            WHERE ConnectContactId__c = :connectContactId
                AND Unit__c = :unit.Id
                AND ReservedAt__c = :startAt
                AND Status__c IN :blockingStatuses
            WITH USER_MODE
            LIMIT 1
        ];
        if (sameConversation.isEmpty()) {
            return null;
        }
        Integer minutes = jstMinutesOfDay(startAt);
        return new Map<String, Object>{
            'created' => false,
            'duplicate' => true,
            'conflict' => false,
            'reservationId' => sameConversation[0].Id,
            'reservationNumber' => sameConversation[0].Name,
            'unit' => toUnitData(unit),
            'date' => formatDate(jstDateOf(startAt)),
            'startTime' => toTimeLabel(minutes),
            'endTime' => toTimeLabel(minutes + SLOT_MINUTES),
            'status' => sameConversation[0].Status__c,
            'alternatives' => new List<Object>(),
            'message' => 'この会話で同じ枠の予約を受付済みです。既存の予約番号を案内してください。'
        };
    }

    private static Map<String, Object> buildConflictResult(
        Unit__c unit, Date targetDay, Integer requestedMinutes, List<ViewingReservation__c> existing
    ) {
        Datetime nowGmt = Datetime.now();
        List<Integer> sameDay = freeMinuteOffsets(unit, targetDay, existing, nowGmt);
        Integer beforeOffset = nearestBeforeOffset(sameDay, requestedMinutes);
        Integer afterOffset = nearestAfterOffset(sameDay, requestedMinutes);
        Map<String, Object> before = toSlotData(targetDay, beforeOffset);
        Map<String, Object> after = toSlotData(targetDay, afterOffset);
        return new Map<String, Object>{
            'created' => false,
            'duplicate' => false,
            'conflict' => true,
            'unit' => toUnitData(unit),
            'date' => formatDate(targetDay),
            'startTime' => toTimeLabel(requestedMinutes),
            'before' => before,
            'after' => after,
            'alternatives' => buildAlternatives(
                unit, targetDay, requestedMinutes, existing, sameDay, beforeOffset, afterOffset, nowGmt
            ),
            'message' => buildConflictMessage(requestedMinutes, before, after)
        };
    }

    /** 希望時刻より前で最も近い同日空き枠(offset)。無ければ null */
    private static Integer nearestBeforeOffset(List<Integer> sameDay, Integer requestedMinutes) {
        Integer best = null;
        for (Integer m : sameDay) {
            if (m < requestedMinutes && (best == null || m > best)) {
                best = m;
            }
        }
        return best;
    }

    /** 希望時刻より後で最も近い同日空き枠(offset)。無ければ null */
    private static Integer nearestAfterOffset(List<Integer> sameDay, Integer requestedMinutes) {
        Integer best = null;
        for (Integer m : sameDay) {
            if (m > requestedMinutes && (best == null || m < best)) {
                best = m;
            }
        }
        return best;
    }

    private static Map<String, Object> toSlotData(Date day, Integer offset) {
        if (offset == null) {
            return null;
        }
        return new Map<String, Object>{ 'date' => formatDate(day), 'time' => toTimeLabel(offset) };
    }

    /**
     * 代替枠(最大 3 件)。並び順は before → after → それ以外の近い順。
     * before/after は同日の直前・直後の空き枠(存在すれば必ず先頭 2 件に含める)。
     * 同日にそれ以外の空きが足りなければ翌日以降から近い順で補完する。
     */
    private static List<Object> buildAlternatives(
        Unit__c unit, Date targetDay, Integer requestedMinutes, List<ViewingReservation__c> existing,
        List<Integer> sameDay, Integer beforeOffset, Integer afterOffset, Datetime nowGmt
    ) {
        List<Object> alternatives = new List<Object>();
        Set<Integer> usedOffsets = new Set<Integer>();
        if (beforeOffset != null) {
            alternatives.add(toSlotData(targetDay, beforeOffset));
            usedOffsets.add(beforeOffset);
        }
        if (afterOffset != null) {
            alternatives.add(toSlotData(targetDay, afterOffset));
            usedOffsets.add(afterOffset);
        }
        List<Integer> remaining = new List<Integer>();
        for (Integer m : sameDay) {
            if (!usedOffsets.contains(m)) {
                remaining.add(m);
            }
        }
        while (alternatives.size() < ALTERNATIVE_LIMIT && !remaining.isEmpty()) {
            Integer nearestIndex = 0;
            for (Integer i = 1; i < remaining.size(); i++) {
                if (Math.abs(remaining[i] - requestedMinutes) < Math.abs(remaining[nearestIndex] - requestedMinutes)) {
                    nearestIndex = i;
                }
            }
            alternatives.add(toSlotData(targetDay, remaining[nearestIndex]));
            remaining.remove(nearestIndex);
        }
        for (Integer offset = 1; offset < DEFAULT_RANGE_DAYS && alternatives.size() < ALTERNATIVE_LIMIT; offset++) {
            Date day = targetDay.addDays(offset);
            for (Integer m : freeMinuteOffsets(unit, day, existing, nowGmt)) {
                if (alternatives.size() >= ALTERNATIVE_LIMIT) {
                    break;
                }
                alternatives.add(new Map<String, Object>{ 'date' => formatDate(day), 'time' => toTimeLabel(m) });
            }
        }
        return alternatives;
    }

    /** conflict 応答の message を before/after の有無で分岐して組み立てる(音声/チャットで読み上げる想定)*/
    private static String buildConflictMessage(Integer requestedMinutes, Map<String, Object> before, Map<String, Object> after) {
        String startTime = toTimeLabel(requestedMinutes);
        String head = 'ご希望の ' + startTime + ' はすでに予約が入っています。';
        if (before == null && after == null) {
            return head + '同日に空きがないため、翌日以降の近い枠をご案内します。';
        }
        if (before != null && after != null) {
            return head + '前後の空き時間(直前 ' + before.get('time') + '・直後 ' + after.get('time') + ')をご案内します。';
        }
        if (before != null) {
            return head + '直前の空き時間 ' + before.get('time') + ' をご案内します。';
        }
        return head + '直後の空き時間 ' + after.get('time') + ' をご案内します。';
    }

    private static String resolveChannel(String channel) {
        if (channel == null) {
            return null;
        }
        String resolved = CHANNEL_ALIASES.get(channel.toLowerCase());
        if (resolved == null) {
            throw new BotValidationException(
                'channel が不正です: ' + channel
                + '。channel を次のいずれかに変更して再実行してください: voice / chat / phone / web / manual'
            );
        }
        return resolved;
    }

    private static Datetime parseStartAt(String raw) {
        try {
            return (Datetime) JSON.deserialize('"' + raw + '"', Datetime.class);
        } catch (Exception e) {
            throw new BotValidationException('startAt は ISO8601 形式(例: 2026-08-11T15:00:00+09:00)で指定してください: ' + raw);
        }
    }

    // -----------------------------------------------------------------------
    // 日付・応答整形ユーティリティ(JST = GMT+9・DST なし)
    // -----------------------------------------------------------------------

    private static List<Date> resolveTargetDays(String dateRaw) {
        if (dateRaw != null) {
            if (!Pattern.matches('^\\d{4}-\\d{2}-\\d{2}$', dateRaw)) {
                throw new BotValidationException('date は YYYY-MM-DD 形式(例: 2026-08-11)で指定してください: ' + dateRaw);
            }
            return new List<Date>{ Date.valueOf(dateRaw) };
        }
        Date todayJst = jstDateOf(Datetime.now());
        List<Date> days = new List<Date>();
        for (Integer i = 0; i < DEFAULT_RANGE_DAYS; i++) {
            days.add(todayJst.addDays(i));
        }
        return days;
    }

    private static Datetime jstToGmt(Date day, Integer minutesOfDay) {
        return Datetime.newInstanceGmt(day, Time.newInstance(0, 0, 0, 0)).addMinutes(minutesOfDay - JST_OFFSET_MINUTES);
    }

    private static Date jstDateOf(Datetime gmtInstant) {
        return gmtInstant.addMinutes(JST_OFFSET_MINUTES).dateGmt();
    }

    private static Integer jstMinutesOfDay(Datetime gmtInstant) {
        Datetime shifted = gmtInstant.addMinutes(JST_OFFSET_MINUTES);
        return shifted.hourGmt() * 60 + shifted.minuteGmt();
    }

    private static String formatDate(Date day) {
        return Datetime.newInstanceGmt(day, Time.newInstance(0, 0, 0, 0)).formatGmt('yyyy-MM-dd');
    }

    private static String toTimeLabel(Integer minutesOfDay) {
        Integer hour = minutesOfDay / 60;
        Integer minute = Math.mod(minutesOfDay, 60);
        return (hour < 10 ? '0' + hour : String.valueOf(hour)) + ':' + (minute < 10 ? '0' + minute : String.valueOf(minute));
    }

    private static List<String> toTimeLabels(List<Integer> offsets) {
        List<String> labels = new List<String>();
        for (Integer m : offsets) {
            labels.add(toTimeLabel(m));
        }
        return labels;
    }

    private static Map<String, Object> buildSlotsResult(Unit__c unit, Boolean isViewable, List<Object> dayEntries, String message) {
        return new Map<String, Object>{
            'found' => true,
            'viewable' => isViewable,
            'unit' => toUnitData(unit),
            'candidates' => new List<Object>(),
            'slotMinutes' => SLOT_MINUTES,
            'businessHours' => BUSINESS_HOURS_LABEL,
            'days' => dayEntries,
            'message' => message
        };
    }

    private static Map<String, Object> buildUnresolvedResult(List<Object> candidates, String message) {
        return new Map<String, Object>{
            'found' => false,
            'viewable' => false,
            'unit' => null,
            'candidates' => candidates,
            'slotMinutes' => SLOT_MINUTES,
            'businessHours' => BUSINESS_HOURS_LABEL,
            'days' => new List<Object>(),
            'message' => message
        };
    }

    private static List<Object> toPropertyCandidates(List<Property__c> properties) {
        List<Object> results = new List<Object>();
        for (Property__c property : properties) {
            results.add(new Map<String, Object>{
                'id' => property.Id,
                'name' => property.Name,
                'address' => property.Address__c
            });
        }
        return results;
    }

    private static List<Object> toUnitCandidates(List<Unit__c> units) {
        List<Object> results = new List<Object>();
        for (Unit__c unit : units) {
            results.add(new Map<String, Object>{
                'unitId' => unit.Id,
                'roomNumber' => unit.RoomNumber__c,
                'status' => unit.Status__c
            });
        }
        return results;
    }

    private static Map<String, Object> toUnitData(Unit__c unit) {
        return new Map<String, Object>{
            'id' => unit.Id,
            'roomNumber' => unit.RoomNumber__c,
            'propertyName' => unit.Property__r?.Name,
            'status' => unit.Status__c
        };
    }
}

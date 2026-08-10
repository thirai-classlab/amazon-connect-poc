/**
 * 内見予約の時間帯重複判定サービス
 * 同一 Unit で [開始, 終了) が重なる 仮予約/確定 を検出する判定コア。
 * ViewingReservationTrigger と(将来の)BotViewingService で共有し二重実装しない。
 * EndAt__c 未設定のレコードは ReservedAt__c + 1 時間の枠とみなす。
 */
public with sharing class ViewingOverlapService {
    public static final Set<String> BLOCKING_STATUSES = new Set<String>{ '仮予約', '確定' };
    private static final Integer DEFAULT_DURATION_HOURS = 1;
    private static final String IN_BATCH_LABEL = '同一処理内の別レコード';

    /** EndAt 未設定は開始 +1 時間とみなした実効終了日時を返す */
    public static Datetime effectiveEndAt(Datetime startAt, Datetime endAt) {
        return endAt != null ? endAt : startAt.addHours(DEFAULT_DURATION_HOURS);
    }

    /**
     * before insert / before update から呼ぶ。
     * 既存レコード・同一バッチ内の先行レコードと時間帯が重なる対象に addError する。
     * addError 方式のため allOrNone=false の部分成功と両立する(バルク対応)。
     */
    public static void blockOverlaps(List<ViewingReservation__c> records) {
        Set<Id> inScopeIds = collectIds(records);
        List<ViewingReservation__c> targets = new List<ViewingReservation__c>();
        Set<Id> unitIds = new Set<Id>();
        Datetime minStart;
        Datetime maxEnd;
        for (ViewingReservation__c record : records) {
            if (!isBlocking(record) || record.Unit__c == null || record.ReservedAt__c == null) {
                continue;
            }
            targets.add(record);
            unitIds.add(record.Unit__c);
            Datetime endAt = effectiveEndAt(record.ReservedAt__c, record.EndAt__c);
            if (minStart == null || record.ReservedAt__c < minStart) {
                minStart = record.ReservedAt__c;
            }
            if (maxEnd == null || endAt > maxEnd) {
                maxEnd = endAt;
            }
        }
        if (targets.isEmpty()) {
            return;
        }

        Map<Id, List<ViewingReservation__c>> existingByUnit = queryExistingByUnit(
            unitIds, inScopeIds, minStart, maxEnd
        );
        Map<Id, List<ViewingReservation__c>> acceptedByUnit = new Map<Id, List<ViewingReservation__c>>();
        for (ViewingReservation__c target : targets) {
            ViewingReservation__c dbConflict = findConflict(target, existingByUnit.get(target.Unit__c));
            if (dbConflict != null) {
                addOverlapError(target, dbConflict.Name);
                continue;
            }
            ViewingReservation__c batchConflict = findConflict(target, acceptedByUnit.get(target.Unit__c));
            if (batchConflict != null) {
                addOverlapError(target, IN_BATCH_LABEL);
                continue;
            }
            if (!acceptedByUnit.containsKey(target.Unit__c)) {
                acceptedByUnit.put(target.Unit__c, new List<ViewingReservation__c>());
            }
            acceptedByUnit.get(target.Unit__c).add(target);
        }
    }

    private static Boolean isBlocking(ViewingReservation__c record) {
        return BLOCKING_STATUSES.contains(record.Status__c);
    }

    private static Set<Id> collectIds(List<ViewingReservation__c> records) {
        Set<Id> ids = new Set<Id>();
        for (ViewingReservation__c record : records) {
            if (record.Id != null) {
                ids.add(record.Id);
            }
        }
        return ids;
    }

    private static Map<Id, List<ViewingReservation__c>> queryExistingByUnit(
        Set<Id> unitIds, Set<Id> excludeIds, Datetime minStart, Datetime maxEnd
    ) {
        Datetime minStartShifted = minStart.addHours(-DEFAULT_DURATION_HOURS);
        Map<Id, List<ViewingReservation__c>> byUnit = new Map<Id, List<ViewingReservation__c>>();
        for (ViewingReservation__c existing : [
            SELECT Id, Name, Unit__c, ReservedAt__c, EndAt__c, Status__c
            FROM ViewingReservation__c
            WHERE
                Unit__c IN :unitIds
                AND Status__c IN :BLOCKING_STATUSES
                AND Id NOT IN :excludeIds
                AND ReservedAt__c < :maxEnd
                AND (EndAt__c > :minStart
                    OR (EndAt__c = null AND ReservedAt__c > :minStartShifted))
        ]) {
            if (!byUnit.containsKey(existing.Unit__c)) {
                byUnit.put(existing.Unit__c, new List<ViewingReservation__c>());
            }
            byUnit.get(existing.Unit__c).add(existing);
        }
        return byUnit;
    }

    private static ViewingReservation__c findConflict(
        ViewingReservation__c target, List<ViewingReservation__c> candidates
    ) {
        if (candidates == null) {
            return null;
        }
        Datetime targetStart = target.ReservedAt__c;
        Datetime targetEnd = effectiveEndAt(target.ReservedAt__c, target.EndAt__c);
        for (ViewingReservation__c candidate : candidates) {
            Datetime candidateEnd = effectiveEndAt(candidate.ReservedAt__c, candidate.EndAt__c);
            if (candidate.ReservedAt__c < targetEnd && candidateEnd > targetStart) {
                return candidate;
            }
        }
        return null;
    }

    private static void addOverlapError(ViewingReservation__c target, String conflictLabel) {
        target.addError(
            String.format(
                '同一部屋で時間帯が重なる内見予約({0})があります。開始/終了日時を見直してください。',
                new List<String>{ conflictLabel }
            )
        );
    }
}

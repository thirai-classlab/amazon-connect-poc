/**
 * 物件カレンダー LWC(viewingCalendar)用コントローラ
 * 指定物件・指定月の内見予約(ViewingReservation__c)を返す。
 */
public with sharing class ViewingCalendarController {
    private static final Integer MIN_MONTH = 1;
    private static final Integer MAX_MONTH = 12;

    public class ReservationInfo {
        @AuraEnabled
        public Id id;
        @AuraEnabled
        public String name;
        @AuraEnabled
        public Id unitId;
        @AuraEnabled
        public String unitName;
        @AuraEnabled
        public String roomNumber;
        @AuraEnabled
        public Datetime reservedAt;
        @AuraEnabled
        public Datetime endAt;
        @AuraEnabled
        public String status;
        @AuraEnabled
        public String brokerName;
        @AuraEnabled
        public String keyHandover;
    }

    /**
     * 指定物件の全 Unit について、指定月(ユーザータイムゾーン基準)の内見予約を返す。
     * 範囲: [月初 00:00:00, 翌月初 00:00:00)
     */
    @AuraEnabled(cacheable=true)
    public static List<ReservationInfo> getReservations(Id propertyId, Integer year, Integer month) {
        validateInput(propertyId, year, month);
        Datetime rangeStart = Datetime.newInstance(year, month, 1, 0, 0, 0);
        Integer nextYear = month == MAX_MONTH ? year + 1 : year;
        Integer nextMonth = month == MAX_MONTH ? MIN_MONTH : month + 1;
        Datetime rangeEnd = Datetime.newInstance(nextYear, nextMonth, 1, 0, 0, 0);

        List<ReservationInfo> results = new List<ReservationInfo>();
        for (ViewingReservation__c reservation : [
            SELECT
                Id,
                Name,
                Unit__c,
                Unit__r.Name,
                Unit__r.RoomNumber__c,
                ReservedAt__c,
                EndAt__c,
                Status__c,
                Broker__r.Name,
                KeyHandover__c
            FROM ViewingReservation__c
            WHERE
                Unit__r.Property__c = :propertyId
                AND ReservedAt__c >= :rangeStart
                AND ReservedAt__c < :rangeEnd
            WITH USER_MODE
            ORDER BY ReservedAt__c ASC, Name ASC
        ]) {
            results.add(toInfo(reservation));
        }
        return results;
    }

    private static void validateInput(Id propertyId, Integer year, Integer month) {
        if (propertyId == null) {
            throw new AuraHandledException('propertyId は必須です。');
        }
        if (year == null || month == null) {
            throw new AuraHandledException('year と month は必須です。');
        }
        if (month < MIN_MONTH || month > MAX_MONTH) {
            throw new AuraHandledException('month は 1〜12 で指定してください。');
        }
    }

    private static ReservationInfo toInfo(ViewingReservation__c reservation) {
        ReservationInfo info = new ReservationInfo();
        info.id = reservation.Id;
        info.name = reservation.Name;
        info.unitId = reservation.Unit__c;
        info.unitName = reservation.Unit__r.Name;
        info.roomNumber = reservation.Unit__r.RoomNumber__c;
        info.reservedAt = reservation.ReservedAt__c;
        info.endAt = reservation.EndAt__c;
        info.status = reservation.Status__c;
        info.brokerName = reservation.Broker__r == null ? null : reservation.Broker__r.Name;
        info.keyHandover = reservation.KeyHandover__c;
        return info;
    }
}

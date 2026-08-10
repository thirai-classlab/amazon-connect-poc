/**
 * 内見予約の重複防止トリガ
 * 同一 Unit で時間帯が重なる 仮予約/確定 の insert/update を block する(判定は ViewingOverlapService)。
 */
trigger ViewingReservationTrigger on ViewingReservation__c(before insert, before update) {
    ViewingOverlapService.blockOverlaps(Trigger.new);
}

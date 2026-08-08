/**
 * 月次 KPI スナップショットのスケジュール実行
 * 例: System.schedule('KPI Snapshot Monthly', '0 0 2 1 * ?', new KpiSnapshotScheduler());
 */
public with sharing class KpiSnapshotScheduler implements Schedulable {

    public void execute(SchedulableContext context) {
        KpiSnapshotService.captureCurrentMonth();
    }
}

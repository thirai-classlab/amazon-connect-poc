/**
 * 法定点検タスク自動生成の月次スケジューラ
 * 毎月 1 日 4:00 JST に実行(KPI スナップショット 2:00 / 管理業務報告書 3:00 と時間帯分離)
 * 例: System.schedule('Statutory Inspection Monthly', '0 0 4 1 * ?', new StatutoryInspectionScheduler());
 */
public with sharing class StatutoryInspectionScheduler implements Schedulable {

    public void execute(SchedulableContext context) {
        StatutoryInspectionService.generateForDate(Date.today());
    }
}

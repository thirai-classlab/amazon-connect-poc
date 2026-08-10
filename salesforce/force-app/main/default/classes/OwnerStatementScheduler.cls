/**
 * 管理業務報告書(OwnerStatement__c)の月次自動生成スケジューラ
 * 毎月 1 日 3:00 JST に前月分を生成する(業法 20 条の定期報告 — 月次交付で
 * 「1 年を超えない期間ごと」の頻度要件を常に充足する)
 * 例: System.schedule('Owner Statement Monthly', '0 0 3 1 * ?', new OwnerStatementScheduler());
 */
public with sharing class OwnerStatementScheduler implements Schedulable {

    public void execute(SchedulableContext context) {
        Date prevMonthStart = Date.today().toStartOfMonth().addMonths(-1);
        String yyyymm = String.valueOf(prevMonthStart.year()) + '-'
            + String.valueOf(prevMonthStart.month()).leftPad(2, '0');
        OwnerStatementService.generateForMonth(yyyymm);
    }
}

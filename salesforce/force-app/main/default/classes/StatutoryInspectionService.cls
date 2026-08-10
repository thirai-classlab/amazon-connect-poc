/**
 * 法定点検の要否自動判定・タスク自動生成サービス
 * (docs/draft/statutory-inspection-automation.md §4)
 *
 * StatutoryInspectionRule__mdt(根拠法・周期月数・判定条件のルールデータ)を駆動に
 * 全 Property__c を判定し、周期に応じた MaintenanceTask__c を生成する。
 * - 次回予定日: 同一物件 × 同一 TaskType の直近タスクの CompletedDate__c
 *   (なければ ScheduledDate__c)+ 周期月数。履歴ゼロ(初回)は実行月末
 * - 生成ウィンドウ: 次回予定日が実行日から 60 日以内の場合のみ生成(先々の分は積まない)
 * - 重複防止: GenerationKey__c(unique externalId)= {PropertyId}:{RuleDevName}:{yyyyMM}
 *   を Database.insert(allOrNone=false) と組み合わせ DB レベルで保証
 */
public with sharing class StatutoryInspectionService {

    @TestVisible
    private static final Integer GENERATION_WINDOW_DAYS = 60;
    private static final String STATUS_PLANNED = '予定';

    /** 有効な CMDT ルール全件で生成を実行する(Scheduler・手動実行の入口) */
    public static List<MaintenanceTask__c> generateForDate(Date runDate) {
        return generateForDate(runDate, [
            SELECT DeveloperName, TaskType__c, LegalBasis__c, IntervalMonths__c,
                   ConditionField__c, ConditionValue__c, IsActive__c
            FROM StatutoryInspectionRule__mdt
            WHERE IsActive__c = true
        ]);
    }

    /** ルールを注入して生成を実行する(テスト用オーバーロード)。成功挿入分を返す */
    public static List<MaintenanceTask__c> generateForDate(
            Date runDate, List<StatutoryInspectionRule__mdt> candidateRules) {
        List<StatutoryInspectionRule__mdt> rules = filterUsableRules(candidateRules);
        if (rules.isEmpty()) {
            return new List<MaintenanceTask__c>();
        }
        List<Property__c> properties = queryProperties(rules);
        Map<String, MaintenanceTask__c> latestTaskByKey = loadLatestTasks(properties, rules);

        List<MaintenanceTask__c> candidates = new List<MaintenanceTask__c>();
        Date windowEnd = runDate.addDays(GENERATION_WINDOW_DAYS);
        for (Property__c prop : properties) {
            for (StatutoryInspectionRule__mdt rule : rules) {
                if (!matchesCondition(rule, prop)) {
                    continue;
                }
                MaintenanceTask__c latest =
                    latestTaskByKey.get(historyKey(prop.Id, rule.TaskType__c));
                Date nextDate = computeNextDate(runDate, rule, latest);
                if (nextDate > windowEnd) {
                    continue;
                }
                candidates.add(buildTask(prop.Id, rule, nextDate));
            }
        }
        return insertIgnoringDuplicates(candidates);
    }

    /** 有効かつ判定項目が Property__c に実在するルールのみ通す(動的 SOQL への未知項目混入も防ぐ) */
    private static List<StatutoryInspectionRule__mdt> filterUsableRules(
            List<StatutoryInspectionRule__mdt> candidateRules) {
        Map<String, Schema.SObjectField> propertyFields =
            Schema.SObjectType.Property__c.fields.getMap();
        List<StatutoryInspectionRule__mdt> usable = new List<StatutoryInspectionRule__mdt>();
        for (StatutoryInspectionRule__mdt rule : candidateRules) {
            if (rule.IsActive__c != true
                    || String.isBlank(rule.TaskType__c)
                    || rule.IntervalMonths__c == null
                    || rule.IntervalMonths__c <= 0) {
                continue;
            }
            if (String.isNotBlank(rule.ConditionField__c)
                    && !propertyFields.containsKey(rule.ConditionField__c.toLowerCase())) {
                System.debug(LoggingLevel.WARN,
                    'StatutoryInspectionService: 判定項目が Property__c に存在しないためルールをスキップ: '
                    + rule.DeveloperName + ' / ' + rule.ConditionField__c);
                continue;
            }
            usable.add(rule);
        }
        return usable;
    }

    /** 判定に必要な項目のみを動的 SOQL で取得(項目名は filterUsableRules で実在検証済み) */
    private static List<Property__c> queryProperties(List<StatutoryInspectionRule__mdt> rules) {
        Set<String> fieldNames = new Set<String>{ 'Id' };
        for (StatutoryInspectionRule__mdt rule : rules) {
            if (String.isNotBlank(rule.ConditionField__c)) {
                fieldNames.add(rule.ConditionField__c);
            }
        }
        String soql = 'SELECT ' + String.join(new List<String>(fieldNames), ', ')
            + ' FROM Property__c';
        return Database.query(soql);
    }

    /** 同一物件 × 同一 TaskType の直近タスク(ScheduledDate__c 降順の先頭)を索引化 */
    private static Map<String, MaintenanceTask__c> loadLatestTasks(
            List<Property__c> properties, List<StatutoryInspectionRule__mdt> rules) {
        Set<String> taskTypes = new Set<String>();
        for (StatutoryInspectionRule__mdt rule : rules) {
            taskTypes.add(rule.TaskType__c);
        }
        Map<String, MaintenanceTask__c> latestByKey = new Map<String, MaintenanceTask__c>();
        for (MaintenanceTask__c task : [
                SELECT Property__c, TaskType__c, ScheduledDate__c, CompletedDate__c
                FROM MaintenanceTask__c
                WHERE Property__c IN :properties AND TaskType__c IN :taskTypes
                ORDER BY ScheduledDate__c DESC]) {
            String key = historyKey(task.Property__c, task.TaskType__c);
            if (!latestByKey.containsKey(key)) {
                latestByKey.put(key, task);
            }
        }
        return latestByKey;
    }

    /** 要否判定: 無条件ルールは常に true。未入力 = 対象外(誤生成より安全側) */
    private static Boolean matchesCondition(
            StatutoryInspectionRule__mdt rule, Property__c prop) {
        if (String.isBlank(rule.ConditionField__c)) {
            return true;
        }
        Object rawValue = prop.get(rule.ConditionField__c);
        if (rawValue == null) {
            return false;
        }
        if (rawValue instanceof Boolean) {
            return ((Boolean) rawValue) && rule.ConditionValue__c == 'true';
        }
        // Picklist は単一値・複数選択は ; 区切りのため、分割一致で両対応
        return new Set<String>(String.valueOf(rawValue).split(';'))
            .contains(rule.ConditionValue__c);
    }

    /** 次回予定日: 直近タスクの完了日(なければ予定日)+ 周期月数。履歴ゼロは実行月末 */
    private static Date computeNextDate(Date runDate,
            StatutoryInspectionRule__mdt rule, MaintenanceTask__c latest) {
        if (latest == null) {
            return endOfMonth(runDate);
        }
        Date baseDate = latest.CompletedDate__c != null
            ? latest.CompletedDate__c : latest.ScheduledDate__c;
        return baseDate.addMonths(rule.IntervalMonths__c.intValue());
    }

    private static MaintenanceTask__c buildTask(Id propertyId,
            StatutoryInspectionRule__mdt rule, Date scheduledDate) {
        return new MaintenanceTask__c(
            Property__c = propertyId,
            TaskType__c = rule.TaskType__c,
            Status__c = STATUS_PLANNED,
            ScheduledDate__c = scheduledDate,
            IsLegal__c = true,
            IsAutoGenerated__c = true,
            LegalBasis__c = rule.LegalBasis__c,
            GenerationKey__c = String.valueOf(propertyId) + ':' + rule.DeveloperName
                + ':' + formatYyyyMm(scheduledDate)
        );
    }

    /** allOrNone=false で挿入。重複キー拒否(想定内)以外の失敗は WARN ログを残す */
    private static List<MaintenanceTask__c> insertIgnoringDuplicates(
            List<MaintenanceTask__c> candidates) {
        List<MaintenanceTask__c> inserted = new List<MaintenanceTask__c>();
        if (candidates.isEmpty()) {
            return inserted;
        }
        List<Database.SaveResult> results = Database.insert(candidates, false);
        for (Integer i = 0; i < results.size(); i++) {
            if (results[i].isSuccess()) {
                inserted.add(candidates[i]);
                continue;
            }
            for (Database.Error err : results[i].getErrors()) {
                if (err.getStatusCode() != StatusCode.DUPLICATE_VALUE) {
                    System.debug(LoggingLevel.WARN,
                        'StatutoryInspectionService: 生成失敗 '
                        + candidates[i].GenerationKey__c + ' - ' + err.getMessage());
                }
            }
        }
        return inserted;
    }

    private static String historyKey(Id propertyId, String taskType) {
        return String.valueOf(propertyId) + ':' + taskType;
    }

    private static Date endOfMonth(Date value) {
        return value.toStartOfMonth().addMonths(1).addDays(-1);
    }

    private static String formatYyyyMm(Date value) {
        return String.valueOf(value.year())
            + String.valueOf(value.month()).leftPad(2, '0');
    }
}

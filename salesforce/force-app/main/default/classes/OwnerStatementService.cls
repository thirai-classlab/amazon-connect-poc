/**
 * オーナー(家主)向け管理業務報告書(兼 月次収支報告書)の生成サービス
 * - 収支: 対象月の入金済賃料・管理手数料・修繕費を Property__c.Owner__c 単位で集計
 * - 業法 20 条(規則 40 条): 報告対象期間・維持保全の実施状況(MaintenanceTask__c)・
 *   入居者からの苦情の発生状況及び対応状況(Case)を生成時点のスナップショットとして転記
 * OwnerStatement__c に UniqueKey__c(OwnerId-YYYY-MM)で upsert する(再実行安全)
 */
public with sharing class OwnerStatementService {

    private static final Decimal FEE_RATE_PERCENT = 5.0;
    private static final String STATUS_CREATED = '作成済';
    private static final Set<String> INCOME_PAYMENT_STATUSES =
        new Set<String>{ '入金済', '一部入金' };

    private static final Integer SUMMARY_MAX_LENGTH = 32768;
    private static final Integer TRUNCATION_NOTE_RESERVE = 64;
    private static final String NO_ACTIVITY_TEXT = '該当なし';
    private static final String MAINTENANCE_STATUS_COMPLETED = '完了';
    private static final String LEGAL_TASK_PREFIX = '【法定】';
    private static final String COMPLAINT_RECORD_TYPE = 'Complaint';
    private static final String BROKER_INQUIRY_RECORD_TYPE = 'BrokerInquiry';
    private static final String UNCLASSIFIED_CASE_LABEL = '未分類';
    private static final Map<String, String> CASE_RECORD_TYPE_LABELS = new Map<String, String>{
        'Repair' => '修繕',
        'Complaint' => 'クレーム',
        'Rent' => '家賃',
        'ContractChange' => '更新・解約',
        'KeyAccess' => '鍵・入退室',
        'Other' => 'その他'
    };

    /**
     * 対象月(YYYY-MM)の管理業務報告書をオーナーごとに生成して返す。
     * 賃料入金・修繕実績に加え、維持保全完了または入居者対応 Case のあるオーナーも生成対象
     * (金銭ゼロの月でも業法 20 条の報告事項が発生し得るため)。
     */
    public static List<OwnerStatement__c> generateForMonth(String yyyymm) {
        Date monthStart = parseMonth(yyyymm);
        Date nextMonthStart = monthStart.addMonths(1);

        Map<Id, Decimal> rentIncomeByOwner = aggregateRentIncome(yyyymm);
        Map<Id, Decimal> maintenanceCostByOwner =
            aggregateMaintenanceCost(monthStart, nextMonthStart);
        Map<Id, List<MaintenanceTask__c>> tasksByOwner =
            collectCompletedTasks(monthStart, nextMonthStart);
        Map<Id, List<Case>> casesByOwner = collectTenantCases(monthStart, nextMonthStart);

        Set<Id> ownerIds = new Set<Id>();
        ownerIds.addAll(rentIncomeByOwner.keySet());
        ownerIds.addAll(maintenanceCostByOwner.keySet());
        ownerIds.addAll(tasksByOwner.keySet());
        ownerIds.addAll(casesByOwner.keySet());

        List<OwnerStatement__c> statements = new List<OwnerStatement__c>();
        for (Id ownerId : ownerIds) {
            statements.add(buildStatement(
                ownerId, yyyymm, monthStart, nextMonthStart,
                rentIncomeByOwner.get(ownerId),
                maintenanceCostByOwner.get(ownerId),
                tasksByOwner.get(ownerId),
                casesByOwner.get(ownerId)));
        }
        upsert statements UniqueKey__c;
        return statements;
    }

    /** 1 オーナー分の報告書レコード(収支 + 業法 20 条転記)を組み立てる */
    private static OwnerStatement__c buildStatement(
        Id ownerId, String yyyymm, Date monthStart, Date nextMonthStart,
        Decimal rentIncomeOrNull, Decimal maintenanceCostOrNull,
        List<MaintenanceTask__c> tasksOrNull, List<Case> casesOrNull) {

        Decimal rentIncome = rentIncomeOrNull == null ? 0 : rentIncomeOrNull;
        Decimal maintenanceCost = maintenanceCostOrNull == null ? 0 : maintenanceCostOrNull;
        List<MaintenanceTask__c> tasks = tasksOrNull == null
            ? new List<MaintenanceTask__c>() : tasksOrNull;
        List<Case> cases = casesOrNull == null ? new List<Case>() : casesOrNull;
        Decimal managementFee = (rentIncome * FEE_RATE_PERCENT / 100)
            .setScale(0, RoundingMode.HALF_UP);

        return new OwnerStatement__c(
            Owner__c = ownerId,
            StatementMonth__c = yyyymm,
            RentIncome__c = rentIncome,
            ManagementFee__c = managementFee,
            MaintenanceCost__c = maintenanceCost,
            RemittanceAmount__c = rentIncome - managementFee - maintenanceCost,
            FeeRate__c = FEE_RATE_PERCENT,
            Status__c = STATUS_CREATED,
            UniqueKey__c = ownerId + '-' + yyyymm,
            ReportPeriodStart__c = monthStart,
            ReportPeriodEnd__c = nextMonthStart.addDays(-1),
            MaintenanceSummary__c = buildMaintenanceSummary(tasks),
            MaintenanceCompletedCount__c = tasks.size(),
            CaseSummary__c = buildCaseSummary(cases),
            CaseTotalCount__c = cases.size(),
            ComplaintCount__c = countComplaints(cases)
        );
    }

    /** 対象月の入金済・一部入金の賃料をオーナー単位で合計する */
    private static Map<Id, Decimal> aggregateRentIncome(String yyyymm) {
        Map<Id, Decimal> totals = new Map<Id, Decimal>();
        for (AggregateResult row : [
            SELECT LeaseContract__r.Unit__r.Property__r.Owner__c ownerId,
                   SUM(Amount__c) total
            FROM RentInvoice__c
            WHERE BillingMonth__c = :yyyymm
              AND PaymentStatus__c IN :INCOME_PAYMENT_STATUSES
              AND LeaseContract__r.Unit__r.Property__r.Owner__c != null
            GROUP BY LeaseContract__r.Unit__r.Property__r.Owner__c
        ]) {
            totals.put((Id) row.get('ownerId'), toDecimal(row.get('total')));
        }
        return totals;
    }

    /** 対象月に完了した修繕・工事費をオーナー単位で合計する */
    private static Map<Id, Decimal> aggregateMaintenanceCost(
        Date monthStart, Date nextMonthStart) {
        Map<Id, Decimal> totals = new Map<Id, Decimal>();
        for (AggregateResult row : [
            SELECT Property__r.Owner__c ownerId, SUM(Cost__c) total
            FROM MaintenanceTask__c
            WHERE CompletedDate__c >= :monthStart
              AND CompletedDate__c < :nextMonthStart
              AND Property__r.Owner__c != null
            GROUP BY Property__r.Owner__c
        ]) {
            totals.put((Id) row.get('ownerId'), toDecimal(row.get('total')));
        }
        return totals;
    }

    /** 対象月に完了した維持保全タスク(規則 40 条②)をオーナー単位に振り分ける */
    private static Map<Id, List<MaintenanceTask__c>> collectCompletedTasks(
        Date monthStart, Date nextMonthStart) {
        Map<Id, List<MaintenanceTask__c>> tasksByOwner =
            new Map<Id, List<MaintenanceTask__c>>();
        for (MaintenanceTask__c task : [
            SELECT CompletedDate__c, TaskType__c, IsLegal__c, Status__c, Cost__c,
                   Property__r.Name, Property__r.Owner__c, Vendor__r.Name
            FROM MaintenanceTask__c
            WHERE CompletedDate__c >= :monthStart
              AND CompletedDate__c < :nextMonthStart
              AND Status__c = :MAINTENANCE_STATUS_COMPLETED
              AND Property__r.Owner__c != null
            ORDER BY CompletedDate__c
        ]) {
            Id ownerId = task.Property__r.Owner__c;
            if (!tasksByOwner.containsKey(ownerId)) {
                tasksByOwner.put(ownerId, new List<MaintenanceTask__c>());
            }
            tasksByOwner.get(ownerId).add(task);
        }
        return tasksByOwner;
    }

    /**
     * 対象月受付の入居者対応 Case(規則 40 条③)をオーナー単位に振り分ける。
     * 仲介業者からの問い合わせ(BrokerInquiry)は入居者対応ではないため除外する。
     * 注: 受付期間の判定は Apex 側で行う。テストで Test.setCreatedDate により戻した
     * CreatedDate が SOQL の WHERE 句では評価されない(取得値のみ反映される)ことを
     * 実測確認したため。PoC のデータ量では全件走査で問題ない。
     */
    private static Map<Id, List<Case>> collectTenantCases(
        Date monthStart, Date nextMonthStart) {
        Datetime periodStart = Datetime.newInstance(monthStart, Time.newInstance(0, 0, 0, 0));
        Datetime periodEnd = Datetime.newInstance(nextMonthStart, Time.newInstance(0, 0, 0, 0));
        Map<Id, List<Case>> casesByOwner = new Map<Id, List<Case>>();
        for (Case tenantCase : [
            SELECT Subject, Status, IsClosed, CreatedDate, ResolutionDays__c,
                   RecordType.DeveloperName, Unit__r.Property__r.Owner__c
            FROM Case
            WHERE Unit__r.Property__r.Owner__c != null
              AND RecordType.DeveloperName != :BROKER_INQUIRY_RECORD_TYPE
            ORDER BY CreatedDate
        ]) {
            if (tenantCase.CreatedDate < periodStart || tenantCase.CreatedDate >= periodEnd) {
                continue;
            }
            Id ownerId = tenantCase.Unit__r.Property__r.Owner__c;
            if (!casesByOwner.containsKey(ownerId)) {
                casesByOwner.put(ownerId, new List<Case>());
            }
            casesByOwner.get(ownerId).add(tenantCase);
        }
        return casesByOwner;
    }

    /** 維持保全の実施状況テキスト(完了タスクの明細行)を組み立てる */
    private static String buildMaintenanceSummary(List<MaintenanceTask__c> tasks) {
        if (tasks.isEmpty()) {
            return NO_ACTIVITY_TEXT;
        }
        List<String> lines = new List<String>();
        for (MaintenanceTask__c task : tasks) {
            lines.add(formatMonthDay(task.CompletedDate__c) + ' '
                + (task.IsLegal__c ? LEGAL_TASK_PREFIX : '')
                + task.TaskType__c
                + '|' + task.Property__r.Name
                + '|' + task.Status__c
                + '|' + (task.Vendor__r?.Name == null ? '-' : task.Vendor__r.Name)
                + '|' + formatYen(task.Cost__c));
        }
        return composeWithinLimit(lines);
    }

    /** 入居者対応・苦情の状況テキスト(RT 別件数サマリ + 苦情明細)を組み立てる */
    private static String buildCaseSummary(List<Case> cases) {
        if (cases.isEmpty()) {
            return NO_ACTIVITY_TEXT;
        }
        Map<String, Integer> countsByLabel = new Map<String, Integer>();
        List<String> labelOrder = new List<String>();
        List<Case> complaints = new List<Case>();
        Integer resolvedComplaints = 0;
        for (Case tenantCase : cases) {
            String label = caseCategoryLabel(tenantCase);
            if (!countsByLabel.containsKey(label)) {
                countsByLabel.put(label, 0);
                labelOrder.add(label);
            }
            countsByLabel.put(label, countsByLabel.get(label) + 1);
            if (isComplaint(tenantCase)) {
                complaints.add(tenantCase);
                if (tenantCase.IsClosed) {
                    resolvedComplaints++;
                }
            }
        }

        List<String> countParts = new List<String>();
        for (String label : labelOrder) {
            String part = label + ' ' + countsByLabel.get(label) + ' 件';
            if (label == CASE_RECORD_TYPE_LABELS.get(COMPLAINT_RECORD_TYPE)) {
                part += '(うち解決済 ' + resolvedComplaints + ' 件)';
            }
            countParts.add(part);
        }

        List<String> lines = new List<String>();
        lines.add('【受付件数】' + String.join(countParts, ' / '));
        if (!complaints.isEmpty()) {
            lines.add('【苦情明細】');
            for (Case complaint : complaints) {
                lines.add(buildComplaintLine(complaint));
            }
        }
        return composeWithinLimit(lines);
    }

    /** 苦情 1 件の明細行(受付日・件名・対応状況・解決日数)を組み立てる */
    private static String buildComplaintLine(Case complaint) {
        String resolution = (complaint.IsClosed && complaint.ResolutionDays__c != null)
            ? '解決日数 ' + complaint.ResolutionDays__c.intValue() + ' 日'
            : '未解決';
        String subjectText = String.isBlank(complaint.Subject) ? '(件名なし)' : complaint.Subject;
        return formatMonthDay(complaint.CreatedDate.date()) + ' ' + subjectText
            + '|' + complaint.Status + '|' + resolution;
    }

    private static Integer countComplaints(List<Case> cases) {
        Integer count = 0;
        for (Case tenantCase : cases) {
            if (isComplaint(tenantCase)) {
                count++;
            }
        }
        return count;
    }

    private static Boolean isComplaint(Case tenantCase) {
        return tenantCase.RecordType != null
            && tenantCase.RecordType.DeveloperName == COMPLAINT_RECORD_TYPE;
    }

    private static String caseCategoryLabel(Case tenantCase) {
        String developerName = tenantCase.RecordType == null
            ? null : tenantCase.RecordType.DeveloperName;
        return CASE_RECORD_TYPE_LABELS.containsKey(developerName)
            ? CASE_RECORD_TYPE_LABELS.get(developerName)
            : UNCLASSIFIED_CASE_LABEL;
    }

    /** 明細行を 32,768 字以内で連結し、超過分は件数付きの注記に切り詰める */
    private static String composeWithinLimit(List<String> lines) {
        Integer budget = SUMMARY_MAX_LENGTH - TRUNCATION_NOTE_RESERVE;
        String composed = '';
        Integer included = 0;
        for (String line : lines) {
            String candidate = included == 0 ? line : composed + '\n' + line;
            if (candidate.length() > budget) {
                break;
            }
            composed = candidate;
            included++;
        }
        Integer omitted = lines.size() - included;
        if (omitted > 0) {
            composed += '\n※以降 ' + omitted + ' 件は Salesforce レコードを参照';
        }
        return composed;
    }

    private static String formatMonthDay(Date value) {
        return String.valueOf(value.month()).leftPad(2, '0')
            + '/' + String.valueOf(value.day()).leftPad(2, '0');
    }

    /** ロケール非依存の円表記(¥1,234)に整形する */
    private static String formatYen(Decimal value) {
        Long amount = value == null ? 0 : value.longValue();
        String digits = String.valueOf(Math.abs(amount));
        String formatted = '';
        Integer counter = 0;
        for (Integer i = digits.length() - 1; i >= 0; i--) {
            formatted = digits.substring(i, i + 1) + formatted;
            counter++;
            if (Math.mod(counter, 3) == 0 && i > 0) {
                formatted = ',' + formatted;
            }
        }
        return (amount < 0 ? '-¥' : '¥') + formatted;
    }

    private static Date parseMonth(String yyyymm) {
        if (yyyymm == null || !Pattern.matches('^\\d{4}-\\d{2}$', yyyymm)) {
            throw new IllegalArgumentException('対象月は YYYY-MM 形式で指定してください: ' + yyyymm);
        }
        return Date.newInstance(
            Integer.valueOf(yyyymm.substring(0, 4)),
            Integer.valueOf(yyyymm.substring(5, 7)),
            1);
    }

    private static Decimal toDecimal(Object value) {
        return value == null ? 0 : (Decimal) value;
    }
}

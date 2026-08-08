/**
 * /bot/create-case — Case 起票サービス
 * RecordType 解決(DeveloperName / ラベル / 別名)→ ボット項目設定 → 割当ルール発火 → 受付番号採番。
 * 受付番号 = R + 起票日(JST yyyyMMdd)+ '-' + CaseNumber(既存 Flow に採番なしのため Apex で採番。
 * ReceiptNumber__c は unique external ID、CaseNumber 由来のため一意性が保証される)
 */
public with sharing class BotCaseService {
    private static final String RECEIPT_PREFIX = 'R';
    private static final String RECEIPT_DATE_FORMAT = 'yyyyMMdd';
    private static final String RECEIPT_TIMEZONE = 'Asia/Tokyo';
    private static final Integer RECEIPT_MAX_LENGTH = 20;
    private static final String CHANNEL_PHONE = '電話';
    private static final String CHANNEL_CHAT = 'チャット';
    private static final String CHANNEL_OTHER = 'その他';
    private static final Map<String, String> CHANNEL_ALIASES = new Map<String, String>{
        'voice' => CHANNEL_PHONE,
        'phone' => CHANNEL_PHONE,
        '電話' => CHANNEL_PHONE,
        'chat' => CHANNEL_CHAT,
        'チャット' => CHANNEL_CHAT,
        'sms' => CHANNEL_OTHER,
        'other' => CHANNEL_OTHER,
        'その他' => CHANNEL_OTHER
    };
    private static final Map<String, String> RECORD_TYPE_ALIASES = new Map<String, String>{
        '修繕' => 'Repair',
        '設備' => 'Repair',
        'クレーム' => 'Complaint',
        '苦情' => 'Complaint',
        '解約' => 'ContractChange',
        '更新' => 'ContractChange',
        '契約変更' => 'ContractChange',
        '鍵' => 'KeyAccess',
        '入退室' => 'KeyAccess',
        '締め出し' => 'KeyAccess',
        '家賃' => 'Rent',
        '賃料' => 'Rent',
        '物確' => 'BrokerInquiry',
        '内見' => 'BrokerInquiry',
        'その他' => 'Other'
    };

    public static Map<String, Object> createCase(Map<String, Object> params) {
        String connectContactId = BotParams.requireString(params, 'connectContactId');
        String recordType = BotParams.requireString(params, 'recordType');
        String subject = BotParams.requireString(params, 'subject');
        String channel = resolveChannel(BotParams.optString(params, 'channel'));
        Case newCase = new Case(
            RecordTypeId = resolveRecordTypeId(recordType),
            Subject = subject,
            Description = BotParams.optString(params, 'description'),
            Origin = channel,
            Channel__c = channel,
            BotHandled__c = true,
            ConnectContactId__c = connectContactId
        );
        String contactId = BotParams.optString(params, 'contactId');
        if (contactId != null) {
            newCase.ContactId = BotParams.toId(contactId, 'contactId');
        }
        String unitId = BotParams.optString(params, 'unitId');
        if (unitId != null) {
            newCase.Unit__c = BotParams.toId(unitId, 'unitId');
        }
        String callbackRequestedAt = BotParams.optString(params, 'callbackRequestedAt');
        if (callbackRequestedAt != null) {
            newCase.CallbackRequestedAt__c = parseCallbackDatetime(callbackRequestedAt);
        }
        Database.DMLOptions dmlOptions = new Database.DMLOptions();
        dmlOptions.assignmentRuleHeader.useDefaultRule = true;
        newCase.setOptions(dmlOptions);
        try {
            insert newCase;
        } catch (DmlException e) {
            throw new BotValidationException('Case を作成できませんでした: ' + e.getDmlMessage(0));
        }
        Case inserted = [SELECT CaseNumber, OwnerId FROM Case WHERE Id = :newCase.Id WITH USER_MODE];
        String receiptNumber = generateReceiptNumber(inserted.CaseNumber);
        update new Case(Id = newCase.Id, ReceiptNumber__c = receiptNumber);
        return new Map<String, Object>{
            'caseId' => newCase.Id,
            'caseNumber' => inserted.CaseNumber,
            'receiptNumber' => receiptNumber,
            'ownerId' => inserted.OwnerId
        };
    }

    /** DeveloperName(大文字小文字無視)→ ラベル → 別名の順で Case RecordType を解決する */
    private static Id resolveRecordTypeId(String recordType) {
        Map<String, Schema.RecordTypeInfo> byDeveloperName = Schema.SObjectType.Case.getRecordTypeInfosByDeveloperName();
        String developerName = null;
        for (String key : byDeveloperName.keySet()) {
            if (key.equalsIgnoreCase(recordType)) {
                developerName = key;
                break;
            }
        }
        if (developerName == null) {
            Schema.RecordTypeInfo byLabel = Schema.SObjectType.Case.getRecordTypeInfosByName().get(recordType);
            if (byLabel != null) {
                developerName = byLabel.getDeveloperName();
            }
        }
        if (developerName == null) {
            developerName = RECORD_TYPE_ALIASES.get(recordType);
        }
        Schema.RecordTypeInfo info = developerName == null ? null : byDeveloperName.get(developerName);
        if (info == null || info.isMaster() || !info.isAvailable()) {
            throw new BotValidationException(
                'recordType を解決できません: ' + recordType
                + '(指定可能: 修繕 / クレーム / 更新・解約 / 鍵・入退室 / 家賃 / 物確・内見 / その他)'
            );
        }
        return info.getRecordTypeId();
    }

    private static String resolveChannel(String channel) {
        if (channel == null) {
            return CHANNEL_PHONE;
        }
        String resolved = CHANNEL_ALIASES.get(channel.toLowerCase());
        if (resolved == null) {
            throw new BotValidationException('channel が不正です: ' + channel + '(指定可能: voice / phone / chat / sms / other)');
        }
        return resolved;
    }

    private static Datetime parseCallbackDatetime(String raw) {
        try {
            return (Datetime) JSON.deserialize('"' + raw + '"', Datetime.class);
        } catch (Exception e) {
            throw new BotValidationException('callbackRequestedAt は ISO8601 形式(例: 2026-08-10T10:00:00+09:00)で指定してください: ' + raw);
        }
    }

    private static String generateReceiptNumber(String caseNumber) {
        String datePart = Datetime.now().format(RECEIPT_DATE_FORMAT, RECEIPT_TIMEZONE);
        Integer maxSuffixLength = RECEIPT_MAX_LENGTH - RECEIPT_PREFIX.length() - datePart.length() - 1;
        String suffix = caseNumber.length() > maxSuffixLength ? caseNumber.right(maxSuffixLength) : caseNumber;
        return RECEIPT_PREFIX + datePart + '-' + suffix;
    }
}

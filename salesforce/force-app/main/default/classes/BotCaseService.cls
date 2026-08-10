/**
 * /bot/create-case — Case 起票サービス
 * RecordType 解決(DeveloperName / ラベル / 別名)→ 重複排除 → ボット項目設定 → 割当ルール発火 → 受付番号採番。
 * 受付番号 = R + 起票日(JST yyyyMMdd)+ '-' + CaseNumber(既存 Flow に採番なしのため Apex で採番。
 * ReceiptNumber__c は unique external ID、CaseNumber 由来のため一意性が保証される)
 *
 * 冪等化(タイムアウト不整合対策): ConnectContactId__c + Subject が同一の未クローズ Case が
 * 直近 10 分に存在する場合は新規作成せず既存を duplicate=true で返す。
 * Lambda 側の fetch タイムアウト後に AI agent が再実行しても二重起票されない。
 */
public with sharing class BotCaseService {
    private static final Integer DEDUP_WINDOW_MINUTES = 10;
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
        // 実チャットで AI が渡しがちな実用的別名(2026-08-10 無音失敗対策で拡充)
        '修理' => 'Repair',
        '水漏れ' => 'Repair',
        '漏水' => 'Repair',
        '故障' => 'Repair',
        '設備故障' => 'Repair',
        '修繕依頼' => 'Repair',
        'クレーム' => 'Complaint',
        '苦情' => 'Complaint',
        'クレーム対応' => 'Complaint',
        '騒音' => 'Complaint',
        '解約' => 'ContractChange',
        '更新' => 'ContractChange',
        '契約変更' => 'ContractChange',
        '退去' => 'ContractChange',
        '解約申請' => 'ContractChange',
        '契約更新' => 'ContractChange',
        '名義変更' => 'ContractChange',
        '鍵' => 'KeyAccess',
        '入退室' => 'KeyAccess',
        '締め出し' => 'KeyAccess',
        '締出し' => 'KeyAccess',
        '鍵紛失' => 'KeyAccess',
        '鍵交換' => 'KeyAccess',
        '家賃' => 'Rent',
        '賃料' => 'Rent',
        '物確' => 'BrokerInquiry',
        '内見' => 'BrokerInquiry',
        '内見予約' => 'BrokerInquiry',
        '空室確認' => 'BrokerInquiry',
        'その他' => 'Other'
    };

    public static Map<String, Object> createCase(Map<String, Object> params) {
        // Lambda 側で qconnect セッションから解決される。解決失敗時は null で起票する(省略可)
        String connectContactId = BotParams.optString(params, 'connectContactId');
        String recordType = BotParams.requireString(params, 'recordType');
        String subject = BotParams.requireString(params, 'subject');
        Map<String, Object> existing = findRecentDuplicate(connectContactId, subject);
        if (existing != null) {
            return existing;
        }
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
            newCase.Unit__c = resolveReferableUnitId(unitId);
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
            'ownerId' => inserted.OwnerId,
            'duplicate' => false
        };
    }

    /**
     * 直近 10 分以内に同一 ConnectContactId__c + Subject で起票された未クローズ Case を探し、
     * 存在すれば既存 Case の応答マップ(duplicate=true)を返す。無ければ null。
     * タイムアウト後の AI agent 再実行・二重呼び出しによる二重起票を防ぐ。
     */
    private static Map<String, Object> findRecentDuplicate(String connectContactId, String subject) {
        if (connectContactId == null) {
            // ID なしの起票は会話を特定できないため、Subject だけの一致で別会話の Case を重複扱いしない
            return null;
        }
        Datetime dedupSince = Datetime.now().addMinutes(-DEDUP_WINDOW_MINUTES);
        List<Case> recent = [
            SELECT Id, CaseNumber, ReceiptNumber__c, OwnerId
            FROM Case
            WHERE ConnectContactId__c = :connectContactId
                AND Subject = :subject
                AND IsClosed = false
                AND CreatedDate >= :dedupSince
            WITH USER_MODE
            ORDER BY CreatedDate DESC
            LIMIT 1
        ];
        if (recent.isEmpty()) {
            return null;
        }
        return new Map<String, Object>{
            'caseId' => recent[0].Id,
            'caseNumber' => recent[0].CaseNumber,
            'receiptNumber' => recent[0].ReceiptNumber__c,
            'ownerId' => recent[0].OwnerId,
            'duplicate' => true
        };
    }

    /**
     * unitId は任意項目のため、形式は正しいが実在しない・参照不能な ID(AI の捏造 ID 相当)では
     * 起票を止めず null(未紐付け)で続行する。Lambda 側 sanitizeUnitId と同じ
     * 「任意項目の不良で起票を無音失敗させない」思想。形式不正は従来どおり 400(BotValidationException)。
     */
    private static Id resolveReferableUnitId(String unitId) {
        Id parsed = BotParams.toId(unitId, 'unitId');
        if (parsed.getSobjectType() != Unit__c.SObjectType) {
            return null;
        }
        List<Unit__c> units = [SELECT Id FROM Unit__c WHERE Id = :parsed WITH USER_MODE LIMIT 1];
        return units.isEmpty() ? null : units[0].Id;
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
                + '。recordType を次のいずれかに変更して再実行してください: '
                + 'Repair(修繕・修理・水漏れ・故障)/ Complaint(クレーム・苦情・騒音)/ '
                + 'ContractChange(解約・更新・退去・名義変更)/ KeyAccess(鍵・締め出し・鍵紛失)/ '
                + 'Rent(家賃・賃料)/ BrokerInquiry(物確・内見・空室確認)/ Other(その他)'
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
            throw new BotValidationException(
                'channel が不正です: ' + channel
                + '。channel を次のいずれかに変更して再実行してください: voice / phone / chat / sms / other'
            );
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

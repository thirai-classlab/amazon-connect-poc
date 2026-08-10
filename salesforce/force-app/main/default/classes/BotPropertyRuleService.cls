/**
 * /bot/property-rule — 物件ルール照会サービス(Phase 1.5)
 * propertyId、または contactId(有効契約の物件から解決)で PropertyRule__c の rules[] を返す。
 * ruleType(任意・制限付き選択リスト: ゴミ出し / 駐車場 / ペット / 設備マニュアル / 手続き案内 / その他)で絞り込み可。
 * 設計: docs/draft/bot-architecture-2026.md §2-1(rev.5)
 */
public with sharing class BotPropertyRuleService {
    private static final Set<String> ACTIVE_LEASE_STATUSES = new Set<String>{ '契約中', '更新手続中', '解約予告' };

    public static Map<String, Object> getRules(Map<String, Object> params) {
        String propertyIdRaw = BotParams.optString(params, 'propertyId');
        String contactIdRaw = BotParams.optString(params, 'contactId');
        String ruleType = BotParams.optString(params, 'ruleType');
        if (propertyIdRaw == null && contactIdRaw == null) {
            throw new BotValidationException('propertyId、または contactId(契約中の物件から解決)のいずれかを指定してください。');
        }

        Property__c property;
        if (propertyIdRaw != null) {
            property = findPropertyById(BotParams.toId(propertyIdRaw, 'propertyId'), propertyIdRaw);
        } else {
            List<Property__c> leasedProperties = findLeasedProperties(BotParams.toId(contactIdRaw, 'contactId'));
            if (leasedProperties.isEmpty()) {
                return buildUnresolvedResult(new List<Object>(), '有効な賃貸借契約が見つかりませんでした。');
            }
            if (leasedProperties.size() > 1) {
                return buildUnresolvedResult(
                    toCandidateData(leasedProperties),
                    '複数の契約物件があります。候補から物件を特定し propertyId で指定してください。'
                );
            }
            property = leasedProperties[0];
        }

        List<PropertyRule__c> rules = findRules(property.Id, ruleType);
        return new Map<String, Object>{
            'found' => true,
            'property' => new Map<String, Object>{ 'id' => property.Id, 'name' => property.Name },
            'candidates' => new List<Object>(),
            'rules' => toRuleData(rules),
            'message' => rules.isEmpty()
                ? (ruleType == null ? 'この物件にはルールが登録されていません。' : '種別「' + ruleType + '」のルールが登録されていません。')
                : null
        };
    }

    private static Property__c findPropertyById(Id propertyId, String propertyIdRaw) {
        List<Property__c> properties = [
            SELECT Id, Name FROM Property__c WHERE Id = :propertyId WITH USER_MODE LIMIT 1
        ];
        if (properties.isEmpty()) {
            throw new BotValidationException('propertyId に該当する物件が見つかりません: ' + propertyIdRaw);
        }
        return properties[0];
    }

    private static List<Property__c> findLeasedProperties(Id contactId) {
        List<LeaseContract__c> leases = [
            SELECT Unit__r.Property__c, Unit__r.Property__r.Name
            FROM LeaseContract__c
            WHERE Tenant__c = :contactId AND Status__c IN :ACTIVE_LEASE_STATUSES
            WITH USER_MODE
        ];
        Map<Id, Property__c> propertiesById = new Map<Id, Property__c>();
        for (LeaseContract__c lease : leases) {
            Id propertyId = lease.Unit__r?.Property__c;
            if (propertyId != null && !propertiesById.containsKey(propertyId)) {
                propertiesById.put(propertyId, new Property__c(Id = propertyId, Name = lease.Unit__r.Property__r.Name));
            }
        }
        return propertiesById.values();
    }

    private static List<PropertyRule__c> findRules(Id propertyId, String ruleType) {
        String query = 'SELECT Name, RuleType__c, Body__c, CollectionSchedule__c, DocumentKey__c'
            + ' FROM PropertyRule__c WHERE Property__c = :propertyId'
            + (ruleType == null ? '' : ' AND RuleType__c = :ruleType')
            + ' ORDER BY RuleType__c, Name';
        return Database.queryWithBinds(
            query,
            new Map<String, Object>{ 'propertyId' => propertyId, 'ruleType' => ruleType },
            AccessLevel.USER_MODE
        );
    }

    private static Map<String, Object> buildUnresolvedResult(List<Object> candidates, String message) {
        return new Map<String, Object>{
            'found' => false,
            'property' => null,
            'candidates' => candidates,
            'rules' => new List<Object>(),
            'message' => message
        };
    }

    private static List<Object> toCandidateData(List<Property__c> properties) {
        List<Object> results = new List<Object>();
        for (Property__c property : properties) {
            results.add(new Map<String, Object>{ 'id' => property.Id, 'name' => property.Name });
        }
        return results;
    }

    private static List<Object> toRuleData(List<PropertyRule__c> rules) {
        List<Object> results = new List<Object>();
        for (PropertyRule__c rule : rules) {
            results.add(new Map<String, Object>{
                'ruleName' => rule.Name,
                'ruleType' => rule.RuleType__c,
                'body' => rule.Body__c,
                'collectionSchedule' => rule.CollectionSchedule__c,
                'documentKey' => rule.DocumentKey__c
            });
        }
        return results;
    }
}

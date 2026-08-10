/**
 * BotPropertyRuleService のテスト
 * /bot/property-rule — propertyId または contactId(契約物件から解決)で PropertyRule__c を照会する。
 */
@IsTest
private class BotPropertyRuleServiceTest {
    @TestSetup
    static void setup() {
        Account ownerAccount = BotTestDataFactory.createOwnerAccount('テストオーナー');
        Property__c property = BotTestDataFactory.createProperty('サンプルレジデンス', 'サンプルレジデンス', ownerAccount.Id);
        Unit__c unit = BotTestDataFactory.createUnit(property.Id, '101', '入居中');
        Contact tenant = BotTestDataFactory.createTenantContact('入居者テスト', '09011112222');
        BotTestDataFactory.createLease(tenant.Id, unit.Id, '契約中');
        BotTestDataFactory.createPropertyRule(property.Id, 'ゴミ出しルール', 'ゴミ出し', '可燃ごみは指定袋で出してください。', '可燃: 月木 / 資源: 火');
        BotTestDataFactory.createPropertyRule(property.Id, '駐輪場の利用', '駐車場', '駐輪はステッカー貼付が必要です。', null);
        // 契約のない入居者
        BotTestDataFactory.createTenantContact('契約なしテスト', '09033334444');
    }

    private static Property__c property() {
        return [SELECT Id FROM Property__c WHERE Name = 'サンプルレジデンス' LIMIT 1];
    }

    @IsTest
    static void missingBothIdsThrowsValidationError() {
        Boolean thrown = false;
        Test.startTest();
        try {
            BotPropertyRuleService.getRules(new Map<String, Object>());
        } catch (BotValidationException e) {
            thrown = true;
            System.assert(e.getMessage().contains('propertyId'), 'エラーメッセージ: ' + e.getMessage());
        }
        Test.stopTest();
        System.assertEquals(true, thrown, 'propertyId / contactId 両方未指定は BotValidationException(HTTP 400)');
    }

    @IsTest
    static void unknownPropertyIdThrowsValidationError() {
        Id missingId = 'a03000000000001AAA';
        Boolean thrown = false;
        Test.startTest();
        try {
            BotPropertyRuleService.getRules(new Map<String, Object>{ 'propertyId' => String.valueOf(missingId) });
        } catch (BotValidationException e) {
            thrown = true;
        }
        Test.stopTest();
        System.assertEquals(true, thrown, '実在しない propertyId は BotValidationException(HTTP 400)');
    }

    @IsTest
    static void propertyIdReturnsAllRulesWithFields() {
        Test.startTest();
        Map<String, Object> result = BotPropertyRuleService.getRules(new Map<String, Object>{
            'propertyId' => String.valueOf(property().Id)
        });
        Test.stopTest();

        System.assertEquals(true, result.get('found'), 'found=true');
        Map<String, Object> prop = (Map<String, Object>) result.get('property');
        System.assertEquals('サンプルレジデンス', prop.get('name'), '物件名');
        List<Object> rules = (List<Object>) result.get('rules');
        System.assertEquals(2, rules.size(), '全ルールが返ること');
        Map<String, Object> garbageRule;
        for (Object item : rules) {
            Map<String, Object> rule = (Map<String, Object>) item;
            if (rule.get('ruleType') == 'ゴミ出し') {
                garbageRule = rule;
            }
        }
        System.assertNotEquals(null, garbageRule, 'ゴミ出しルールが含まれること');
        System.assertEquals('ゴミ出しルール', garbageRule.get('ruleName'), 'ruleName');
        System.assertEquals('可燃ごみは指定袋で出してください。', garbageRule.get('body'), 'body');
        System.assertEquals('可燃: 月木 / 資源: 火', garbageRule.get('collectionSchedule'), 'collectionSchedule');
    }

    @IsTest
    static void ruleTypeFiltersRules() {
        Test.startTest();
        Map<String, Object> result = BotPropertyRuleService.getRules(new Map<String, Object>{
            'propertyId' => String.valueOf(property().Id),
            'ruleType' => 'ゴミ出し'
        });
        Test.stopTest();

        List<Object> rules = (List<Object>) result.get('rules');
        System.assertEquals(1, rules.size(), 'ruleType で絞り込まれること');
        System.assertEquals('ゴミ出し', ((Map<String, Object>) rules[0]).get('ruleType'), 'ruleType 一致');
    }

    @IsTest
    static void ruleTypeWithNoMatchReturnsEmptyRules() {
        Test.startTest();
        Map<String, Object> result = BotPropertyRuleService.getRules(new Map<String, Object>{
            'propertyId' => String.valueOf(property().Id),
            'ruleType' => 'ペット'
        });
        Test.stopTest();

        System.assertEquals(0, ((List<Object>) result.get('rules')).size(), '該当なしは空');
        System.assertNotEquals(null, result.get('message'), '案内メッセージあり');
    }

    @IsTest
    static void contactIdResolvesPropertyFromActiveLease() {
        Contact tenant = [SELECT Id FROM Contact WHERE LastName = '入居者テスト' LIMIT 1];
        Test.startTest();
        Map<String, Object> result = BotPropertyRuleService.getRules(new Map<String, Object>{
            'contactId' => String.valueOf(tenant.Id)
        });
        Test.stopTest();

        System.assertEquals(true, result.get('found'), '契約物件が解決されること');
        Map<String, Object> prop = (Map<String, Object>) result.get('property');
        System.assertEquals('サンプルレジデンス', prop.get('name'), '契約中の物件');
        System.assertEquals(2, ((List<Object>) result.get('rules')).size(), '物件のルールが返ること');
    }

    @IsTest
    static void contactWithoutActiveLeaseReturnsNotFound() {
        Contact noLease = [SELECT Id FROM Contact WHERE LastName = '契約なしテスト' LIMIT 1];
        Test.startTest();
        Map<String, Object> result = BotPropertyRuleService.getRules(new Map<String, Object>{
            'contactId' => String.valueOf(noLease.Id)
        });
        Test.stopTest();

        System.assertEquals(false, result.get('found'), '有効契約なしは found=false');
        System.assertEquals(0, ((List<Object>) result.get('rules')).size(), 'ルールは空');
        System.assertNotEquals(null, result.get('message'), '案内メッセージあり');
    }

    @IsTest
    static void contactWithMultiplePropertiesReturnsCandidates() {
        Contact tenant = [SELECT Id FROM Contact WHERE LastName = '入居者テスト' LIMIT 1];
        Account ownerAccount = [SELECT Id FROM Account WHERE Name = 'テストオーナー' LIMIT 1];
        Property__c second = BotTestDataFactory.createProperty('セカンドハイツ', 'セカンドハイツ', ownerAccount.Id);
        Unit__c secondUnit = BotTestDataFactory.createUnit(second.Id, '201', '入居中');
        BotTestDataFactory.createLease(tenant.Id, secondUnit.Id, '契約中');

        Test.startTest();
        Map<String, Object> result = BotPropertyRuleService.getRules(new Map<String, Object>{
            'contactId' => String.valueOf(tenant.Id)
        });
        Test.stopTest();

        System.assertEquals(false, result.get('found'), '複数物件は絞り込み待ち');
        System.assertEquals(2, ((List<Object>) result.get('candidates')).size(), '候補 2 件');
        System.assertNotEquals(null, result.get('message'), '絞り込み案内あり');
    }
}

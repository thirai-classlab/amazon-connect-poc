/**
 * BotUnitService のテスト
 * /bot/unit-availability(物確)+ /bot/send-doc(送付可能ドキュメント照会)
 */
@IsTest
private class BotUnitServiceTest {
    private static final String MAISOKU_URL = 'https://example.com/maisoku/101.pdf';
    private static final String IMAGE_URL = 'https://example.com/image/101.jpg';
    private static final String VR_URL = 'https://example.com/vr/101';

    @TestSetup
    static void setup() {
        Account ownerAccount = BotTestDataFactory.createOwnerAccount('テストオーナー');
        Property__c shibuya = BotTestDataFactory.createProperty('グリーンハイツ渋谷', 'グリーンハイツシブヤ', ownerAccount.Id);
        Property__c shinjuku = BotTestDataFactory.createProperty('グリーンハイツ新宿', 'グリーンハイツシンジュク', ownerAccount.Id);
        Unit__c vacant = BotTestDataFactory.createUnit(shibuya.Id, '101', '空室');
        vacant.MaisokuUrl__c = MAISOKU_URL;
        vacant.ImageUrl__c = IMAGE_URL;
        vacant.VrImageUrl__c = VR_URL;
        update vacant;
        BotTestDataFactory.createUnit(shibuya.Id, '102', '入居中');
        BotTestDataFactory.createUnit(shinjuku.Id, '201', '空室');
    }

    @IsTest
    static void availabilityReturnsUnitsForSingleMatch() {
        Test.startTest();
        Map<String, Object> data = BotUnitService.getAvailability(
            new Map<String, Object>{ 'propertyName' => 'グリーンハイツ渋谷' }
        );
        Test.stopTest();

        System.assertEquals(true, data.get('found'), '物件が一意に特定されること');
        Map<String, Object> property = (Map<String, Object>) data.get('property');
        System.assertEquals('グリーンハイツ渋谷', property.get('name'), '物件名');
        List<Object> units = (List<Object>) data.get('units');
        System.assertEquals(2, units.size(), '配下の全部屋が返ること');
        Map<String, Object> unit101 = null;
        for (Object item : units) {
            Map<String, Object> unit = (Map<String, Object>) item;
            if (unit.get('roomNumber') == '101') {
                unit101 = unit;
            }
        }
        System.assertNotEquals(null, unit101, '101 号室が含まれること');
        System.assertEquals(true, unit101.get('isAvailable'), '空室は募集中');
        System.assertEquals(85000, ((Decimal) unit101.get('rent')).intValue(), '賃料');
        System.assertEquals(5000, ((Decimal) unit101.get('commonFee')).intValue(), '共益費');
        System.assertNotEquals(null, unit101.get('availableDate'), '入居可能日');
        System.assertEquals(MAISOKU_URL, unit101.get('maisokuUrl'), 'マイソク URL');
    }

    @IsTest
    static void availabilityFiltersByRoomNumber() {
        Test.startTest();
        Map<String, Object> data = BotUnitService.getAvailability(
            new Map<String, Object>{ 'propertyName' => 'グリーンハイツ渋谷', 'roomNumber' => '102' }
        );
        Test.stopTest();

        List<Object> units = (List<Object>) data.get('units');
        System.assertEquals(1, units.size(), '部屋番号で絞り込まれること');
        Map<String, Object> unit = (Map<String, Object>) units[0];
        System.assertEquals('102', unit.get('roomNumber'), '102 号室のみ');
        System.assertEquals(false, unit.get('isAvailable'), '入居中は募集対象外');
    }

    @IsTest
    static void availabilityReturnsCandidatesForMultipleMatches() {
        Test.startTest();
        Map<String, Object> data = BotUnitService.getAvailability(
            new Map<String, Object>{ 'propertyName' => 'グリーンハイツ' }
        );
        Test.stopTest();

        System.assertEquals(false, data.get('found'), '複数一致時は未特定');
        List<Object> candidates = (List<Object>) data.get('candidates');
        System.assertEquals(2, candidates.size(), '候補一覧が返ること');
        System.assertEquals(0, ((List<Object>) data.get('units')).size(), '部屋一覧は空');
        System.assertNotEquals(null, data.get('message'), '案内メッセージあり');
    }

    @IsTest
    static void availabilityReturnsNotFoundMessage() {
        Test.startTest();
        Map<String, Object> data = BotUnitService.getAvailability(
            new Map<String, Object>{ 'propertyName' => '存在しないマンション' }
        );
        Test.stopTest();

        System.assertEquals(false, data.get('found'), '0 件は found=false');
        System.assertEquals(0, ((List<Object>) data.get('candidates')).size(), '候補は空');
        System.assertNotEquals(null, data.get('message'), '見つからない旨のメッセージ');
    }

    @IsTest
    static void availabilityRejectsMissingPropertyName() {
        try {
            BotUnitService.getAvailability(new Map<String, Object>());
            System.assert(false, 'BotValidationException が発生すること');
        } catch (BotValidationException e) {
            System.assert(e.getMessage().contains('propertyName'), '項目名を含むエラー: ' + e.getMessage());
        }
    }

    @IsTest
    static void sendDocReturnsDocumentsByUnitId() {
        Unit__c unit = [SELECT Id FROM Unit__c WHERE RoomNumber__c = '101' LIMIT 1];

        Test.startTest();
        Map<String, Object> data = BotUnitService.getDocuments(
            new Map<String, Object>{ 'unitId' => unit.Id }
        );
        Test.stopTest();

        System.assertEquals(true, data.get('found'), '部屋が特定されること');
        List<Object> documents = (List<Object>) data.get('documents');
        System.assertEquals(3, documents.size(), 'マイソク・画像・VR の 3 件');
        Map<String, String> urlByType = new Map<String, String>();
        for (Object item : documents) {
            Map<String, Object> doc = (Map<String, Object>) item;
            urlByType.put((String) doc.get('type'), (String) doc.get('url'));
        }
        System.assertEquals(MAISOKU_URL, urlByType.get('maisoku'), 'マイソク URL');
        System.assertEquals(IMAGE_URL, urlByType.get('image'), '画像 URL');
        System.assertEquals(VR_URL, urlByType.get('vrTour'), 'VR URL');
    }

    @IsTest
    static void sendDocResolvesUnitByPropertyAndRoom() {
        Test.startTest();
        Map<String, Object> data = BotUnitService.getDocuments(
            new Map<String, Object>{ 'propertyName' => 'グリーンハイツ渋谷', 'roomNumber' => '101' }
        );
        Test.stopTest();

        System.assertEquals(true, data.get('found'), '物件名 + 部屋番号で特定されること');
        Map<String, Object> unit = (Map<String, Object>) data.get('unit');
        System.assertEquals('101', unit.get('roomNumber'), '部屋番号');
        System.assertEquals(3, ((List<Object>) data.get('documents')).size(), '資料 3 件');
    }

    @IsTest
    static void sendDocReturnsEmptyDocumentsMessageWhenNoUrls() {
        Unit__c unit = [SELECT Id FROM Unit__c WHERE RoomNumber__c = '102' LIMIT 1];

        Test.startTest();
        Map<String, Object> data = BotUnitService.getDocuments(
            new Map<String, Object>{ 'unitId' => unit.Id }
        );
        Test.stopTest();

        System.assertEquals(true, data.get('found'), '部屋自体は特定されること');
        System.assertEquals(0, ((List<Object>) data.get('documents')).size(), '資料は空');
        System.assertNotEquals(null, data.get('message'), '資料未登録メッセージ');
    }

    @IsTest
    static void sendDocRejectsMissingParams() {
        try {
            BotUnitService.getDocuments(new Map<String, Object>{ 'propertyName' => 'グリーンハイツ渋谷' });
            System.assert(false, 'BotValidationException が発生すること');
        } catch (BotValidationException e) {
            System.assert(e.getMessage().contains('unitId'), 'unitId または propertyName+roomNumber 必須: ' + e.getMessage());
        }
    }

    @IsTest
    static void sendDocRejectsInvalidUnitId() {
        try {
            BotUnitService.getDocuments(new Map<String, Object>{ 'unitId' => 'invalid-id' });
            System.assert(false, 'BotValidationException が発生すること');
        } catch (BotValidationException e) {
            System.assert(e.getMessage().contains('unitId'), 'ID 形式エラー: ' + e.getMessage());
        }
    }
}

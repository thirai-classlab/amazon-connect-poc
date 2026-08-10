/**
 * BotCaseService のテスト
 * /bot/create-case — RecordType 解決・受付番号採番・割当ルール発火
 */
@IsTest
private class BotCaseServiceTest {
    private static final String CONNECT_CONTACT_ID = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';

    @TestSetup
    static void setup() {
        Account ownerAccount = BotTestDataFactory.createOwnerAccount('テストオーナー');
        Property__c property = BotTestDataFactory.createProperty('サンプルレジデンス', 'サンプルレジデンス', ownerAccount.Id);
        BotTestDataFactory.createUnit(property.Id, '101', '入居中');
        BotTestDataFactory.createTenantContact('入居者テスト', '09011112222');
    }

    private static Map<String, Object> baseParams(String recordType) {
        return new Map<String, Object>{
            'connectContactId' => CONNECT_CONTACT_ID,
            'recordType' => recordType,
            'subject' => 'テスト起票'
        };
    }

    @IsTest
    static void createCaseCreatesRepairCaseWithReceiptNumber() {
        Contact tenant = [SELECT Id FROM Contact WHERE LastName = '入居者テスト' LIMIT 1];
        Unit__c unit = [SELECT Id FROM Unit__c WHERE RoomNumber__c = '101' LIMIT 1];
        Map<String, Object> params = baseParams('Repair');
        params.put('description', '蛇口から水漏れ');
        params.put('contactId', String.valueOf(tenant.Id));
        params.put('unitId', String.valueOf(unit.Id));
        params.put('channel', 'voice');
        params.put('callbackRequestedAt', '2026-08-10T10:00:00+09:00');

        Test.startTest();
        Map<String, Object> data = BotCaseService.createCase(params);
        Test.stopTest();

        String caseNumber = (String) data.get('caseNumber');
        String receiptNumber = (String) data.get('receiptNumber');
        System.assertNotEquals(null, caseNumber, 'CaseNumber が返ること');
        System.assertNotEquals(null, receiptNumber, '受付番号が返ること');
        System.assert(Pattern.matches('^R\\d{8}-.+$', receiptNumber), '受付番号形式 R + 日付 + CaseNumber: ' + receiptNumber);
        Case created = [
            SELECT Subject, Description, Status, Origin, ContactId, Unit__c, RecordType.DeveloperName,
                BotHandled__c, Channel__c, ConnectContactId__c, CallbackRequestedAt__c, ReceiptNumber__c, OwnerId
            FROM Case
            WHERE Id = :(Id) data.get('caseId')
        ];
        System.assertEquals('テスト起票', created.Subject, '件名');
        System.assertEquals('蛇口から水漏れ', created.Description, '内容');
        System.assertEquals('Repair', created.RecordType.DeveloperName, 'RecordType は修繕');
        System.assertEquals(true, created.BotHandled__c, 'ボット対応フラグ');
        System.assertEquals('電話', created.Channel__c, 'voice → 電話');
        System.assertEquals('電話', created.Origin, 'Origin も 電話');
        System.assertEquals(CONNECT_CONTACT_ID, created.ConnectContactId__c, 'Connect コンタクト ID');
        System.assertEquals(tenant.Id, created.ContactId, 'Contact 紐付け');
        System.assertEquals(unit.Id, created.Unit__c, 'Unit 紐付け');
        System.assertEquals(Datetime.newInstanceGmt(2026, 8, 10, 1, 0, 0), created.CallbackRequestedAt__c, '折り返し希望日時(JST→GMT)');
        System.assertEquals(receiptNumber, created.ReceiptNumber__c, '受付番号が保存されていること');
        System.assert(receiptNumber.endsWith(caseNumber), '受付番号は CaseNumber を含む');
    }

    @IsTest
    static void createCaseResolvesJapaneseLabel() {
        Test.startTest();
        Map<String, Object> data = BotCaseService.createCase(baseParams('クレーム'));
        Test.stopTest();

        Case created = [SELECT RecordType.DeveloperName FROM Case WHERE Id = :(Id) data.get('caseId')];
        System.assertEquals('Complaint', created.RecordType.DeveloperName, 'ラベル「クレーム」→ Complaint');
    }

    @IsTest
    static void createCaseResolvesAlias() {
        Test.startTest();
        Map<String, Object> data = BotCaseService.createCase(baseParams('解約'));
        Test.stopTest();

        Case created = [SELECT RecordType.DeveloperName FROM Case WHERE Id = :(Id) data.get('caseId')];
        System.assertEquals('ContractChange', created.RecordType.DeveloperName, '別名「解約」→ 更新・解約');
    }

    @IsTest
    static void createCaseDefaultsChannelToPhone() {
        Test.startTest();
        Map<String, Object> data = BotCaseService.createCase(baseParams('修繕'));
        Test.stopTest();

        Case created = [SELECT Channel__c, RecordType.DeveloperName FROM Case WHERE Id = :(Id) data.get('caseId')];
        System.assertEquals('電話', created.Channel__c, 'channel 未指定は電話(ボイスボット既定)');
        System.assertEquals('Repair', created.RecordType.DeveloperName, '別名「修繕」→ Repair');
    }

    @IsTest
    static void createCaseMapsChatChannel() {
        Map<String, Object> params = baseParams('家賃');
        params.put('channel', 'chat');

        Test.startTest();
        Map<String, Object> data = BotCaseService.createCase(params);
        Test.stopTest();

        Case created = [SELECT Channel__c, Origin FROM Case WHERE Id = :(Id) data.get('caseId')];
        System.assertEquals('チャット', created.Channel__c, 'chat → チャット');
        System.assertEquals('チャット', created.Origin, 'Origin も チャット');
    }

    @IsTest
    static void createCaseGeneratesUniqueReceiptNumbers() {
        Map<String, Object> secondParams = baseParams('その他');
        secondParams.put('subject', '別件のテスト起票');

        Test.startTest();
        Map<String, Object> first = BotCaseService.createCase(baseParams('その他'));
        Map<String, Object> second = BotCaseService.createCase(secondParams);
        Test.stopTest();

        System.assertNotEquals(first.get('receiptNumber'), second.get('receiptNumber'), '受付番号は一意');
    }

    @IsTest
    static void createCaseReturnsExistingOpenCaseForDuplicateRequest() {
        // Arrange & Act: 同一 connectContactId + subject で 2 回起票(タイムアウト後の再実行を想定)
        Test.startTest();
        Map<String, Object> first = BotCaseService.createCase(baseParams('修繕'));
        Map<String, Object> second = BotCaseService.createCase(baseParams('修繕'));
        Test.stopTest();

        // Assert: 新規作成せず既存 Case を返す(冪等)
        System.assertEquals(false, (Boolean) first.get('duplicate'), '1 回目は新規起票(duplicate=false)');
        System.assertEquals(true, (Boolean) second.get('duplicate'), '2 回目は既存返却(duplicate=true)');
        System.assertEquals(first.get('caseId'), second.get('caseId'), '同一 Case を返す');
        System.assertEquals(first.get('caseNumber'), second.get('caseNumber'), 'CaseNumber も同一');
        System.assertEquals(first.get('receiptNumber'), second.get('receiptNumber'), '受付番号も同一');
        System.assertEquals(
            1,
            [SELECT COUNT() FROM Case WHERE ConnectContactId__c = :CONNECT_CONTACT_ID],
            'Case は 1 件のみ(二重起票されない)'
        );
    }

    @IsTest
    static void createCaseCreatesNewCaseWhenExistingIsClosed() {
        Map<String, Object> first = BotCaseService.createCase(baseParams('修繕'));
        update new Case(Id = (Id) first.get('caseId'), Status = 'Closed');

        Test.startTest();
        Map<String, Object> second = BotCaseService.createCase(baseParams('修繕'));
        Test.stopTest();

        System.assertNotEquals(first.get('caseId'), second.get('caseId'), 'クローズ済みなら新規起票する');
        System.assertEquals(false, (Boolean) second.get('duplicate'), '新規起票は duplicate=false');
    }

    @IsTest
    static void createCaseCreatesNewCaseWhenExistingIsOlderThanTenMinutes() {
        Map<String, Object> first = BotCaseService.createCase(baseParams('修繕'));
        Test.setCreatedDate((Id) first.get('caseId'), Datetime.now().addMinutes(-11));

        Test.startTest();
        Map<String, Object> second = BotCaseService.createCase(baseParams('修繕'));
        Test.stopTest();

        System.assertNotEquals(first.get('caseId'), second.get('caseId'), '10 分より前の Case は重複排除の対象外');
    }

    @IsTest
    static void createCaseCreatesNewCaseForDifferentSubject() {
        Map<String, Object> differentSubject = baseParams('修繕');
        differentSubject.put('subject', '別の問い合わせ');

        Test.startTest();
        Map<String, Object> first = BotCaseService.createCase(baseParams('修繕'));
        Map<String, Object> second = BotCaseService.createCase(differentSubject);
        Test.stopTest();

        System.assertNotEquals(first.get('caseId'), second.get('caseId'), '件名が異なれば別 Case として起票する');
    }

    @IsTest
    static void createCaseAcceptsMissingConnectContactId() {
        // Lambda 側のセッション解決が失敗した場合は connectContactId なしで起票される
        Map<String, Object> params = baseParams('修繕');
        params.remove('connectContactId');

        Test.startTest();
        Map<String, Object> data = BotCaseService.createCase(params);
        Test.stopTest();

        Case created = [SELECT ConnectContactId__c, ReceiptNumber__c FROM Case WHERE Id = :(Id) data.get('caseId')];
        System.assertEquals(null, created.ConnectContactId__c, 'ConnectContactId__c は null で起票される');
        System.assertNotEquals(null, created.ReceiptNumber__c, '受付番号は通常どおり採番される');
        System.assertEquals(false, (Boolean) data.get('duplicate'), '新規起票は duplicate=false');
    }

    @IsTest
    static void createCaseSkipsDedupeWhenConnectContactIdIsMissing() {
        // connectContactId が無い場合、Subject だけの一致で別会話の Case を重複扱いしない
        Map<String, Object> first = baseParams('修繕');
        first.remove('connectContactId');
        Map<String, Object> second = baseParams('修繕');
        second.remove('connectContactId');

        Test.startTest();
        Map<String, Object> firstResult = BotCaseService.createCase(first);
        Map<String, Object> secondResult = BotCaseService.createCase(second);
        Test.stopTest();

        System.assertNotEquals(firstResult.get('caseId'), secondResult.get('caseId'), 'ID なし同士は重複排除しない');
        System.assertEquals(false, (Boolean) secondResult.get('duplicate'), '2 件目も新規起票');
    }

    @IsTest
    static void createCaseResolvesPracticalAliases() {
        // 実チャットで AI が渡しがちな実用的別名(修理・水漏れ・故障・クレーム対応 等)を解決できること
        Map<String, String> aliasToDeveloperName = new Map<String, String>{
            '修理' => 'Repair',
            '水漏れ' => 'Repair',
            '漏水' => 'Repair',
            '故障' => 'Repair',
            '設備故障' => 'Repair',
            '修繕依頼' => 'Repair',
            'クレーム対応' => 'Complaint',
            '騒音' => 'Complaint',
            '退去' => 'ContractChange',
            '解約申請' => 'ContractChange',
            '契約更新' => 'ContractChange',
            '名義変更' => 'ContractChange',
            '鍵紛失' => 'KeyAccess',
            '鍵交換' => 'KeyAccess',
            '締出し' => 'KeyAccess',
            '内見予約' => 'BrokerInquiry',
            '空室確認' => 'BrokerInquiry'
        };

        Test.startTest();
        Map<Id, String> expectedByCaseId = new Map<Id, String>();
        for (String alias : aliasToDeveloperName.keySet()) {
            Map<String, Object> params = baseParams(alias);
            params.put('subject', 'テスト起票 ' + alias);
            Map<String, Object> data = BotCaseService.createCase(params);
            expectedByCaseId.put((Id) data.get('caseId'), aliasToDeveloperName.get(alias));
        }
        Test.stopTest();

        for (Case created : [
            SELECT Id, RecordType.DeveloperName FROM Case WHERE Id IN :expectedByCaseId.keySet()
        ]) {
            System.assertEquals(
                expectedByCaseId.get(created.Id),
                created.RecordType.DeveloperName,
                '別名解決: ' + created.Id
            );
        }
        System.assertEquals(aliasToDeveloperName.size(), expectedByCaseId.size(), '全別名で起票できること');
    }

    @IsTest
    static void createCaseRejectsUnknownRecordType() {
        try {
            BotCaseService.createCase(baseParams('営業'));
            System.assert(false, 'BotValidationException が発生すること');
        } catch (BotValidationException e) {
            // AI が「何をどう直せばよいか」判断できる案内(指定可能値の列挙 + 再実行の指示)
            System.assert(e.getMessage().contains('recordType'), '項目名の明示: ' + e.getMessage());
            System.assert(e.getMessage().contains('次のいずれか'), '指定可能値の列挙: ' + e.getMessage());
            System.assert(e.getMessage().contains('Repair'), 'DeveloperName の明示: ' + e.getMessage());
            System.assert(e.getMessage().contains('修理'), '日本語別名の明示: ' + e.getMessage());
            System.assert(e.getMessage().contains('再実行'), '再実行の指示: ' + e.getMessage());
        }
    }

    @IsTest
    static void createCaseRejectsMissingSubject() {
        Map<String, Object> params = baseParams('修繕');
        params.remove('subject');
        try {
            BotCaseService.createCase(params);
            System.assert(false, 'BotValidationException が発生すること');
        } catch (BotValidationException e) {
            System.assert(e.getMessage().contains('subject'), '必須エラー: ' + e.getMessage());
        }
    }

    @IsTest
    static void createCaseRejectsInvalidCallbackDatetime() {
        Map<String, Object> params = baseParams('修繕');
        params.put('callbackRequestedAt', 'tomorrow');
        try {
            BotCaseService.createCase(params);
            System.assert(false, 'BotValidationException が発生すること');
        } catch (BotValidationException e) {
            System.assert(e.getMessage().contains('ISO8601'), '日時形式エラー: ' + e.getMessage());
        }
    }

    @IsTest
    static void createCaseRejectsInvalidContactId() {
        Map<String, Object> params = baseParams('修繕');
        params.put('contactId', 'not-an-id');
        try {
            BotCaseService.createCase(params);
            System.assert(false, 'BotValidationException が発生すること');
        } catch (BotValidationException e) {
            System.assert(e.getMessage().contains('contactId'), 'ID 形式エラー: ' + e.getMessage());
        }
    }

    @IsTest
    static void createCaseIgnoresNonExistentUnitId() {
        // 形式は正しいが実在しない unitId(捏造 ID 相当)は 400 にせず warn 相当で無視して起票を続行する
        // (Lambda 側 sanitizeUnitId と同じ「任意項目の不良で起票を無音失敗させない」思想)
        Property__c property = [SELECT Id FROM Property__c LIMIT 1];
        Unit__c ghost = BotTestDataFactory.createUnit(property.Id, '999', '空室');
        Id ghostId = ghost.Id;
        delete ghost;
        Map<String, Object> params = baseParams('修繕');
        params.put('unitId', String.valueOf(ghostId));

        Test.startTest();
        Map<String, Object> data = BotCaseService.createCase(params);
        Test.stopTest();

        Case created = [SELECT Unit__c, ReceiptNumber__c FROM Case WHERE Id = :(Id) data.get('caseId')];
        System.assertEquals(null, created.Unit__c, '実在しない unitId は無視され Unit__c は null');
        System.assertNotEquals(null, created.ReceiptNumber__c, '起票は通常どおり完了し受付番号が採番される');
        System.assertEquals(false, (Boolean) data.get('duplicate'), '新規起票として成功する');
    }

    @IsTest
    static void createCaseRejectsUnknownChannel() {
        Map<String, Object> params = baseParams('修繕');
        params.put('channel', 'fax');
        try {
            BotCaseService.createCase(params);
            System.assert(false, 'BotValidationException が発生すること');
        } catch (BotValidationException e) {
            System.assert(e.getMessage().contains('channel'), 'チャネル値エラー: ' + e.getMessage());
        }
    }
}

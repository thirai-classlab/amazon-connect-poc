/**
 * ImageGalleryController のテスト(TDD: RED → GREEN)
 */
@IsTest
private class ImageGalleryControllerTest {
    private static Id createUnitWithFiles() {
        Account owner = BotTestDataFactory.createOwnerAccount('テストオーナー');
        Property__c prop = BotTestDataFactory.createProperty('テスト物件', 'テストブッケン', owner.Id);
        Unit__c unit = BotTestDataFactory.createUnit(prop.Id, '101', '空室');

        // 画像ファイル 2 枚 + 画像以外 1 枚を添付
        List<ContentVersion> versions = new List<ContentVersion>{
            new ContentVersion(Title = '外観', PathOnClient = 'exterior.jpg', VersionData = Blob.valueOf('img1')),
            new ContentVersion(Title = '室内', PathOnClient = 'interior.png', VersionData = Blob.valueOf('img2')),
            new ContentVersion(Title = 'マイソク', PathOnClient = 'maisoku.pdf', VersionData = Blob.valueOf('pdf'))
        };
        insert versions;

        List<ContentVersion> inserted = [SELECT ContentDocumentId FROM ContentVersion WHERE Id IN :versions];
        List<ContentDocumentLink> links = new List<ContentDocumentLink>();
        for (ContentVersion cv : inserted) {
            links.add(new ContentDocumentLink(LinkedEntityId = unit.Id, ContentDocumentId = cv.ContentDocumentId, ShareType = 'V'));
        }
        insert links;
        return unit.Id;
    }

    @IsTest
    static void returnsOnlyImageFilesForRecord() {
        // Arrange
        Id unitId = createUnitWithFiles();

        // Act
        Test.startTest();
        List<ImageGalleryController.ImageInfo> images = ImageGalleryController.getImages(unitId);
        Test.stopTest();

        // Assert: 画像 2 枚のみ(PDF は除外)
        Assert.areEqual(2, images.size(), '画像ファイルのみ返すこと');
        Set<String> titles = new Set<String>();
        for (ImageGalleryController.ImageInfo info : images) {
            titles.add(info.title);
            Assert.isNotNull(info.contentDocumentId, 'contentDocumentId が設定されること');
            Assert.isNotNull(info.versionId, 'versionId が設定されること');
        }
        Assert.isTrue(titles.contains('外観') && titles.contains('室内'), '画像タイトルが一致すること');
    }

    @IsTest
    static void returnsEmptyListWhenNoFiles() {
        // Arrange
        Account owner = BotTestDataFactory.createOwnerAccount('テストオーナー2');
        Property__c prop = BotTestDataFactory.createProperty('テスト物件2', 'テストブッケンニ', owner.Id);
        Unit__c unit = BotTestDataFactory.createUnit(prop.Id, '202', '空室');

        // Act
        List<ImageGalleryController.ImageInfo> images = ImageGalleryController.getImages(unit.Id);

        // Assert
        Assert.areEqual(0, images.size(), 'ファイルなしなら空リスト');
    }

    @IsTest
    static void throwsWhenRecordIdIsNull() {
        // Act & Assert
        try {
            ImageGalleryController.getImages(null);
            Assert.fail('null recordId は例外になること');
        } catch (AuraHandledException e) {
            Assert.isTrue(true);
        }
    }

    @IsTest
    static void setMainImageUpdatesRecordImageUrl() {
        // Arrange
        Id unitId = createUnitWithFiles();
        List<ImageGalleryController.ImageInfo> images = ImageGalleryController.getImages(unitId);

        // Act
        Test.startTest();
        ImageGalleryController.setMainImage(unitId, images[0].versionId);
        Test.stopTest();

        // Assert: ImageUrl__c にサムネイル URL(versionId 含む)が設定される
        Unit__c unit = [SELECT ImageUrl__c FROM Unit__c WHERE Id = :unitId];
        Assert.isNotNull(unit.ImageUrl__c, 'ImageUrl__c が設定されること');
        Assert.isTrue(unit.ImageUrl__c.contains(String.valueOf(images[0].versionId)), 'versionId を含む URL であること');

        // 再取得するとメイン画像フラグが立つ
        List<ImageGalleryController.ImageInfo> after = ImageGalleryController.getImages(unitId);
        Integer mainCount = 0;
        for (ImageGalleryController.ImageInfo info : after) {
            if (info.isMain) mainCount++;
        }
        Assert.areEqual(1, mainCount, 'メイン画像はちょうど 1 枚');
    }

    @IsTest
    static void getImagesReturnsImageCategory() {
        // Arrange: 外観画像に画像区分を設定
        Id unitId = createUnitWithFiles();
        ContentVersion exterior = [SELECT Id FROM ContentVersion WHERE Title = '外観' LIMIT 1];
        exterior.ImageCategory__c = '外観';
        update exterior;

        // Act
        Test.startTest();
        List<ImageGalleryController.ImageInfo> images = ImageGalleryController.getImages(unitId);
        Test.stopTest();

        // Assert: 設定済みは区分を返し、未設定は null
        Map<String, String> categoryByTitle = new Map<String, String>();
        for (ImageGalleryController.ImageInfo info : images) {
            categoryByTitle.put(info.title, info.category);
        }
        Assert.areEqual('外観', categoryByTitle.get('外観'), '設定した画像区分が返ること');
        Assert.isNull(categoryByTitle.get('室内'), '未設定の画像区分は null であること');
    }

    @IsTest
    static void setImageCategoryUpdatesContentVersion() {
        // Arrange
        Id unitId = createUnitWithFiles();
        List<ImageGalleryController.ImageInfo> images = ImageGalleryController.getImages(unitId);

        // Act
        Test.startTest();
        ImageGalleryController.setImageCategory(images[0].versionId, 'リビング');
        Test.stopTest();

        // Assert: ContentVersion の画像区分が更新される
        ContentVersion updated = [SELECT ImageCategory__c FROM ContentVersion WHERE Id = :images[0].versionId];
        Assert.areEqual('リビング', updated.ImageCategory__c, '画像区分が更新されること');
    }

    @IsTest
    static void setMainImageThrowsForUnsupportedObject() {
        // Arrange: ImageUrl__c を持たない Account
        Account acc = BotTestDataFactory.createOwnerAccount('画像非対応オーナー');
        ContentVersion cv = new ContentVersion(Title = '画像', PathOnClient = 'photo.jpg', VersionData = Blob.valueOf('img'));
        insert cv;
        Id versionId = [SELECT Id FROM ContentVersion WHERE Id = :cv.Id].Id;

        // Act & Assert
        try {
            ImageGalleryController.setMainImage(acc.Id, versionId);
            Assert.fail('ImageUrl__c を持たないオブジェクトは例外になること');
        } catch (AuraHandledException e) {
            Assert.isTrue(true);
        }
    }
}

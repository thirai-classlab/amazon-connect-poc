// 検証用: サンライズ渋谷 101 号室に画像ファイル(ContentVersion)を 1 枚添付する。
// 画像ソースは org 内の静的リソース RoomImg_1K(JPEG)を利用する。
// 実行: cd salesforce && sf apex run --file scripts/apex/attach-sample-image.apex

Unit__c unit = [
    SELECT Id, Name
    FROM Unit__c
    WHERE RoomNumber__c = '101' AND Property__r.Name = 'サンライズ渋谷'
    LIMIT 1
];

// 二重添付を防ぐ: 既に同タイトルのファイルが添付済みならスキップ
List<ContentDocumentLink> existing = [
    SELECT Id
    FROM ContentDocumentLink
    WHERE LinkedEntityId = :unit.Id AND ContentDocument.Title = 'サンライズ渋谷101 室内'
];
if (!existing.isEmpty()) {
    System.debug('既に添付済みのためスキップ: ' + unit.Name);
    return;
}

StaticResource image = [SELECT Body FROM StaticResource WHERE Name = 'RoomImg_1K' LIMIT 1];

ContentVersion cv = new ContentVersion(
    Title = 'サンライズ渋谷101 室内',
    PathOnClient = 'sunrise-shibuya-101.jpg',
    VersionData = image.Body,
    FirstPublishLocationId = unit.Id
);
insert cv;

ContentVersion inserted = [SELECT Id, ContentDocumentId FROM ContentVersion WHERE Id = :cv.Id];
System.debug('添付完了: Unit=' + unit.Id + ', ContentVersionId=' + inserted.Id + ', ContentDocumentId=' + inserted.ContentDocumentId);

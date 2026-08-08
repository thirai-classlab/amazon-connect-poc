/**
 * 画像ギャラリー LWC 用コントローラ
 * レコードに添付された画像ファイルの取得とメイン画像(ImageUrl__c)の設定を行う。
 */
public with sharing class ImageGalleryController {
    private static final Set<String> IMAGE_EXTENSIONS = new Set<String>{ 'png', 'jpg', 'jpeg', 'gif', 'webp' };
    private static final String IMAGE_URL_FIELD = 'ImageUrl__c';
    private static final String MAIN_IMAGE_URL_PREFIX = '/sfc/servlet.shepherd/version/renditionDownload?rendition=THUMB240BY180&versionId=';

    public class ImageInfo {
        @AuraEnabled public Id contentDocumentId;
        @AuraEnabled public Id versionId;
        @AuraEnabled public String title;
        @AuraEnabled public Boolean isMain;
        @AuraEnabled public String category;
    }

    @AuraEnabled
    public static List<ImageInfo> getImages(Id recordId) {
        if (recordId == null) {
            throw new AuraHandledException('recordId は必須です。');
        }
        String currentImageUrl = queryImageUrl(recordId);
        List<ContentDocumentLink> links = [
            SELECT ContentDocumentId, ContentDocument.LatestPublishedVersionId,
                ContentDocument.Title, ContentDocument.FileExtension,
                ContentDocument.LatestPublishedVersion.ImageCategory__c
            FROM ContentDocumentLink
            WHERE LinkedEntityId = :recordId
            WITH USER_MODE
            ORDER BY ContentDocument.CreatedDate
        ];
        List<ImageInfo> images = new List<ImageInfo>();
        for (ContentDocumentLink link : links) {
            String extension = link.ContentDocument.FileExtension == null
                ? ''
                : link.ContentDocument.FileExtension.toLowerCase();
            if (!IMAGE_EXTENSIONS.contains(extension)) {
                continue;
            }
            ImageInfo info = new ImageInfo();
            info.contentDocumentId = link.ContentDocumentId;
            info.versionId = link.ContentDocument.LatestPublishedVersionId;
            info.title = link.ContentDocument.Title;
            info.category = link.ContentDocument.LatestPublishedVersion.ImageCategory__c;
            info.isMain = currentImageUrl != null && currentImageUrl.contains(String.valueOf(info.versionId));
            images.add(info);
        }
        return images;
    }

    @AuraEnabled
    public static void setMainImage(Id recordId, Id versionId) {
        if (recordId == null || versionId == null) {
            throw new AuraHandledException('recordId と versionId は必須です。');
        }
        Schema.SObjectType sobjectType = recordId.getSobjectType();
        Schema.SObjectField urlField = sobjectType.getDescribe().fields.getMap().get(IMAGE_URL_FIELD);
        if (urlField == null) {
            throw new AuraHandledException(
                sobjectType.getDescribe().getName() + ' はメイン画像設定に対応していません。'
            );
        }
        SObject record = sobjectType.newSObject(recordId);
        record.put(urlField, MAIN_IMAGE_URL_PREFIX + versionId);
        try {
            Database.update(record, AccessLevel.USER_MODE);
        } catch (Exception e) {
            throw new AuraHandledException('メイン画像の設定に失敗しました: ' + e.getMessage());
        }
    }

    @AuraEnabled
    public static void setImageCategory(Id versionId, String category) {
        if (versionId == null) {
            throw new AuraHandledException('versionId は必須です。');
        }
        ContentVersion version = new ContentVersion(Id = versionId, ImageCategory__c = category);
        try {
            Database.update(version, AccessLevel.USER_MODE);
        } catch (Exception e) {
            throw new AuraHandledException('画像区分の設定に失敗しました: ' + e.getMessage());
        }
    }

    /**
     * レコードの ImageUrl__c を返す。項目が存在しないオブジェクトの場合は null。
     */
    private static String queryImageUrl(Id recordId) {
        Schema.DescribeSObjectResult describe = recordId.getSobjectType().getDescribe();
        if (!describe.fields.getMap().containsKey(IMAGE_URL_FIELD)) {
            return null;
        }
        String query = 'SELECT ' + IMAGE_URL_FIELD + ' FROM ' + describe.getName() + ' WHERE Id = :recordId LIMIT 1';
        List<SObject> records = Database.queryWithBinds(
            query,
            new Map<String, Object>{ 'recordId' => recordId },
            AccessLevel.USER_MODE
        );
        return records.isEmpty() ? null : (String) records[0].get(IMAGE_URL_FIELD);
    }
}

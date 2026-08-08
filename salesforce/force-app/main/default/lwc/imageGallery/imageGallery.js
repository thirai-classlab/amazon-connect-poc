import { LightningElement, api } from 'lwc';
import { NavigationMixin } from 'lightning/navigation';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getImages from '@salesforce/apex/ImageGalleryController.getImages';
import setMainImage from '@salesforce/apex/ImageGalleryController.setMainImage';
import setImageCategory from '@salesforce/apex/ImageGalleryController.setImageCategory';

const THUMB_URL_PREFIX = '/sfc/servlet.shepherd/version/renditionDownload?rendition=THUMB720BY480&versionId=';
const ACCEPTED_FORMATS = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
const IMAGE_CATEGORIES = [
    '間取り',
    '外観',
    'エントランス',
    'リビング',
    '寝室',
    'キッチン',
    '風呂',
    'トイレ',
    '洗面所',
    '収納',
    'バルコニー',
    '眺望',
    '周辺',
    'その他'
];

export default class ImageGallery extends NavigationMixin(LightningElement) {
    @api recordId;

    images = [];
    isLoading = false;

    get acceptedFormats() {
        return ACCEPTED_FORMATS;
    }

    get categoryOptions() {
        return IMAGE_CATEGORIES.map((category) => ({ label: category, value: category }));
    }

    get hasImages() {
        return this.images.length > 0;
    }

    connectedCallback() {
        this.loadImages();
    }

    async loadImages() {
        this.isLoading = true;
        try {
            const result = await getImages({ recordId: this.recordId });
            this.images = result.map((image) => ({
                ...image,
                thumbnailUrl: THUMB_URL_PREFIX + image.versionId
            }));
        } catch (error) {
            this.showToast('エラー', '画像の読み込みに失敗しました', 'error');
        } finally {
            this.isLoading = false;
        }
    }

    handleUploadFinished(event) {
        const uploadedCount = event.detail.files.length;
        this.showToast('アップロード完了', `${uploadedCount} 件のファイルをアップロードしました`, 'success');
        this.loadImages();
    }

    async handleSetMain(event) {
        const versionId = event.currentTarget.dataset.versionId;
        try {
            await setMainImage({ recordId: this.recordId, versionId });
            this.showToast('メイン画像を設定しました', '', 'success');
            await this.loadImages();
        } catch (error) {
            this.showToast('エラー', 'メイン画像の設定に失敗しました', 'error');
        }
    }

    async handleCategoryChange(event) {
        const versionId = event.currentTarget.dataset.versionId;
        const category = event.detail.value;
        try {
            await setImageCategory({ versionId, category });
            this.showToast('画像区分を設定しました', '', 'success');
            await this.loadImages();
        } catch (error) {
            this.showToast('エラー', '画像区分の設定に失敗しました', 'error');
        }
    }

    handlePreview(event) {
        const contentDocumentId = event.currentTarget.dataset.contentDocumentId;
        this[NavigationMixin.Navigate]({
            type: 'standard__namedPage',
            attributes: {
                pageName: 'filePreview'
            },
            state: {
                selectedRecordId: contentDocumentId
            }
        });
    }

    showToast(title, message, variant) {
        this.dispatchEvent(new ShowToastEvent({ title, message, variant }));
    }
}

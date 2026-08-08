import { LightningElement, api } from 'lwc';
import { NavigationMixin } from 'lightning/navigation';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getImages from '@salesforce/apex/ImageGalleryController.getImages';
import setMainImage from '@salesforce/apex/ImageGalleryController.setMainImage';

const THUMB_URL_PREFIX = '/sfc/servlet.shepherd/version/renditionDownload?rendition=THUMB720BY480&versionId=';
const ACCEPTED_FORMATS = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];

export default class ImageGallery extends NavigationMixin(LightningElement) {
    @api recordId;

    images = [];
    isLoading = false;

    get acceptedFormats() {
        return ACCEPTED_FORMATS;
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

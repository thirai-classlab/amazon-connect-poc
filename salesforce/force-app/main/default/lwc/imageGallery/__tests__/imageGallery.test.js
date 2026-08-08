import { createElement } from 'lwc';
import ImageGallery from 'c/imageGallery';
import getImages from '@salesforce/apex/ImageGalleryController.getImages';

jest.mock(
    '@salesforce/apex/ImageGalleryController.getImages',
    () => ({ default: jest.fn() }),
    { virtual: true }
);
jest.mock(
    '@salesforce/apex/ImageGalleryController.setMainImage',
    () => ({ default: jest.fn() }),
    { virtual: true }
);

const MOCK_IMAGES = [
    { contentDocumentId: '069xx0000000001AAA', versionId: '068xx0000000001AAA', title: '外観', isMain: true, category: '外観' },
    { contentDocumentId: '069xx0000000002AAA', versionId: '068xx0000000002AAA', title: '室内', isMain: false, category: null }
];

function flushPromises() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('c-image-gallery', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        jest.clearAllMocks();
    });

    it('取得した画像がサムネイルとして描画される', async () => {
        getImages.mockResolvedValue(MOCK_IMAGES);

        const element = createElement('c-image-gallery', { is: ImageGallery });
        element.recordId = '001xx000003DGb2AAG';
        document.body.appendChild(element);
        await flushPromises();

        const imgs = element.shadowRoot.querySelectorAll('img');
        expect(imgs.length).toBe(2);
        expect(imgs[0].src).toContain(MOCK_IMAGES[0].versionId);
    });

    it('画像区分が設定された画像のみ区分バッジが描画される', async () => {
        getImages.mockResolvedValue(MOCK_IMAGES);

        const element = createElement('c-image-gallery', { is: ImageGallery });
        element.recordId = '001xx000003DGb2AAG';
        document.body.appendChild(element);
        await flushPromises();

        const badges = element.shadowRoot.querySelectorAll('.category-badge');
        expect(badges.length).toBe(1);
        expect(badges[0].label).toBe('外観');
    });

    it('画像 0 件時はメッセージを表示する', async () => {
        getImages.mockResolvedValue([]);

        const element = createElement('c-image-gallery', { is: ImageGallery });
        element.recordId = '001xx000003DGb2AAG';
        document.body.appendChild(element);
        await flushPromises();

        expect(element.shadowRoot.querySelectorAll('img').length).toBe(0);
        const message = element.shadowRoot.querySelector('p');
        expect(message).not.toBeNull();
        expect(message.textContent).toBe('画像はまだ登録されていません');
    });
});

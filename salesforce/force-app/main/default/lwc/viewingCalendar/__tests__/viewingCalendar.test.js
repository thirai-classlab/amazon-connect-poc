import { createElement } from 'lwc';
import ViewingCalendar from 'c/viewingCalendar';
import getReservations from '@salesforce/apex/ViewingCalendarController.getReservations';

jest.mock(
    '@salesforce/apex/ViewingCalendarController.getReservations',
    () => ({ default: jest.fn() }),
    { virtual: true }
);

const TODAY = new Date();
const YEAR = TODAY.getFullYear();
const MONTH = TODAY.getMonth() + 1; // 1-12
const DAYS_IN_MONTH = new Date(YEAR, MONTH, 0).getDate();

function isoAt(day, hour) {
    return new Date(YEAR, MONTH - 1, day, hour, 0, 0).toISOString();
}

const MOCK_RESERVATIONS = [
    {
        id: 'a0Axx0000000001AAA',
        name: 'VR-0001',
        unitId: 'a05xx0000000001AAA',
        unitName: '101号室',
        roomNumber: '101',
        reservedAt: isoAt(10, 10),
        status: '予約',
        brokerName: '仲介A',
        keyHandover: '現地キーボックス'
    },
    {
        id: 'a0Axx0000000002AAA',
        name: 'VR-0002',
        unitId: 'a05xx0000000002AAA',
        unitName: '202号室',
        roomNumber: '202',
        reservedAt: isoAt(11, 14),
        status: '実施',
        brokerName: null,
        keyHandover: null
    },
    {
        id: 'a0Axx0000000003AAA',
        name: 'VR-0003',
        unitId: 'a05xx0000000003AAA',
        unitName: '303号室',
        roomNumber: '303',
        reservedAt: isoAt(12, 15),
        status: 'キャンセル',
        brokerName: null,
        keyHandover: null
    }
];

function flushPromises() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

async function createCalendar() {
    const element = createElement('c-viewing-calendar', { is: ViewingCalendar });
    element.recordId = 'a03xx00000PropAAAB';
    document.body.appendChild(element);
    await flushPromises();
    return element;
}

describe('c-viewing-calendar', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        jest.clearAllMocks();
    });

    beforeEach(() => {
        getReservations.mockImplementation(({ year, month }) =>
            Promise.resolve(year === YEAR && month === MONTH ? MOCK_RESERVATIONS : [])
        );
    });

    it('月表示: 曜日ヘッダー 7 列と当月の全日セルを描画する', async () => {
        const element = await createCalendar();

        const weekdayHeaders = element.shadowRoot.querySelectorAll('.weekday-header');
        expect(weekdayHeaders.length).toBe(7);

        const dayCells = element.shadowRoot.querySelectorAll('.day-cell');
        expect(dayCells.length % 7).toBe(0);
        const inMonthCells = element.shadowRoot.querySelectorAll('.day-cell:not(.out-month)');
        expect(inMonthCells.length).toBe(DAYS_IN_MONTH);

        const label = element.shadowRoot.querySelector('.header-label');
        expect(label.textContent).toBe(`${YEAR}年${MONTH}月`);
    });

    it('予約チップがステータス別クラスで描画され、クリックでレコードへ遷移する', async () => {
        const element = await createCalendar();
        const navigateHandler = jest.fn();
        element.addEventListener('navigate', navigateHandler);

        const chips = element.shadowRoot.querySelectorAll('button.chip');
        expect(chips.length).toBe(3);
        expect(element.shadowRoot.querySelectorAll('button.chip.status-reserved').length).toBe(1);
        expect(element.shadowRoot.querySelectorAll('button.chip.status-done').length).toBe(1);
        expect(element.shadowRoot.querySelectorAll('button.chip.status-cancelled').length).toBe(1);
        expect(chips[0].textContent).toContain('101');

        chips[0].click();
        expect(navigateHandler).toHaveBeenCalledTimes(1);
        const pageReference = navigateHandler.mock.calls[0][0].detail.pageReference;
        expect(pageReference.type).toBe('standard__recordPage');
        expect(pageReference.attributes.recordId).toBe('a0Axx0000000001AAA');
    });

    it('前月へ切り替えるとヘッダーラベルが変わりチップが消える', async () => {
        const element = await createCalendar();

        element.shadowRoot.querySelector('[data-action="prev"]').click();
        await flushPromises();

        const prevMonth = MONTH === 1 ? 12 : MONTH - 1;
        const prevYear = MONTH === 1 ? YEAR - 1 : YEAR;
        const label = element.shadowRoot.querySelector('.header-label');
        expect(label.textContent).toBe(`${prevYear}年${prevMonth}月`);
        expect(element.shadowRoot.querySelectorAll('button.chip').length).toBe(0);
    });

    it('週表示に切り替えると 7 日セルのみ表示される', async () => {
        const element = await createCalendar();

        element.shadowRoot.querySelector('[data-action="week"]').click();
        await flushPromises();

        const dayCells = element.shadowRoot.querySelectorAll('.day-cell');
        expect(dayCells.length).toBe(7);
    });
});

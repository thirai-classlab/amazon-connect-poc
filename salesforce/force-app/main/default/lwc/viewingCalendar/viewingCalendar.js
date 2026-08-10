import { LightningElement, api } from 'lwc';
import { NavigationMixin } from 'lightning/navigation';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getReservations from '@salesforce/apex/ViewingCalendarController.getReservations';

const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'];
const DAYS_PER_WEEK = 7;
const VIEW_MONTH = 'month';
const VIEW_WEEK = 'week';
const STATUS_CLASS_MAP = {
    仮予約: 'status-provisional',
    確定: 'status-confirmed',
    実施済: 'status-done',
    キャンセル: 'status-cancelled'
};
const DEFAULT_DURATION_MS = 60 * 60 * 1000;

function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date, days) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function toDateKey(date) {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
}

function toTimeLabel(date) {
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
}

export default class ViewingCalendar extends NavigationMixin(LightningElement) {
    @api recordId;

    viewMode = VIEW_MONTH;
    anchorDate = startOfDay(new Date());
    reservationsByDate = {};
    isLoading = false;

    monthCache = {};

    connectedCallback() {
        this.loadVisibleReservations();
    }

    get weekdayLabels() {
        return WEEKDAY_LABELS.map((label, index) => ({ key: `wd-${index}`, label }));
    }

    get headerLabel() {
        if (this.viewMode === VIEW_WEEK) {
            const { gridStart, gridEnd } = this.gridRange();
            return (
                `${gridStart.getFullYear()}年${gridStart.getMonth() + 1}月${gridStart.getDate()}日` +
                ` 〜 ${gridEnd.getMonth() + 1}月${gridEnd.getDate()}日`
            );
        }
        return `${this.anchorDate.getFullYear()}年${this.anchorDate.getMonth() + 1}月`;
    }

    get monthButtonVariant() {
        return this.viewMode === VIEW_MONTH ? 'brand' : 'neutral';
    }

    get weekButtonVariant() {
        return this.viewMode === VIEW_WEEK ? 'brand' : 'neutral';
    }

    get weeks() {
        const { gridStart, gridEnd } = this.gridRange();
        const todayKey = toDateKey(new Date());
        const anchorMonth = this.anchorDate.getMonth();
        const weeks = [];
        let cursor = gridStart;
        while (cursor <= gridEnd) {
            const days = [];
            for (let i = 0; i < DAYS_PER_WEEK; i++) {
                const dateKey = toDateKey(cursor);
                const isCurrentMonth = this.viewMode === VIEW_WEEK || cursor.getMonth() === anchorMonth;
                const cellClasses = ['day-cell'];
                if (!isCurrentMonth) {
                    cellClasses.push('out-month');
                }
                if (dateKey === todayKey) {
                    cellClasses.push('today');
                }
                days.push({
                    key: dateKey,
                    dayNumber: cursor.getDate(),
                    cellClass: cellClasses.join(' '),
                    reservations: this.reservationsByDate[dateKey] || []
                });
                cursor = addDays(cursor, 1);
            }
            weeks.push({ key: `week-${days[0].key}`, days });
        }
        return weeks;
    }

    gridRange() {
        if (this.viewMode === VIEW_WEEK) {
            const gridStart = addDays(this.anchorDate, -this.anchorDate.getDay());
            return { gridStart, gridEnd: addDays(gridStart, DAYS_PER_WEEK - 1) };
        }
        const monthStart = new Date(this.anchorDate.getFullYear(), this.anchorDate.getMonth(), 1);
        const monthEnd = new Date(this.anchorDate.getFullYear(), this.anchorDate.getMonth() + 1, 0);
        return {
            gridStart: addDays(monthStart, -monthStart.getDay()),
            gridEnd: addDays(monthEnd, DAYS_PER_WEEK - 1 - monthEnd.getDay())
        };
    }

    async loadVisibleReservations() {
        if (!this.recordId) {
            return;
        }
        const { gridStart, gridEnd } = this.gridRange();
        const monthKeys = new Map();
        let cursor = gridStart;
        while (cursor <= gridEnd) {
            monthKeys.set(`${cursor.getFullYear()}-${cursor.getMonth() + 1}`, {
                year: cursor.getFullYear(),
                month: cursor.getMonth() + 1
            });
            cursor = addDays(cursor, DAYS_PER_WEEK);
        }
        monthKeys.set(`${gridEnd.getFullYear()}-${gridEnd.getMonth() + 1}`, {
            year: gridEnd.getFullYear(),
            month: gridEnd.getMonth() + 1
        });

        this.isLoading = true;
        try {
            const monthEntries = await Promise.all(
                [...monthKeys.entries()].map(async ([key, { year, month }]) => {
                    if (!this.monthCache[key]) {
                        const records = await getReservations({
                            propertyId: this.recordId,
                            year,
                            month
                        });
                        this.monthCache = { ...this.monthCache, [key]: records };
                    }
                    return this.monthCache[key];
                })
            );
            this.reservationsByDate = this.buildDateMap(monthEntries.flat());
        } catch (error) {
            this.dispatchEvent(
                new ShowToastEvent({
                    title: 'エラー',
                    message: '内見予約の読み込みに失敗しました',
                    variant: 'error'
                })
            );
        } finally {
            this.isLoading = false;
        }
    }

    buildDateMap(records) {
        const map = {};
        records.forEach((record) => {
            const reservedAt = new Date(record.reservedAt);
            const endAt = record.endAt
                ? new Date(record.endAt)
                : new Date(reservedAt.getTime() + DEFAULT_DURATION_MS);
            const dateKey = toDateKey(reservedAt);
            const statusClass = STATUS_CLASS_MAP[record.status] || 'status-other';
            const chip = {
                id: record.id,
                label: `${toTimeLabel(reservedAt)}-${toTimeLabel(endAt)} ${record.roomNumber || record.unitName}`,
                chipClass: `chip ${statusClass}`,
                title: `${record.name} / ${record.unitName} / ${record.status}${record.brokerName ? ' / ' + record.brokerName : ''}`
            };
            map[dateKey] = [...(map[dateKey] || []), chip];
        });
        return map;
    }

    handleReservationClick(event) {
        const reservationId = event.currentTarget.dataset.id;
        this[NavigationMixin.Navigate]({
            type: 'standard__recordPage',
            attributes: {
                recordId: reservationId,
                objectApiName: 'ViewingReservation__c',
                actionName: 'view'
            }
        });
    }

    handlePrev() {
        this.moveAnchor(-1);
    }

    handleNext() {
        this.moveAnchor(1);
    }

    handleToday() {
        this.anchorDate = startOfDay(new Date());
        this.loadVisibleReservations();
    }

    handleMonthView() {
        this.viewMode = VIEW_MONTH;
        this.loadVisibleReservations();
    }

    handleWeekView() {
        this.viewMode = VIEW_WEEK;
        this.loadVisibleReservations();
    }

    moveAnchor(direction) {
        if (this.viewMode === VIEW_WEEK) {
            this.anchorDate = addDays(this.anchorDate, direction * DAYS_PER_WEEK);
        } else {
            this.anchorDate = new Date(
                this.anchorDate.getFullYear(),
                this.anchorDate.getMonth() + direction,
                1
            );
        }
        this.loadVisibleReservations();
    }
}

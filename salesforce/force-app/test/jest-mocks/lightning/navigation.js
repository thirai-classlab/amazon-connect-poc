/**
 * lightning/navigation の Jest モック(lwc-recipes 標準パターン)
 * Navigate 呼び出しを 'navigate' CustomEvent として観測できるようにする。
 */
export const CurrentPageReference = jest.fn();

const Navigate = Symbol('Navigate');
const GenerateUrl = Symbol('GenerateUrl');

export const NavigationMixin = (Base) => {
    return class extends Base {
        [Navigate](pageReference, replace) {
            this.dispatchEvent(new CustomEvent('navigate', { detail: { pageReference, replace } }));
        }
        [GenerateUrl]() {
            return Promise.resolve('https://mock-url');
        }
    };
};
NavigationMixin.Navigate = Navigate;
NavigationMixin.GenerateUrl = GenerateUrl;

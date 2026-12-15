import { App, Modal } from 'ant-design-vue';
import { h, onScopeDispose } from 'vue';
import { useI18n } from 'vue-i18n';

export function useConfirm() {
  const { t, locale } = useI18n();
  const { modal } = App.useApp();
  const contextual = typeof modal?.confirm === 'function';
  const confirm = contextual ? modal.confirm : Modal.confirm;
  // The static fallback lacks the app's autoInsertSpaceInButton setting.
  const buttonText = (text: string) => contextual ? text : h('span', text);
  let dialog: ReturnType<typeof Modal.confirm> | undefined;
  let resolvePending: ((value: boolean) => void) | undefined;

  function settle(value: boolean) {
    dialog = undefined;
    resolvePending?.(value);
    resolvePending = undefined;
  }

  onScopeDispose(() => {
    const active = dialog;
    settle(false);
    active?.destroy();
  });

  return (question: string) => new Promise<boolean>((resolve) => {
    if (dialog) return resolve(false);
    resolvePending = resolve;
    let accepted = false;
    dialog = confirm({
      title: question,
      bodyStyle: { whiteSpace: 'pre-line' },
      direction: contextual ? undefined : locale.value === 'ar-EG' ? 'rtl' : 'ltr',
      okText: buttonText(t('page.common.confirm')),
      cancelText: buttonText(t('page.common.cancel')),
      autoFocusButton: 'cancel',
      onOk: () => { accepted = true; },
      afterClose: () => settle(accepted),
    });
  });
}

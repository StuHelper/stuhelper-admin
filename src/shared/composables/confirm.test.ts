import { App, ConfigProvider, theme } from 'ant-design-vue';
import { createApp, h } from 'vue';
import { createI18n } from 'vue-i18n';
import { afterEach, expect, it, vi } from 'vitest';

import messages from '#/locales/ar-EG.json';
import zhCN from '#/locales/zh-CN.json';
import { useConfirm } from './confirm';

const common = messages.page.common;
let app: ReturnType<typeof createApp> | undefined;

afterEach(async () => {
  app?.unmount();
  app = undefined;
  await vi.waitFor(() => expect(document.querySelector('.ant-modal-confirm')).toBeNull());
});

function mountConfirm(withProvider = false) {
  let ask!: ReturnType<typeof useConfirm>;
  const owner = {
    setup() {
      ask = useConfirm();
      return () => null;
    },
  };
  app = createApp({
    render: () => withProvider
      ? h(ConfigProvider, {
          direction: 'rtl',
          theme: { algorithm: theme.darkAlgorithm, token: { colorBgElevated: '#242426' } },
          autoInsertSpaceInButton: false,
        }, () => h(App, null, () => h(owner)))
      : h(owner),
  });
  app.use(createI18n({
    legacy: false,
    locale: withProvider ? 'zh-CN' : 'ar-EG',
    messages: { 'ar-EG': messages, 'zh-CN': zhCN },
  }));
  app.mount(document.createElement('div'));
  return ask;
}

async function openDialog() {
  return vi.waitFor(() => {
    const dialog = document.querySelector<HTMLElement>('.ant-modal-confirm');
    expect(dialog).not.toBeNull();
    return dialog!;
  });
}

it('waits for the localized confirmation and returns the selected answer', async () => {
  const ask = mountConfirm();
  for (const [label, accepted] of [[common.cancel, false], [common.confirm, true]] as const) {
    const result = ask(common.leaveUnsaved);
    const dialog = await openDialog();
    expect(dialog.classList.contains('ant-modal-confirm-rtl')).toBe(true);
    expect(dialog.textContent).toContain(common.leaveUnsaved);
    await expect(ask(common.leaveUnsaved)).resolves.toBe(false);
    const buttons = [...dialog.querySelectorAll('button')];
    expect(buttons.map(button => button.textContent)).toEqual([common.cancel, common.confirm]);
    buttons.find(button => button.textContent === label)!.click();
    await expect(result).resolves.toBe(accepted);
  }
});

it('closes on Escape and resolves false', async () => {
  const ask = mountConfirm();
  const result = ask(common.leaveUnsaved);
  const dialog = await openDialog();
  dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
  await expect(result).resolves.toBe(false);
  expect(dialog.isConnected).toBe(false);
});

it('settles a pending confirmation on owner disposal before the modal finishes closing', async () => {
  const ask = mountConfirm();
  const settled = vi.fn();
  void ask(common.leaveUnsaved).then(settled);
  const dialog = await openDialog();
  app!.unmount();
  app = undefined;
  await Promise.resolve();
  expect(settled).toHaveBeenCalledWith(false);
  await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
});

it('inherits the App direction and dark theme independently of the message locale', async () => {
  const ask = mountConfirm(true);
  const labels = zhCN.page.common;
  const result = ask(labels.leaveUnsaved);
  const dialog = await openDialog();
  expect(dialog.classList.contains('ant-modal-confirm-rtl')).toBe(true);
  expect(getComputedStyle(dialog.querySelector('.ant-modal-content')!).backgroundColor).toBe('#242426');
  const buttons = [...dialog.querySelectorAll('button')];
  expect(buttons.map(button => button.textContent)).toEqual([labels.cancel, labels.confirm]);
  buttons[1]!.click();
  await expect(result).resolves.toBe(true);
});

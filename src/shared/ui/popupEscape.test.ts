import { DatePicker, Drawer, FormItem, Select } from 'ant-design-vue';
import { createApp, h, withKeys, type VNode } from 'vue';
import { expect, it, vi } from 'vitest';

import { stopExpandedSelectEscape, useDatePickerEscape } from './popupEscape';

async function checkEscape(control: () => VNode, popup: string) {
  const close = vi.fn();
  const root = document.body.appendChild(document.createElement('div'));
  const app = createApp({ render: () => h(Drawer, { open: true, onClose: close }, control) });
  app.mount(root);
  try {
    const input = await vi.waitFor(() => {
      const field = document.querySelector<HTMLInputElement>('.ant-drawer-open input');
      expect(field).not.toBeNull();
      return field!;
    });
    const escape = () => input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape', keyCode: 27, bubbles: true,
    }));
    const isOpen = () => {
      const panel = document.querySelector(popup);
      return !!panel && getComputedStyle(panel).display !== 'none';
    };
    input.focus();
    input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await vi.waitFor(() => expect(isOpen()).toBe(true));

    escape();
    await vi.waitFor(() => expect(isOpen()).toBe(false));
    expect(close).not.toHaveBeenCalled();

    escape();
    expect(close).toHaveBeenCalledOnce();
  } finally {
    app.unmount();
    root.remove();
  }
}

it('closes the Select dropdown on the first Escape and the Drawer on the second', async () => {
  await checkEscape(() => h(Select, {
    options: [{ value: 'fixture' }],
    onKeydown: withKeys(stopExpandedSelectEscape, ['esc']),
  }), '.ant-select-dropdown');
});

it('closes the DatePicker calendar on the first Escape and the Drawer on the second', async () => {
  const { onOpenChange, ...keys } = useDatePickerEscape();
  await checkEscape(() => h(FormItem, { htmlFor: 'expiry', ...keys }, () =>
    h(DatePicker, { id: 'expiry', showTime: true, onOpenChange }),
  ), '.ant-picker-dropdown');
});

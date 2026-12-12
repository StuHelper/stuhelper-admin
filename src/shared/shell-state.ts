import type { InjectionKey, Ref } from 'vue';
import type { MenuRecord } from '#/menus';

import { inject, ref } from 'vue';

export interface ShellHealthSnapshot {
  guardTideMode?: string;
  degradedModules: string[];
  updatedAt?: string;
}

export interface ShellState {
  accessMenus: Ref<MenuRecord[]>;
  health: Ref<ShellHealthSnapshot>;
  commandPaletteOpen: Ref<boolean>;
  pendingLookup: Ref<string>;
  knownSchools: Ref<Record<string, string>>;
}

export const shellStateKey: InjectionKey<ShellState> = Symbol('admin-shell-state');

export function createShellState(): ShellState {
  return {
    accessMenus: ref<MenuRecord[]>([]),
    health: ref<ShellHealthSnapshot>({ degradedModules: [] }),
    commandPaletteOpen: ref(false),
    pendingLookup: ref(''),
    knownSchools: ref<Record<string, string>>({}),
  };
}

export function useShellState(): ShellState {
  const state = inject(shellStateKey);
  if (!state) throw new Error('Shell state is not installed');
  return state;
}

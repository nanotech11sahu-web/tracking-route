import { create } from 'zustand';
import { istToday } from '@/lib/format';

interface UiState {
  date: string;
  collapsed: boolean;
  theme: 'light' | 'dark';
  paletteOpen: boolean;
  setDate: (d: string) => void;
  toggleSidebar: () => void;
  toggleTheme: () => void;
  setPalette: (o: boolean) => void;
}

export const useUi = create<UiState>((set) => ({
  date: istToday(),
  collapsed: localStorage.getItem('ft-collapsed') === '1',
  theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  paletteOpen: false,
  setDate: (date) => set({ date }),
  toggleSidebar: () =>
    set((s) => {
      localStorage.setItem('ft-collapsed', s.collapsed ? '0' : '1');
      return { collapsed: !s.collapsed };
    }),
  toggleTheme: () =>
    set((s) => {
      const theme = s.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', theme === 'dark');
      localStorage.setItem('ft-theme', theme);
      return { theme };
    }),
  setPalette: (paletteOpen) => set({ paletteOpen }),
}));

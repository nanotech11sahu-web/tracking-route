import * as Dialog from '@radix-ui/react-dialog';
import { useNavigate } from '@tanstack/react-router';
import { Command } from 'cmdk';
import { Moon, User } from 'lucide-react';
import { STATUS_LABEL } from '@/lib/format';
import { useAuth } from '@/stores/auth';
import { useLive } from '@/stores/live';
import { useUi } from '@/stores/ui';
import { NAV } from './nav';

export function CommandPalette() {
  const { paletteOpen, setPalette, toggleTheme } = useUi();
  const employees = useLive((s) => s.employees);
  const me = useAuth((s) => s.me);
  const navigate = useNavigate();
  const go = (fn: () => void) => {
    setPalette(false);
    fn();
  };
  const item = 'flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm data-[selected=true]:bg-accent-soft';
  return (
    <Dialog.Root open={paletteOpen} onOpenChange={setPalette}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[1200] bg-ink/30" />
        <Dialog.Content className="panel fixed top-[14vh] left-1/2 z-[1201] w-[min(94vw,560px)] -translate-x-1/2 overflow-hidden p-0" aria-describedby={undefined}>
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <Command label="Command palette" loop>
            <Command.Input autoFocus placeholder="Type a name, code or page" className="h-12 w-full border-b border-line bg-transparent px-4 text-base outline-none placeholder:text-ink-3" />
            <Command.List className="max-h-[50vh] overflow-y-auto p-2">
              <Command.Empty className="px-3 py-6 text-center text-sm text-ink-2">Nothing matches. Try an employee code like E001.</Command.Empty>
              <Command.Group heading="Employees" className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-ink-3">
                {Object.values(employees).map((e) => (
                  <Command.Item key={e.employeeId} value={`${e.name} ${e.employeeCode} ${e.team ?? ''}`} onSelect={() => go(() => navigate({ to: '/employees/$id', params: { id: e.employeeId } }))} className={item}>
                    <User className="size-4 text-ink-3" />
                    <span className="flex-1">{e.name}</span>
                    <span className="text-xs text-ink-3">{e.employeeCode}, {STATUS_LABEL[e.status].toLowerCase()}</span>
                  </Command.Item>
                ))}
              </Command.Group>
              <Command.Group heading="Pages" className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-ink-3">
                {NAV.flatMap((g) => g.items)
                  .filter((i) => !i.roles || (me && i.roles.includes(me.role)))
                  .map((i) => (
                    <Command.Item key={i.to} value={'page ' + i.label} onSelect={() => go(() => navigate({ to: i.to }))} className={item}>
                      <i.icon className="size-4 text-ink-3" />
                      {i.label}
                    </Command.Item>
                  ))}
                <Command.Item value="toggle theme dark light" onSelect={() => go(toggleTheme)} className={item}>
                  <Moon className="size-4 text-ink-3" /> Switch theme
                </Command.Item>
              </Command.Group>
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

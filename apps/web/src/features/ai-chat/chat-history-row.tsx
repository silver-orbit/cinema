import { useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, Pencil, Trash2, X } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CHAT_MAX_TITLE_LENGTH } from '@repo/contracts';
import { getErrorMessage } from '@/api/errors';
import {
  getListConversationsQueryKey,
  useDeleteConversation,
  useRenameConversation,
} from '@/api/generated/endpoints/ai/ai';
import type { ConversationPageResponseDataItem } from '@/api/generated/model';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';

const DAY_MS = 24 * 60 * 60 * 1000;

type Conversation = ConversationPageResponseDataItem;
type EditorProps = { item: Conversation; onDone: () => void };

type ChatHistoryRowProps = {
  item: Conversation;
  active: boolean;
  onOpen: () => void;
  onRename: () => void;
  onDelete: () => void;
};

export function ChatHistoryRow({ item, active, onOpen, onRename, onDelete }: ChatHistoryRowProps) {
  const { t } = useTranslation(['public', 'common']);

  return (
    <li
      className={cn(
        'flex items-center gap-1 rounded-2xl border transition-colors',
        active
          ? 'border-primary/40 bg-primary/10'
          : 'border-white/5 bg-surface hover:border-white/10 hover:bg-surface-2',
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-current={active || undefined}
        className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
      >
        <span className="truncate text-sm font-medium text-foreground">{item.title}</span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {describeDay(item.updatedAt, t('Today'), t('Yesterday'))}
        </span>
      </button>
      <div className="flex shrink-0 items-center pr-1.5">
        <IconButton
          label={t('Rename {{title}}', { title: item.title })}
          className="hover:bg-white/10 hover:text-white"
          onClick={onRename}
        >
          <Pencil className="size-3.5" />
        </IconButton>
        <IconButton
          label={t('Delete {{title}}', { title: item.title })}
          className="hover:bg-error/20 hover:text-error"
          onClick={onDelete}
        >
          <Trash2 className="size-3.5" />
        </IconButton>
      </div>
    </li>
  );
}

export function RenameRow({ item, onDone }: EditorProps) {
  const { t } = useTranslation(['public', 'common']);
  const [title, setTitle] = useState(item.title);
  const refresh = useRefreshHistory();
  const rename = useRenameConversation({ mutation: { onSuccess: refresh } });

  function save(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || rename.isPending) return;
    rename.mutate({ id: item.id, data: { title: title.trim() } }, { onSuccess: onDone });
  }

  return (
    <li className="rounded-2xl border border-primary/40 bg-surface p-2.5">
      <form onSubmit={save} className="flex items-center gap-1.5">
        <Input
          aria-label={t('Conversation title')}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={CHAT_MAX_TITLE_LENGTH}
          autoFocus
          className="h-8 flex-1 text-sm"
        />
        <button
          type="submit"
          aria-label={t('Save title')}
          disabled={!title.trim() || rename.isPending}
          className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          {rename.isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Check className="size-3.5" />
          )}
        </button>
        <IconButton
          label={t('Cancel rename')}
          disabled={rename.isPending}
          className="hover:bg-white/10 hover:text-white"
          onClick={onDone}
        >
          <X className="size-3.5" />
        </IconButton>
      </form>
      <RowError error={rename.error} />
    </li>
  );
}

export function DeleteRow({
  item,
  onDone,
  onDeleted,
}: EditorProps & { onDeleted: (id: string) => void }) {
  const { t } = useTranslation(['public', 'common']);
  const refresh = useRefreshHistory();
  const remove = useDeleteConversation({ mutation: { onSuccess: refresh } });

  function confirm() {
    const onSuccess = () => {
      onDone();
      onDeleted(item.id);
    };
    remove.mutate({ id: item.id }, { onSuccess });
  }

  return (
    <li className="rounded-2xl border border-error/35 bg-error/10 px-3.5 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
          {t('Delete “{{title}}”?', { title: item.title })}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={remove.isPending}
            onClick={confirm}
            className="h-7 px-2.5 text-xs"
          >
            {remove.isPending ? t('Deleting') : t('Delete')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            autoFocus
            disabled={remove.isPending}
            onClick={onDone}
            className="h-7 px-2.5 text-xs"
          >
            {t('Cancel')}
          </Button>
        </div>
      </div>
      <RowError error={remove.error} />
    </li>
  );
}

function RowError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="mt-2 text-xs text-error">
      {getErrorMessage(error)}
    </p>
  );
}

type IconButtonProps = {
  label: string;
  className: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
};

function IconButton({ label, className, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      className={cn(
        'grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors',
        className,
      )}
      {...props}
    />
  );
}

function useRefreshHistory() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
}

/** `Today`, `Yesterday`, or the day and month in Vietnam. */
function describeDay(iso: string, todayLabel: string, yesterdayLabel: string): string {
  const day = formatDate(iso);
  if (day === formatDate(new Date())) return todayLabel;
  if (day === formatDate(new Date(Date.now() - DAY_MS))) return yesterdayLabel;
  return day.slice(0, 5);
}

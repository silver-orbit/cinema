import { useInfiniteQuery } from '@tanstack/react-query';
import { Loader2, MessageSquare } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { getListConversationsQueryKey, listConversations } from '@/api/generated/endpoints/ai/ai';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ChatError } from './chat-error-notice';
import { ChatHistoryRow, DeleteRow, RenameRow } from './chat-history-row';

const HISTORY_PAGE_SIZE = 20;

type ChatHistoryProps = {
  userId: string;
  activeId: string;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onDeleted: (id: string) => void;
};

/** One row at a time can be renamed or asked about before it is deleted. */
type Editing = { id: string; action: 'rename' | 'delete' };

export function ChatHistory({
  userId,
  activeId,
  onSelect,
  onNewChat,
  onDeleted,
}: ChatHistoryProps) {
  const { t } = useTranslation('public');
  const [editing, setEditing] = useState<Editing | null>(null);
  const history = useInfiniteQuery({
    queryKey: [...getListConversationsQueryKey(), userId],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      listConversations({ page: pageParam, limit: HISTORY_PAGE_SIZE }, { signal }),
    getNextPageParam: ({ meta }) => (meta.hasNextPage ? meta.page + 1 : undefined),
    refetchOnWindowFocus: false,
  });
  const conversations = history.data?.pages.flatMap((page) => page.data) ?? [];
  const stopEditing = () => setEditing(null);

  function handleKeyDown(event: KeyboardEvent) {
    // Otherwise Escape goes on to close the whole panel.
    if (event.key !== 'Escape' || !editing) return;
    event.stopPropagation();
    stopEditing();
  }

  return (
    <div
      className="slim-scrollbar flex-1 overflow-y-auto overscroll-contain px-4 py-4"
      onKeyDown={handleKeyDown}
    >
      <div className="mx-auto w-full max-w-3xl space-y-3">
        <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          {t('Past chats')}
        </h3>

        {history.isPending ? (
          <LoadingRows />
        ) : history.isError ? (
          <ChatError error={history.error} onRetry={() => void history.refetch()} />
        ) : conversations.length === 0 ? (
          <NoChats onNewChat={onNewChat} />
        ) : (
          <ul aria-label={t('Chat history')} className="space-y-1.5">
            {conversations.map((item) => {
              const action = editing?.id === item.id ? editing.action : null;
              if (action === 'rename')
                return <RenameRow key={item.id} item={item} onDone={stopEditing} />;
              if (action === 'delete')
                return (
                  <DeleteRow key={item.id} item={item} onDone={stopEditing} onDeleted={onDeleted} />
                );
              return (
                <ChatHistoryRow
                  key={item.id}
                  item={item}
                  active={item.id === activeId}
                  onOpen={() => onSelect(item.id)}
                  onRename={() => setEditing({ id: item.id, action: 'rename' })}
                  onDelete={() => setEditing({ id: item.id, action: 'delete' })}
                />
              );
            })}
          </ul>
        )}

        {history.hasNextPage && (
          <div className="pt-1 text-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={history.isFetchingNextPage}
              onClick={() => void history.fetchNextPage()}
            >
              {history.isFetchingNextPage && (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              )}
              {history.isFetchingNextPage ? t('Loading older chats') : t('Load older chats')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function LoadingRows() {
  const { t } = useTranslation('public');

  return (
    <div role="status" aria-label={t('Loading chat history')} className="space-y-2">
      {Array.from({ length: 4 }, (_, index) => (
        <div
          key={index}
          className="flex items-center justify-between gap-3 rounded-2xl border border-white/5 bg-surface px-3.5 py-3"
        >
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-3.5 w-12" />
        </div>
      ))}
    </div>
  );
}

function NoChats({ onNewChat }: { onNewChat: () => void }) {
  const { t } = useTranslation('public');

  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/5 bg-surface px-5 py-10 text-center">
      <div className="grid size-10 place-items-center rounded-full bg-white/5 text-muted-foreground">
        <MessageSquare className="size-5" aria-hidden="true" />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-semibold text-foreground">{t('No past chats yet')}</p>
        <p className="text-xs text-muted-foreground">
          {t('Start a conversation and it will appear here so you can pick up anytime.')}
        </p>
      </div>
      <Button type="button" size="sm" onClick={onNewChat}>
        {t('Start a new chat')}
      </Button>
    </div>
  );
}

import type { ChatToolResult } from '@repo/contracts';
import type { JSONValue } from 'ai';

/** The browser gets every field; the model gets a short version, which saves tokens. */
export function toModel<T>(
  summarize: (item: T & { ref: string }) => { [key: string]: JSONValue | undefined },
) {
  return ({ output }: { output: ChatToolResult<T> }) => ({
    type: 'json' as const,
    value: {
      ...(output.listRef && { list: output.listRef }),
      ...(output.note && { note: output.note }),
      items: output.items.map(summarize),
    },
  });
}

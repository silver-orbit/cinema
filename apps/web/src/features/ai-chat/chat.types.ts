import type { ChatToolName, ChatToolOutputs } from '@repo/contracts';
import type { UIDataTypes, UIMessage } from 'ai';
import type { ConversationDetailResponseDataMessagesItemStatus } from '@/api/generated/model';

type ChatTools = {
  [Name in ChatToolName]: { input: Record<string, unknown>; output: ChatToolOutputs[Name] };
};

export type ChatMessageStatus = ConversationDetailResponseDataMessagesItemStatus;
/** Only messages read back from the server have a status. */
export type ChatMessageMetadata = { status?: ChatMessageStatus };

export type ChatUiMessage = UIMessage<ChatMessageMetadata, UIDataTypes, ChatTools>;
export type ChatUiPart = ChatUiMessage['parts'][number];
export type ChatToolPart = Extract<ChatUiPart, { type: `tool-${ChatToolName}` }>;

import type { ChatToolName, ChatToolOutputs } from '@repo/contracts';
import type { UIDataTypes, UIMessage } from 'ai';

type ChatTools = {
  [Name in ChatToolName]: { input: Record<string, unknown>; output: ChatToolOutputs[Name] };
};

export type ChatUiMessage = UIMessage<unknown, UIDataTypes, ChatTools>;
export type ChatUiPart = ChatUiMessage['parts'][number];
export type ChatToolPart = Extract<ChatUiPart, { type: `tool-${ChatToolName}` }>;

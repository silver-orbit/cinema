import type { CinemaAgent } from '@/agent';
import { toTurn } from '@/memory';
import type { ConversationsRepository } from '@/model';
import { describeError, type RunTrace } from '@/telemetry';
import { ResourceNotFoundException } from '@repo/backend';
import type { ChatBody } from '@repo/contracts';
import { toUIMessageStream, type UIMessageChunk } from 'ai';
import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';

const HISTORY_SIZE = 10;
const TITLE_LENGTH = 60;

export type AskInput = ChatBody & { userId: string; signal: AbortSignal; logger: Logger };

export class ChatService {
  constructor(
    private readonly agent: CinemaAgent,
    private readonly conversations: ConversationsRepository,
  ) {}

  /** The question is saved before the model runs, so a broken database costs nothing. */
  async ask({ userId, conversationId, text, signal, logger }: AskInput) {
    const history = await this.conversations.ask({
      id: conversationId,
      userId,
      title: titleOf(text),
      text,
      historySize: HISTORY_SIZE,
    });
    if (!history) throw new ResourceNotFoundException({ message: 'Conversation not found' });

    const turns = history.map(toTurn).filter((turn) => turn.text !== '');
    const { stream, trace } = this.agent.run({ turns, signal, logger });
    return toUIMessageStream({
      stream,
      sendReasoning: false,
      generateMessageId: randomUUID,
      onEnd: ({ responseMessage: { id, parts } }) =>
        this.save({ id, conversationId, parts }, trace, logger),
    }).pipeThrough(showTimeout());
  }

  /** The customer has read the answer already, so a failure here is only logged. */
  private async save(
    answer: { id: string; conversationId: string; parts: object[] },
    trace: RunTrace,
    logger: Logger,
  ): Promise<void> {
    try {
      await this.conversations.answer({ ...answer, model: this.agent.modelId, ...trace.outcome });
    } catch (error) {
      logger.error(describeError(error), 'chat answer not saved');
    }
  }
}

function titleOf(question: string): string {
  const title = question.replace(/\s+/g, ' ');
  return title.length > TITLE_LENGTH ? `${title.slice(0, TITLE_LENGTH - 3).trimEnd()}...` : title;
}

/** Only a run out of time ends with `abort` while someone still listens; browsers show nothing for it. */
function showTimeout() {
  return new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform: (chunk, controller) =>
      controller.enqueue(
        chunk.type === 'abort' ? { type: 'error', errorText: 'The answer took too long.' } : chunk,
      ),
  });
}

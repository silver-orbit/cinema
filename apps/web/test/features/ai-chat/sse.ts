/** A streamed answer in the AI SDK message format. */
export function sse(...chunks: object[]): Response {
  const lines = [{ type: 'start' }, ...chunks, { type: 'finish' }].map(
    (chunk) => `data: ${JSON.stringify(chunk)}\n\n`,
  );
  return new Response([...lines, 'data: [DONE]\n\n'].join(''), {
    headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
  });
}

export const text = (delta: string) => [
  { type: 'text-start', id: '1' },
  { type: 'text-delta', id: '1', delta },
  { type: 'text-end', id: '1' },
];

export const tool = (toolName: string, output: unknown) => [
  { type: 'tool-input-available', toolCallId: toolName, toolName, input: {} },
  { type: 'tool-output-available', toolCallId: toolName, output },
];

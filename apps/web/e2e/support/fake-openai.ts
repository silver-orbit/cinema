import { createServer, type Server } from 'node:http';

const PORT = 4010;

type Message = { role: string; content?: unknown };
type Delta = { content?: string; tool_calls?: object[] };

/** Plays the model: finds the screenings of the movie, then shows their cards. */
export async function startFakeOpenAi(movieTitle: string, showDate: string): Promise<Server> {
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
    req.on('end', () => {
      const { messages } = JSON.parse(raw) as { messages: Message[] };
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end(completion(nextDelta(messages, movieTitle, showDate)));
    });
  });
  await new Promise<void>((resolve) => server.listen(PORT, '0.0.0.0', resolve));
  return server;
}

function nextDelta(messages: Message[], movieTitle: string, showDate: string): Delta {
  const results = messages.filter((message) => message.role === 'tool');
  if (results.length === 0) return toolCall('findShowtimes', { date: showDate, title: movieTitle });
  const { list } = JSON.parse(String(results[0]!.content)) as { list: string };
  return { content: `Here are the screenings. [${list}] [? What is it about?]` };
}

function toolCall(name: string, input: object): Delta {
  return {
    tool_calls: [
      {
        index: 0,
        id: `call-${name}`,
        type: 'function',
        function: { name, arguments: JSON.stringify(input) },
      },
    ],
  };
}

function completion(delta: Delta): string {
  const finish_reason = delta.tool_calls ? 'tool_calls' : 'stop';
  const chunk = (choice: object) =>
    `data: ${JSON.stringify({ id: 'e2e', object: 'chat.completion.chunk', created: 0, model: 'e2e', choices: [{ index: 0, ...choice }] })}\n\n`;
  return [
    chunk({ delta: { role: 'assistant', ...delta }, finish_reason: null }),
    chunk({ delta: {}, finish_reason }),
    'data: [DONE]\n\n',
  ].join('');
}

import { CinemaAgent, createModel } from '@/agent';
import { CatalogClient } from '@/clients/catalog.client';
import { loadEnv } from '@/config';
import { parseArgs } from 'node:util';
import { TOPICS } from './cases';
import { SCENES, type SceneName } from './fixtures/scenes';
import { startCatalogServer } from './fixtures/server';
import { printResult, printSummary } from './harness/report';
import { runCase } from './harness/run-case';
import type { EvalResult } from './harness/types';

const { values: options } = parseArgs({
  options: {
    topic: { type: 'string', multiple: true },
    only: { type: 'string', multiple: true },
    trials: { type: 'string', default: '1' },
    parallel: { type: 'string', default: '1' },
    follow: { type: 'boolean', default: false },
    show: { type: 'boolean', default: false },
    retries: { type: 'string', default: '20' },
    delay: { type: 'string', default: '20' },
  },
});

const env = loadEnv();
const servers = await Promise.all(
  (Object.keys(SCENES) as SceneName[]).map(async (name) => {
    const server = await startCatalogServer(SCENES[name]);
    const agent = new CinemaAgent({
      model: createModel(env),
      catalog: new CatalogClient(server.baseUrl),
      clock: () => SCENES[name].now,
    });
    return { name, agent, close: server.close };
  }),
);
const agents = new Map(servers.map(({ name, agent }) => [name, agent]));

const { topic: topics, only } = options;
const chosen = TOPICS.filter(({ topic }) => !topics || topics.includes(topic))
  .flatMap(({ topic, cases }) => cases.map((testCase) => ({ topic, testCase })))
  .filter(({ testCase }) => !only || only.some((part) => testCase.id.includes(part)));
const queue = Array.from({ length: Number(options.trials) }, () => chosen).flat();
const results: EvalResult[] = [];

console.log(`${env.AI_MODEL}: ${queue.length} questions\n`);
await Promise.all(
  Array.from({ length: Number(options.parallel) }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { topic, testCase } = next;
      const scene = testCase.scene ?? 'week';
      const result = await runCase(testCase, {
        agent: agents.get(scene)!,
        scene: SCENES[scene],
        topic,
        followsSuggestions: options.follow,
        retries: Number(options.retries),
        retryDelayMs: Number(options.delay) * 1000,
      });
      results.push(result);
      printResult(result, options.show);
    }
  }),
);
printSummary(results);
await Promise.all(servers.map(({ close }) => close()));

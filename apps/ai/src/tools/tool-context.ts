import type { CatalogClient } from '@/clients/catalog.client';
import type { CardDeck } from '@/memory';

/** What the tools of one run share. */
export type ToolContext = { catalog: CatalogClient; deck: CardDeck; now: Date };

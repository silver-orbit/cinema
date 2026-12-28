const TEXT_EVENT = '"type":"text-delta"';

/** Watches an event stream for answer text. A network chunk may end in the middle of an event. */
export class AnswerWatch {
  private found = false;
  private tail = '';

  get hasText(): boolean {
    return this.found;
  }

  see(chunk: Buffer): void {
    if (this.found) return;
    const recent = this.tail + chunk.toString('latin1');
    this.found = recent.includes(TEXT_EVENT);
    this.tail = recent.slice(1 - TEXT_EVENT.length);
  }
}

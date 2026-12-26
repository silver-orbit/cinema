const PREFIX = 'cva-chat:';

/** The conversation this browser tab has open. Its messages stay on the server. */
export function loadConversationId(userId: string): string | null {
  try {
    return sessionStorage.getItem(PREFIX + userId);
  } catch {
    return null;
  }
}

export function saveConversationId(userId: string, id: string): void {
  try {
    sessionStorage.setItem(PREFIX + userId, id);
  } catch {
    // Storage may be blocked; the chat then starts over after a reload.
  }
}

export function forgetConversations(): void {
  try {
    Object.keys(sessionStorage)
      .filter((key) => key.startsWith(PREFIX))
      .forEach((key) => sessionStorage.removeItem(key));
  } catch {
    // Storage may be blocked, so nothing was saved.
  }
}

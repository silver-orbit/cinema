interface Envelope<T> {
  success: boolean;
  data: T;
  code?: string;
  message?: string;
  details?: { field: string; message: string }[];
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
  ) {
    super(message);
  }
}

async function unwrap<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as Envelope<T> | null;
  if (!res.ok || !body?.success) {
    throw new ApiError(res.status, body?.code, body?.message ?? `HTTP ${res.status}`);
  }
  return body.data;
}

/** List endpoints return the rows directly in `data`; keep a fallback for `data.items`. */
function rows<T>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[];
  const items = (data as { items?: T[] } | null)?.items;
  return items ?? [];
}

export class AdminApi {
  private constructor(
    private readonly apiUrl: string,
    private readonly accessToken: string,
  ) {}

  static async login(apiUrl: string, email: string, password: string): Promise<AdminApi> {
    const res = await fetch(`${apiUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, remember: false }),
    });
    const data = await unwrap<{ accessToken: string }>(res);
    return new AdminApi(apiUrl, data.accessToken);
  }

  static withToken(apiUrl: string, token: string): AdminApi {
    return new AdminApi(apiUrl, token);
  }

  /** Access token, kept so teardown can reuse the login without burning the rate limit again. */
  get token(): string {
    return this.accessToken;
  }

  private headers() {
    return { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' };
  }

  async get<T>(path: string): Promise<T> {
    return unwrap<T>(await fetch(`${this.apiUrl}${path}`, { headers: this.headers() }));
  }

  async list<T>(path: string): Promise<T[]> {
    return rows<T>(await this.get(path));
  }

  async post<T>(path: string, body: unknown): Promise<T> {
    return unwrap<T>(
      await fetch(`${this.apiUrl}${path}`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(body),
      }),
    );
  }

  async patch<T>(path: string, body: unknown): Promise<T> {
    return unwrap<T>(
      await fetch(`${this.apiUrl}${path}`, {
        method: 'PATCH',
        headers: this.headers(),
        body: JSON.stringify(body),
      }),
    );
  }

  async put<T>(path: string, body: unknown): Promise<T> {
    return unwrap<T>(
      await fetch(`${this.apiUrl}${path}`, {
        method: 'PUT',
        headers: this.headers(),
        body: JSON.stringify(body),
      }),
    );
  }

  async delete(path: string): Promise<void> {
    const res = await fetch(`${this.apiUrl}${path}`, { method: 'DELETE', headers: this.headers() });
    if (!res.ok && res.status !== 204) {
      const body = (await res.json().catch(() => null)) as Envelope<never> | null;
      throw new ApiError(res.status, body?.code, body?.message ?? `HTTP ${res.status}`);
    }
  }
}

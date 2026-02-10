import {ListScrapsParams, HealthReport, PoliciesResponse, Scrap} from './types.js';

export class BackendClient {
  constructor(private readonly baseUrl: string) {}

  async getHealth(): Promise<HealthReport> {
    return this.fetchJson<HealthReport>('/api/health');
  }

  async getPolicies(): Promise<PoliciesResponse> {
    return this.fetchJson<PoliciesResponse>('/api/policies');
  }

  async listScraps(params: ListScrapsParams = {}): Promise<Scrap[]> {
    const search = new URLSearchParams();
    if (typeof params.limit === 'number') {
      search.set('limit', String(params.limit));
    }
    if (typeof params.skip === 'number') {
      search.set('skip', String(params.skip));
    }
    if (typeof params.date === 'string' && params.date.length > 0) {
      search.set('date', params.date);
    }
    if (typeof params.tzOffsetMinutes === 'number' && Number.isFinite(params.tzOffsetMinutes)) {
      search.set('tzOffsetMinutes', String(params.tzOffsetMinutes));
    }

    const query = search.size > 0 ? `?${search.toString()}` : '';
    return this.fetchJson<Scrap[]>(`/api/scraps${query}`);
  }

  async getImage(gridFsId: string): Promise<{mimeType: string; buffer: Buffer}> {
    const response = await this.fetchRaw(`/api/image/${encodeURIComponent(gridFsId)}`);
    const mimeType = response.headers.get('content-type') || 'application/octet-stream';
    const arrayBuffer = await response.arrayBuffer();
    return {
      mimeType,
      buffer: Buffer.from(arrayBuffer)
    };
  }

  getImageUrl(gridFsId: string): string {
    return new URL(`/api/image/${encodeURIComponent(gridFsId)}`, this.baseUrl).toString();
  }

  private async fetchJson<T>(path: string): Promise<T> {
    const response = await this.fetchRaw(path);
    return response.json() as Promise<T>;
  }

  private async fetchRaw(path: string): Promise<Response> {
    const url = new URL(path, this.baseUrl);
    let response: Response;
    try {
      response = await fetch(url);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Backend request failed for ${url.toString()}: ${message}`);
    }

    if (!response.ok) {
      let detail = '';
      try {
        detail = await response.text();
      } catch {
        detail = '';
      }
      const suffix = detail ? ` - ${detail}` : '';
      throw new Error(
        `Backend request failed for ${url.toString()} with status ${response.status}${suffix}`
      );
    }

    return response;
  }
}

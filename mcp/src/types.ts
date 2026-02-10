export interface Scrap {
  _id?: string | {$oid?: string};
  timestamp: string;
  url: string;
  domain: string;
  userComment: string;
  aiSummary: string;
  isNoteworthy: boolean;
  gridFsId: string;
  cropCoords?: {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  };
  tags?: string[];
  captureMeta?: {
    scrollY?: number;
  };
}

export interface HealthReport {
  status: 'ok' | 'degraded';
  checkedAt: string;
  mongodb: {
    ok: boolean;
    latencyMs: number | null;
    error?: string | null;
  };
  model: {
    ok: boolean;
    latencyMs: number | null;
    modelId?: string | null;
    error?: string | null;
  };
}

export interface PolicyRule {
  id: string;
  site: string;
  pageType: string;
  matchDescription: string;
  skip: boolean;
  skipReason?: string;
  promptHints: string[];
  promptStyle: string;
}

export interface PoliciesResponse {
  generatedAt: string;
  version: string;
  promptStyle: string;
  rules: PolicyRule[];
}

export interface ListScrapsParams {
  limit?: number;
  skip?: number;
  date?: string;
  tzOffsetMinutes?: number;
}

export interface WaitForNextScrapParams {
  sinceId?: string;
  timeoutMs?: number;
  pollMs?: number;
}

export interface NextScrapResult {
  found: boolean;
  timeout: boolean;
  waitedMs: number;
  scrap: Scrap | null;
}

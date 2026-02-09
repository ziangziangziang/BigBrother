import axios from 'axios';
import {connectDB} from './db';

export interface ServiceHealth {
  ok: boolean;
  latencyMs: number | null;
  error: string | null;
  modelId?: string | null;
}

export interface HealthReport {
  status: 'ok' | 'degraded';
  checkedAt: string;
  mongodb: ServiceHealth;
  model: ServiceHealth;
}

function getBaseUrl(url: string): string {
  return url.replace(/\/$/, '');
}

export async function checkHealth(options?: {
  inferUrl?: string;
  mongoUri?: string;
  timeoutMs?: number;
}): Promise<HealthReport> {
  const inferUrl = options?.inferUrl ?? (process.env.INFER_URL || 'http://localhost:8000/v1');
  const timeoutMs = options?.timeoutMs ?? 2500;

  const mongodb: ServiceHealth = {
    ok: false,
    latencyMs: null,
    error: null
  };

  const model: ServiceHealth = {
    ok: false,
    latencyMs: null,
    error: null,
    modelId: null
  };

  const checkedAt = new Date().toISOString();

  try {
    const start = Date.now();
    const db = await connectDB();
    await db.command({ping: 1});
    mongodb.latencyMs = Date.now() - start;
    mongodb.ok = true;
  } catch (error: any) {
    mongodb.error = error?.message || 'MongoDB health check failed';
  }

  try {
    const start = Date.now();
    const response = await axios.get(getBaseUrl(inferUrl) + '/models', {
      timeout: timeoutMs
    });
    const data = response?.data;
    const candidates = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
    const first = candidates[0];
    const modelId = typeof first === 'string' ? first : first?.id;
    model.modelId = modelId || null;
    model.latencyMs = Date.now() - start;
    model.ok = true;
  } catch (error: any) {
    model.error = error?.message || 'Model health check failed';
  }

  const status: HealthReport['status'] = mongodb.ok && model.ok ? 'ok' : 'degraded';

  return {
    status,
    checkedAt,
    mongodb,
    model
  };
}

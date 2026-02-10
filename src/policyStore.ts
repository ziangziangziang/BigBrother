import {ObjectId, type Db} from 'mongodb';
import {connectDB} from './db';
import {
  CAPTURE_POLICIES,
  DEFAULT_CROP_CONTRACT,
  DEFAULT_SUMMARY_CONTRACT,
  PROMPT_STYLE,
  type PolicyPageType,
  type PolicyRule,
  type PolicySite
} from './policyCatalog';

export type PolicyVersionStatus = 'draft' | 'active' | 'archived';

export interface LlmConfig {
  model: string | null;
  temperature: number;
  topP: number;
  maxTokens: number;
  seed: number | null;
  presencePenalty: number;
  frequencyPenalty: number;
}

export const DEFAULT_LLM_CONFIG: LlmConfig = {
  model: null,
  temperature: 0.1,
  topP: 0.9,
  maxTokens: 500,
  seed: null,
  presencePenalty: 0,
  frequencyPenalty: 0
};

export interface PolicyVersionRecord {
  _id?: ObjectId;
  site: PolicySite;
  pageType: PolicyPageType;
  versionLabel: string;
  promptStyle: string;
  promptHints: string[];
  summaryContract: string;
  cropContract: string;
  skip: boolean;
  skipReason: string | null;
  createdAt: Date;
  createdBy: string;
  status: PolicyVersionStatus;
  llmConfig?: LlmConfig;
}

interface CapturePolicyRecord {
  _id?: ObjectId;
  site: PolicySite;
  pageType: PolicyPageType;
  activeVersionId: ObjectId;
  updatedAt: Date;
}

export interface ResolvedPolicyRule {
  id: string;
  site: PolicySite;
  pageType: PolicyPageType;
  matchDescription: string;
  skip: boolean;
  skipReason: string | null;
  promptStyle: string;
  promptHints: string[];
  summaryContract: string;
  cropContract: string;
  source: 'db' | 'static';
  policyVersionId: string | null;
  versionLabel: string | null;
  updatedAt: string | null;
  llmConfig: LlmConfig;
}

export interface CreatePolicyVersionInput {
  site: PolicySite;
  pageType: PolicyPageType;
  versionLabel: string;
  promptStyle: string;
  promptHints: string[];
  summaryContract: string;
  cropContract: string;
  skip: boolean;
  skipReason?: string | null;
  createdBy?: string;
  llmConfig?: Partial<LlmConfig> | null;
}

const POLICY_CACHE_TTL_MS = Number(process.env.POLICY_CACHE_TTL_MS || 30_000);
let cacheExpiresAt = 0;
let cachedRulesByKey: Map<string, ResolvedPolicyRule> | null = null;
let seedingPromise: Promise<void> | null = null;

function makeKey(site: PolicySite, pageType: PolicyPageType): string {
  return `${site}:${pageType}`;
}

function normalizeLlmConfig(raw?: Partial<LlmConfig> | null): LlmConfig {
  const asNumber = (value: unknown, fallback: number): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return fallback;
    }
    return value;
  };

  const asOptionalInt = (value: unknown): number | null => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return null;
    }
    return Math.round(value);
  };

  const model = typeof raw?.model === 'string' && raw.model.trim() ? raw.model.trim() : null;
  const temperature = Math.max(0, Math.min(2, asNumber(raw?.temperature, DEFAULT_LLM_CONFIG.temperature)));
  const topP = Math.max(0, Math.min(1, asNumber(raw?.topP, DEFAULT_LLM_CONFIG.topP)));
  const maxTokens = Math.max(1, Math.min(4096, Math.round(asNumber(raw?.maxTokens, DEFAULT_LLM_CONFIG.maxTokens))));
  const presencePenalty = Math.max(-2, Math.min(2, asNumber(raw?.presencePenalty, DEFAULT_LLM_CONFIG.presencePenalty)));
  const frequencyPenalty = Math.max(-2, Math.min(2, asNumber(raw?.frequencyPenalty, DEFAULT_LLM_CONFIG.frequencyPenalty)));

  return {
    model,
    temperature,
    topP,
    maxTokens,
    seed: asOptionalInt(raw?.seed),
    presencePenalty,
    frequencyPenalty
  };
}

function selectStaticPolicy(site: PolicySite, pageType: PolicyPageType): PolicyRule {
  const getRule = (id: PolicyRule['id']): PolicyRule => {
    const found = CAPTURE_POLICIES.find((rule) => rule.id === id);
    if (found) {
      return found;
    }
    return CAPTURE_POLICIES[0];
  };

  if (site === 'bigbrother' && pageType === 'ui') {
    return getRule('bigbrother_ui');
  }
  if (site === 'reddit' && pageType === 'listing') {
    return getRule('reddit_listing');
  }
  if (site === 'reddit') {
    return getRule('reddit_post');
  }
  if (site === 'zhihu') {
    return getRule('zhihu_article');
  }
  return getRule('generic');
}

function toResolvedFromStatic(rule: PolicyRule): ResolvedPolicyRule {
  return {
    id: rule.id,
    site: rule.site,
    pageType: rule.pageType,
    matchDescription: rule.matchDescription,
    skip: rule.skip,
    skipReason: rule.skipReason || null,
    promptStyle: rule.promptStyle || PROMPT_STYLE,
    promptHints: [...rule.promptHints],
    summaryContract: rule.summaryContract || DEFAULT_SUMMARY_CONTRACT,
    cropContract: rule.cropContract || DEFAULT_CROP_CONTRACT,
    source: 'static',
    policyVersionId: null,
    versionLabel: null,
    updatedAt: null,
    llmConfig: normalizeLlmConfig()
  };
}

function useStaticOnly(): boolean {
  return process.env.NODE_ENV === 'test' && process.env.FORCE_DB_POLICIES !== '1';
}

async function ensureSeeded(db: Db): Promise<void> {
  if (seedingPromise) {
    return seedingPromise;
  }

  seedingPromise = (async () => {
    const policiesCollection = db.collection<CapturePolicyRecord>('capture_policies');
    const count = await policiesCollection.countDocuments({});
    if (count > 0) {
      return;
    }

    const versionsCollection = db.collection<PolicyVersionRecord>('capture_policy_versions');
    const now = new Date();
    const seedVersions = CAPTURE_POLICIES.map((rule) => ({
      site: rule.site,
      pageType: rule.pageType,
      versionLabel: `seed-${rule.id}`,
      promptStyle: rule.promptStyle || PROMPT_STYLE,
      promptHints: [...rule.promptHints],
      summaryContract: rule.summaryContract || DEFAULT_SUMMARY_CONTRACT,
      cropContract: rule.cropContract || DEFAULT_CROP_CONTRACT,
      skip: rule.skip,
      skipReason: rule.skipReason || null,
      llmConfig: normalizeLlmConfig(),
      createdAt: now,
      createdBy: 'system-seed',
      status: 'active' as PolicyVersionStatus
    }));

    const inserted = await versionsCollection.insertMany(seedVersions);
    const policyDocs = CAPTURE_POLICIES.map((rule, index) => ({
      site: rule.site,
      pageType: rule.pageType,
      activeVersionId: inserted.insertedIds[index],
      updatedAt: now
    }));

    await policiesCollection.insertMany(policyDocs);
  })();

  try {
    await seedingPromise;
  } finally {
    seedingPromise = null;
  }
}

async function loadRulesFromDb(): Promise<Map<string, ResolvedPolicyRule> | null> {
  if (useStaticOnly()) {
    return null;
  }

  try {
    const db = await connectDB();
    await ensureSeeded(db);

    const policiesCollection = db.collection<CapturePolicyRecord>('capture_policies');
    const versionsCollection = db.collection<PolicyVersionRecord>('capture_policy_versions');
    const activePolicies = await policiesCollection.find({}).toArray();
    if (activePolicies.length === 0) {
      return null;
    }

    const versionIds = activePolicies.map((policy) => policy.activeVersionId).filter(Boolean);
    const versionDocs = await versionsCollection.find({_id: {$in: versionIds}}).toArray();
    const versionById = new Map(versionDocs.map((doc) => [doc._id?.toString() || '', doc]));

    const result = new Map<string, ResolvedPolicyRule>();
    for (const policy of activePolicies) {
      const version = versionById.get(policy.activeVersionId.toString());
      if (!version) {
        continue;
      }
      result.set(makeKey(policy.site, policy.pageType), {
        id: `${policy.site}_${policy.pageType}`,
        site: policy.site,
        pageType: policy.pageType,
        matchDescription: `DB policy for ${policy.site}/${policy.pageType}`,
        skip: version.skip,
        skipReason: version.skipReason || null,
        promptStyle: version.promptStyle || PROMPT_STYLE,
        promptHints: [...version.promptHints],
        summaryContract: version.summaryContract || DEFAULT_SUMMARY_CONTRACT,
        cropContract: version.cropContract || DEFAULT_CROP_CONTRACT,
        source: 'db',
        policyVersionId: version._id?.toString() || null,
        versionLabel: version.versionLabel || null,
        updatedAt: policy.updatedAt?.toISOString?.() || null,
        llmConfig: normalizeLlmConfig(version.llmConfig)
      });
    }

    return result.size > 0 ? result : null;
  } catch {
    return null;
  }
}

async function getRulesMap(): Promise<Map<string, ResolvedPolicyRule> | null> {
  const now = Date.now();
  if (cachedRulesByKey && cacheExpiresAt > now) {
    return cachedRulesByKey;
  }
  const loaded = await loadRulesFromDb();
  cachedRulesByKey = loaded;
  cacheExpiresAt = now + POLICY_CACHE_TTL_MS;
  return loaded;
}

export function invalidatePolicyCache(): void {
  cacheExpiresAt = 0;
  cachedRulesByKey = null;
}

export async function getActivePolicyForPage(site: PolicySite, pageType: PolicyPageType): Promise<ResolvedPolicyRule> {
  const map = await getRulesMap();
  const fromDb =
    map?.get(makeKey(site, pageType)) ||
    map?.get(makeKey(site, 'unknown')) ||
    map?.get(makeKey('generic', 'unknown'));
  if (fromDb) {
    return fromDb;
  }
  return toResolvedFromStatic(selectStaticPolicy(site, pageType));
}

export async function listActivePolicies(): Promise<ResolvedPolicyRule[]> {
  const map = await getRulesMap();
  if (!map) {
    return CAPTURE_POLICIES.map((rule) => toResolvedFromStatic(rule));
  }
  return Array.from(map.values()).sort((a, b) => `${a.site}/${a.pageType}`.localeCompare(`${b.site}/${b.pageType}`));
}

export async function listPolicyVersions(site?: PolicySite, pageType?: PolicyPageType): Promise<PolicyVersionRecord[]> {
  const db = await connectDB();
  await ensureSeeded(db);
  const query: Partial<Pick<PolicyVersionRecord, 'site' | 'pageType'>> = {};
  if (site) {
    query.site = site;
  }
  if (pageType) {
    query.pageType = pageType;
  }
  return db
    .collection<PolicyVersionRecord>('capture_policy_versions')
    .find(query)
    .sort({createdAt: -1})
    .toArray();
}

export async function getPolicyVersionById(policyVersionId: string): Promise<PolicyVersionRecord | null> {
  if (!ObjectId.isValid(policyVersionId)) {
    return null;
  }
  const db = await connectDB();
  return db
    .collection<PolicyVersionRecord>('capture_policy_versions')
    .findOne({_id: new ObjectId(policyVersionId)});
}

export async function createPolicyVersion(input: CreatePolicyVersionInput): Promise<PolicyVersionRecord> {
  const db = await connectDB();
  await ensureSeeded(db);

  const doc: PolicyVersionRecord = {
    site: input.site,
    pageType: input.pageType,
    versionLabel: input.versionLabel,
    promptStyle: input.promptStyle || PROMPT_STYLE,
    promptHints: input.promptHints,
    summaryContract: input.summaryContract || DEFAULT_SUMMARY_CONTRACT,
    cropContract: input.cropContract || DEFAULT_CROP_CONTRACT,
    skip: input.skip,
    skipReason: input.skipReason || null,
    createdAt: new Date(),
    createdBy: input.createdBy || 'playground',
    status: 'draft',
    llmConfig: normalizeLlmConfig(input.llmConfig)
  };

  const result = await db.collection<PolicyVersionRecord>('capture_policy_versions').insertOne(doc);
  return {
    ...doc,
    _id: result.insertedId
  };
}

export async function promotePolicyVersion(policyVersionId: string): Promise<ResolvedPolicyRule | null> {
  if (!ObjectId.isValid(policyVersionId)) {
    return null;
  }

  const db = await connectDB();
  await ensureSeeded(db);
  const versionCollection = db.collection<PolicyVersionRecord>('capture_policy_versions');
  const policyCollection = db.collection<CapturePolicyRecord>('capture_policies');
  const versionId = new ObjectId(policyVersionId);
  const target = await versionCollection.findOne({_id: versionId});
  if (!target) {
    return null;
  }

  await versionCollection.updateMany(
    {site: target.site, pageType: target.pageType, status: 'active'},
    {$set: {status: 'archived'}}
  );
  await versionCollection.updateOne({_id: versionId}, {$set: {status: 'active'}});
  await policyCollection.updateOne(
    {site: target.site, pageType: target.pageType},
    {$set: {activeVersionId: versionId, updatedAt: new Date()}},
    {upsert: true}
  );

  invalidatePolicyCache();
  return getActivePolicyForPage(target.site, target.pageType);
}

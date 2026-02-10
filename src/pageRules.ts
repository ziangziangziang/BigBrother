import {CAPTURE_POLICIES, POLICY_VERSION, PROMPT_STYLE, type PolicyPageType, type PolicyRule, type PolicySite} from './policyCatalog';
import {getActivePolicyForPage, listActivePolicies, type ResolvedPolicyRule} from './policyStore';

export interface PageClassification {
  site: PolicySite;
  pageType: PolicyPageType;
}

export interface SkipDecision {
  skip: boolean;
  reason?: string;
}

function parseUrl(rawUrl: string): URL | null {
  try {
    return new URL(rawUrl);
  } catch {
    return null;
  }
}

function isRedditHost(hostname: string): boolean {
  return hostname === 'reddit.com' || hostname.endsWith('.reddit.com');
}

function isZhihuHost(hostname: string): boolean {
  return hostname === 'zhihu.com' || hostname.endsWith('.zhihu.com');
}

function isBigBrotherUiHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

function isBigBrotherUiPath(pathname: string): boolean {
  return pathname === '/ui' || pathname.startsWith('/ui/');
}

function isRedditPostPath(pathname: string): boolean {
  return /\/comments\/[a-z0-9]+/i.test(pathname);
}

function isRedditListingPath(pathname: string): boolean {
  if (pathname === '/' || pathname === '') {
    return true;
  }
  if (/^\/(best|hot|new|top|rising|search)(\/|$)/i.test(pathname)) {
    return true;
  }
  if (/^\/r\/[^/]+(\/(hot|new|top|rising|controversial))?\/?$/i.test(pathname)) {
    return true;
  }
  return false;
}

export function classifyPage(url: string): PageClassification {
  const parsed = parseUrl(url);
  if (!parsed) {
    return {site: 'generic', pageType: 'unknown'};
  }

  const hostname = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();

  if (isBigBrotherUiHost(hostname) && isBigBrotherUiPath(pathname)) {
    return {site: 'bigbrother', pageType: 'ui'};
  }

  if (isRedditHost(hostname)) {
    if (isRedditPostPath(pathname)) {
      return {site: 'reddit', pageType: 'post_detail'};
    }
    if (isRedditListingPath(pathname)) {
      return {site: 'reddit', pageType: 'listing'};
    }
    return {site: 'reddit', pageType: 'unknown'};
  }

  if (isZhihuHost(hostname)) {
    if (/^\/(question\/\d+|p\/\d+)/i.test(pathname)) {
      return {site: 'zhihu', pageType: 'article_detail'};
    }
    return {site: 'zhihu', pageType: 'unknown'};
  }

  return {site: 'generic', pageType: 'unknown'};
}

function getPolicyById(id: PolicyRule['id']): PolicyRule {
  const rule = CAPTURE_POLICIES.find((candidate) => candidate.id === id);
  if (!rule) {
    return CAPTURE_POLICIES[0];
  }
  return rule;
}

function selectPolicy(classification: PageClassification): PolicyRule {
  if (classification.site === 'bigbrother' && classification.pageType === 'ui') {
    return getPolicyById('bigbrother_ui');
  }
  if (classification.site === 'reddit' && classification.pageType === 'listing') {
    return getPolicyById('reddit_listing');
  }
  if (classification.site === 'reddit') {
    return getPolicyById('reddit_post');
  }
  if (classification.site === 'zhihu') {
    return getPolicyById('zhihu_article');
  }
  return getPolicyById('generic');
}

export function shouldSkipCapture(url: string): SkipDecision {
  const classification = classifyPage(url);
  const rule = selectPolicy(classification);
  if (rule.skip) {
    return {skip: true, reason: rule.skipReason || 'capture_skipped'};
  }
  return {skip: false};
}

export function buildDomainPromptHints(url: string): string[] {
  const classification = classifyPage(url);
  return [...selectPolicy(classification).promptHints];
}

export function getPromptStyleDescription(): string {
  return PROMPT_STYLE;
}

export function listCapturePolicies() {
  return CAPTURE_POLICIES.map((rule) => ({
    id: rule.id,
    site: rule.site,
    pageType: rule.pageType,
    matchDescription: rule.matchDescription,
    skip: rule.skip,
    skipReason: rule.skipReason || null,
    promptHints: [...rule.promptHints],
    promptStyle: PROMPT_STYLE
  }));
}

export function buildPoliciesPayload() {
  return {
    generatedAt: new Date().toISOString(),
    version: POLICY_VERSION,
    promptStyle: PROMPT_STYLE,
    rules: listCapturePolicies()
  };
}

export async function resolvePolicyForUrl(url: string): Promise<ResolvedPolicyRule> {
  const classification = classifyPage(url);
  return getActivePolicyForPage(classification.site, classification.pageType);
}

export async function shouldSkipCaptureAsync(url: string): Promise<SkipDecision> {
  const policy = await resolvePolicyForUrl(url);
  if (policy.skip) {
    return {
      skip: true,
      reason: policy.skipReason || 'capture_skipped'
    };
  }
  return {skip: false};
}

export async function buildPoliciesPayloadAsync() {
  const rules = await listActivePolicies();
  const hasDbRule = rules.some((rule) => rule.source === 'db');
  return {
    generatedAt: new Date().toISOString(),
    version: POLICY_VERSION,
    promptStyle: rules[0]?.promptStyle || PROMPT_STYLE,
    source: hasDbRule ? 'db' : 'static',
    rules: rules.map((rule) => ({
      id: rule.id,
      site: rule.site,
      pageType: rule.pageType,
      matchDescription: rule.matchDescription,
      skip: rule.skip,
      skipReason: rule.skipReason || null,
      promptHints: [...rule.promptHints],
      promptStyle: rule.promptStyle,
      summaryContract: rule.summaryContract,
      cropContract: rule.cropContract,
      policyVersionId: rule.policyVersionId,
      versionLabel: rule.versionLabel,
      updatedAt: rule.updatedAt,
      source: rule.source
    }))
  };
}

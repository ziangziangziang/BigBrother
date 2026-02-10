export type PolicySite = 'reddit' | 'zhihu' | 'generic' | 'bigbrother';
export type PolicyPageType = 'listing' | 'post_detail' | 'article_detail' | 'ui' | 'unknown';

export interface PolicyRule {
  id: 'generic' | 'reddit_listing' | 'reddit_post' | 'zhihu_article' | 'bigbrother_ui';
  site: PolicySite;
  pageType: PolicyPageType;
  matchDescription: string;
  skip: boolean;
  skipReason?: string;
  promptHints: string[];
  promptStyle?: string;
  summaryContract?: string;
  cropContract?: string;
}

const GENERIC_PROMPT_HINTS = [
  'Prioritize the primary content block a user is reading, not chrome/UI scaffolding.',
  'Ignore headers, nav bars, footers, sidebars, cookie popups, and ad/sponsored blocks.',
  'Return a crop that captures the main article/post body with readable text density.'
] as const;

const REDDIT_PROMPT_HINTS = [
  ...GENERIC_PROMPT_HINTS,
  'For reddit post pages: prioritize the center column post title, post body, and top comments thread body.',
  'For reddit: avoid subreddit chrome, left navigation, right recommendation rail, and promoted/sponsored modules.',
  'For reddit: do not crop around sidebar cards unless the post content is missing.'
] as const;

const ZHIHU_PROMPT_HINTS = [
  ...GENERIC_PROMPT_HINTS,
  'For zhihu.com: strongly prioritize the center article/question-answer content column.',
  'For zhihu.com: avoid banner-like hero regions, right rail recommendations, and ad cards.',
  'For zhihu.com: avoid top navigation and sticky toolbars unless they contain the main content.'
] as const;

const BIGBROTHER_UI_HINTS = [
  'Never capture BigBrother UI pages.',
  'This internal interface is tooling chrome, not user browsing memory content.',
  'Return skip decision for /ui pages on localhost or 127.0.0.1.'
] as const;

export const PROMPT_STYLE =
  'JSON-only output; summary must be one paragraph; no chain-of-thought or reasoning narration.';
export const DEFAULT_SUMMARY_CONTRACT =
  'Return one concise paragraph that captures actor/topic, action/claim, and concrete outcome.';
export const DEFAULT_CROP_CONTRACT =
  'Crop the primary reading content, exclude chrome/navigation/ads/sidebar unless main content is unavailable.';
export const REDDIT_SUMMARY_CONTRACT =
  'For reddit post_detail, produce one concise paragraph (<=60 words) in who-did-what style: actor/topic, concrete action/claim, evidence/result, optional short reference URL if visible.';
export const REDDIT_CROP_CONTRACT =
  'For reddit post_detail, crop the center content column containing post title and body, with top comments context; exclude left nav, right recommendations, promoted cards, and subreddit chrome.';

export const POLICY_VERSION = 'v1';

export const CAPTURE_POLICIES: readonly PolicyRule[] = [
  {
    id: 'generic',
    site: 'generic',
    pageType: 'unknown',
    matchDescription: 'Default for non-special domains and unknown page types.',
    skip: false,
    promptHints: [...GENERIC_PROMPT_HINTS],
    summaryContract: DEFAULT_SUMMARY_CONTRACT,
    cropContract: DEFAULT_CROP_CONTRACT
  },
  {
    id: 'reddit_listing',
    site: 'reddit',
    pageType: 'listing',
    matchDescription: 'Reddit home/feed/search/subreddit listing pages.',
    skip: true,
    skipReason: 'reddit_listing_page',
    promptHints: [...REDDIT_PROMPT_HINTS],
    summaryContract: REDDIT_SUMMARY_CONTRACT,
    cropContract: REDDIT_CROP_CONTRACT
  },
  {
    id: 'reddit_post',
    site: 'reddit',
    pageType: 'post_detail',
    matchDescription: 'Reddit post detail and comment thread pages.',
    skip: false,
    promptHints: [...REDDIT_PROMPT_HINTS],
    summaryContract: REDDIT_SUMMARY_CONTRACT,
    cropContract: REDDIT_CROP_CONTRACT
  },
  {
    id: 'zhihu_article',
    site: 'zhihu',
    pageType: 'article_detail',
    matchDescription: 'Zhihu question/article detail pages.',
    skip: false,
    promptHints: [...ZHIHU_PROMPT_HINTS],
    summaryContract: DEFAULT_SUMMARY_CONTRACT,
    cropContract: DEFAULT_CROP_CONTRACT
  },
  {
    id: 'bigbrother_ui',
    site: 'bigbrother',
    pageType: 'ui',
    matchDescription: 'BigBrother local UI pages on localhost/127.0.0.1 under /ui.',
    skip: true,
    skipReason: 'bigbrother_ui_page',
    promptHints: [...BIGBROTHER_UI_HINTS],
    summaryContract: DEFAULT_SUMMARY_CONTRACT,
    cropContract: DEFAULT_CROP_CONTRACT
  }
] as const;

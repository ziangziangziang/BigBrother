import {buildDomainPromptHints, classifyPage, listCapturePolicies, shouldSkipCapture} from '../src/pageRules';

describe('pageRules', () => {
  it('classifies reddit listing pages and skips capture', () => {
    const url = 'https://www.reddit.com/r/typescript/';
    expect(classifyPage(url)).toEqual({site: 'reddit', pageType: 'listing'});
    expect(shouldSkipCapture(url)).toEqual({skip: true, reason: 'reddit_listing_page'});
  });

  it('keeps reddit post detail pages', () => {
    const url = 'https://www.reddit.com/r/typescript/comments/abc123/help_with_types/';
    expect(classifyPage(url)).toEqual({site: 'reddit', pageType: 'post_detail'});
    expect(shouldSkipCapture(url)).toEqual({skip: false});
  });

  it('returns zhihu-specific prompt hints', () => {
    const url = 'https://www.zhihu.com/question/123456789';
    const hints = buildDomainPromptHints(url);
    expect(hints.some((hint) => hint.toLowerCase().includes('zhihu.com'))).toBe(true);
    expect(hints.some((hint) => hint.toLowerCase().includes('banner'))).toBe(true);
  });

  it('returns generic hints for non-special domains', () => {
    const hints = buildDomainPromptHints('https://example.com/path');
    expect(hints.length).toBeGreaterThan(0);
    expect(hints.some((hint) => hint.toLowerCase().includes('primary content block'))).toBe(true);
  });

  it('skips BigBrother UI pages on localhost', () => {
    const url = 'http://localhost:9999/ui';
    expect(classifyPage(url)).toEqual({site: 'bigbrother', pageType: 'ui'});
    expect(shouldSkipCapture(url)).toEqual({skip: true, reason: 'bigbrother_ui_page'});
  });

  it('skips BigBrother UI pages on 127.0.0.1', () => {
    const url = 'http://127.0.0.1:9999/ui/';
    expect(classifyPage(url)).toEqual({site: 'bigbrother', pageType: 'ui'});
    expect(shouldSkipCapture(url)).toEqual({skip: true, reason: 'bigbrother_ui_page'});
  });

  it('does not skip non-ui localhost paths by default', () => {
    const url = 'http://localhost:9999/api/health';
    expect(shouldSkipCapture(url)).toEqual({skip: false});
  });

  it('exposes policy catalog for diagnostics', () => {
    const policies = listCapturePolicies();
    expect(policies.length).toBeGreaterThan(0);
    expect(policies.some((policy) => policy.id === 'bigbrother_ui')).toBe(true);
  });
});

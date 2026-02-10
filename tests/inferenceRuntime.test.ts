import axios from 'axios';
import {analyzeImage} from '../src/inference';
import {resolvePolicyForUrl, classifyPage} from '../src/pageRules';

jest.mock('axios');
jest.mock('../src/pageRules', () => ({
  resolvePolicyForUrl: jest.fn(),
  classifyPage: jest.fn()
}));

const mockedAxios = axios as jest.Mocked<typeof axios>;
const mockedResolvePolicyForUrl = resolvePolicyForUrl as jest.MockedFunction<typeof resolvePolicyForUrl>;
const mockedClassifyPage = classifyPage as jest.MockedFunction<typeof classifyPage>;

const ONE_BY_ONE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5S4WQAAAAASUVORK5CYII=',
  'base64'
);

describe('inference runtime config wiring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedClassifyPage.mockReturnValue({site: 'reddit', pageType: 'post_detail'});
    mockedResolvePolicyForUrl.mockResolvedValue({
      id: 'reddit_post',
      site: 'reddit',
      pageType: 'post_detail',
      matchDescription: 'reddit post',
      skip: false,
      skipReason: null,
      promptStyle: 'JSON only',
      promptHints: ['Focus on post body'],
      summaryContract: 'one paragraph',
      cropContract: 'center column',
      source: 'db',
      policyVersionId: 'v1',
      versionLabel: 'v1',
      updatedAt: new Date().toISOString(),
      llmConfig: {
        model: 'policy-model',
        temperature: 0.05,
        topP: 0.2,
        maxTokens: 321,
        seed: 9,
        presencePenalty: 0.1,
        frequencyPenalty: 0.2
      }
    });
    mockedAxios.post.mockResolvedValue({
      data: {
        choices: [
          {
            message: {
              content: JSON.stringify({
                cropCoords: [100, 100, 900, 900],
                summary: 'summary'
              })
            }
          }
        ]
      }
    } as any);
  });

  it('uses active policy llmConfig when no inline override is provided', async () => {
    await analyzeImage(ONE_BY_ONE_PNG, {
      pageUrl: 'https://www.reddit.com/r/LocalLLaMA/comments/abc/test/'
    });

    expect(mockedAxios.post).toHaveBeenCalled();
    const payload = mockedAxios.post.mock.calls[0][1] as Record<string, unknown>;
    expect(payload.model).toBe('policy-model');
    expect(payload.temperature).toBe(0.05);
    expect(payload.top_p).toBe(0.2);
    expect(payload.max_tokens).toBe(321);
    expect(payload.seed).toBe(9);
    expect(payload.presence_penalty).toBe(0.1);
    expect(payload.frequency_penalty).toBe(0.2);
  });

  it('prefers inline llmConfigOverride over active policy config', async () => {
    await analyzeImage(ONE_BY_ONE_PNG, {
      pageUrl: 'https://www.reddit.com/r/LocalLLaMA/comments/abc/test/',
      llmConfigOverride: {
        model: 'override-model',
        temperature: 0.4,
        topP: 0.8,
        maxTokens: 800,
        seed: 42,
        presencePenalty: -0.2,
        frequencyPenalty: -0.1
      }
    });

    expect(mockedAxios.post).toHaveBeenCalled();
    const payload = mockedAxios.post.mock.calls[0][1] as Record<string, unknown>;
    expect(payload.model).toBe('override-model');
    expect(payload.temperature).toBe(0.4);
    expect(payload.top_p).toBe(0.8);
    expect(payload.max_tokens).toBe(800);
    expect(payload.seed).toBe(42);
    expect(payload.presence_penalty).toBe(-0.2);
    expect(payload.frequency_penalty).toBe(-0.1);
  });
});

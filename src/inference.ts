import axios from 'axios';
import sharp from 'sharp';
import {CropCoords} from './interfaces';
import {parseVLResponse} from './vlParser';
import {classifyPage, resolvePolicyForUrl} from './pageRules';
import {PROMPT_STYLE} from './policyCatalog';
import {DEFAULT_LLM_CONFIG, type LlmConfig, type ResolvedPolicyRule} from './policyStore';

export interface InferenceResponse {
  isNoteworthy: boolean;
  cropCoords: CropCoords;
  aiSummary: string;
}

export interface ScoringResponse {
  score: number;
  threshold: number;
  isNoteworthy: boolean;
  reasons: Array<{
    feature: string;
    weight: number;
    value: number;
    explanation: string;
  }>;
}

const INFER_URL = process.env.INFER_URL || 'http://localhost:8000/v1';
const INFER_MODEL = process.env.INFER_MODEL || '';
const INFER_RETRY_PROFILES = [
  {maxDimension: 1600, quality: 72},
  {maxDimension: 1200, quality: 62},
  {maxDimension: 900, quality: 52},
  {maxDimension: 640, quality: 45}
];
const USER_CROP_MIN_IOU = 0.1;
let resolvedModelPromise: Promise<string> | null = null;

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
  return {
    model,
    temperature: Math.max(0, Math.min(2, asNumber(raw?.temperature, DEFAULT_LLM_CONFIG.temperature))),
    topP: Math.max(0, Math.min(1, asNumber(raw?.topP, DEFAULT_LLM_CONFIG.topP))),
    maxTokens: Math.max(1, Math.min(4096, Math.round(asNumber(raw?.maxTokens, DEFAULT_LLM_CONFIG.maxTokens)))),
    seed: asOptionalInt(raw?.seed),
    presencePenalty: Math.max(-2, Math.min(2, asNumber(raw?.presencePenalty, DEFAULT_LLM_CONFIG.presencePenalty))),
    frequencyPenalty: Math.max(-2, Math.min(2, asNumber(raw?.frequencyPenalty, DEFAULT_LLM_CONFIG.frequencyPenalty)))
  };
}

function getBaseUrl(url: string): string {
  return url.replace(/\/$/, '');
}

async function resolveModel(): Promise<string> {
  if (INFER_MODEL) {
    return INFER_MODEL;
  }

  if (resolvedModelPromise) {
    return resolvedModelPromise;
  }

  resolvedModelPromise = (async () => {
    try {
      const response = await axios.get(getBaseUrl(INFER_URL) + '/models', {
        timeout: 10000
      });
      const data = response?.data;
      const candidates = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
      const first = candidates[0];
      const modelId = typeof first === 'string' ? first : first?.id;
      if (modelId) {
        return modelId;
      }
    } catch (error: any) {
      console.warn('Model discovery failed; falling back to default model.', error?.message || error);
    }
    return 'local';
  })();

  return resolvedModelPromise;
}

async function buildInferenceImageDataUrl(
  imageBuffer: Buffer,
  maxDimension: number,
  quality: number
): Promise<string> {
  const resized = await sharp(imageBuffer)
    .rotate()
    .resize({
      width: maxDimension,
      height: maxDimension,
      fit: 'inside',
      withoutEnlargement: true
    })
    .jpeg({quality, mozjpeg: true})
    .toBuffer();

  return `data:image/jpeg;base64,${resized.toString('base64')}`;
}

function getErrorStatus(error: any): number | null {
  const status = error?.response?.status;
  return typeof status === 'number' ? status : null;
}

function getArea(coords: CropCoords): number {
  return Math.max(0, coords.x2 - coords.x1) * Math.max(0, coords.y2 - coords.y1);
}

function getIou(a: CropCoords, b: CropCoords): number {
  const left = Math.max(a.x1, b.x1);
  const top = Math.max(a.y1, b.y1);
  const right = Math.min(a.x2, b.x2);
  const bottom = Math.min(a.y2, b.y2);
  const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
  if (intersection <= 0) {
    return 0;
  }
  const union = getArea(a) + getArea(b) - intersection;
  if (union <= 0) {
    return 0;
  }
  return intersection / union;
}

function pickCropFromModelAndUser(modelCrop?: CropCoords, userCrop?: CropCoords): CropCoords {
  if (!userCrop) {
    return modelCrop || {x1: 0, y1: 0, x2: 1000, y2: 1000};
  }
  if (!modelCrop) {
    return userCrop;
  }

  // If model drifted away from explicit user intent, preserve user-selected area.
  if (getIou(modelCrop, userCrop) < USER_CROP_MIN_IOU) {
    return userCrop;
  }
  return modelCrop;
}

export async function analyzeImage(
  imageBuffer: Buffer,
  options: {
    pageUrl: string;
    pageTitle?: string;
    domain?: string;
    userComment?: string;
    userCrop?: CropCoords;
    policyOverride?: Partial<Pick<ResolvedPolicyRule, 'promptStyle' | 'promptHints' | 'summaryContract' | 'cropContract' | 'site' | 'pageType' | 'llmConfig'>>;
    llmConfigOverride?: Partial<LlmConfig>;
  }
): Promise<InferenceResponse> {
  try {
    const fallbackClassification = classifyPage(options.pageUrl);
    const resolvedPolicy = options.policyOverride
      ? {
        id: 'inline_override',
        site: options.policyOverride.site || fallbackClassification.site,
        pageType: options.policyOverride.pageType || fallbackClassification.pageType,
        matchDescription: 'Inline playground policy override',
        skip: false,
        skipReason: null,
        promptStyle: options.policyOverride.promptStyle || PROMPT_STYLE,
        promptHints: options.policyOverride.promptHints || [],
        summaryContract: options.policyOverride.summaryContract || 'Return one concise paragraph.',
        cropContract: options.policyOverride.cropContract || 'Focus on the primary content region.',
        llmConfig: normalizeLlmConfig(options.policyOverride.llmConfig),
        source: 'static' as const,
        policyVersionId: null,
        versionLabel: null,
        updatedAt: null
      }
      : await resolvePolicyForUrl(options.pageUrl);

    const pageHints = resolvedPolicy.promptHints;
    const classification = {site: resolvedPolicy.site, pageType: resolvedPolicy.pageType};
    const promptStyle = resolvedPolicy.promptStyle || PROMPT_STYLE;
    const promptLines = [
      'You are BigBrother, a private memory curator.',
      'Find the most valuable region and return crop coordinates in normalized 0-1000 space.',
      'Return ONLY valid JSON with keys:',
      '- cropCoords: [x1, y1, x2, y2]',
      '- summary: one complete paragraph, user-visible recap only',
      '- insights: array of 1-3 specific takeaways from the page',
      '- notableText: optional short OCR text snippets',
      'Do NOT include chain-of-thought, analysis narration, or phrases like "let\'s analyze", "first,", "step".',
      'Do NOT prefix summary with labels like "Insights:" or "Analysis:".',
      `Prompt style: ${promptStyle}`,
      `Summary contract: ${resolvedPolicy.summaryContract}`,
      `Crop contract: ${resolvedPolicy.cropContract}`,
      `Page URL: ${options.pageUrl}`,
      `Page type: ${classification.site}/${classification.pageType}`
    ];

    if (options.pageTitle) {
      promptLines.push(`Page title: "${options.pageTitle}"`);
    }

    if (options.domain) {
      promptLines.push(`Domain: ${options.domain}`);
    }

    promptLines.push('Domain guidance:');
    pageHints.forEach((hint, index) => {
      promptLines.push(`${index + 1}. ${hint}`);
    });

    if (options.userComment) {
      promptLines.push(`User note: "${options.userComment}"`);
    }

    if (options.userCrop) {
      const {x1, y1, x2, y2} = options.userCrop;
      promptLines.push(`User-suggested region (0-1000): [${x1}, ${y1}, ${x2}, ${y2}]`);
      promptLines.push('User-suggested region is primary intent. Keep crop anchored to it unless it is clearly invalid.');
      promptLines.push('Do not move crop to an unrelated area if user-suggested region is present.');
    }

    const effectiveLlmConfig = normalizeLlmConfig({
      ...resolvedPolicy.llmConfig,
      ...(options.llmConfigOverride || {})
    });
    const model = effectiveLlmConfig.model || await resolveModel();
    let lastError: any = null;

    for (let i = 0; i < INFER_RETRY_PROFILES.length; i += 1) {
      const profile = INFER_RETRY_PROFILES[i];
      const imageDataUrl = await buildInferenceImageDataUrl(imageBuffer, profile.maxDimension, profile.quality);

      try {
        const response = await axios.post(
          INFER_URL + '/chat/completions',
          {
            model,
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: promptLines.join('\n')
                  },
                  {
                    type: 'image_url',
                    image_url: {url: imageDataUrl}
                  }
                ]
              }
            ],
            response_format: {
              type: 'json_object'
            },
            temperature: effectiveLlmConfig.temperature,
            top_p: effectiveLlmConfig.topP,
            max_tokens: effectiveLlmConfig.maxTokens,
            ...(effectiveLlmConfig.seed !== null ? {seed: effectiveLlmConfig.seed} : {}),
            presence_penalty: effectiveLlmConfig.presencePenalty,
            frequency_penalty: effectiveLlmConfig.frequencyPenalty
          },
          {
            headers: {'Content-Type': 'application/json'},
            timeout: 30000
          }
        );

        const content = response.data.choices[0].message.content || '';
        const parsed = parseVLResponse(content);
        const summary = formatSummaryForPolicy(parsed.summary || 'Fallback: Full image captured', resolvedPolicy);

        return {
          isNoteworthy: true,
          cropCoords: pickCropFromModelAndUser(parsed.cropCoords, options.userCrop),
          aiSummary: summary
        };
      } catch (error: any) {
        lastError = error;
        const status = getErrorStatus(error);
        const isLastAttempt = i === INFER_RETRY_PROFILES.length - 1;
        if (status === 413 && !isLastAttempt) {
          console.warn(
            `Inference payload rejected (413) at ${profile.maxDimension}px/${profile.quality}q, retrying smaller image`
          );
          continue;
        }
        throw error;
      }
    }

    throw lastError || new Error('Inference request failed');
  } catch (error: any) {
    const status = getErrorStatus(error);
    console.error('Inference failed, using fallback:', status ? `status ${status}` : error.message);
    return {
      isNoteworthy: true,
      cropCoords: options.userCrop || {x1: 0, y1: 0, x2: 1000, y2: 1000},
      aiSummary: 'Fallback: Full image captured'
    };
  }
}

function rewriteRedditSummary(summary: string): string {
  let text = summary.trim();
  if (!text) {
    return text;
  }

  // Strip platform scaffolding and posting metadata from the lead.
  text = text.replace(/^reddit\s+post\s+(highlights|shows|reports)\s+/i, '');
  text = text.replace(/^r\/[a-z0-9_]+\s+user\s+(shared|posted)\s+/i, '');
  text = text.replace(/^u\/[a-z0-9_-]+\s+(shared|posted)\s+/i, '');
  text = text.replace(/^a\s+reddit\s+user\s+(shared|posted)\s+/i, '');

  // Drop engagement-only tail clauses that add no semantic value.
  text = text.replace(/\b\d+\s+upvotes?\b.*$/i, '');
  text = text.replace(/\b\d+\s+comments?\b.*$/i, '');

  text = text.replace(/^the\s+(reddit\s+)?(post|page|image)\s+(discusses|shows|describes)\s+/i, '');
  text = text.replace(/^this\s+(reddit\s+)?(post|page|image)\s+(discusses|shows|describes)\s+/i, '');
  text = text.replace(/^the\s+post\s+is\s+about\s+/i, '');
  text = text.replace(/^it\s+highlights\s+/i, '');

  text = text.trim();
  if (!text) {
    return '';
  }

  text = text.replace(/^\w/, (char) => char.toUpperCase());
  if (!/[.!?]$/.test(text)) {
    text = `${text}.`;
  }

  return text;
}

function formatSummaryForPolicy(summary: string, policy: Pick<ResolvedPolicyRule, 'site' | 'pageType'>): string {
  if (policy.site === 'reddit' && policy.pageType === 'post_detail') {
    return rewriteRedditSummary(summary);
  }
  return summary;
}

import axios from 'axios';
import sharp from 'sharp';
import {CropCoords} from './interfaces';
import {parseVLResponse} from './vlParser';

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
let resolvedModelPromise: Promise<string> | null = null;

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

export async function analyzeImage(
  imageBuffer: Buffer,
  options: {
    userComment?: string;
    userCrop?: CropCoords;
  } = {}
): Promise<InferenceResponse> {
  try {
    const promptLines = [
      'You are BigBrother, a private memory curator.',
      'Find the most valuable region and return crop coordinates in normalized 0-1000 space.',
      'Return ONLY valid JSON with keys:',
      '- cropCoords: [x1, y1, x2, y2]',
      '- summary: one sentence (<= 30 words)',
      '- insights: array of 1-3 specific takeaways from the page',
      '- notableText: optional short OCR text snippets'
    ];

    if (options.userComment) {
      promptLines.push(`User note: "${options.userComment}"`);
    }

    if (options.userCrop) {
      const {x1, y1, x2, y2} = options.userCrop;
      promptLines.push(`User-suggested region (0-1000): [${x1}, ${y1}, ${x2}, ${y2}]`);
    }

    const model = await resolveModel();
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
            max_tokens: 500
          },
          {
            headers: {'Content-Type': 'application/json'},
            timeout: 30000
          }
        );

        const content = response.data.choices[0].message.content || '';
        const parsed = parseVLResponse(content);

        return {
          isNoteworthy: true,
          cropCoords: parsed.cropCoords || options.userCrop || {x1: 0, y1: 0, x2: 1000, y2: 1000},
          aiSummary: parsed.summary || 'Fallback: Full image captured'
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

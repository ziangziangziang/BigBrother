import {CropCoords} from './interfaces';

export interface ParsedVLResponse {
  cropCoords?: CropCoords;
  summary?: string;
}

function stripReasoningContent(text: string): string {
  if (!text) {
    return '';
  }

  let cleaned = text;

  // Standard case: model emits a balanced <think>...</think> block.
  cleaned = cleaned.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, ' ');

  // Some endpoints emit only a closing tag; everything before it is reasoning.
  const closingTag = '</think>';
  const lower = cleaned.toLowerCase();
  const closingIndex = lower.indexOf(closingTag);
  if (closingIndex !== -1) {
    cleaned = cleaned.slice(closingIndex + closingTag.length);
  }

  // If an opening tag is left without a close, drop trailing reasoning content.
  const openingIndex = cleaned.toLowerCase().indexOf('<think');
  if (openingIndex !== -1) {
    cleaned = cleaned.slice(0, openingIndex);
  }

  return cleaned.replace(/<\/?think\b[^>]*>/gi, ' ');
}

function sanitizeSummaryText(text: string): string {
  if (!text) {
    return '';
  }

  let cleaned = stripReasoningContent(text);
  cleaned = cleaned.replace(/(^|\n)\s*(?:[-*•]+|\d+[.)])\s+/g, '$1');
  cleaned = cleaned.replace(/(^|\s)(?:[-*•]+|\d+[.)])\s+/g, '$1');
  cleaned = cleaned.replace(/\b(?:insights?|key\s*points?|analysis|reasoning|notable\s*text|thinking)\s*:\s*/gi, '');
  cleaned = cleaned.replace(/[|•]+/g, '. ');
  cleaned = cleaned.replace(/```[\s\S]*?```/g, ' ');
  cleaned = cleaned.replace(/(^|[.!?]\s+)\s*(let'?s|i('| a)?m going to|first,|step\s*\d+[:.]?|reasoning:|analysis:|thinking:)\b[^.!?]*[.!?]?/gi, '$1');
  cleaned = cleaned.replace(/\b(got it,?\s*let'?s analyze[^.]*\.?)/gi, ' ');
  cleaned = cleaned.replace(/\bfirst,\s*[^.?!]*[.?!]/gi, ' ');
  cleaned = cleaned.replace(/\s*\.\s*\./g, '.');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  return cleaned;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function repairCoords(raw: number[]): CropCoords | null {
  if (raw.length !== 4) {
    return null;
  }

  let [x1, y1, x2, y2] = raw.map((value) => clamp(Math.round(value), 0, 1000));

  if (x1 > x2) {
    [x1, x2] = [x2, x1];
  }
  if (y1 > y2) {
    [y1, y2] = [y2, y1];
  }

  if (x2 - x1 < 10 || y2 - y1 < 10) {
    return null;
  }

  return {x1, y1, x2, y2};
}

function extractJson(text: string): any | null {
  const fencedJson = text.match(/```json\s*([\s\S]*?)```/i);
  if (fencedJson?.[1]) {
    try {
      return JSON.parse(fencedJson[1]);
    } catch {
      return null;
    }
  }

  const fencedAny = text.match(/```([\s\S]*?)```/);
  if (fencedAny?.[1]) {
    try {
      return JSON.parse(fencedAny[1]);
    } catch {
      return null;
    }
  }

  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end !== -1 && end > start) {
    const candidate = text.slice(start, end + 1);
    try {
      return JSON.parse(candidate);
    } catch {
      return null;
    }
  }

  return null;
}

function extractCoordsFromJson(payload: any): CropCoords | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }

  const direct = payload.cropCoords ?? payload.crop ?? payload.coords;

  if (Array.isArray(direct)) {
    return repairCoords(direct.map(Number));
  }

  if (direct && typeof direct === 'object') {
    const raw = [direct.x1, direct.y1, direct.x2, direct.y2].map(Number);
    return repairCoords(raw);
  }

  return null;
}

function extractCoordsFromText(text: string): CropCoords | null {
  const match = text.match(/\[(-?\d+),\s*(-?\d+),\s*(-?\d+),\s*(-?\d+)\]/);
  if (!match) {
    return null;
  }
  return repairCoords(match.slice(1, 5).map(Number));
}

function extractSummary(text: string): string {
  const withoutReasoning = stripReasoningContent(text);
  const lines = withoutReasoning.split('\n').map((line) => line.trim()).filter(Boolean);
  for (const line of lines) {
    const directMatch = line.match(/\b(summary|gist|key points)\s*:\s*(.+)$/i);
    if (directMatch?.[2]) {
      return sanitizeSummaryText(directMatch[2].trim());
    }
    if (/^(summary|gist|key points)\b/i.test(line)) {
      const candidate = sanitizeSummaryText(line.replace(/^(Summary|Gist|Key points):?\s*/i, '').trim());
      if (candidate) {
        return candidate;
      }
    }
  }

  const meaningful = lines.filter((line) => {
    const normalized = line.toLowerCase();
    if (normalized.includes("got it, let's analyze") || normalized.includes('let us analyze')) {
      return false;
    }
    if (/^```/.test(line)) {
      return false;
    }
    if (/^\{|\}$/.test(line)) {
      return false;
    }
    if (/^crop/i.test(line)) {
      return false;
    }
    if (/^\[[-\d,\s]+\]$/.test(line)) {
      return false;
    }
    return line.length > 10;
  });

  if (meaningful.length > 0) {
    return sanitizeSummaryText(meaningful.join(' ').trim());
  }

  const compact = withoutReasoning.trim();
  const looksLikeJsonBlob = /^\s*\{[\s\S]*$/.test(compact)
    && /"cropcoords"|"summary"|"insights"|"notabletext"/i.test(compact);
  if (looksLikeJsonBlob) {
    return '';
  }

  return sanitizeSummaryText(compact);
}

function readStringArray(values: any): string[] {
  if (!Array.isArray(values)) {
    return [];
  }
  return values
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter(Boolean);
}

function buildSummaryFromJson(payload: any): string | null {
  const summary = typeof payload.summary === 'string' ? sanitizeSummaryText(payload.summary.trim()) : '';
  const aiSummary = typeof payload.aiSummary === 'string' ? sanitizeSummaryText(payload.aiSummary.trim()) : '';
  const gist = typeof payload.gist === 'string' ? sanitizeSummaryText(payload.gist.trim()) : '';
  const insights = readStringArray(payload.insights ?? payload.keyPoints ?? payload.key_points);

  let notableText = '';
  if (typeof payload.notableText === 'string') {
    notableText = sanitizeSummaryText(payload.notableText.trim());
  } else if (Array.isArray(payload.notableText)) {
    notableText = sanitizeSummaryText(readStringArray(payload.notableText).join(' | '));
  }

  const baseSummary = summary || aiSummary || gist;
  const parts: string[] = baseSummary ? [baseSummary] : [];
  if (!baseSummary && insights.length > 0) {
    parts.push(insights.join(' '));
  }
  if (!baseSummary && notableText) {
    parts.push(notableText);
  }

  if (parts.length === 0) {
    return null;
  }

  if (parts.length === 1) {
    return sanitizeSummaryText(parts[0]);
  }

  return sanitizeSummaryText(parts.join(' • '));
}

function extractJsonStringField(text: string, fieldName: string): string | null {
  const pattern = new RegExp(`"${fieldName}"\\s*:\\s*"`, 'i');
  const match = pattern.exec(text);
  if (!match || match.index === undefined) {
    return null;
  }

  let i = match.index + match[0].length;
  let escaped = false;
  let output = '';
  while (i < text.length) {
    const ch = text[i];
    if (escaped) {
      output += ch;
      escaped = false;
      i += 1;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      i += 1;
      continue;
    }
    if (ch === '"') {
      return output;
    }
    output += ch;
    i += 1;
  }

  // Truncated JSON: return what we recovered so far.
  return output || null;
}

export function parseVLResponse(text: string): ParsedVLResponse {
  const sanitizedText = stripReasoningContent(text);
  const result: ParsedVLResponse = {};

  const jsonPayload = extractJson(sanitizedText);
  if (jsonPayload && typeof jsonPayload === 'object') {
    const jsonSummary = buildSummaryFromJson(jsonPayload);
    if (jsonSummary) {
      result.summary = jsonSummary;
    }

    const jsonCoords = extractCoordsFromJson(jsonPayload);
    if (jsonCoords) {
      result.cropCoords = jsonCoords;
      return result;
    }
  } else {
    result.summary = extractSummary(sanitizedText);
    if (!result.summary) {
      const recoveredSummary = extractJsonStringField(sanitizedText, 'summary');
      if (recoveredSummary) {
        result.summary = sanitizeSummaryText(recoveredSummary);
      }
    }
  }

  const bracketCoords = extractCoordsFromText(sanitizedText);
  if (bracketCoords) {
    result.cropCoords = bracketCoords;
  }

  return result;
}

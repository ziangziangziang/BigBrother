import {CropCoords} from './interfaces';

export interface ParsedVLResponse {
  cropCoords?: CropCoords;
  summary?: string;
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
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  for (const line of lines) {
    if (line.toLowerCase().includes('summary') || line.toLowerCase().includes('gist')) {
      return line.replace(/^(Summary|Gist|Key points):?\s*/i, '').trim();
    }
  }

  const meaningful = lines.filter((line) => {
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
    return meaningful.slice(0, 2).join(' ').substring(0, 240).trim();
  }

  return text.substring(0, 200).trim();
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
  const summary = typeof payload.summary === 'string' ? payload.summary.trim() : '';
  const aiSummary = typeof payload.aiSummary === 'string' ? payload.aiSummary.trim() : '';
  const gist = typeof payload.gist === 'string' ? payload.gist.trim() : '';
  const insights = readStringArray(payload.insights ?? payload.keyPoints ?? payload.key_points).slice(0, 3);

  let notableText = '';
  if (typeof payload.notableText === 'string') {
    notableText = payload.notableText.trim();
  } else if (Array.isArray(payload.notableText)) {
    notableText = readStringArray(payload.notableText).slice(0, 3).join(' | ');
  }

  const baseSummary = summary || aiSummary || gist;
  const parts: string[] = [];

  if (baseSummary) {
    parts.push(baseSummary);
  }
  if (insights.length > 0) {
    parts.push(`Insights: ${insights.join(' | ')}`);
  }
  if (notableText) {
    parts.push(`Text: ${notableText}`);
  }

  if (parts.length === 0) {
    return null;
  }

  if (parts.length === 1) {
    return parts[0];
  }

  return parts.join(' • ');
}

export function parseVLResponse(text: string): ParsedVLResponse {
  const result: ParsedVLResponse = {
    summary: extractSummary(text)
  };

  const jsonPayload = extractJson(text);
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
  }

  const bracketCoords = extractCoordsFromText(text);
  if (bracketCoords) {
    result.cropCoords = bracketCoords;
  }

  return result;
}

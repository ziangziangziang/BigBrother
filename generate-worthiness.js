const fs = require('fs');

const worthinessCode = `export interface WorthinessScore {
  score: number;
  threshold: number;
  reasons: WorthinessReason[];
  isNoteworthy: boolean;
}

export interface WorthinessReason {
  feature: string;
  weight: number;
  value: number;
  contribution: number;
  explanation: string;
}

export interface ExistingScrap {
  url: string;
  timestamp: Date;
  textHash?: string;
  imageHash?: string;
  summary?: string;
}

export function calculateWorthinessScore(existingScraps: Array<ExistingScrap>, currentUrl: string, textContent: string, method: string = 'full'): WorthinessScore {
  const reasons: WorthinessReason[] = [];
  let totalScore = 0;
  let totalWeight = 0;

  // Feature 1: URL existing in DB (40%)
  const urlMatch = existingScraps.find(s => s.url === currentUrl);
  if (urlMatch) {
    const urlScore = 1.0;
    const weight = 0.4;
    totalScore += urlScore * weight;
    totalWeight += weight;

    reasons.push({
      feature: 'URL existing in DB',
      weight,
      value: urlScore,
      contribution: urlScore * weight,
      explanation: \\`URL already exists in database (last seen: \\${urlMatch.timestamp.toISOString()})\\`
    });
  }

  // Feature 2: Text content overlap (30%)
  if (method !== 'quick' && textContent.length > 0) {
    const textScores: number[] = existingScraps
      .filter(s => s.summary)
      .map(s => {
        if (!s.summary) return 0;
        const hashMatch = textContent === s.summary;
        return hashMatch ? 1.0 : 0.0;
      });

    if (textScores.length > 0) {
      const avgTextScore = textScores.reduce((a, b) => a + b, 0) / textScores.length;
      const weight = 0.3;
      totalScore += avgTextScore * weight;
      totalWeight += weight;

      if (avgTextScore > 0) {
        reasons.push({
          feature: 'Text content overlap',
          weight,
          value: avgTextScore,
          contribution: avgTextScore * weight,
          explanation: 'Text content matches existing scraps'
        });
      }
    }
  }

  // Feature 3: Recent timestamp (10%)
  const now = new Date();
  const recentBonus = existingScraps.some(s => {
    const diffHours = (now.getTime() - s.timestamp.getTime()) / (1000 * 60 * 60);
    return diffHours < 24;
  });

  if (recentBonus) {
    const weight = 0.1;
    totalScore += 1.0 * weight;
    totalWeight += weight;

    reasons.push({
      feature: 'Recent timestamp',
      weight,
      value: 1.0,
      contribution: 1.0 * weight,
      explanation: 'Recent scrap detected (within 24 hours)'
    });
  } else {
    const weight = 0.1;
    totalWeight += weight;

    reasons.push({
      feature: 'Recent timestamp',
      weight,
      value: 0,
      contribution: 0,
      explanation: 'No recent scrap found'
    });
  }

  const finalScore = totalWeight > 0 ? totalScore / totalWeight : 0;

  return {
    score: finalScore,
    threshold: 0.7,
    reasons,
    isNoteworthy: finalScore < 0.7
  };
}
`;

fs.writeFileSync('src/worthiness.ts', worthinessCode);
console.log('worthiness.ts generated');
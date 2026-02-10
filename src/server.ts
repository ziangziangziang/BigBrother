import {connectDB, uploadToGridFs, downloadFromGridFs, deleteFromGridFs} from './db';
import {analyzeImage} from './inference';
import {cropImage} from './imageProcessor';
import {calculateWorthinessScore} from './worthiness';
import {Scrap} from './interfaces';
import {captureRequestSchema} from './validation';
import {checkHealth} from './health';
import {buildPoliciesPayloadAsync, classifyPage, shouldSkipCaptureAsync, resolvePolicyForUrl} from './pageRules';
import {createPolicyVersion, getPolicyVersionById, listPolicyVersions, promotePolicyVersion, type CreatePolicyVersionInput} from './policyStore';
import {ObjectId} from 'mongodb';
import express from 'express';
import crypto from 'crypto';
import path from 'path';
import {z} from 'zod';

export const app = express();
app.use(express.json({limit: '15mb'}));

const uiPath = path.join(__dirname, '..', 'client', 'dist');
app.use('/ui', express.static(uiPath));
app.get('/ui', (req, res) => {
  res.sendFile(path.join(uiPath, 'index.html'));
});
app.get('/ui/*', (req, res) => {
  res.sendFile(path.join(uiPath, 'index.html'));
});

function buildDateRangeUtc(dateParam: string, tzOffsetMinutesParam?: string): {start: Date; end: Date} | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateParam);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }

  const dayAnchor = new Date(Date.UTC(year, month - 1, day));
  if (
    dayAnchor.getUTCFullYear() !== year ||
    dayAnchor.getUTCMonth() !== month - 1 ||
    dayAnchor.getUTCDate() !== day
  ) {
    return null;
  }

  const tzOffsetMinutes = Number.isFinite(Number(tzOffsetMinutesParam)) ? Number(tzOffsetMinutesParam) : 0;
  const startMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0) + tzOffsetMinutes * 60_000;
  const endMs = startMs + 24 * 60 * 60 * 1000;
  return {
    start: new Date(startMs),
    end: new Date(endMs)
  };
}

function shouldSkipEmptyPageWithoutUserNote(userComment: string, aiSummary: string): boolean {
  if (userComment.trim().length > 0) {
    return false;
  }

  const summary = (aiSummary || '').trim().toLowerCase();
  if (!summary) {
    return true;
  }

  const emptySignals = [
    'predominantly blank',
    'empty or unloaded state',
    'no visible content',
    'no substantive information',
    'no substantive content',
    'no meaningful content',
    'main content area is empty',
    'blank page',
    'page is blank'
  ];

  return emptySignals.some((signal) => summary.includes(signal));
}

const playgroundCandidateSchema = z.object({
  dataUrl: z.string().startsWith('data:image/'),
  url: z.string().url(),
  title: z.string().optional(),
  scrollY: z.number().finite().min(0).optional(),
  source: z.string().optional()
});

const playgroundEvaluateSchema = z.object({
  candidateId: z.string().min(1),
  policyVersionId: z.string().optional(),
  llmConfig: z.object({
    model: z.string().trim().min(1).nullable().optional(),
    temperature: z.number().min(0).max(2).optional(),
    topP: z.number().min(0).max(1).optional(),
    maxTokens: z.number().int().min(1).max(4096).optional(),
    seed: z.number().int().nullable().optional(),
    presencePenalty: z.number().min(-2).max(2).optional(),
    frequencyPenalty: z.number().min(-2).max(2).optional()
  }).optional(),
  inlinePromptOverride: z.object({
    promptStyle: z.string().min(1).optional(),
    promptHints: z.array(z.string().min(1)).optional(),
    summaryContract: z.string().min(1).optional(),
    cropContract: z.string().min(1).optional(),
    llmConfig: z.object({
      model: z.string().trim().min(1).nullable().optional(),
      temperature: z.number().min(0).max(2).optional(),
      topP: z.number().min(0).max(1).optional(),
      maxTokens: z.number().int().min(1).max(4096).optional(),
      seed: z.number().int().nullable().optional(),
      presencePenalty: z.number().min(-2).max(2).optional(),
      frequencyPenalty: z.number().min(-2).max(2).optional()
    }).optional()
  }).optional()
});

const playgroundPromoteSchema = z.object({
  policyVersionId: z.string().min(1)
});

const playgroundPolicyVersionSchema = z.object({
  site: z.enum(['reddit', 'zhihu', 'generic', 'bigbrother']),
  pageType: z.enum(['listing', 'post_detail', 'article_detail', 'ui', 'unknown']),
  versionLabel: z.string().min(1),
  promptStyle: z.string().min(1),
  promptHints: z.array(z.string().min(1)),
  summaryContract: z.string().min(1),
  cropContract: z.string().min(1),
  skip: z.boolean(),
  skipReason: z.string().nullable().optional(),
  createdBy: z.string().optional(),
  llmConfig: z.object({
    model: z.string().trim().min(1).nullable().optional(),
    temperature: z.number().min(0).max(2).optional(),
    topP: z.number().min(0).max(1).optional(),
    maxTokens: z.number().int().min(1).max(4096).optional(),
    seed: z.number().int().nullable().optional(),
    presencePenalty: z.number().min(-2).max(2).optional(),
    frequencyPenalty: z.number().min(-2).max(2).optional()
  }).optional()
});

function parseImageDataUrl(dataUrl: string): {buffer: Buffer; contentType: string} {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/i.exec(dataUrl);
  if (!match) {
    throw new Error('Invalid dataUrl image format');
  }
  return {
    contentType: match[1].toLowerCase(),
    buffer: Buffer.from(match[2], 'base64')
  };
}

app.post('/api/capture', async (req, res) => {
  try {
    const parsed = captureRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid request',
        details: parsed.error.errors.map((err) => ({
          path: err.path.join('.'),
          message: err.message
        }))
      });
    }

    const {dataUrl, comment, url, title, userCrop, scrollY} = parsed.data;
    const userCommentRaw = comment ?? '';
    const userComment = userCommentRaw.trim();
    const domain = new URL(url).hostname;

    if (!dataUrl || !url) {
      return res.status(400).json({error: 'Missing required fields'});
    }

    const skipDecision = await shouldSkipCaptureAsync(url);
    if (skipDecision.skip) {
      return res.status(200).json({
        success: true,
        skipped: true,
        reason: skipDecision.reason || 'capture_skipped'
      });
    }

    const {buffer: imageBuffer} = parseImageDataUrl(dataUrl);

    const analysis = await analyzeImage(imageBuffer, {
      pageUrl: url,
      pageTitle: title,
      domain,
      userComment,
      userCrop
    });

    if (shouldSkipEmptyPageWithoutUserNote(userCommentRaw, analysis.aiSummary)) {
      return res.status(200).json({
        success: true,
        skipped: true,
        reason: 'empty_page_without_user_note'
      });
    }

    const croppedBuffer = await cropImage(imageBuffer, analysis.cropCoords, {
      domain,
      // User-selected crops may legitimately be small; avoid over-aggressive center fallback.
      minAreaRatio: userCrop ? 0.05 : undefined
    });

    const db = await connectDB();

    const existingScraps = await db.collection('scraps')
      .find({url: url})
      .limit(100)
      .toArray();

    const textContent = analysis.aiSummary;
    const imageHash = crypto.createHash('md5').update(imageBuffer).digest('hex');

     const scoreResult = calculateWorthinessScore(
       existingScraps.map(s => ({
         url: s.url,
         timestamp: s.timestamp,
         summary: s.aiSummary,
         textHash: s._id?.toString()
       })),
       url,
       textContent
     );

    const gridFsId = await uploadToGridFs(croppedBuffer);

    const scrap: Scrap = {
      timestamp: new Date(),
      url,
      domain,
      userComment: userCommentRaw,
      aiSummary: analysis.aiSummary,
      isNoteworthy: scoreResult.isNoteworthy,
      gridFsId,
      cropCoords: analysis.cropCoords,
      tags: [],
      ...(typeof scrollY === 'number'
        ? {
          captureMeta: {
            scrollY
          }
        }
        : {})
    };

    const insertResult = await db.collection('scraps').insertOne(scrap);

    res.status(201).json({
      success: true,
      id: insertResult.insertedId.toString(),
      worthiness: scoreResult
    });
  } catch (error: any) {
    console.error('Error in /api/capture:', error);
    res.status(500).json({error: error.message || 'Internal server error'});
  }
});

app.get('/api/scraps', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = parseInt(req.query.skip as string) || 0;
    const date = typeof req.query.date === 'string' ? req.query.date : '';
    const tzOffsetMinutes = typeof req.query.tzOffsetMinutes === 'string' ? req.query.tzOffsetMinutes : undefined;

    let query: any = {};
    if (date) {
      const range = buildDateRangeUtc(date, tzOffsetMinutes);
      if (!range) {
        return res.status(400).json({error: 'Invalid date. Expected YYYY-MM-DD.'});
      }
      query = {
        timestamp: {
          $gte: range.start,
          $lt: range.end
        }
      };
    }

    const db = await connectDB();
    const scraps = await db.collection('scraps')
      .find(query)
      .sort({timestamp: -1})
      .skip(skip)
      .limit(limit)
      .toArray();

    res.json(scraps);
  } catch (error: any) {
    res.status(500).json({error: error.message});
  }
});

app.post('/api/playground/candidates', async (req, res) => {
  try {
    const parsed = playgroundCandidateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid request',
        details: parsed.error.errors.map((err) => ({
          path: err.path.join('.'),
          message: err.message
        }))
      });
    }

    const {dataUrl, url, title, scrollY, source} = parsed.data;
    const {buffer, contentType} = parseImageDataUrl(dataUrl);
    const domain = new URL(url).hostname;
    const classification = classifyPage(url);
    const gridFsId = await uploadToGridFs(buffer, contentType);
    const db = await connectDB();
    const doc = {
      timestamp: new Date(),
      url,
      domain,
      title: title || '',
      scrollY: typeof scrollY === 'number' ? scrollY : null,
      site: classification.site,
      pageType: classification.pageType,
      gridFsId,
      source: source || 'sidebar_playground_button'
    };
    const result = await db.collection('playground_candidates').insertOne(doc);
    return res.status(201).json({
      success: true,
      id: result.insertedId.toString(),
      candidate: {
        ...doc,
        _id: result.insertedId.toString(),
        imageUrl: `/api/image/${gridFsId}`
      }
    });
  } catch (error: any) {
    return res.status(500).json({error: error.message || 'Internal server error'});
  }
});

app.get('/api/playground/candidates', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = parseInt(req.query.skip as string) || 0;
    const site = typeof req.query.site === 'string' ? req.query.site : '';
    const pageType = typeof req.query.pageType === 'string' ? req.query.pageType : '';
    const domain = typeof req.query.domain === 'string' ? req.query.domain : '';

    const query: Record<string, unknown> = {};
    if (site) {
      query.site = site;
    }
    if (pageType) {
      query.pageType = pageType;
    }
    if (domain) {
      query.domain = domain;
    }

    const db = await connectDB();
    const docs = await db.collection('playground_candidates')
      .find(query)
      .sort({timestamp: -1})
      .skip(skip)
      .limit(limit)
      .toArray();

    return res.json(docs.map((doc: any) => ({
      ...doc,
      _id: doc._id?.toString?.() || doc._id,
      imageUrl: doc.gridFsId ? `/api/image/${doc.gridFsId}` : null
    })));
  } catch (error: any) {
    return res.status(500).json({error: error.message || 'Internal server error'});
  }
});

app.delete('/api/playground/candidates/:candidateId', async (req, res) => {
  try {
    const {candidateId} = req.params;
    if (!ObjectId.isValid(candidateId)) {
      return res.status(400).json({error: 'Invalid candidateId'});
    }

    const db = await connectDB();
    const candidateObjectId = new ObjectId(candidateId);
    const candidate = await db.collection('playground_candidates').findOne({_id: candidateObjectId});
    if (!candidate) {
      return res.status(404).json({error: 'Candidate not found'});
    }

    const [candidateDeleteResult, runDeleteResult] = await Promise.all([
      db.collection('playground_candidates').deleteOne({_id: candidateObjectId}),
      db.collection('playground_runs').deleteMany({
        $or: [{candidateId: candidateObjectId}, {candidateId}]
      })
    ]);

    const deletedImage = typeof candidate.gridFsId === 'string'
      ? await deleteFromGridFs(candidate.gridFsId)
      : false;

    return res.status(200).json({
      success: true,
      deletedCandidate: candidateDeleteResult.deletedCount === 1,
      deletedRunsCount: runDeleteResult.deletedCount || 0,
      deletedImage
    });
  } catch (error: any) {
    return res.status(500).json({error: error.message || 'Internal server error'});
  }
});

app.post('/api/playground/evaluate', async (req, res) => {
  try {
    const parsed = playgroundEvaluateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid request',
        details: parsed.error.errors.map((err) => ({
          path: err.path.join('.'),
          message: err.message
        }))
      });
    }

    const {candidateId, policyVersionId, inlinePromptOverride, llmConfig} = parsed.data;
    if (!ObjectId.isValid(candidateId)) {
      return res.status(400).json({error: 'Invalid candidateId'});
    }

    const db = await connectDB();
    const candidate = await db.collection('playground_candidates').findOne({_id: new ObjectId(candidateId)});
    if (!candidate) {
      return res.status(404).json({error: 'Candidate not found'});
    }

    const imageBuffer = await downloadFromGridFs(candidate.gridFsId);
    let policyOverride: {
      promptStyle?: string;
      promptHints?: string[];
      summaryContract?: string;
      cropContract?: string;
      site?: 'reddit' | 'zhihu' | 'generic' | 'bigbrother';
      pageType?: 'listing' | 'post_detail' | 'article_detail' | 'ui' | 'unknown';
    } | undefined;
    let llmConfigOverride:
      | {
        model?: string | null;
        temperature?: number;
        topP?: number;
        maxTokens?: number;
        seed?: number | null;
        presencePenalty?: number;
        frequencyPenalty?: number;
      }
      | undefined;

    if (inlinePromptOverride) {
      policyOverride = {
        promptStyle: inlinePromptOverride.promptStyle,
        promptHints: inlinePromptOverride.promptHints,
        summaryContract: inlinePromptOverride.summaryContract,
        cropContract: inlinePromptOverride.cropContract,
        site: candidate.site,
        pageType: candidate.pageType
      };
      llmConfigOverride = inlinePromptOverride.llmConfig || llmConfig;
    } else if (policyVersionId) {
      const version = await getPolicyVersionById(policyVersionId);
      if (!version) {
        return res.status(404).json({error: 'Policy version not found'});
      }
      policyOverride = {
        promptStyle: version.promptStyle,
        promptHints: version.promptHints,
        summaryContract: version.summaryContract,
        cropContract: version.cropContract,
        site: version.site,
        pageType: version.pageType
      };
      llmConfigOverride = version.llmConfig || llmConfig;
    } else {
      llmConfigOverride = llmConfig;
    }

    const analysis = await analyzeImage(imageBuffer, {
      pageUrl: candidate.url,
      pageTitle: candidate.title || undefined,
      domain: candidate.domain,
      userComment: '',
      policyOverride,
      llmConfigOverride
    });
    const croppedBuffer = await cropImage(imageBuffer, analysis.cropCoords, {
      domain: candidate.domain
    });
    const croppedDataUrl = `data:image/webp;base64,${croppedBuffer.toString('base64')}`;

    const runDoc = {
      candidateId: candidate._id,
      site: candidate.site,
      pageType: candidate.pageType,
      policyVersionId: policyVersionId || null,
      inlinePromptOverride: inlinePromptOverride || null,
      resultSummary: analysis.aiSummary,
      resultCropCoords: analysis.cropCoords,
      modelRaw: null,
      createdAt: new Date(),
      ratingSummary: null,
      ratingCrop: null,
      reviewNote: null
    };
    const runResult = await db.collection('playground_runs').insertOne(runDoc);

    return res.status(200).json({
      success: true,
      runId: runResult.insertedId.toString(),
      summary: analysis.aiSummary,
      cropCoords: analysis.cropCoords,
      croppedImageDataUrl: croppedDataUrl,
      fullImageUrl: `/api/image/${candidate.gridFsId}`
    });
  } catch (error: any) {
    return res.status(500).json({error: error.message || 'Internal server error'});
  }
});

app.get('/api/playground/policies/versions', async (req, res) => {
  try {
    const siteParam = typeof req.query.site === 'string' ? req.query.site : undefined;
    const pageTypeParam = typeof req.query.pageType === 'string' ? req.query.pageType : undefined;
    const site = siteParam as CreatePolicyVersionInput['site'] | undefined;
    const pageType = pageTypeParam as CreatePolicyVersionInput['pageType'] | undefined;
    const versions = await listPolicyVersions(site, pageType);
    return res.status(200).json(versions.map((version) => ({
      ...version,
      _id: version._id?.toString()
    })));
  } catch (error: any) {
    return res.status(500).json({error: error.message || 'Internal server error'});
  }
});

app.post('/api/playground/policies/versions', async (req, res) => {
  try {
    const parsed = playgroundPolicyVersionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid request',
        details: parsed.error.errors.map((err) => ({
          path: err.path.join('.'),
          message: err.message
        }))
      });
    }

    const created = await createPolicyVersion(parsed.data);
    return res.status(201).json({
      success: true,
      version: {
        ...created,
        _id: created._id?.toString()
      }
    });
  } catch (error: any) {
    return res.status(500).json({error: error.message || 'Internal server error'});
  }
});

app.post('/api/playground/promote', async (req, res) => {
  try {
    const parsed = playgroundPromoteSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid request',
        details: parsed.error.errors.map((err) => ({
          path: err.path.join('.'),
          message: err.message
        }))
      });
    }

    const promoted = await promotePolicyVersion(parsed.data.policyVersionId);
    if (!promoted) {
      return res.status(404).json({error: 'Policy version not found'});
    }

    return res.status(200).json({
      success: true,
      activePolicy: promoted
    });
  } catch (error: any) {
    return res.status(500).json({error: error.message || 'Internal server error'});
  }
});

app.get('/api/image/:gridFsId', async (req, res) => {
  try {
    const {gridFsId} = req.params;

    if (!ObjectId.isValid(gridFsId)) {
      return res.status(400).json({error: 'Invalid GridFS ID'});
    }

    const buffer = await downloadFromGridFs(gridFsId);

    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Content-Disposition', 'inline');
    res.send(buffer);
  } catch (error: any) {
    console.error('Error serving image:', error);
    res.status(404).json({error: 'Image not found'});
  }
});

app.get('/api/health', async (req, res) => {
  try {
    const report = await checkHealth();
    if (report.status === 'ok') {
      return res.status(200).json(report);
    }
    return res.status(503).json(report);
  } catch (error: any) {
    return res.status(503).json({
      status: 'degraded',
      checkedAt: new Date().toISOString(),
      mongodb: {ok: false, latencyMs: null, error: error?.message || 'Health check failed'},
      model: {ok: false, latencyMs: null, error: error?.message || 'Health check failed', modelId: null}
    });
  }
});

app.get('/api/policies', async (req, res) => {
  try {
    const payload = await buildPoliciesPayloadAsync();
    return res.status(200).json(payload);
  } catch (error: any) {
    return res.status(500).json({error: error.message || 'Failed to load policies'});
  }
});

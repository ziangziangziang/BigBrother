import {connectDB, uploadToGridFs, downloadFromGridFs} from './db';
import {analyzeImage} from './inference';
import {cropImage} from './imageProcessor';
import {calculateWorthinessScore} from './worthiness';
import {Scrap} from './interfaces';
import {captureRequestSchema} from './validation';
import {checkHealth} from './health';
import {ObjectId} from 'mongodb';
import express from 'express';
import crypto from 'crypto';
import path from 'path';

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

    const {dataUrl, comment, url, title, userCrop} = parsed.data;
    const userCommentRaw = comment ?? '';
    const userComment = userCommentRaw.trim();

    if (!dataUrl || !url) {
      return res.status(400).json({error: 'Missing required fields'});
    }

    const base64Data = dataUrl.split(',')[1];
    const imageBuffer = Buffer.from(base64Data, 'base64');

    const analysis = await analyzeImage(imageBuffer, {
      userComment,
      userCrop
    });
    const croppedBuffer = await cropImage(imageBuffer, analysis.cropCoords);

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
      domain: new URL(url).hostname,
      userComment: userCommentRaw,
      aiSummary: analysis.aiSummary,
      isNoteworthy: scoreResult.isNoteworthy,
      gridFsId,
      cropCoords: analysis.cropCoords,
      tags: []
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

    const db = await connectDB();
    const scraps = await db.collection('scraps')
      .find({})
      .sort({timestamp: -1})
      .skip(skip)
      .limit(limit)
      .toArray();

    res.json(scraps);
  } catch (error: any) {
    res.status(500).json({error: error.message});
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

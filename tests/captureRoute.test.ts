import request from 'supertest';
import {app} from '../src/server';
import {analyzeImage} from '../src/inference';
import {connectDB, uploadToGridFs, downloadFromGridFs, deleteFromGridFs} from '../src/db';
import {cropImage} from '../src/imageProcessor';
import {getPolicyVersionById, listPolicyVersions, createPolicyVersion, promotePolicyVersion} from '../src/policyStore';

jest.mock('../src/inference', () => ({
  analyzeImage: jest.fn()
}));

jest.mock('../src/db', () => ({
  connectDB: jest.fn(),
  uploadToGridFs: jest.fn(),
  downloadFromGridFs: jest.fn(),
  deleteFromGridFs: jest.fn()
}));

jest.mock('../src/imageProcessor', () => ({
  cropImage: jest.fn()
}));

jest.mock('../src/policyStore', () => ({
  getPolicyVersionById: jest.fn(),
  listPolicyVersions: jest.fn(),
  createPolicyVersion: jest.fn(),
  promotePolicyVersion: jest.fn()
}));

describe('/api/capture', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 400 for invalid payload', async () => {
    const response = await request(app)
      .post('/api/capture')
      .send({url: 'https://example.com'});

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Invalid request');
    expect(Array.isArray(response.body.details)).toBe(true);
  });

  it('returns field-level details for invalid userCrop', async () => {
    const response = await request(app)
      .post('/api/capture')
      .send({
        dataUrl: 'data:image/png;base64,AAAA',
        url: 'https://example.com',
        userCrop: {x1: 900, y1: 100, x2: 100, y2: 800}
      });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Invalid request');
    expect(Array.isArray(response.body.details)).toBe(true);
    expect(response.body.details.length).toBeGreaterThan(0);
  });

  it('stores raw comment and trims for LLM prompt', async () => {
    const insertOne = jest.fn().mockResolvedValue({insertedId: {toString: () => 'id'}});
    const find = jest.fn().mockReturnValue({
      limit: () => ({
        toArray: async () => []
      })
    });
    const collection = jest.fn().mockReturnValue({
      find,
      insertOne
    });

    (connectDB as jest.Mock).mockResolvedValue({collection});
    (uploadToGridFs as jest.Mock).mockResolvedValue('gridId');
    (cropImage as jest.Mock).mockResolvedValue(Buffer.from('image'));
    (analyzeImage as jest.Mock).mockResolvedValue({
      isNoteworthy: true,
      cropCoords: {x1: 0, y1: 0, x2: 1000, y2: 1000},
      aiSummary: 'summary'
    });

    const response = await request(app)
      .post('/api/capture')
      .send({
        dataUrl: 'data:image/png;base64,AAAA',
        url: 'https://example.com',
        comment: '  hello  ',
        scrollY: 240
      });

    expect(response.status).toBe(201);
    expect(analyzeImage).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.objectContaining({
        pageUrl: 'https://example.com',
        pageTitle: undefined,
        domain: 'example.com',
        userComment: 'hello'
      })
    );
    expect(cropImage).toHaveBeenCalledWith(
      expect.any(Buffer),
      {x1: 0, y1: 0, x2: 1000, y2: 1000},
      {domain: 'example.com'}
    );
    expect(insertOne).toHaveBeenCalledWith(expect.objectContaining({
      userComment: '  hello  ',
      captureMeta: {
        scrollY: 240
      }
    }));
  });

  it('passes zhihu domain context into crop processing options', async () => {
    const insertOne = jest.fn().mockResolvedValue({insertedId: {toString: () => 'id'}});
    const find = jest.fn().mockReturnValue({
      limit: () => ({
        toArray: async () => []
      })
    });
    const collection = jest.fn().mockReturnValue({
      find,
      insertOne
    });

    (connectDB as jest.Mock).mockResolvedValue({collection});
    (uploadToGridFs as jest.Mock).mockResolvedValue('gridId');
    (cropImage as jest.Mock).mockResolvedValue(Buffer.from('image'));
    (analyzeImage as jest.Mock).mockResolvedValue({
      isNoteworthy: true,
      cropCoords: {x1: 200, y1: 200, x2: 700, y2: 700},
      aiSummary: 'summary'
    });

    const response = await request(app)
      .post('/api/capture')
      .send({
        dataUrl: 'data:image/png;base64,AAAA',
        url: 'https://www.zhihu.com/question/123456'
      });

    expect(response.status).toBe(201);
    expect(cropImage).toHaveBeenCalledWith(
      expect.any(Buffer),
      {x1: 200, y1: 200, x2: 700, y2: 700},
      {domain: 'www.zhihu.com'}
    );
  });

  it('skips low-value empty-page captures when user comment is empty', async () => {
    (analyzeImage as jest.Mock).mockResolvedValue({
      isNoteworthy: true,
      cropCoords: {x1: 0, y1: 0, x2: 1000, y2: 1000},
      aiSummary: 'The page is predominantly blank with no visible content, indicating an empty or unloaded state.'
    });

    const response = await request(app)
      .post('/api/capture')
      .send({
        dataUrl: 'data:image/png;base64,AAAA',
        url: 'https://example.com',
        comment: ''
      });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      skipped: true,
      reason: 'empty_page_without_user_note'
    });
    expect(cropImage).not.toHaveBeenCalled();
    expect(uploadToGridFs).not.toHaveBeenCalled();
    expect(connectDB).not.toHaveBeenCalled();
  });

  it('does not skip empty-looking captures when user comment is provided', async () => {
    const insertOne = jest.fn().mockResolvedValue({insertedId: {toString: () => 'id'}});
    const find = jest.fn().mockReturnValue({
      limit: () => ({
        toArray: async () => []
      })
    });
    const collection = jest.fn().mockReturnValue({
      find,
      insertOne
    });

    (connectDB as jest.Mock).mockResolvedValue({collection});
    (uploadToGridFs as jest.Mock).mockResolvedValue('gridId');
    (cropImage as jest.Mock).mockResolvedValue(Buffer.from('image'));
    (analyzeImage as jest.Mock).mockResolvedValue({
      isNoteworthy: true,
      cropCoords: {x1: 0, y1: 0, x2: 1000, y2: 1000},
      aiSummary: 'The page is predominantly blank with no visible content, indicating an empty or unloaded state.'
    });

    const response = await request(app)
      .post('/api/capture')
      .send({
        dataUrl: 'data:image/png;base64,AAAA',
        url: 'https://example.com',
        comment: 'Keep this for debugging'
      });

    expect(response.status).toBe(201);
    expect(cropImage).toHaveBeenCalled();
    expect(uploadToGridFs).toHaveBeenCalled();
    expect(connectDB).toHaveBeenCalled();
  });

  it('skips reddit listing pages before inference', async () => {
    const response = await request(app)
      .post('/api/capture')
      .send({
        dataUrl: 'data:image/png;base64,AAAA',
        url: 'https://www.reddit.com/r/typescript/'
      });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      skipped: true,
      reason: 'reddit_listing_page'
    });
    expect(analyzeImage).not.toHaveBeenCalled();
    expect(cropImage).not.toHaveBeenCalled();
    expect(uploadToGridFs).not.toHaveBeenCalled();
  });

  it('skips BigBrother UI pages before inference', async () => {
    const response = await request(app)
      .post('/api/capture')
      .send({
        dataUrl: 'data:image/png;base64,AAAA',
        url: 'http://localhost:9999/ui'
      });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      skipped: true,
      reason: 'bigbrother_ui_page'
    });
    expect(analyzeImage).not.toHaveBeenCalled();
    expect(cropImage).not.toHaveBeenCalled();
    expect(uploadToGridFs).not.toHaveBeenCalled();
  });
});

describe('/api/scraps', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses default query when date filter is absent', async () => {
    const toArray = jest.fn().mockResolvedValue([]);
    const limit = jest.fn().mockReturnValue({toArray});
    const skip = jest.fn().mockReturnValue({limit});
    const sort = jest.fn().mockReturnValue({skip});
    const find = jest.fn().mockReturnValue({sort});
    const collection = jest.fn().mockReturnValue({find});
    (connectDB as jest.Mock).mockResolvedValue({collection});

    const response = await request(app).get('/api/scraps?limit=10&skip=5');

    expect(response.status).toBe(200);
    expect(find).toHaveBeenCalledWith({});
    expect(sort).toHaveBeenCalledWith({timestamp: -1});
    expect(skip).toHaveBeenCalledWith(5);
    expect(limit).toHaveBeenCalledWith(10);
  });

  it('applies local-day UTC range when date and timezone offset are provided', async () => {
    const toArray = jest.fn().mockResolvedValue([]);
    const limit = jest.fn().mockReturnValue({toArray});
    const skip = jest.fn().mockReturnValue({limit});
    const sort = jest.fn().mockReturnValue({skip});
    const find = jest.fn().mockReturnValue({sort});
    const collection = jest.fn().mockReturnValue({find});
    (connectDB as jest.Mock).mockResolvedValue({collection});

    const response = await request(app)
      .get('/api/scraps?date=2026-02-09&tzOffsetMinutes=480&limit=20&skip=0');

    expect(response.status).toBe(200);
    const filter = find.mock.calls[0][0];
    const expectedStart = new Date(Date.UTC(2026, 1, 9, 0, 0, 0, 0) + 480 * 60_000);
    const expectedEnd = new Date(expectedStart.getTime() + 24 * 60 * 60 * 1000);
    expect(filter.timestamp.$gte.toISOString()).toBe(expectedStart.toISOString());
    expect(filter.timestamp.$lt.toISOString()).toBe(expectedEnd.toISOString());
  });

  it('returns 400 for invalid date input', async () => {
    const response = await request(app).get('/api/scraps?date=2026-99-99');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({error: 'Invalid date. Expected YYYY-MM-DD.'});
    expect(connectDB).not.toHaveBeenCalled();
  });
});

describe('/api/policies', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns active policy payload', async () => {
    const response = await request(app).get('/api/policies');
    expect(response.status).toBe(200);
    expect(response.body).toEqual(expect.objectContaining({
      version: expect.any(String),
      rules: expect.any(Array)
    }));
  });
});

describe('/api/playground', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 400 for invalid candidate payload', async () => {
    const response = await request(app)
      .post('/api/playground/candidates')
      .send({url: 'https://example.com'});

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Invalid request');
    expect(Array.isArray(response.body.details)).toBe(true);
  });

  it('creates playground candidate for valid payload', async () => {
    (uploadToGridFs as jest.Mock).mockResolvedValue('gridFs123');
    const insertOne = jest.fn().mockResolvedValue({
      insertedId: {toString: () => 'candidate-id'}
    });
    const collection = jest.fn().mockReturnValue({insertOne});
    (connectDB as jest.Mock).mockResolvedValue({collection});

    const response = await request(app)
      .post('/api/playground/candidates')
      .send({
        dataUrl: 'data:image/png;base64,AAAA',
        url: 'https://www.reddit.com/r/typescript/comments/abc123/test/',
        title: 'Example title',
        scrollY: 320
      });

    expect(response.status).toBe(201);
    expect(uploadToGridFs).toHaveBeenCalled();
    expect(insertOne).toHaveBeenCalled();
    expect(response.body.success).toBe(true);
    expect(response.body.candidate.imageUrl).toBe('/api/image/gridFs123');
  });

  it('returns 404 when evaluating unknown candidate', async () => {
    const findOne = jest.fn().mockResolvedValue(null);
    const collection = jest.fn().mockReturnValue({findOne});
    (connectDB as jest.Mock).mockResolvedValue({collection});

    const response = await request(app)
      .post('/api/playground/evaluate')
      .send({candidateId: '65f4d2f1d2f1d2f1d2f1d2f1'});

    expect(response.status).toBe(404);
    expect(response.body.error).toBe('Candidate not found');
  });

  it('evaluates candidate with selected policy version', async () => {
    const candidateDoc = {
      _id: {toString: () => 'candidate-id'},
      url: 'https://www.reddit.com/r/typescript/comments/abc123/test/',
      title: 'test',
      domain: 'www.reddit.com',
      site: 'reddit',
      pageType: 'post_detail',
      gridFsId: 'gridFs123'
    };
    const findOne = jest.fn().mockResolvedValue(candidateDoc);
    const insertOne = jest.fn().mockResolvedValue({insertedId: {toString: () => 'run-id'}});
    const collection = jest.fn().mockImplementation((name: string) => {
      if (name === 'playground_candidates') {
        return {findOne};
      }
      if (name === 'playground_runs') {
        return {insertOne};
      }
      return {findOne, insertOne};
    });
    (connectDB as jest.Mock).mockResolvedValue({collection});
    (downloadFromGridFs as jest.Mock).mockResolvedValue(Buffer.from('image'));
    (analyzeImage as jest.Mock).mockResolvedValue({
      isNoteworthy: true,
      cropCoords: {x1: 100, y1: 120, x2: 900, y2: 920},
      aiSummary: 'summary'
    });
    (cropImage as jest.Mock).mockResolvedValue(Buffer.from('crop'));
    (getPolicyVersionById as jest.Mock).mockResolvedValue({
      _id: {toString: () => 'policy-id'},
      site: 'reddit',
      pageType: 'post_detail',
      versionLabel: 'v1',
      promptStyle: 'style',
      promptHints: ['hint'],
      summaryContract: 'summary contract',
      cropContract: 'crop contract',
      llmConfig: {
        model: null,
        temperature: 0,
        topP: 0.2,
        maxTokens: 420,
        seed: 8,
        presencePenalty: 0,
        frequencyPenalty: 0
      }
    });

    const response = await request(app)
      .post('/api/playground/evaluate')
      .send({
        candidateId: '65f4d2f1d2f1d2f1d2f1d2f1',
        policyVersionId: '65f4d2f1d2f1d2f1d2f1d2f2'
      });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.summary).toBe('summary');
    expect(response.body.cropCoords).toEqual({x1: 100, y1: 120, x2: 900, y2: 920});
    expect(analyzeImage).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.objectContaining({
        llmConfigOverride: expect.objectContaining({
          temperature: 0,
          topP: 0.2,
          maxTokens: 420,
          seed: 8
        })
      })
    );
  });

  it('lists policy versions', async () => {
    (listPolicyVersions as jest.Mock).mockResolvedValue([
      {
        _id: {toString: () => 'id1'},
        site: 'reddit',
        pageType: 'post_detail',
        versionLabel: 'v1',
        promptStyle: 'style',
        promptHints: ['hint'],
        summaryContract: 'summary',
        cropContract: 'crop',
        skip: false,
        skipReason: null,
        createdAt: new Date(),
        createdBy: 'tester',
        status: 'active'
      ,
        llmConfig: {
          model: null,
          temperature: 0.1,
          topP: 0.9,
          maxTokens: 500,
          seed: null,
          presencePenalty: 0,
          frequencyPenalty: 0
        }
      }
    ]);

    const response = await request(app).get('/api/playground/policies/versions?site=reddit&pageType=post_detail');
    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body[0]._id).toBe('id1');
  });

  it('creates policy version', async () => {
    (createPolicyVersion as jest.Mock).mockResolvedValue({
      _id: {toString: () => 'new-id'},
      site: 'reddit',
      pageType: 'post_detail',
      versionLabel: 'candidate-v2',
      promptStyle: 'style',
      promptHints: ['hint'],
      summaryContract: 'summary',
      cropContract: 'crop',
      skip: false,
      skipReason: null,
      createdAt: new Date(),
      createdBy: 'playground',
      status: 'draft',
      llmConfig: {
        model: null,
        temperature: 0.1,
        topP: 0.9,
        maxTokens: 500,
        seed: null,
        presencePenalty: 0,
        frequencyPenalty: 0
      }
    });

    const response = await request(app)
      .post('/api/playground/policies/versions')
      .send({
        site: 'reddit',
        pageType: 'post_detail',
        versionLabel: 'candidate-v2',
        promptStyle: 'style',
        promptHints: ['hint'],
        summaryContract: 'summary',
        cropContract: 'crop',
        skip: false,
        llmConfig: {
          model: null,
          temperature: 0.1,
          topP: 0.9,
          maxTokens: 500,
          seed: null,
          presencePenalty: 0,
          frequencyPenalty: 0
        }
      });

    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);
    expect(response.body.version._id).toBe('new-id');
  });

  it('promotes policy version', async () => {
    (promotePolicyVersion as jest.Mock).mockResolvedValue({
      site: 'reddit',
      pageType: 'post_detail',
      source: 'db'
    });

    const response = await request(app)
      .post('/api/playground/promote')
      .send({policyVersionId: '65f4d2f1d2f1d2f1d2f1d2f2'});

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.activePolicy).toEqual(expect.objectContaining({
      site: 'reddit',
      pageType: 'post_detail'
    }));
  });

  it('deletes candidate with runs and gridfs image', async () => {
    const findOne = jest.fn().mockResolvedValue({
      _id: 'candidateObjectId',
      gridFsId: 'gridFs123'
    });
    const deleteOne = jest.fn().mockResolvedValue({deletedCount: 1});
    const deleteMany = jest.fn().mockResolvedValue({deletedCount: 3});
    const collection = jest.fn().mockImplementation((name: string) => {
      if (name === 'playground_candidates') {
        return {findOne, deleteOne};
      }
      if (name === 'playground_runs') {
        return {deleteMany};
      }
      return {findOne, deleteOne, deleteMany};
    });
    (connectDB as jest.Mock).mockResolvedValue({collection});
    (deleteFromGridFs as jest.Mock).mockResolvedValue(true);

    const response = await request(app)
      .delete('/api/playground/candidates/65f4d2f1d2f1d2f1d2f1d2f1');

    expect(response.status).toBe(200);
    expect(deleteFromGridFs).toHaveBeenCalledWith('gridFs123');
    expect(response.body).toEqual({
      success: true,
      deletedCandidate: true,
      deletedRunsCount: 3,
      deletedImage: true
    });
  });
});

describe('/api/policies', () => {
  it('returns policy catalog with prompt hints', async () => {
    const response = await request(app).get('/api/policies');

    expect(response.status).toBe(200);
    expect(response.body.version).toBeTruthy();
    expect(Array.isArray(response.body.rules)).toBe(true);
    expect(response.body.rules.length).toBeGreaterThan(0);
    expect(typeof response.body.promptStyle).toBe('string');
    expect(response.body.rules[0]).toEqual(expect.objectContaining({
      id: expect.any(String),
      site: expect.any(String),
      pageType: expect.any(String),
      skip: expect.any(Boolean),
      promptHints: expect.any(Array)
    }));
  });
});

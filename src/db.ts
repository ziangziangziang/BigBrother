import {GridFSBucket, MongoClient, Db, ObjectId} from 'mongodb';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017';
const DB_NAME = 'BigBrother';

let client: MongoClient | null = null;
let db: Db | null = null;
let _bucket: GridFSBucket | null = null;

export async function connectDB(): Promise<Db> {
  if (!client) {
    client = new MongoClient(MONGODB_URI);
    await client.connect();
    db = client.db(DB_NAME);
  }
  return db!;
}

export async function uploadToGridFs(buffer: Buffer, contentType: string = 'image/webp'): Promise<string> {
  const bucket = await getBucket();
  const id = new ObjectId();

  return new Promise((resolve, reject) => {
    const uploadStream = bucket.openUploadStreamWithId(id, id.toString(), {
      contentType
    });
    uploadStream.write(buffer);
    uploadStream.end();

    uploadStream.on('finish', () => {
      resolve(id.toString());
    });

    uploadStream.on('error', reject);
  });
}

export async function downloadFromGridFs(gridFsId: string): Promise<Buffer> {
  const bucket = await getBucket();
  const validObjectId = ObjectId.isValid(gridFsId) ? new ObjectId(gridFsId) : null;
  const fileFilter = validObjectId
    ? {$or: [{_id: validObjectId}, {filename: gridFsId}]}
    : {filename: gridFsId};
  const file = await bucket.find(fileFilter).limit(1).next();

  if (!file?._id) {
    throw new Error('GridFS file not found');
  }

  const downloadStream = bucket.openDownloadStream(file._id);

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];

    downloadStream.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });

    downloadStream.on('end', () => {
      resolve(Buffer.concat(chunks));
    });

    downloadStream.on('error', reject);
  });
}

export async function deleteFromGridFs(gridFsId: string): Promise<boolean> {
  const bucket = await getBucket();
  const validObjectId = ObjectId.isValid(gridFsId) ? new ObjectId(gridFsId) : null;
  const fileFilter = validObjectId
    ? {$or: [{_id: validObjectId}, {filename: gridFsId}]}
    : {filename: gridFsId};
  const file = await bucket.find(fileFilter).limit(1).next();
  if (!file?._id) {
    return false;
  }

  await bucket.delete(file._id);
  return true;
}

async function getBucket(): Promise<GridFSBucket> {
  if (_bucket) {
    return _bucket;
  }

  if (!db) {
    await connectDB();
  }

  _bucket = new GridFSBucket(db!, {
    bucketName: 'scraps_bucket',
    chunkSizeBytes: 255 * 1024
  });

  return _bucket;
}

export async function disconnectDB() {
  if (client) {
    await client.close();
    client = null;
    db = null;
    _bucket = null;
  }
}

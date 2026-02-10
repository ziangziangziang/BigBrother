import {ObjectId} from 'mongodb';

export interface CropCoords {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Scrap {
  _id?: ObjectId;
  timestamp: Date;
  url: string;
  domain: string;
  userComment: string;
  aiSummary: string;
  isNoteworthy: boolean;
  gridFsId: string;
  cropCoords: CropCoords;
  tags: string[];
  captureMeta?: {
    scrollY?: number;
  };
}

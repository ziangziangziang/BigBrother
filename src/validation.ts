import {z} from 'zod';

const cropCoordsSchema = z.object({
  x1: z.number(),
  y1: z.number(),
  x2: z.number(),
  y2: z.number()
}).refine((coords) => {
  const withinBounds = [coords.x1, coords.y1, coords.x2, coords.y2]
    .every((value) => value >= 0 && value <= 1000);
  const validOrder = coords.x2 > coords.x1 && coords.y2 > coords.y1;
  return withinBounds && validOrder;
}, {
  message: 'userCrop must be within 0-1000 and have x2>x1, y2>y1'
});

export const captureRequestSchema = z.object({
  dataUrl: z.string().startsWith('data:image/'),
  url: z.string().url(),
  title: z.string().optional(),
  comment: z.string().optional(),
  userCrop: cropCoordsSchema.optional(),
  scrollY: z.number().finite().min(0).optional()
});

export type CaptureRequest = z.infer<typeof captureRequestSchema>;

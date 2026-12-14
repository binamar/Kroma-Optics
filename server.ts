import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured. Please set it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.post('/api/analyze-room', async (req: Request, res: Response) => {
    try {
      const { imageBase64, mimeType, planeMode, referenceMeters } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        planeMode?: 'floor' | 'wall';
        referenceMeters?: number;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Missing image frame data.' });
        return;
      }

      const cleanBase64 = imageBase64.includes(',')
        ? imageBase64.split(',')[1]
        : imageBase64;
      const safeMime =
        mimeType && ['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)
          ? mimeType
          : 'image/png';

      const targetPlane = planeMode === 'wall' ? 'wall' : 'floor';
      const refHint =
        typeof referenceMeters === 'number' && referenceMeters > 0.2 && referenceMeters < 30
          ? `The user provided a calibrated front-edge reference length of approximately ${referenceMeters.toFixed(2)} meters.`
          : 'No manual reference length was provided; infer scale from architectural cues like standard doors (~2.05m tall, ~0.9m wide), beds (~2.0m long), desks (~0.75m tall), ceiling height (~2.6-2.9m), or floor tiles.';

      const ai = getAiClient();

      const prompt = [
        'You are a computational spatial metrology and architectural room-measurement analyzer.',
        `Analyze this camera frame and estimate the real-world dimensions and area of the visible room, focusing on the primary ${targetPlane} plane.`,
        refHint,
        'Return normalized 2D image coordinates [0.0 to 1.0] for 4 corners (quadCorners) in order: [top-left, top-right, bottom-right, bottom-left] outlining the visible floor rectangle (or main wall rectangle if planeMode is wall) in perspective.',
        'Coordinate convention: x=0 is left edge, x=1 is right edge, y=0 is top edge, y=1 is bottom edge.',
        'Ensure estimatedAreaSqMeters is realistic and consistent with estimatedWidthMeters * estimatedLengthMeters (or width * height for wall mode).',
        'Keep scaleCueUsed and summary concise, accurate, and grounded in what is actually visible in the frame.',
      ].join(' ');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: safeMime,
                data: cleanBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              roomType: {
                type: Type.STRING,
                description: 'Detected space type, e.g. Living Room, Bedroom, Office, Kitchen, Studio.',
              },
              detectedPlane: {
                type: Type.STRING,
                description: 'Either floor or wall.',
              },
              estimatedWidthMeters: {
                type: Type.NUMBER,
                description: 'Estimated width in meters.',
              },
              estimatedLengthMeters: {
                type: Type.NUMBER,
                description: 'Estimated length (or wall height) in meters.',
              },
              estimatedCeilingMeters: {
                type: Type.NUMBER,
                description: 'Estimated ceiling height in meters.',
              },
              estimatedAreaSqMeters: {
                type: Type.NUMBER,
                description: 'Estimated area of the room or measured plane in square meters.',
              },
              confidence: {
                type: Type.STRING,
                description: 'High, Medium, or Low.',
              },
              scaleCueUsed: {
                type: Type.STRING,
                description: 'Physical reference objects or architectural cues used to infer metric scale.',
              },
              summary: {
                type: Type.STRING,
                description: 'Short plain-language explanation of the measurement estimate.',
              },
              quadCorners: {
                type: Type.ARRAY,
                description: 'Four normalized corners [top-left, top-right, bottom-right, bottom-left] in 0..1 image coordinates.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    x: { type: Type.NUMBER },
                    y: { type: Type.NUMBER },
                  },
                  required: ['x', 'y'],
                },
              },
            },
            required: [
              'roomType',
              'detectedPlane',
              'estimatedWidthMeters',
              'estimatedLengthMeters',
              'estimatedCeilingMeters',
              'estimatedAreaSqMeters',
              'confidence',
              'scaleCueUsed',
              'summary',
              'quadCorners',
            ],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Room analysis failed.';
      console.error('Error in /api/analyze-room:', message);
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kroma Optics server running on http://0.0.0.0:${PORT}`);
  });
}

void createApp();

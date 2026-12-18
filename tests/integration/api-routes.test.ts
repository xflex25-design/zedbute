// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import express from 'express';
import http from 'http';
import crypto from 'crypto';

const mockUserId = '11111111-1111-4111-8111-111111111111';

vi.mock('../../server/neon', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../server/neon')>();
  return {
    ...actual,
    getNeonSql: vi.fn(() => null),
    authenticateBearerToken: vi.fn(async (authHeader?: string | null) => {
      if (authHeader === 'Bearer valid-admin-token') {
        return {
          ok: true,
          user: {
            id: mockUserId,
            email: 'admin@zedbute.com',
            jwt: 'valid-admin-token',
            isAdmin: true,
          },
        };
      }
      if (authHeader === 'Bearer valid-test-token') {
        return {
          ok: true,
          user: {
            id: mockUserId,
            email: 'artist@zedbute.com',
            jwt: 'valid-test-token',
            isAdmin: false,
          },
        };
      }
      return { ok: false, status: 401, error: 'Authentication required' };
    }),
  };
});

vi.mock('../../server/once/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../server/once/auth')>();
  return {
    ...actual,
    requireAuthenticatedUser: vi.fn(async (req: any, res: any) => {
      const auth = req.headers.authorization;
      if (!auth || !auth.startsWith('Bearer valid-test-token')) {
        res.status(401).json({ error: 'Authentication required' });
        return null;
      }
      return {
        id: mockUserId,
        email: 'artist@zedbute.com',
        jwt: 'valid-test-token',
        isAdmin: false,
      };
    }),
  };
});

vi.mock('../../server/once/neonDb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../server/once/neonDb')>();
  return {
    ...actual,
    checkDbWebhookDuplicate: vi.fn(async () => false),
    recordDbWebhookEvent: vi.fn(async () => ({ duplicateConflict: false })),
    syncReleaseWebhookUpdateToDb: vi.fn(async () => ({ found: false })),
  };
});

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: vi.fn(async () => 'https://r2-presigned.example.com/put-object?sig=abc'),
}));

import { onceRouter } from '../../server/once/routes';
import { onceWebhookHandler } from '../../server/once/webhook';
import { storageRouter } from '../../server/storageRoutes';
import { createAppRoutesRouter } from '../../server/appRoutes';

let server: http.Server;
let baseUrl: string;

beforeAll(async () => {
  process.env.ONCE_WEBHOOK_SECRET = 'test-webhook-secret-key';
  process.env.R2_ACCOUNT_ID = 'test-account-id';
  process.env.R2_ACCESS_KEY_ID = 'test-access-key';
  process.env.R2_SECRET_ACCESS_KEY = 'test-secret-key';
  process.env.R2_BUCKET_NAME = 'zedbute-media';
  process.env.R2_PUBLIC_URL = 'https://media.zedbute.com';

  const app = express();
  app.use(
    express.json({
      verify: (req: express.Request & { rawBody?: Buffer }, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );
  app.post('/api/webhooks/once', onceWebhookHandler);
  app.use('/api/once', onceRouter);
  app.use('/api/storage', storageRouter);
  app.use('/api', createAppRoutesRouter());

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as any;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
});

describe('Integration Tests: ONCE Metadata, Validation, Notifications, R2 Storage & Admin API', () => {
  it('GET /api/once/distribution-stores returns DSP store list', async () => {
    const res = await fetch(`${baseUrl}/api/once/distribution-stores`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data.stores)).toBe(true);
    expect(data.stores.length).toBeGreaterThan(10);
    expect(data.stores.some((s: any) => s.name === 'Spotify')).toBe(true);
  });

  it('GET /api/once/language-script-codes returns valid language list', async () => {
    const res = await fetch(`${baseUrl}/api/once/language-script-codes`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data)).toBe(true);
    expect(data.some((l: any) => l.code === 'en-Latn' || l.language === 'en')).toBe(true);
  });

  it('POST /api/once/releases/validate rejects invalid release fields and accepts valid release fields', async () => {
    const invalidRes = await fetch(`${baseUrl}/api/once/releases/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        release: { title: '', primary_artist_name: 'DJ Various Hits ™' },
        tracks: [],
      }),
    });
    expect(invalidRes.status).toBe(200);
    const invalidReport = await invalidRes.json();
    expect(invalidReport.valid).toBe(false);
    expect(invalidReport.errors.length).toBeGreaterThan(0);

    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + 14);
    const validRes = await fetch(`${baseUrl}/api/once/releases/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        release: {
          title: 'Copperbelt Anthem',
          type: 'single',
          primary_artist_name: 'Chanda Mwanza',
          genre: 'Afrobeats',
          audio_language: 'en',
          release_date: futureDate.toISOString().slice(0, 10),
          cline_owner: 'Chanda Mwanza',
          cline_year: String(new Date().getFullYear()),
          pline_owner: 'Chanda Mwanza',
          pline_year: String(new Date().getFullYear()),
          cover_art_file_url: 'https://cdn.zedbute.com/cover.jpg',
          cover_art_metadata: {
            width: 3000,
            height: 3000,
            mimeType: 'image/jpeg',
            fileName: 'cover.jpg',
            fileSizeBytes: 1_500_000,
          },
          distribution_store_ids: [1, 9, 13],
          contributors: [{ name: 'Kelvin Phiri', role: 'producer' }],
        },
        tracks: [
          {
            title: 'Copperbelt Anthem',
            track_type: 'original',
            explicit_flag: false,
            audio_file_url: 'https://cdn.zedbute.com/audio.wav',
            audio_metadata: {
              fileName: 'audio.wav',
              format: 'WAV',
              mimeType: 'audio/wav',
              fileSizeBytes: 25_000_000,
              durationSeconds: 185,
              sampleRateHz: 44100,
              bitDepth: 24,
            },
            writers: [{ name: 'Chanda Mwanza', role: 'songwriter' }],
          },
        ],
      }),
    });
    expect(validRes.status).toBe(200);
    const validReport = await validRes.json();
    expect(validReport.valid).toBe(true);
    expect(validReport.errors).toHaveLength(0);
  });

  it('POST /api/storage/presign requires auth, validates folder/content-type, and generates R2 presigned URLs', async () => {
    const unauth = await fetch(`${baseUrl}/api/storage/presign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        folder: 'cover-art',
        fileName: 'cover.jpg',
        contentType: 'image/jpeg',
        fileSizeBytes: 1024,
      }),
    });
    expect(unauth.status).toBe(401);

    const badFolder = await fetch(`${baseUrl}/api/storage/presign`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-test-token',
      },
      body: JSON.stringify({
        folder: 'etc-passwd',
        fileName: 'secret.txt',
        contentType: 'text/plain',
        fileSizeBytes: 100,
      }),
    });
    expect(badFolder.status).toBe(400);

    const okRes = await fetch(`${baseUrl}/api/storage/presign`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-test-token',
      },
      body: JSON.stringify({
        folder: 'audio-files',
        fileName: 'Master Track.wav',
        contentType: 'audio/wav',
        fileSizeBytes: 12_500_000,
      }),
    });
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body.uploadUrl).toBe('https://r2-presigned.example.com/put-object?sig=abc');
    expect(body.objectKey).toMatch(new RegExp(`^audio-files/${mockUserId}/[0-9]+-[a-f0-9-]+\\.wav$`));
    expect(body.publicUrl).toContain('https://media.zedbute.com/audio-files/');
  });

  it('POST /api/storage/upload enforces auth and validates multipart file and folder payloads', async () => {
    const formNoAuth = new FormData();
    formNoAuth.append('file', new Blob(['fake-image'], { type: 'image/jpeg' }), 'cover.jpg');
    formNoAuth.append('folder', 'cover-art');
    const unauth = await fetch(`${baseUrl}/api/storage/upload`, {
      method: 'POST',
      body: formNoAuth,
    });
    expect(unauth.status).toBe(401);

    const formBadFolder = new FormData();
    formBadFolder.append('file', new Blob(['fake-image'], { type: 'image/jpeg' }), 'cover.jpg');
    formBadFolder.append('folder', 'invalid-folder');
    const badFolder = await fetch(`${baseUrl}/api/storage/upload`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-test-token' },
      body: formBadFolder,
    });
    expect(badFolder.status).toBe(400);

    const missingFile = await fetch(`${baseUrl}/api/storage/upload`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-test-token' },
      body: new FormData(),
    });
    expect(missingFile.status).toBe(400);
  });

  it('POST /api/payments/verify-lenco requires auth and rejects invalid references; /api/admin/payouts/complete enforces admin role', async () => {
    const unauthPay = await fetch(`${baseUrl}/api/payments/verify-lenco`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference: 'zb-123456' }),
    });
    expect(unauthPay.status).toBe(401);

    const badRef = await fetch(`${baseUrl}/api/payments/verify-lenco`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-test-token',
      },
      body: JSON.stringify({ reference: '!!' }),
    });
    expect(badRef.status).toBe(400);

    const nonAdminPayout = await fetch(`${baseUrl}/api/admin/payouts/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-test-token',
      },
      body: JSON.stringify({ payoutRequestId: mockUserId }),
    });
    expect(nonAdminPayout.status).toBe(403);
  });

  it('enforces authentication on /api/once/notifications and supports full create -> list -> mark read -> read-all flow', async () => {
    const unauth = await fetch(`${baseUrl}/api/once/notifications`);
    expect(unauth.status).toBe(401);

    const createRes = await fetch(`${baseUrl}/api/once/notifications`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-test-token',
      },
      body: JSON.stringify({
        title: 'Release Approved: Integration Track',
        message: 'Your track has been approved for delivery.',
        type: 'release_status',
        metadata: { releaseId: 'rel-int-1' },
      }),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.success).toBe(true);
    expect(created.notification.title).toBe('Release Approved: Integration Track');

    const listRes = await fetch(`${baseUrl}/api/once/notifications`, {
      headers: { Authorization: 'Bearer valid-test-token' },
    });
    expect(listRes.status).toBe(200);
    const listPayload = await listRes.json();
    expect(listPayload.notifications.some((n: any) => n.id === created.notification.id)).toBe(true);

    const readRes = await fetch(`${baseUrl}/api/once/notifications/${created.notification.id}/read`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-test-token' },
    });
    expect(readRes.status).toBe(200);
    expect((await readRes.json()).success).toBe(true);

    const readAllRes = await fetch(`${baseUrl}/api/once/notifications/read-all`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-test-token' },
    });
    expect(readAllRes.status).toBe(200);
    expect((await readAllRes.json()).success).toBe(true);
  });

  it('POST /api/webhooks/once verifies HMAC-SHA256 signatures strictly and processes valid status_changed events', async () => {
    const payload = JSON.stringify({
      event: 'release.status_changed',
      releaseId: 'once_rel_webhook_1',
      status: 'approved',
      occurredAt: new Date().toISOString(),
    });

    const badSigRes = await fetch(`${baseUrl}/api/webhooks/once`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-once-signature': 'invalid-hmac',
      },
      body: payload,
    });
    expect(badSigRes.status).toBe(401);

    const validSig = crypto
      .createHmac('sha256', process.env.ONCE_WEBHOOK_SECRET!)
      .update(Buffer.from(payload))
      .digest('hex');

    const okRes = await fetch(`${baseUrl}/api/webhooks/once`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-once-signature': `sha256=${validSig}`,
        'x-once-delivery-id': 'deliv-1001',
      },
      body: payload,
    });
    expect(okRes.status).toBe(200);
    const json = await okRes.json();
    expect(json.received).toBe(true);
  });

  it('POST /api/once/upload/complete returns 404 for unknown upload sessions instead of fake fallback URLs', async () => {
    const res = await fetch(`${baseUrl}/api/once/upload/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-test-token',
      },
      body: JSON.stringify({ sessionId: 'nonexistent-session-id' }),
    });
    expect(res.status).toBe(404);
    const data = await res.json();
    expect(data.code).toBe('upload_session_not_found');
  });

  it('enforces admin role and input validation on /api/storage/admin-download, /api/admin/releases, and /api/admin/releases/review', async () => {
    const unauthDownload = await fetch(
      `${baseUrl}/api/storage/admin-download?key=audio-files/user_1/track.wav`
    );
    expect(unauthDownload.status).toBe(401);

    const nonAdminDownload = await fetch(
      `${baseUrl}/api/storage/admin-download?key=audio-files/user_1/track.wav`,
      { headers: { Authorization: 'Bearer valid-test-token' } }
    );
    expect(nonAdminDownload.status).toBe(403);

    const badAdminDownloadKey = await fetch(
      `${baseUrl}/api/storage/admin-download?key=verification-screenshots/user_1/id.png`,
      { headers: { Authorization: 'Bearer valid-admin-token' } }
    );
    expect(badAdminDownloadKey.status).toBe(400);

    const nonAdminList = await fetch(`${baseUrl}/api/admin/releases`, {
      headers: { Authorization: 'Bearer valid-test-token' },
    });
    expect(nonAdminList.status).toBe(403);

    const nonAdminReview = await fetch(`${baseUrl}/api/admin/releases/review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-test-token',
      },
      body: JSON.stringify({ releaseId: mockUserId, status: 'delivered' }),
    });
    expect(nonAdminReview.status).toBe(403);

    const badReleaseId = await fetch(`${baseUrl}/api/admin/releases/review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-admin-token',
      },
      body: JSON.stringify({ releaseId: 'not-a-uuid', status: 'delivered' }),
    });
    expect(badReleaseId.status).toBe(400);

    const badReviewStatus = await fetch(`${baseUrl}/api/admin/releases/review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-admin-token',
      },
      body: JSON.stringify({ releaseId: mockUserId, status: 'hacked_status' }),
    });
    expect(badReviewStatus.status).toBe(400);
  });
});

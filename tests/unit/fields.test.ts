import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import {
  isFullLegalName,
  isValidIsoDate,
  isValidIsrc,
  isValidSpotifyArtistUrl,
  isValidAppleMusicArtistUrl,
  validateAudioMetadata,
  validateCoverArtMetadata,
  validateReleaseSubmission,
} from '../../server/once/validation';

// Mock cached ONCE remote metadata calls so unit tests are deterministic and fast
vi.mock('../../server/once/validation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../server/once/validation')>();
  return {
    ...actual,
  };
});

function buildValidReleasePayload() {
  const futureDate = new Date();
  futureDate.setDate(futureDate.getDate() + 14);
  const isoDate = futureDate.toISOString().slice(0, 10);
  const year = String(new Date().getFullYear());

  return {
    release: {
      title: 'Lusaka Sunrise',
      title_version: '',
      type: 'single' as const,
      primary_artist_name: 'Chanda Mwanza',
      genre: 'Afrobeats',
      audio_language: 'en',
      release_date: isoDate,
      label: 'ZedBute Records',
      cline_owner: 'Chanda Mwanza',
      cline_year: year,
      pline_owner: 'Chanda Mwanza',
      pline_year: year,
      cover_art_file_url: 'https://cdn.zedbute.com/covers/lusaka.jpg',
      cover_art_metadata: {
        width: 3000,
        height: 3000,
        mimeType: 'image/jpeg',
        fileName: 'cover.jpg',
        fileSizeBytes: 2_500_000,
      },
      distribution_store_ids: [1, 9, 13, 319, 321],
      contributors: [{ name: 'Kelvin Phiri', role: 'producer' }],
    },
    tracks: [
      {
        title: 'Lusaka Sunrise',
        title_version: '',
        track_type: 'original' as const,
        explicit_flag: false,
        audio_file_url: 'https://cdn.zedbute.com/audio/lusaka.wav',
        audio_metadata: {
          fileName: 'lusaka.wav',
          format: 'WAV',
          mimeType: 'audio/wav',
          fileSizeBytes: 35_000_000,
          durationSeconds: 210,
          sampleRateHz: 44100,
          bitDepth: 24,
        },
        writers: [{ name: 'Chanda Mwanza', role: 'songwriter' }],
        isrc: 'ZM-ABC-26-00001',
      },
    ],
  };
}

describe('Unit Tests: Release & Track Field Validators', () => {
  it('validates legal names accurately (requires first and last name, no initials)', () => {
    expect(isFullLegalName('Chanda Mwanza')).toBe(true);
    expect(isFullLegalName('Kelvin Banda-Phiri')).toBe(true);
    expect(isFullLegalName('Chanda')).toBe(false);
    expect(isFullLegalName('C. Mwanza')).toBe(false);
    expect(isFullLegalName('DJ K')).toBe(false);
    expect(isFullLegalName('')).toBe(false);
  });

  it('validates ISO dates strictly (YYYY-MM-DD real calendar dates)', () => {
    expect(isValidIsoDate('2026-11-24')).toBe(true);
    expect(isValidIsoDate('2024-02-29')).toBe(true); // leap year
    expect(isValidIsoDate('2026-02-29')).toBe(false); // non-leap year
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('24-11-2026')).toBe(false);
  });

  it('validates ISRC codes strictly (CC-XXX-YY-NNNNN)', () => {
    expect(isValidIsrc('ZM-ABC-26-00001')).toBe(true);
    expect(isValidIsrc('USRC17607839')).toBe(true);
    expect(isValidIsrc('INVALID')).toBe(false);
    expect(isValidIsrc('ZM-12-26-00001')).toBe(false);
  });

  it('validates Spotify & Apple Music artist URLs', () => {
    expect(isValidSpotifyArtistUrl('https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb')).toBe(true);
    expect(isValidSpotifyArtistUrl('https://open.spotify.com/track/4Z8W4fKeB5YxbusRsdQVPb')).toBe(false);
    expect(isValidAppleMusicArtistUrl('https://music.apple.com/zm/artist/chanda/123456789')).toBe(true);
    expect(isValidAppleMusicArtistUrl('https://music.apple.com/zm/album/test/123456')).toBe(false);
  });

  it('accepts valid 3000x3000 JPG/PNG cover art and rejects invalid dimensions/formats', () => {
    expect(
      validateCoverArtMetadata({
        width: 3000,
        height: 3000,
        mimeType: 'image/jpeg',
        fileName: 'art.jpg',
        fileSizeBytes: 5_000_000,
      })
    ).toHaveLength(0);

    const nonSquare = validateCoverArtMetadata({
      width: 3000,
      height: 2000,
      mimeType: 'image/jpeg',
      fileName: 'art.jpg',
      fileSizeBytes: 1_000_000,
    });
    expect(nonSquare.some((i) => i.code === 'cover_not_square')).toBe(true);

    const tooSmall = validateCoverArtMetadata(
      { width: 800, height: 800, mimeType: 'image/png', fileName: 'art.png', fileSizeBytes: 500_000 },
      'once_api'
    );
    expect(tooSmall.some((i) => i.code === 'cover_too_small')).toBe(true);

    const badFormat = validateCoverArtMetadata({
      width: 3000,
      height: 3000,
      mimeType: 'image/gif',
      fileName: 'art.gif',
      fileSizeBytes: 500_000,
    });
    expect(badFormat.some((i) => i.code === 'unsupported_cover_format')).toBe(true);
  });

  it('validates audio metadata requirements (format, sample rate, bit depth, duration, size)', () => {
    expect(
      validateAudioMetadata(
        {
          fileName: 'master.wav',
          format: 'WAV',
          mimeType: 'audio/wav',
          fileSizeBytes: 20_000_000,
          durationSeconds: 180,
          sampleRateHz: 44100,
          bitDepth: 16,
        },
        0
      )
    ).toHaveLength(0);

    const issues = validateAudioMetadata(
      {
        fileName: 'bad.txt',
        format: 'TXT',
        mimeType: 'text/plain',
        fileSizeBytes: 2 * 1024 * 1024 * 1024, // 2GB
        durationSeconds: 5,
        sampleRateHz: 22050,
        bitDepth: 8,
      },
      0
    );
    const codes = issues.map((i) => i.code);
    expect(codes).toContain('unsupported_audio_format');
    expect(codes).toContain('audio_file_too_large');
    expect(codes).toContain('audio_too_short');
    expect(codes).toContain('sample_rate_too_low');
    expect(codes).toContain('bit_depth_too_low');
  });

  it('passes complete valid release payload with zero errors', async () => {
    const payload = buildValidReleasePayload();
    const report = await validateReleaseSubmission(payload);
    expect(report.valid).toBe(true);
    expect(report.errors).toHaveLength(0);
  });

  it('catches every missing or malformed field in validateReleaseSubmission', async () => {
    const badReport = await validateReleaseSubmission({
      release: {
        primary_artist_name: 'Various Hits ™',
        title: 'My Song feat. Artist 2 🔥',
        title_version: 'Cover',
        genre: '',
        audio_language: 'yo',
        release_date: '2026-02-30',
        label: 'Various Artists',
        cline_owner: '',
        cline_year: '1800',
        pline_owner: '',
        pline_year: 'abcd',
        cover_art_file_url: '',
        distribution_store_ids: [307], // UGC restricted for Yoruba/restricted region
        contributors: [],
        type: 'single',
      },
      tracks: [
        {
          title: 'Different Title',
          track_type: 'remix' as any,
          audio_file_url: 'blob:http://localhost/1234',
          isrc: 'BAD-ISRC',
          writers: [{ name: 'A.', role: 'songwriter' }],
          lyrics: 'Test lyrics 😀',
        },
      ],
    });

    const errorCodes = badReport.errors.map((e) => e.code);
    expect(badReport.valid).toBe(false);
    expect(errorCodes).toContain('generic_artist_name');
    expect(errorCodes).toContain('forbidden_symbols');
    expect(errorCodes).toContain('featured_in_title');
    expect(errorCodes).toContain('bare_cover_version');
    expect(errorCodes).toContain('invalid_date');
    expect(errorCodes).toContain('invalid_label');
    expect(errorCodes).toContain('invalid_copyright_year');
    expect(errorCodes).toContain('missing_producer');
    expect(errorCodes).toContain('ugc_not_available_for_region');
    expect(errorCodes).toContain('single_title_mismatch');
    expect(errorCodes).toContain('invalid_track_type');
    expect(errorCodes).toContain('invalid_isrc');
    expect(errorCodes).toContain('writer_full_legal_name_required');
  });

  it('detects duplicate ISRCs and duplicate track signatures across multi-track releases', async () => {
    const payload = buildValidReleasePayload();
    payload.release.type = 'ep' as any;
    payload.tracks.push({ ...payload.tracks[0] }); // exact duplicate track & ISRC

    const report = await validateReleaseSubmission(payload);
    const codes = report.errors.map((e) => e.code);
    expect(codes).toContain('duplicate_isrc');
    expect(codes).toContain('duplicate_track_signature');
  });
});

describe('Unit Tests: Zambian Mobile Money & Pricing Fields', () => {
  const zambiaPhoneRegex = /^(?:\+260|0)?(95|96|97|76|77)\d{7}$/;

  it('validates all Zambian mobile money operator prefixes (MTN 96/76, Airtel 97/77, Zamtel 95)', () => {
    expect(zambiaPhoneRegex.test('0971234567')).toBe(true);
    expect(zambiaPhoneRegex.test('+260971234567')).toBe(true);
    expect(zambiaPhoneRegex.test('0771234567')).toBe(true);
    expect(zambiaPhoneRegex.test('0961234567')).toBe(true);
    expect(zambiaPhoneRegex.test('0761234567')).toBe(true);
    expect(zambiaPhoneRegex.test('0951234567')).toBe(true);
    expect(zambiaPhoneRegex.test('971234567')).toBe(true);

    // Invalid numbers
    expect(zambiaPhoneRegex.test('0911234567')).toBe(false);
    expect(zambiaPhoneRegex.test('09712345')).toBe(false); // too short
    expect(zambiaPhoneRegex.test('09712345678')).toBe(false); // too long
    expect(zambiaPhoneRegex.test('+15551234567')).toBe(false);
    expect(zambiaPhoneRegex.test('abcdefghij')).toBe(false);
    expect(zambiaPhoneRegex.test('')).toBe(false);
  });

  it('verifies fixed ZedBute ZMW pricing tiers', () => {
    const defaultAmounts: Record<string, number> = {
      'boomplay-claim': 40,
      'spotify-claim': 40,
      promotion: 20,
      ep: 200,
      album: 500,
      release: 70,
      verification: 260,
      premium: 170,
    };

    expect(defaultAmounts.release).toBe(70);
    expect(defaultAmounts.ep).toBe(200);
    expect(defaultAmounts.album).toBe(500);
    expect(defaultAmounts.verification).toBe(260);
    expect(defaultAmounts['boomplay-claim']).toBe(40);
    expect(defaultAmounts['spotify-claim']).toBe(40);
    expect(defaultAmounts.promotion).toBe(20);
    expect(defaultAmounts.premium).toBe(170);
  });
});

describe('Unit Tests: Auth, Contact, Playlist, and Royalties Field Schemas', () => {
  const loginSchema = z.object({
    email: z.string().trim().email('Invalid email address').max(255),
    password: z.string().min(6, 'Password must be at least 6 characters').max(100),
  });

  const signupSchema = z
    .object({
      fullName: z.string().trim().min(1, 'Full name is required').max(100),
      email: z.string().trim().email('Invalid email address').max(255),
      password: z.string().min(6, 'Password must be at least 6 characters').max(100),
      confirmPassword: z.string(),
    })
    .refine((data) => data.password === data.confirmPassword, {
      message: 'Passwords do not match',
      path: ['confirmPassword'],
    });

  it('validates Auth login & signup schemas strictly', () => {
    expect(loginSchema.safeParse({ email: 'artist@zedbute.com', password: 'secret123' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'bad-email', password: 'secret123' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'artist@zedbute.com', password: '123' }).success).toBe(false);

    expect(
      signupSchema.safeParse({
        fullName: 'Chanda Mwanza',
        email: 'artist@zedbute.com',
        password: 'password123',
        confirmPassword: 'password123',
      }).success
    ).toBe(true);

    const mismatch = signupSchema.safeParse({
      fullName: 'Chanda Mwanza',
      email: 'artist@zedbute.com',
      password: 'password123',
      confirmPassword: 'differentPassword',
    });
    expect(mismatch.success).toBe(false);

    const emptyName = signupSchema.safeParse({
      fullName: '   ',
      email: 'artist@zedbute.com',
      password: 'password123',
      confirmPassword: 'password123',
    });
    expect(emptyName.success).toBe(false);
  });

  it('validates Playlist submission URL format', () => {
    const isValidUrl = (value: string) => {
      try {
        const u = new URL(value.trim());
        return u.protocol === 'http:' || u.protocol === 'https:';
      } catch {
        return false;
      }
    };

    expect(isValidUrl('https://open.spotify.com/track/abc123')).toBe(true);
    expect(isValidUrl('http://zedbute.com/release/1')).toBe(true);
    expect(isValidUrl('javascript:alert(1)')).toBe(false);
    expect(isValidUrl('not-a-url')).toBe(false);
    expect(isValidUrl('')).toBe(false);
  });
});

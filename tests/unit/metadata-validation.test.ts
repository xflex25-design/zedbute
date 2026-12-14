import { describe, it, expect, vi } from 'vitest';
import {
  isFullLegalName,
  validateReleaseSubmission,
} from '../../server/once/validation';

describe('Unit Tests: Metadata Validation Logic (Artist Names, Track Titles, Genres)', () => {
  it('validates artist names (detects generic names, forbidden symbols, and empty inputs)', async () => {
    // Test with generic artist name "Various Artists" or "Unknown Artist"
    const reportGeneric = await validateReleaseSubmission({
      release: {
        primary_artist_name: 'Various Artists',
        title: 'Test Album',
        genre: 'Afrobeats',
        audio_language: 'en',
        release_date: '2026-12-01',
        cline_owner: 'Chanda Mwanza',
        cline_year: '2026',
        pline_owner: 'Chanda Mwanza',
        pline_year: '2026',
        cover_art_file_url: 'https://cdn.zedbute.com/cover.jpg',
        distribution_store_ids: [1, 9],
        contributors: [{ name: 'Kelvin Phiri', role: 'producer' }],
      },
      tracks: [
        {
          title: 'Track 1',
          track_type: 'original',
          explicit_flag: false,
          audio_file_url: 'https://cdn.zedbute.com/audio.wav',
          writers: [{ name: 'Chanda Mwanza', role: 'songwriter' }],
        },
      ],
    });

    expect(reportGeneric.valid).toBe(false);
    expect(reportGeneric.errors.some((e) => e.code === 'generic_artist_name' || e.code === 'various_artists_with_named_primaries')).toBe(true);

    // Test with forbidden symbols in artist name
    const reportSymbols = await validateReleaseSubmission({
      release: {
        primary_artist_name: 'Chanda Mwanza 🔥',
        title: 'Test Album',
        genre: 'Afrobeats',
        audio_language: 'en',
        release_date: '2026-12-01',
        cline_owner: 'Chanda Mwanza',
        cline_year: '2026',
        pline_owner: 'Chanda Mwanza',
        pline_year: '2026',
        cover_art_file_url: 'https://cdn.zedbute.com/cover.jpg',
        distribution_store_ids: [1, 9],
        contributors: [{ name: 'Kelvin Phiri', role: 'producer' }],
      },
      tracks: [
        {
          title: 'Track 1',
          track_type: 'original',
          explicit_flag: false,
          audio_file_url: 'https://cdn.zedbute.com/audio.wav',
          writers: [{ name: 'Chanda Mwanza', role: 'songwriter' }],
        },
      ],
    });

    expect(reportSymbols.valid).toBe(false);
    expect(reportSymbols.errors.some((e) => e.code === 'forbidden_symbols')).toBe(true);
  });

  it('validates track titles and release titles (detects placeholder titles, feat in title, forbidden symbols)', async () => {
    const reportTitle = await validateReleaseSubmission({
      release: {
        primary_artist_name: 'Chanda Mwanza',
        title: 'unknown song file.mp3',
        genre: 'Afrobeats',
        audio_language: 'en',
        release_date: '2026-12-01',
        cline_owner: 'Chanda Mwanza',
        cline_year: '2026',
        pline_owner: 'Chanda Mwanza',
        pline_year: '2026',
        cover_art_file_url: 'https://cdn.zedbute.com/cover.jpg',
        distribution_store_ids: [1, 9],
        contributors: [{ name: 'Kelvin Phiri', role: 'producer' }],
      },
      tracks: [
        {
          title: 'Song title feat. Artist 2',
          track_type: 'original',
          explicit_flag: false,
          audio_file_url: 'https://cdn.zedbute.com/audio.wav',
          writers: [{ name: 'Chanda Mwanza', role: 'songwriter' }],
        },
      ],
    });

    expect(reportTitle.valid).toBe(false);
    const codes = reportTitle.errors.map((e) => e.code);
    expect(codes).toContain('placeholder_title');
    expect(codes).toContain('featured_in_title');
  });

  it('validates genre selection and song writer legal names', async () => {
    const reportGenre = await validateReleaseSubmission({
      release: {
        primary_artist_name: 'Chanda Mwanza',
        title: 'Lusaka Sunrise',
        genre: '',
        audio_language: 'en',
        release_date: '2026-12-01',
        cline_owner: 'Chanda Mwanza',
        cline_year: '2026',
        pline_owner: 'Chanda Mwanza',
        pline_year: '2026',
        cover_art_file_url: 'https://cdn.zedbute.com/cover.jpg',
        distribution_store_ids: [1, 9],
        contributors: [{ name: 'Kelvin Phiri', role: 'producer' }],
      },
      tracks: [
        {
          title: 'Lusaka Sunrise',
          track_type: 'original',
          explicit_flag: false,
          audio_file_url: 'https://cdn.zedbute.com/audio.wav',
          writers: [{ name: 'C. M.', role: 'songwriter' }], // Invalid legal name (initials)
        },
      ],
    });

    expect(reportGenre.valid).toBe(false);
    const codes = reportGenre.errors.map((e) => e.code);
    expect(codes).toContain('required_field'); // genre missing
    expect(codes).toContain('writer_full_legal_name_required');
  });
});

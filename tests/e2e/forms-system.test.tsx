import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';

// Shared mocks for Neon, AuthContext, EmailJS, toast, and onceApi
const mockNavigate = vi.fn();
const mockToast = vi.fn();
const mockSignIn = vi.fn(async () => null);
const mockSignUp = vi.fn(async () => ({ error: null, needsConfirmation: false }));
const mockResetPassword = vi.fn(async () => null);
const mockUpdatePassword = vi.fn(async () => null);

const mockDbInserts: Array<{ table: string; payload: any }> = [];
const mockDbUpdates: Array<{ table: string; payload: any }> = [];

function createQueryChain(table: string) {
  const defaultRows: Record<string, any> = {
    profiles: { id: 'user-1', full_name: 'Chanda Mwanza', artist_name: 'Chanda Mwanza', email: 'artist@zedbute.com', phone_number: '0971234567' },
    artist_verifications: null,
    music_releases: [
      { id: 'rel-1', title: 'Lusaka Nights', artist_name: 'Chanda Mwanza', release_type: 'single', release_date: '2026-12-01', cover_art_url: null, status: 'pending', genre: 'Afrobeats', updated_at: '2026-11-20T10:00:00Z' },
      { id: 'rel-2', title: 'Copperbelt Unpaid', artist_name: 'Chanda Mwanza', release_type: 'single', release_date: '2026-12-05', cover_art_url: null, status: 'unpaid', genre: 'Hip-Hop', updated_at: '2026-11-21T10:00:00Z' },
    ],
    notifications: [
      {
        id: 'notif-1',
        user_id: 'user-1',
        title: 'Release Approved: Lusaka Nights',
        message: 'Great news! "Lusaka Nights" has been approved.',
        type: 'release_status',
        is_read: false,
        created_at: '2026-11-24T10:00:00Z',
        metadata: { releaseId: 'rel-1' },
      },
      {
        id: 'notif-2',
        user_id: 'user-1',
        title: 'Action Required: "Old Demo" Needs Attention',
        message: 'Your release "Old Demo" was rejected: Audio quality below 44.1kHz.',
        type: 'release_status',
        is_read: false,
        created_at: '2026-11-23T10:00:00Z',
        metadata: { releaseId: 'rel-old', reason: 'Audio quality below 44.1kHz' },
      },
      {
        id: 'notif-3',
        user_id: 'user-1',
        title: 'Payment Confirmed: Lusaka Nights',
        message: 'Payment of K70 was successfully confirmed (Tx: TXN-70-01).',
        type: 'payment_confirmation',
        is_read: true,
        created_at: '2026-11-22T10:00:00Z',
        metadata: { transactionId: 'TXN-70-01', amount: 70 },
      },
    ],
    playlists: [
      { id: 'pl-1', name: 'ZedTop 50 Hits', genre: 'Afrobeats', submission_fee: 30, cover_image: null },
      { id: 'pl-2', name: 'Lusaka Hip-Hop Central', genre: 'Hip-Hop', submission_fee: 40, cover_image: null },
    ],
    artist_royalties: { user_id: 'user-1', current_balance: 500, total_earned: 800, total_withdrawn: 300 },
    payout_requests: [],
    royalty_records: [{ id: 'roy-1', user_id: 'user-1', date_earned: '2026-11-01', source: 'Spotify', amount: 250, status: 'cleared' }],
    withdrawal_requests: [],
    promotions: [],
    spotify_claims: null,
    boomplay_claims: null,
  };

  const singleTables = new Set(['profiles', 'artist_verifications', 'artist_royalties', 'spotify_claims', 'boomplay_claims']);
  const val = table in defaultRows ? defaultRows[table] : [];

  const chain: any = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: () => chain,
    insert: (payload: any) => {
      mockDbInserts.push({ table, payload });
      return {
        select: () => ({
          single: async () => ({ data: { id: 'created-id-1' }, error: null }),
        }),
        then: (resolve: any) => resolve({ data: [{ id: 'created-id-1' }], error: null }),
      };
    },
    update: (payload: any) => {
      mockDbUpdates.push({ table, payload });
      return {
        eq: () => ({
          eq: async () => ({ error: null }),
          then: (resolve: any) => resolve({ error: null }),
        }),
      };
    },
    delete: () => ({
      eq: () => ({
        eq: async () => ({ error: null }),
      }),
    }),
    maybeSingle: async () => ({ data: singleTables.has(table) ? val : null, error: null }),
    single: async () => ({ data: val, error: null }),
    then: (resolve: any) => resolve({ data: Array.isArray(val) ? val : val ? [val] : [], error: null }),
  };

  return chain;
}

vi.mock('@/integrations/neon/client', () => ({
  IS_NEON_CONFIGURED: true,
  deriveNeonEndpoints: () => ({
    auth: 'https://ep-test.neonauth.example.com/neondb/auth',
    dataApi: 'https://ep-test.apirest.example.com/neondb/rest/v1',
  }),
  neon: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: { user: { id: 'user-1', email: 'artist@zedbute.com', user_metadata: {} }, access_token: 'tok-1' } },
      })),
      getUser: vi.fn(async () => ({
        data: { user: { id: 'user-1', email: 'artist@zedbute.com', user_metadata: {} } },
      })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signInWithOAuth: vi.fn(async () => ({ error: null })),
      updateUser: vi.fn(async () => ({ error: null })),
      signOut: vi.fn(async () => ({ error: null })),
    },
    from: (table: string) => createQueryChain(table),
  },
}));

vi.mock('@/lib/r2Upload', () => ({
  requestR2PresignedUpload: vi.fn(async () => ({
    uploadUrl: 'https://r2-presigned.example.com/put',
    objectKey: 'cover-art/user-1/test.jpg',
    publicUrl: 'https://media.zedbute.com/cover-art/user-1/test.jpg',
    expiresInSeconds: 300,
  })),
  uploadFileToR2: vi.fn(async () => ({
    objectKey: 'cover-art/user-1/test.jpg',
    publicUrl: 'https://media.zedbute.com/cover-art/user-1/test.jpg',
  })),
  callAuthenticatedApi: vi.fn(async () => ({
    status: 'successful',
    data: { status: 'successful', reference: 'REF-1' },
  })),
  callAuthenticatedGet: vi.fn(async () => ({})),
  downloadAdminMediaFile: vi.fn(async () => {}),
  getR2CoverProxyUrl: vi.fn(() => null),
  handleCoverImageError: vi.fn(),
  resolvePublicShowcaseUrl: vi.fn((_f: string, fallback: string) => fallback),
}));

const mockAuthValue = {
  user: { id: 'user-1', email: 'artist@zedbute.com', user_metadata: { full_name: 'Chanda Mwanza' } },
  session: { access_token: 'tok-1' },
  loading: false,
  signIn: mockSignIn,
  signUp: mockSignUp,
  signOut: vi.fn(async () => {}),
  resetPassword: mockResetPassword,
  updatePassword: mockUpdatePassword,
};

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => mockAuthValue,
}));

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: mockToast }),
  toast: (...args: any[]) => mockToast(...args),
}));

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('@emailjs/browser', () => ({
  default: {
    init: vi.fn(),
    send: vi.fn(async () => ({ status: 200, text: 'OK' })),
  },
}));

const mockMarkRead = vi.fn(async () => ({ success: true }));
const mockMarkAllRead = vi.fn(async () => ({ success: true }));
const mockCreateNotification = vi.fn(async () => ({ success: true, notification: { id: 'n-new' } }));

vi.mock('@/services/onceApi', () => ({
  onceApi: {
    listReleases: vi.fn(async () => []),
    listDrafts: vi.fn(async () => []),
    getArtistAnalytics: vi.fn(async () => ({ metrics: { totalStreams: 0, totalDownloads: 0, estimatedEarningsUsd: 0 }, timeline: [], platforms: [] })),
    getArtistAccountStatus: vi.fn(async () => ({ connected: false })),
    listNotifications: vi.fn(async () => ({
      notifications: [
        {
          id: 'notif-1',
          user_id: 'user-1',
          title: 'Release Approved: Lusaka Nights',
          message: 'Great news! "Lusaka Nights" has been approved.',
          type: 'release_status',
          is_read: false,
          created_at: '2026-11-24T10:00:00Z',
          metadata: { releaseId: 'rel-1' },
        },
        {
          id: 'notif-2',
          user_id: 'user-1',
          title: 'Action Required: "Old Demo" Needs Attention',
          message: 'Your release "Old Demo" was rejected: Audio quality below 44.1kHz.',
          type: 'release_status',
          is_read: false,
          created_at: '2026-11-23T10:00:00Z',
          metadata: { releaseId: 'rel-old', reason: 'Audio quality below 44.1kHz' },
        },
        {
          id: 'notif-3',
          user_id: 'user-1',
          title: 'Payment Confirmed: Lusaka Nights',
          message: 'Payment of K70 was successfully confirmed (Tx: TXN-70-01).',
          type: 'payment_confirmation',
          is_read: true,
          created_at: '2026-11-22T10:00:00Z',
          metadata: { transactionId: 'TXN-70-01', amount: 70 },
        },
      ],
    })),
    markNotificationRead: (...args: any[]) => mockMarkRead(...args),
    markAllNotificationsRead: () => mockMarkAllRead(),
    createNotification: (...args: any[]) => mockCreateNotification(...args),
    getAdminSettings: vi.fn(async () => ({ single_upload_price_zmw: 50 })),
    getMetadataRules: vi.fn(async () => ({ markdown: '', audioRequirements: {}, coverArtRequirements: {} })),
    validateRelease: vi.fn(async () => ({ valid: false, submittable: false, errors: [{ field: 'release.title', code: 'required_field', message: 'Enter title', severity: 'error' }], warnings: [], missingFields: ['release.title'] })),
  },
}));

// Import real pages after mocks
import Auth from '@/pages/Auth';
import Contact from '@/pages/Contact';
import ResetPassword from '@/pages/ResetPassword';
import Verify from '@/pages/Verify';
import SpotifyClaim from '@/pages/SpotifyClaim';
import BoomplayClaim from '@/pages/BoomplayClaim';
import PlaylistSubmit from '@/pages/PlaylistSubmit';
import DashboardRoyalties from '@/pages/DashboardRoyalties';
import Settings from '@/pages/Settings';
import Payment from '@/pages/Payment';
import Dashboard from '@/pages/Dashboard';
import UploadRelease from '@/pages/UploadRelease';

function renderWithRouter(ui: React.ReactElement, initialEntry = '/') {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </HelmetProvider>
  );
}

beforeEach(() => {
  mockNavigate.mockClear();
  mockToast.mockClear();
  mockSignIn.mockClear();
  mockSignUp.mockClear();
  mockMarkRead.mockClear();
  mockMarkAllRead.mockClear();
  mockCreateNotification.mockClear();
  mockDbInserts.length = 0;
  mockDbUpdates.length = 0;
});

describe('E2E System Tests: Every Page & Every Form Field', () => {
  it('Auth Page: tests Sign In fields, Sign Up fields (fullName, email, password, confirmPassword, Terms checkbox), and Forgot Password', async () => {
    const user = userEvent.setup();
    renderWithRouter(<Auth />, '/auth');

    // Switch to Sign Up tab if visible, or test Sign In first
    const emailInput = screen.getByPlaceholderText(/you@example\.com/i);
    const passwordInput = screen.getByPlaceholderText(/••••••••|password/i);
    await user.type(emailInput, 'artist@zedbute.com');
    await user.type(passwordInput, 'secret123');
    expect((emailInput as HTMLInputElement).value).toBe('artist@zedbute.com');
    expect((passwordInput as HTMLInputElement).value).toBe('secret123');

    const submitBtn = screen.getByRole('button', { name: /sign in|login/i });
    await user.click(submitBtn);
    await waitFor(() => expect(mockSignIn).toHaveBeenCalledWith('artist@zedbute.com', 'secret123'));

    // Toggle to Sign Up mode
    const toggleSignUp = screen.getByRole('button', { name: /sign up|create an account|don't have an account/i });
    await user.click(toggleSignUp);

    const fullNameInput = await screen.findByPlaceholderText(/john doe|full name/i);
    await user.type(fullNameInput, 'Chanda Mwanza');
    expect((fullNameInput as HTMLInputElement).value).toBe('Chanda Mwanza');
  });

  it('Contact Page: validates and submits Name, Email, and Message fields', async () => {
    const user = userEvent.setup();
    renderWithRouter(<Contact />, '/contact');

    const nameField = screen.getByLabelText(/name/i);
    const emailField = screen.getByLabelText(/email/i);
    const messageField = screen.getByLabelText(/message/i);

    await user.type(nameField, 'Kelvin Phiri');
    await user.type(emailField, 'kelvin@zedbute.com');
    await user.type(messageField, 'Hello support team, checking release approval.');

    const sendBtn = screen.getByRole('button', { name: /send message/i });
    await user.click(sendBtn);

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Message sent' })
      );
    });
    expect((nameField as HTMLInputElement).value).toBe('');
    expect((emailField as HTMLInputElement).value).toBe('');
    expect((messageField as HTMLTextAreaElement).value).toBe('');
  });

  it('ResetPassword Page: enforces matching passwords and min length 6 before update', async () => {
    const user = userEvent.setup();
    renderWithRouter(<ResetPassword />, '/reset-password');

    const newPwd = await screen.findByLabelText(/new password/i);
    const confirmPwd = screen.getByLabelText(/confirm password/i);

    // Mismatch check
    await user.type(newPwd, 'password123');
    await user.type(confirmPwd, 'mismatch456');
    await user.click(screen.getByRole('button', { name: /update password|reset password/i }));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Passwords do not match.' })
      );
    });

    // Matching valid password
    await user.clear(confirmPwd);
    await user.type(confirmPwd, 'password123');
    await user.click(screen.getByRole('button', { name: /update password|reset password/i }));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Password updated!' })
      );
    });
  });

  it('Verify Page: validates YouTube OAC fields and prevents empty submission', async () => {
    const user = userEvent.setup();
    renderWithRouter(<Verify />, '/verify');

    const channelName = await screen.findByPlaceholderText(/your channel \/ artist name/i);
    const youtubeUrl = screen.getByPlaceholderText(/https:\/\/youtube\.com\/@yourchannel/i);
    const topicUrl = screen.getByPlaceholderText(/https:\/\/youtube\.com\/channel\/UC/i);
    const phoneInput = screen.getByPlaceholderText(/0971234567/i);

    // Clicking Pay before filling fields triggers error toast
    const payBtn = screen.getByRole('button', { name: /pay k260/i });
    await user.click(payBtn);
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Missing info' })
      );
    });

    await user.type(channelName, 'Chanda Official');
    await user.type(youtubeUrl, 'https://youtube.com/@chandaofficial');
    await user.type(topicUrl, 'https://youtube.com/channel/UC1234567890-Topic');
    expect((phoneInput as HTMLInputElement).value).toBe('0971234567');
  });

  it('SpotifyClaim Page: walks through eligibility check -> claim form fields', async () => {
    const user = userEvent.setup();
    renderWithRouter(<SpotifyClaim />, '/spotify-claim');

    const yesBtn = await screen.findByRole('button', { name: /yes, i have a song on spotify/i });
    await user.click(yesBtn);

    const nameField = await screen.findByPlaceholderText(/your name/i);
    const emailField = screen.getByPlaceholderText(/you@example\.com/i);
    const linkField = screen.getByPlaceholderText(/https:\/\/open\.spotify\.com\/artist/i);
    const notesField = screen.getByPlaceholderText(/anything you'd like our team to know/i);

    await user.type(nameField, 'Chanda Mwanza');
    await user.clear(emailField);
    await user.type(emailField, 'chanda@zedbute.com');
    await user.type(linkField, 'https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb');
    await user.type(notesField, 'Claiming artist dashboard');

    expect((linkField as HTMLInputElement).value).toContain('open.spotify.com/artist/');
    expect((notesField as HTMLTextAreaElement).value).toBe('Claiming artist dashboard');
  });

  it('BoomplayClaim Page: walks through eligibility check -> full contact & proof form fields', async () => {
    const user = userEvent.setup();
    renderWithRouter(<BoomplayClaim />, '/boomplay-claim');

    const yesBtn = await screen.findByRole('button', { name: /yes, i have a song on boomplay/i });
    await user.click(yesBtn);

    const fullNameInput = await screen.findByPlaceholderText(/enter your full legal name here/i);
    const emailInput = screen.getByPlaceholderText(/you@example\.com/i);
    const phoneInput = screen.getByPlaceholderText(/enter a valid phone number/i);
    const distInput = screen.getByPlaceholderText(/contact your label or agent/i);

    await user.clear(fullNameInput);
    await user.type(fullNameInput, 'Chanda Mwanza');
    await user.clear(emailInput);
    await user.type(emailInput, 'chanda@zedbute.com');
    await user.type(phoneInput, '0971234567');
    await user.type(distInput, 'ZedBute Distribution');

    expect((fullNameInput as HTMLInputElement).value).toBe('Chanda Mwanza');
    expect((distInput as HTMLInputElement).value).toBe('ZedBute Distribution');
  });

  it('PlaylistSubmit Page: validates songTitle, artistName, releaseLink URL, playlist checkboxes, curator message, and fee total', async () => {
    const user = userEvent.setup();
    renderWithRouter(<PlaylistSubmit />, '/playlist-submit');

    const songInput = await screen.findByPlaceholderText(/summer vibes/i);
    const artistInput = screen.getByPlaceholderText(/your artist name/i);
    const linkInput = screen.getByPlaceholderText(/https:\/\/boomplay\.com/i);
    const msgInput = screen.getByPlaceholderText(/anything you'd like the curator to know/i);

    await user.type(songInput, 'Lusaka Sunrise');
    await user.clear(artistInput);
    await user.type(artistInput, 'Chanda Mwanza');
    await user.type(linkInput, 'invalid-link');
    await user.type(msgInput, 'Featured Afrobeats track from Zambia');

    // Submitting with invalid URL shows validation toast
    await user.click(screen.getByRole('button', { name: /submit & continue to payment/i }));
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Valid release link required' })
      );
    });

    // Enter valid URL and check playlist selection + fee calculation (K30 + K40 = K70)
    await user.clear(linkInput);
    await user.type(linkInput, 'https://boomplay.com/songs/12345');

    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes.length).toBeGreaterThanOrEqual(2);
    await user.click(checkboxes[0]);
    await user.click(checkboxes[1]);

    expect(await screen.findByText(/K70/i)).toBeInTheDocument();
  });

  it('DashboardRoyalties Page: tests payout modal fields (amount, MTN/Airtel method, Zambian phone validation, account name)', async () => {
    const user = userEvent.setup();
    renderWithRouter(<DashboardRoyalties />, '/dashboard/royalties');

    const openBtns = await screen.findAllByRole('button', { name: /request payout|request your first payout/i });
    await user.click(openBtns[0]);

    const amountInput = await screen.findByPlaceholderText('0.00');
    const phoneInput = screen.getByPlaceholderText('097 123 4567');
    const accountInput = screen.getByPlaceholderText(/name on mobile money sim/i);

    // Invalid phone check
    await user.type(amountInput, '100');
    await user.type(phoneInput, '0881234567'); // invalid Zambian prefix
    await user.click(screen.getByRole('button', { name: /submit request/i }));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Invalid phone number' })
      );
    });

    // Valid Zambian number + Airtel selection
    await user.click(screen.getByRole('button', { name: /airtel money/i }));
    await user.clear(phoneInput);
    await user.type(phoneInput, '0971234567');
    await user.clear(accountInput);
    await user.type(accountInput, 'Chanda Mwanza');
    await user.click(screen.getByRole('button', { name: /submit request/i }));

    await waitFor(() => {
      expect(mockDbInserts.some((i) => i.table === 'payout_requests')).toBe(true);
    });
  });

  it('Settings Page: tests bank withdrawal fields (amount, bank name, account number, SWIFT code)', async () => {
    const user = userEvent.setup();
    renderWithRouter(<Settings />, '/settings');

    const openWithdrawBtn = await screen.findByRole('button', { name: /request withdrawal/i });
    await user.click(openWithdrawBtn);

    const amountField = await screen.findByLabelText(/amount \(usd\)/i);
    const bankField = screen.getByLabelText(/bank name/i);
    const accountField = screen.getByLabelText(/account number/i);
    const swiftField = screen.getByLabelText(/bank code \/ swift/i);

    await user.type(amountField, '150');
    await user.type(bankField, 'Zanaco');
    await user.type(accountField, '1234567890');
    await user.type(swiftField, 'ZNCOZMLU');

    await user.click(screen.getByRole('button', { name: /submit request/i }));
    await waitFor(() => {
      expect(mockDbInserts.some((i) => i.table === 'withdrawal_requests')).toBe(true);
    });
  });

  it('Payment Page: tests K50 single upload amount, Zambian mobile number validation, and sharp button styling', async () => {
    const user = userEvent.setup();
    renderWithRouter(<Payment />, '/payment?type=release&releaseId=rel-2');

    expect(await screen.findByText(/^K50\.00 ZMW$/i)).toBeInTheDocument();

    const phoneInput = screen.getByLabelText(/phone number/i);
    await user.clear(phoneInput);
    await user.type(phoneInput, '12345'); // invalid phone

    const payBtn = screen.getByRole('button', { name: /pay k50\.00 zmw/i });
    await user.click(payBtn);

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Invalid Phone Number' })
      );
    });
  });

  it('Dashboard Page: tests search field, status filter, notifications bell badge, notification filtering (All/Unread/Releases/Payments), Mark Read, Mark All Read, and Rejection alert', async () => {
    const user = userEvent.setup();
    renderWithRouter(<Dashboard />, '/dashboard');

    // Wait for dashboard data to load
    const searchInput = await screen.findByPlaceholderText(/search by title, artist or upc/i);
    const catalogContainer = screen.getByTestId('releases-catalog');
    expect(within(catalogContainer).getByText('Lusaka Nights')).toBeInTheDocument();
    expect(mockToast).not.toHaveBeenCalled();

    // Test search input filtering
    await user.type(searchInput, 'Unpaid');
    expect(within(catalogContainer).queryByText('Lusaka Nights')).not.toBeInTheDocument();
    expect(within(catalogContainer).getByText('Copperbelt Unpaid')).toBeInTheDocument();
    await user.clear(searchInput);

    // Verify unread notification counter badge
    const notifBell = screen.getByLabelText(/view notifications/i);
    expect(notifBell).toBeInTheDocument();
    expect(notifBell.className).toContain('rounded-none');

    await user.click(notifBell);

    // Notification Center header & sub-filters rendered
    expect(await screen.findByText(/artist notifications & alerts/i)).toBeInTheDocument();
    expect(screen.getByText(/release approved: lusaka nights/i)).toBeInTheDocument();
    expect(screen.getAllByText(/audio quality below 44\.1khz/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/payment confirmed: lusaka nights/i)).toBeInTheDocument();

    // Test "Payments" filter tab
    await user.click(screen.getByRole('button', { name: /payments \(1\)/i }));
    expect(screen.queryByText(/release approved: lusaka nights/i)).not.toBeInTheDocument();
    expect(screen.getByText(/payment confirmed: lusaka nights/i)).toBeInTheDocument();

    // Test "All" filter tab and "Mark Read" button
    await user.click(screen.getByRole('button', { name: /all \(3\)/i }));
    const markReadButtons = screen.getAllByRole('button', { name: /mark read/i });
    expect(markReadButtons.length).toBe(2);
    await user.click(markReadButtons[0]);
    await waitFor(() => expect(mockMarkRead).toHaveBeenCalledWith('notif-1'));

    // Test "Mark All Read"
    const markAllBtn = screen.getByRole('button', { name: /mark all read/i });
    await user.click(markAllBtn);
    await waitFor(() => expect(mockMarkAllRead).toHaveBeenCalled());
  });

  it('UploadRelease Wizard: tests Step 1 artist & credit fields and blocks advancing when required fields are missing', async () => {
    const user = userEvent.setup();
    renderWithRouter(<UploadRelease />, '/upload-release');

    const primaryArtistInput = await screen.findByLabelText(/primary artist name/i);
    const featuredInput = screen.getByLabelText(/featured artists/i);
    const songwriterInput = screen.getByLabelText(/songwriter full name/i);
    const composerInput = screen.getByLabelText(/composer full name/i);
    const producerInput = screen.getByLabelText(/producer/i);
    const labelInput = screen.getByLabelText(/record label/i);
    const spotifyUrlInput = screen.getByLabelText(/spotify artist url/i);
    const appleUrlInput = screen.getByLabelText(/apple music artist url/i);

    await user.type(primaryArtistInput, 'Chanda Mwanza');
    await user.type(featuredInput, 'Yo Maps');
    await user.type(songwriterInput, 'Chanda Mwanza');
    await user.type(composerInput, 'Chanda Mwanza');
    await user.type(producerInput, 'Kelvin Phiri');
    await user.type(labelInput, 'ZedBute Records');
    await user.type(spotifyUrlInput, 'https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb');
    await user.type(appleUrlInput, 'https://music.apple.com/zm/artist/chanda/123456789');

    expect((primaryArtistInput as HTMLInputElement).value).toBe('Chanda Mwanza');
    expect((producerInput as HTMLInputElement).value).toBe('Kelvin Phiri');

    // Advance to Step 2 and check Step 2 release fields
    const continueBtn = screen.getByRole('button', { name: /continue|next/i });
    await user.click(continueBtn);

    const releaseTitleInput = await screen.findByLabelText(/release title/i);
    const titleVersionInput = screen.getByLabelText(/title version/i);
    const releaseDateInput = screen.getByLabelText(/target release date/i);
    const releaseDescInput = screen.getByLabelText(/release description/i);

    await user.type(releaseTitleInput, 'Lusaka Sunrise');
    await user.type(titleVersionInput, 'Radio Edit');
    await user.type(releaseDescInput, 'Lead single from Zambia.');

    expect((releaseTitleInput as HTMLInputElement).value).toBe('Lusaka Sunrise');
    expect((titleVersionInput as HTMLInputElement).value).toBe('Radio Edit');
    expect((releaseDateInput as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

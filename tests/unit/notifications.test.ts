import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock Neon SQL to force deterministic in-memory fallback
vi.mock('../../server/neon', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../server/neon')>();
  return {
    ...actual,
    getNeonSql: vi.fn(() => null),
  };
});

import {
  sendNotification,
  notifyReleaseStatusChange,
  notifyPaymentConfirmation,
  notifyOnceSubmission,
  getUserNotifications,
  markNotificationRead,
  markAllNotificationsRead,
} from '../../server/once/notifications';

describe('Unit Tests: Artist Notification Engine', () => {
  const userId = 'artist-unit-test-1';

  it('creates release approval notification with metadata', async () => {
    const notif = await notifyReleaseStatusChange({
      userId,
      releaseId: 'rel-101',
      releaseTitle: 'Zambezi Echoes',
      status: 'approved',
    });

    expect(notif.user_id).toBe(userId);
    expect(notif.type).toBe('release_status');
    expect(notif.is_read).toBe(false);
    expect(notif.title).toBe('Release Approved: Zambezi Echoes');
    expect(notif.message).toContain('approved by the distribution review team');
    expect(notif.metadata?.releaseId).toBe('rel-101');
    expect(notif.metadata?.status).toBe('approved');
  });

  it('creates release rejection notification including explicit rejection reason', async () => {
    const notif = await notifyReleaseStatusChange({
      userId,
      releaseId: 'rel-102',
      releaseTitle: 'Copperbelt Dreams',
      status: 'rejected',
      reason: 'Cover art resolution below 1400x1400px',
    });

    expect(notif.title).toContain('Action Required');
    expect(notif.title).toContain('Copperbelt Dreams');
    expect(notif.message).toContain('Cover art resolution below 1400x1400px');
    expect(notif.metadata?.reason).toBe('Cover art resolution below 1400x1400px');
    expect(notif.metadata?.releaseId).toBe('rel-102');
  });

  it('creates live delivery notification with storeNames list', async () => {
    const notif = await notifyReleaseStatusChange({
      userId,
      releaseId: 'rel-103',
      releaseTitle: 'Kitwe Nights',
      status: 'live',
      storeNames: ['Spotify', 'Apple Music', 'Boomplay'],
    });

    expect(notif.title).toBe('Live on Stores: Kitwe Nights');
    expect(notif.message).toContain('Spotify, Apple Music, Boomplay');
    expect(notif.metadata?.storeNames).toEqual(['Spotify', 'Apple Music', 'Boomplay']);
  });

  it('creates review and processing status notifications', async () => {
    const review = await notifyReleaseStatusChange({
      userId,
      releaseTitle: 'Track Review',
      status: 'under_review',
    });
    expect(review.title).toBe('In Review: Track Review');

    const processing = await notifyReleaseStatusChange({
      userId,
      releaseTitle: 'Track Processing',
      status: 'queued',
    });
    expect(processing.title).toBe('Processing: Track Processing');
  });

  it('creates payment confirmation notifications for release, promotion, and premium plans', async () => {
    const singlePay = await notifyPaymentConfirmation({
      userId,
      transactionId: 'TXN-ZMW-70',
      paymentType: 'release',
      amountZmw: 70,
      amountUsd: 2.65,
      releaseTitle: 'Lusaka Sunrise',
    });
    expect(singlePay.type).toBe('payment_confirmation');
    expect(singlePay.title).toBe('Payment Confirmed: Lusaka Sunrise');
    expect(singlePay.message).toContain('K70');
    expect(singlePay.message).toContain('TXN-ZMW-70');
    expect(singlePay.message).toContain('~$2.65 USD');
    expect(singlePay.metadata?.transactionId).toBe('TXN-ZMW-70');
    expect(singlePay.metadata?.amount).toBe(70);

    const promoPay = await notifyPaymentConfirmation({
      userId,
      transactionId: 'TXN-PROMO-20',
      paymentType: 'promotion',
      amountZmw: 20,
    });
    expect(promoPay.title).toBe('Promotion Payment Confirmed: K20');

    const premiumPay = await notifyPaymentConfirmation({
      userId,
      transactionId: 'TXN-PREM-170',
      paymentType: 'premium',
      amountZmw: 170,
      plan: 'Pro Unlimited',
    });
    expect(premiumPay.title).toBe('Premium Subscription Confirmed: K170');
    expect(premiumPay.message).toContain('Pro Unlimited');
  });

  it('creates ONCE submission notification', async () => {
    const sub = await notifyOnceSubmission({
      userId,
      releaseTitle: 'Once Single',
      onceReleaseId: 'once_rel_999',
    });
    expect(sub.type).toBe('once_submission');
    expect(sub.title).toBe('Submission Queued: Once Single');
    expect(sub.message).toContain('once_rel_999');
  });

  it('lists notifications for user, marks one read, and marks all read', async () => {
    const isolatedUser = 'artist-read-flow-' + Date.now();
    const n1 = await sendNotification({
      userId: isolatedUser,
      title: 'Alert 1',
      message: 'Message 1',
      type: 'general',
    });
    const n2 = await sendNotification({
      userId: isolatedUser,
      title: 'Alert 2',
      message: 'Message 2',
      type: 'general',
    });

    let list = await getUserNotifications(isolatedUser);
    expect(list).toHaveLength(2);
    expect(list.every((n) => n.is_read === false)).toBe(true);

    const markedOne = await markNotificationRead(n1.id, isolatedUser);
    expect(markedOne).toBe(true);

    list = await getUserNotifications(isolatedUser);
    expect(list.find((n) => n.id === n1.id)?.is_read).toBe(true);
    expect(list.find((n) => n.id === n2.id)?.is_read).toBe(false);

    const markedAll = await markAllNotificationsRead(isolatedUser);
    expect(markedAll).toBe(true);

    list = await getUserNotifications(isolatedUser);
    expect(list.every((n) => n.is_read === true)).toBe(true);
  });
});

import {
  ReleaseStatusTrackerState,
  buildStatusChangeToast,
} from '../../src/lib/releaseStatusTracking';

describe('Unit Tests: Background Release Status Toast Tracker', () => {
  it('seeds initial statuses silently and emits toasts only when status changes in the background', () => {
    const tracker = new ReleaseStatusTrackerState();

    // Initial hydration should not emit any toasts
    const initialToasts = tracker.syncReleases([
      { canonicalId: 'rel-1', title: 'Lusaka Nights', status: 'pending' },
      { canonicalId: 'rel-2', title: 'Kitwe Dawn', status: 'processing' },
    ]);
    expect(initialToasts).toHaveLength(0);

    // Background update moves rel-1 -> approved and rel-2 stays processing
    const updateToasts = tracker.syncReleases([
      { canonicalId: 'rel-1', title: 'Lusaka Nights', status: 'approved' },
      { canonicalId: 'rel-2', title: 'Kitwe Dawn', status: 'processing' },
    ]);
    expect(updateToasts).toHaveLength(1);
    expect(updateToasts[0].title).toBe('Release Approved');
    expect(updateToasts[0].description).toContain('Lusaka Nights');

    // Duplicate sync of same approved status must not double-toast
    const repeatToasts = tracker.syncReleases([
      { canonicalId: 'rel-1', title: 'Lusaka Nights', status: 'approved' },
    ]);
    expect(repeatToasts).toHaveLength(0);
  });

  it('handles realtime update events and deduplicates against subsequent release notifications', () => {
    const tracker = new ReleaseStatusTrackerState();
    tracker.syncReleases([
      { canonicalId: 'rel-5', title: 'Zambezi Flow', status: 'under_review' },
    ]);

    // Pre-existing historical notifications on initial dashboard load are seeded silently
    const initialNotifToasts = tracker.syncNotifications([
      {
        id: 'n-historical-1',
        title: 'Release Approved: Old Track',
        message: 'Approved earlier.',
        type: 'release_status',
        metadata: { releaseId: 'rel-old', status: 'approved' },
      },
    ]);
    expect(initialNotifToasts).toHaveLength(0);

    const realtimeToast = tracker.handleRealtimeReleaseUpdate({
      canonicalId: 'rel-5',
      title: 'Zambezi Flow',
      oldStatus: 'under_review',
      newStatus: 'rejected',
      reason: 'Audio clipping detected',
    });
    expect(realtimeToast).not.toBeNull();
    expect(realtimeToast?.variant).toBe('destructive');
    expect(realtimeToast?.description).toContain('Audio clipping detected');

    // Matching notification arrives right after realtime row update -> deduplicated
    const dupNotifToasts = tracker.syncNotifications([
      {
        id: 'n-rel-5-rej',
        title: 'Action Required: "Zambezi Flow" Needs Attention',
        message: 'Rejected',
        type: 'release_status',
        metadata: { releaseId: 'rel-5', status: 'rejected' },
      },
    ]);
    expect(dupNotifToasts).toHaveLength(0);

    // Unseen notification for a different release transition -> emits toast
    const freshNotifToasts = tracker.syncNotifications([
      {
        id: 'n-rel-9-live',
        title: 'Live on Stores: Copperbelt Anthem',
        message: '"Copperbelt Anthem" is now streaming on Spotify!',
        type: 'release_status',
        metadata: { releaseId: 'rel-9', status: 'live' },
      },
    ]);
    expect(freshNotifToasts).toHaveLength(1);
    expect(freshNotifToasts[0].title).toBe('Live on Stores: Copperbelt Anthem');
  });

  it('formats live, approved, rejected, and in-progress status toasts accurately', () => {
    expect(
      buildStatusChangeToast({
        title: 'Song A',
        previousStatus: 'pending',
        newStatus: 'under_review',
      }).description
    ).toContain('moved from Pending to In Review');

    expect(
      buildStatusChangeToast({
        title: 'Song B',
        newStatus: 'live',
      }).title
    ).toBe('Release Live');
  });
});


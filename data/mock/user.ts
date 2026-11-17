import {
  CoinPackage,
  CoinTransaction,
  ContinueWatchingItem,
  DailyCheckInDay,
  Notification,
  RewardHistoryEntry,
  RewardTask,
  SearchSuggestion,
  User,
  VipPlan,
  WatchHistoryItem,
  Achievement,
} from '../types';
import { avatarFor, posterFor } from '../images';

// The static drama/episode mocks were removed — content now flows from
// Payload via services/content.ts. Fixtures below that previously referenced
// DRAMAS by index use placeholder IDs; they're only used by the mock paths
// in user-data screens that haven't been wired to Supabase yet.
const PLACEHOLDER_DRAMA_IDS = ['d-01', 'd-02', 'd-03', 'd-04', 'd-05', 'd-06', 'd-07', 'd-08', 'd-09', 'd-10'];

export const MOCK_USER: User = {
  id: 'u-1',
  name: 'Jordan Rivers',
  email: 'jordan@filmx.app',
  avatarUrl: avatarFor('jordan-rivers'),
  memberSince: '2024-03-04',
  coins: 2450,
  vipStatus: 'none',
  streakDays: 6,
  totalDramasWatched: 42,
  totalEpisodesWatched: 318,
};

export const CONTINUE_WATCHING: ContinueWatchingItem[] = [
  { dramaId: 'd-03', episodeId: 'd-03-ep-12', progress: 0.62, updatedAt: new Date().toISOString() },
  { dramaId: 'd-01', episodeId: 'd-01-ep-7', progress: 0.34, updatedAt: new Date().toISOString() },
  { dramaId: 'd-05', episodeId: 'd-05-ep-21', progress: 0.81, updatedAt: new Date().toISOString() },
  { dramaId: 'd-12', episodeId: 'd-12-ep-4', progress: 0.12, updatedAt: new Date().toISOString() },
  { dramaId: 'd-16', episodeId: 'd-16-ep-30', progress: 0.47, updatedAt: new Date().toISOString() },
];

export const MY_LIST_FAVORITES = ['d-03', 'd-05', 'd-07', 'd-09', 'd-12', 'd-16', 'd-19'];
export const MY_WATCHLIST = ['d-02', 'd-10', 'd-20', 'd-22'];
export const UNLOCKED_DRAMAS = ['d-01', 'd-03'];
export const PURCHASED_EPISODES = [
  'd-01-ep-6', 'd-01-ep-7', 'd-01-ep-8',
  'd-03-ep-10', 'd-03-ep-11', 'd-03-ep-12',
  'd-05-ep-20', 'd-05-ep-21',
];

export const WATCH_HISTORY: WatchHistoryItem[] = PLACEHOLDER_DRAMA_IDS.map((id, i) => ({
  dramaId: id,
  episodeId: `${id}-ep-${i + 1}`,
  watchedAt: new Date(Date.now() - i * 86_400_000 - 3600_000).toISOString(),
  completed: i % 3 !== 0,
}));

export const COIN_PACKAGES: CoinPackage[] = [
  { id: 'pkg-1', coins: 60, bonus: 0, price: '$0.99' },
  { id: 'pkg-2', coins: 300, bonus: 20, price: '$4.99', popular: true, highlight: 'Most popular' },
  { id: 'pkg-3', coins: 680, bonus: 80, price: '$9.99' },
  { id: 'pkg-4', coins: 1480, bonus: 220, price: '$19.99', bestValue: true, highlight: 'Best value' },
  { id: 'pkg-5', coins: 3280, bonus: 600, price: '$39.99' },
  { id: 'pkg-6', coins: 6480, bonus: 1400, price: '$79.99' },
];

export const VIP_PLANS: VipPlan[] = [
  {
    id: 'vip-weekly',
    cadence: 'weekly',
    title: 'Weekly',
    price: '$4.99',
    priceSuffix: '/ week',
    perks: ['Unlock all episodes', 'HD streaming', 'Ad-free'],
  },
  {
    id: 'vip-monthly',
    cadence: 'monthly',
    title: 'Monthly',
    price: '$14.99',
    priceSuffix: '/ month',
    perks: ['Everything in Weekly', 'Early access to new episodes', 'Download for offline'],
    featured: true,
    savings: 'Save 25%',
  },
  {
    id: 'vip-annual',
    cadence: 'annual',
    title: 'Annual',
    price: '$99.99',
    priceSuffix: '/ year',
    perks: ['Everything in Monthly', 'Exclusive Originals', 'Priority support', 'VIP-only premieres'],
    savings: 'Save 44%',
  },
];

export const COIN_TRANSACTIONS: CoinTransaction[] = [
  { id: 't-1', type: 'purchase', amount: 300, label: '300 coins pack', timestamp: new Date(Date.now() - 86_400_000).toISOString() },
  { id: 't-2', type: 'spend', amount: -15, label: 'Unlock Ep 12 · Alpha of the Blood Moon', timestamp: new Date(Date.now() - 82_000_000).toISOString() },
  { id: 't-3', type: 'spend', amount: -15, label: 'Unlock Ep 7 · The Billionaire Next Door', timestamp: new Date(Date.now() - 70_000_000).toISOString() },
  { id: 't-4', type: 'reward', amount: 25, label: 'Daily check-in bonus', timestamp: new Date(Date.now() - 50_000_000).toISOString() },
  { id: 't-5', type: 'reward', amount: 50, label: 'Watched 3 ads', timestamp: new Date(Date.now() - 40_000_000).toISOString() },
  { id: 't-6', type: 'spend', amount: -15, label: 'Unlock Ep 21 · Revenge in Stilettos', timestamp: new Date(Date.now() - 20_000_000).toISOString() },
  { id: 't-7', type: 'reward', amount: 100, label: 'Invite friend bonus', timestamp: new Date(Date.now() - 5_000_000).toISOString() },
];

export const DAILY_CHECK_IN: DailyCheckInDay[] = [
  { day: 1, reward: 10, claimed: true, isToday: false },
  { day: 2, reward: 10, claimed: true, isToday: false },
  { day: 3, reward: 15, claimed: true, isToday: false },
  { day: 4, reward: 20, claimed: true, isToday: false },
  { day: 5, reward: 20, claimed: true, isToday: false },
  { day: 6, reward: 30, claimed: true, isToday: false },
  { day: 7, reward: 80, claimed: false, isToday: true },
];

export const REWARD_TASKS: RewardTask[] = [
  { id: 'rt-1', title: 'Watch an ad', description: 'Earn coins for every short ad you watch.', reward: 10, icon: 'play-circle', cta: 'Watch now' },
  { id: 'rt-2', title: 'Watch 3 episodes today', description: 'Episode progress resets every midnight.', reward: 30, icon: 'videocam', progress: 2, total: 3 },
  { id: 'rt-3', title: 'Share a drama with a friend', description: 'Share to any messenger to claim.', reward: 20, icon: 'share-social', cta: 'Share' },
  { id: 'rt-4', title: 'Add 3 dramas to My List', description: 'Curate a list and start collecting coins.', reward: 25, icon: 'heart', progress: 1, total: 3 },
  { id: 'rt-5', title: 'Complete your profile', description: 'Set a profile photo and favourite genres.', reward: 50, icon: 'person-circle', completed: false, cta: 'Complete' },
  { id: 'rt-6', title: 'Invite a friend', description: 'Both of you receive 100 coins when they sign up.', reward: 100, icon: 'people', cta: 'Invite' },
];

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'a-1', title: 'Night Owl', description: 'Watch 10 episodes after midnight.', icon: 'moon', progress: 6, total: 10, reward: 100 },
  { id: 'a-2', title: 'Marathoner', description: 'Finish 3 dramas.', icon: 'flame', progress: 3, total: 3, reward: 200, unlocked: true },
  { id: 'a-3', title: 'Social Butterfly', description: 'Share 5 dramas.', icon: 'share-social', progress: 2, total: 5, reward: 60 },
  { id: 'a-4', title: 'VIP Trial', description: 'Subscribe for any VIP plan.', icon: 'star', progress: 0, total: 1, reward: 150 },
  { id: 'a-5', title: 'Genre Explorer', description: 'Watch at least one episode from 6 genres.', icon: 'compass', progress: 4, total: 6, reward: 80 },
];

export const REWARD_HISTORY: RewardHistoryEntry[] = [
  { id: 'rh-1', label: 'Daily check-in · Day 6', amount: 30, timestamp: new Date(Date.now() - 86_400_000).toISOString(), source: 'daily' },
  { id: 'rh-2', label: 'Watched 3 ads', amount: 30, timestamp: new Date(Date.now() - 2 * 86_400_000).toISOString(), source: 'ads' },
  { id: 'rh-3', label: 'Marathoner achievement', amount: 200, timestamp: new Date(Date.now() - 3 * 86_400_000).toISOString(), source: 'achievement' },
  { id: 'rh-4', label: 'Weekend double coins promo', amount: 100, timestamp: new Date(Date.now() - 4 * 86_400_000).toISOString(), source: 'promo' },
  { id: 'rh-5', label: 'Referral · Alex J.', amount: 100, timestamp: new Date(Date.now() - 5 * 86_400_000).toISOString(), source: 'referral' },
];

export const NOTIFICATIONS: Notification[] = [
  {
    id: 'n-1',
    title: 'New episode available',
    body: 'Ep 42 of Alpha of the Blood Moon just dropped.',
    timestamp: new Date(Date.now() - 2 * 3600_000).toISOString(),
    read: false,
    type: 'new_episode',
    posterUrl: posterFor('d-03'),
  },
  {
    id: 'n-2',
    title: 'Weekend promo',
    body: 'Buy any coin pack today and get double bonus coins.',
    timestamp: new Date(Date.now() - 6 * 3600_000).toISOString(),
    read: false,
    type: 'promo',
  },
  {
    id: 'n-3',
    title: 'You earned 80 coins',
    body: 'Thanks for completing your 7-day streak. Claim your reward.',
    timestamp: new Date(Date.now() - 20 * 3600_000).toISOString(),
    read: true,
    type: 'reward',
  },
  {
    id: 'n-4',
    title: 'Welcome to Filmx',
    body: 'Tap below to pick genres you love and personalise your home feed.',
    timestamp: new Date(Date.now() - 48 * 3600_000).toISOString(),
    read: true,
    type: 'system',
  },
];

export const SEARCH_SUGGESTIONS: SearchSuggestion[] = [
  { id: 'ss-1', label: 'Billionaire romance', type: 'trending' },
  { id: 'ss-2', label: 'Werewolf alpha', type: 'trending' },
  { id: 'ss-3', label: 'Revenge', type: 'trending' },
  { id: 'ss-4', label: 'Fake marriage', type: 'popular' },
  { id: 'ss-5', label: 'Hidden baby', type: 'popular' },
  { id: 'ss-6', label: 'Mafia', type: 'popular' },
  { id: 'ss-7', label: 'The Lost Twin', type: 'recent' },
  { id: 'ss-8', label: 'Blood Moon', type: 'recent' },
];

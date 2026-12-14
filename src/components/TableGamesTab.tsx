import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bot,
  ChevronRight,
  Dices,
  Gamepad2,
  Hand,
  Pencil,
  RotateCcw,
  Sparkles,
  Trophy,
  UserCheck,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { formatLocationTitle } from '../shared/orderLogic';
import type { GameId, GameScoreEntry, ServiceLocationType } from '../shared/types';
import { apiRequest } from '../utils/api';

interface TableGamesTabProps {
  slug: string;
  tableCode: string;
  tableNumber: string;
  locationType: ServiceLocationType;
  sandboxAuthToken?: string;
  sandboxPreviewToken?: string;
}

const DICE_ADJECTIVES = [
  'Spicy',
  'Crispy',
  'Golden',
  'Ceylon',
  'Highland',
  'Tropical',
  'Bold',
  'Velvet',
];
const DICE_NOUNS = [
  'Hopper',
  'Kottu',
  'Tiger',
  'Roast',
  'Mango',
  'Brew',
  'Chef',
  'Comet',
];

function rollFunNickname(): string {
  const adj = DICE_ADJECTIVES[Math.floor(Math.random() * DICE_ADJECTIVES.length)];
  const noun = DICE_NOUNS[Math.floor(Math.random() * DICE_NOUNS.length)];
  const num = Math.floor(10 + Math.random() * 89);
  return `${adj} ${noun} ${num}`;
}

function makeGuestNickname(tableNumber: string): string {
  const code = Math.floor(100 + Math.random() * 899);
  return `${tableNumber} · G-${code}`;
}

interface StandingRow {
  tableNumber: string;
  locationType: 'table' | 'room';
  totalPoints: number;
  wins: number;
  lastPlayer: string;
}

interface LeaderboardResponse {
  standings: StandingRow[];
  recent: GameScoreEntry[];
}

type GameView = GameId | 'scoreboard';
type TttCell = 'X' | 'O' | null;

const TTT_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function checkTttWinner(board: TttCell[]): 'X' | 'O' | 'draw' | null {
  for (const [a, b, c] of TTT_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a];
    }
  }
  return board.every(Boolean) ? 'draw' : null;
}

/**
 * Dopamine-Trap Variable-Ratio Bot:
 * - Game 1 or after a loss/draw streak: "Hook / Comeback" mode (~45% smart) so the player gets early wins & near-misses.
 * - On a win streak >= 2: tightens up (~78% smart) for exciting tension while still leaving human openings.
 */
function pickBotMove(
  board: TttCell[],
  stats: { gamesPlayed: number; winStreak: number; lossOrDrawStreak: number },
): number {
  const empty = board
    .map((v, i) => (v === null ? i : -1))
    .filter((i) => i !== -1);
  if (empty.length === 0) return -1;

  // Determine smartness probability based on variable-ratio engagement curve
  let smartChance = 0.62;
  if (stats.gamesPlayed === 0 || stats.lossOrDrawStreak >= 1) {
    smartChance = 0.42; // Early hook & comeback win
  } else if (stats.winStreak >= 2) {
    smartChance = 0.80; // Escalate challenge on streaks (never 100% unbeatable)
  }

  // Always take an immediate winning move if smart roll passes (creates fair tension)
  if (Math.random() < smartChance + 0.15) {
    for (const idx of empty) {
      const copy = [...board];
      copy[idx] = 'O';
      if (checkTttWinner(copy) === 'O') return idx;
    }
  }

  // Block player's 1-move win based on smartChance (leaves occasional fun openings!)
  if (Math.random() < smartChance) {
    for (const idx of empty) {
      const copy = [...board];
      copy[idx] = 'X';
      if (checkTttWinner(copy) === 'X') return idx;
    }
  }

  // Strategic center/corner only part of the time
  if (Math.random() < smartChance) {
    if (board[4] === null) return 4;
    const corners = [0, 2, 6, 8].filter((i) => board[i] === null);
    if (corners.length > 0) return corners[Math.floor(Math.random() * corners.length)];
  }

  return empty[Math.floor(Math.random() * empty.length)];
}

function SvgMarkX() {
  return (
    <motion.svg
      initial={{ scale: 0.55, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 460, damping: 24 }}
      viewBox="0 0 48 48"
      className="w-10 h-10"
      aria-label="X"
    >
      <path
        d="M12 12 L36 36 M36 12 L12 36"
        stroke="#007AFF"
        strokeWidth="6"
        strokeLinecap="round"
        fill="none"
      />
    </motion.svg>
  );
}

function SvgMarkO() {
  return (
    <motion.svg
      initial={{ scale: 0.55, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 460, damping: 24 }}
      viewBox="0 0 48 48"
      className="w-10 h-10"
      aria-label="O"
    >
      <circle
        cx="24"
        cy="24"
        r="13"
        stroke="#9333EA"
        strokeWidth="6"
        fill="none"
      />
    </motion.svg>
  );
}

const MEMORY_EMOJIS = ['☕', '🥐', '🍛', '🥭', '🍰', '🥥'];

function createShuffledDeck() {
  const deck = [...MEMORY_EMOJIS, ...MEMORY_EMOJIS].map((emoji, idx) => ({
    id: idx,
    emoji,
    flipped: false,
    matched: false,
  }));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function TableGamesTab({
  slug,
  tableCode,
  tableNumber,
  locationType,
  sandboxAuthToken,
  sandboxPreviewToken,
}: TableGamesTabProps) {
  const isSandboxPreview = tableCode.toLowerCase() === 'preview';
  const defaultName = formatLocationTitle(locationType, tableNumber);
  const nicknameStorageKey = `tz_game_nick:${slug}:${tableNumber}`;

  const [view, setView] = useState<GameView>('tictactoe');
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem(nicknameStorageKey) ?? '';
    } catch {
      return '';
    }
  });
  const [nicknameConfirmed, setNicknameConfirmed] = useState<boolean>(() => {
    try {
      return Boolean((window.sessionStorage.getItem(nicknameStorageKey) ?? '').trim());
    } catch {
      return false;
    }
  });
  const [nicknameError, setNicknameError] = useState<string | null>(null);
  const [nicknameModalOpen, setNicknameModalOpen] = useState<boolean>(() => {
    try {
      return !Boolean((window.sessionStorage.getItem(nicknameStorageKey) ?? '').trim());
    } catch {
      return true;
    }
  });

  const [standings, setStandings] = useState<StandingRow[]>([]);
  const [recent, setRecent] = useState<GameScoreEntry[]>([]);
  const [hasPlayedThisSession, setHasPlayedThisSession] = useState(false);
  const hintKey = `tz_sb_hint_dismissed:${slug}:${tableNumber}:${playerName.trim() || 'guest'}`;
  const [hintDismissed, setHintDismissed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(hintKey) === '1';
    } catch {
      return false;
    }
  });
  const [showTapHint, setShowTapHint] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  // Tic-Tac-Toe state + Dopamine Trap stats
  const [tttMode, setTttMode] = useState<'bot' | '2p'>('bot');
  const [board, setBoard] = useState<TttCell[]>(Array(9).fill(null));
  const [turn, setTurn] = useState<'X' | 'O'>('X');
  const [tttResult, setTttResult] = useState<'X' | 'O' | 'draw' | null>(null);
  const [botStats, setBotStats] = useState({ gamesPlayed: 0, winStreak: 0, lossOrDrawStreak: 0 });

  // Memory Match state (with Memorize-first peek!)
  const [deck, setDeck] = useState(() => createShuffledDeck());
  const [memorizing, setMemorizing] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [memoryDone, setMemoryDone] = useState(false);
  const [memoryLastPts, setMemoryLastPts] = useState(0);
  const memorizeTimerRef = useRef<number | null>(null);

  // Reflex Tap state (millisecond accurate via performance.now + rAF + pointerdown)
  const [reflexPhase, setReflexPhase] = useState<'idle' | 'waiting' | 'ready' | 'done' | 'early'>('idle');
  const [reflexMs, setReflexMs] = useState<number | null>(null);
  const reflexStartRef = useRef<number>(0);
  const reflexTimerRef = useRef<number | null>(null);
  const reflexRafRef = useRef<number | null>(null);

  // Scoreboard Podium-to-Rank auto-scroll & Sticky Rank Bar
  const scoreboardListRef = useRef<HTMLDivElement | null>(null);
  const myRowRef = useRef<HTMLDivElement | null>(null);
  const [scrollLockedForPodium, setScrollLockedForPodium] = useState(false);
  const [myRowVisible, setMyRowVisible] = useState(true);

  const loadLeaderboard = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (isSandboxPreview) {
        qs.set('sandbox', '1');
        if (sandboxPreviewToken) qs.set('previewToken', sandboxPreviewToken);
      }
      const query = qs.toString() ? `?${qs.toString()}` : '';
      const res = await apiRequest<LeaderboardResponse>(
        `/api/public/games/leaderboard/${encodeURIComponent(slug)}${query}`,
        isSandboxPreview && sandboxAuthToken ? { token: sandboxAuthToken } : undefined,
      );
      setStandings(Array.isArray(res?.standings) ? res.standings : []);
      setRecent(Array.isArray(res?.recent) ? res.recent : []);
    } catch {
      // Ignore transient leaderboard errors
    }
  }, [slug, isSandboxPreview, sandboxAuthToken, sandboxPreviewToken]);

  useEffect(() => {
    void loadLeaderboard();
  }, [loadLeaderboard]);

  useEffect(() => {
    return () => {
      if (reflexTimerRef.current) window.clearTimeout(reflexTimerRef.current);
      if (reflexRafRef.current) window.cancelAnimationFrame(reflexRafRef.current);
      if (memorizeTimerRef.current) window.clearTimeout(memorizeTimerRef.current);
    };
  }, []);

  const triggerMemoryPeek = useCallback(() => {
    if (memorizeTimerRef.current) window.clearTimeout(memorizeTimerRef.current);
    setMemorizing(true);
    memorizeTimerRef.current = window.setTimeout(() => {
      setMemorizing(false);
    }, 1800);
  }, []);

  // Trigger memorize peek when switching to Memory Match for a fresh board
  useEffect(() => {
    if (view === 'memory' && nicknameConfirmed && moves === 0 && !memoryDone) {
      triggerMemoryPeek();
    }
  }, [view, nicknameConfirmed, moves, memoryDone, triggerMemoryPeek]);

  // Scoreboard Podium (#1) -> Smooth Scroll to Your Rank + Sticky Bar Observer
  useEffect(() => {
    if (view !== 'scoreboard') return;
    const listEl = scoreboardListRef.current;
    if (!listEl) return;

    const myIdx = standings.findIndex(
      (r) => r.tableNumber === tableNumber && r.locationType === locationType,
    );

    listEl.scrollTop = 0;
    if (myIdx > 0) {
      setScrollLockedForPodium(true);
      const timer = window.setTimeout(() => {
        setScrollLockedForPodium(false);
        myRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 1350);
      return () => {
        window.clearTimeout(timer);
        setScrollLockedForPodium(false);
      };
    } else {
      setScrollLockedForPodium(false);
    }
  }, [view, standings, tableNumber, locationType]);

  useEffect(() => {
    if (view !== 'scoreboard') return;
    const rootEl = scoreboardListRef.current;
    const targetEl = myRowRef.current;
    if (!rootEl || !targetEl) {
      setMyRowVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      ([entry]) => {
        setMyRowVisible(entry.isIntersecting);
      },
      { root: rootEl, threshold: 0.45 },
    );
    obs.observe(targetEl);
    return () => obs.disconnect();
  }, [view, standings, tableNumber, locationType]);

  const confirmNickname = (nameToSave: string) => {
    const clean = nameToSave.trim().slice(0, 24);
    if (!clean) {
      setNicknameError('Enter a nickname, roll the dice, or tap Play as Guest.');
      return;
    }
    setPlayerName(clean);
    setNicknameConfirmed(true);
    setNicknameModalOpen(false);
    setNicknameError(null);
    try {
      window.sessionStorage.setItem(nicknameStorageKey, clean);
      const nextHintKey = `tz_sb_hint_dismissed:${slug}:${tableNumber}:${clean}`;
      setHintDismissed(window.sessionStorage.getItem(nextHintKey) === '1');
    } catch {
      // ignore
    }
  };

  const submitScore = async (gameId: GameId, points: number, detail: string) => {
    setHasPlayedThisSession(true);
    if (points === 0) return;
    try {
      await apiRequest('/api/public/games/score', {
        method: 'POST',
        token: isSandboxPreview ? sandboxAuthToken : undefined,
        body: {
          slug,
          tableCode,
          gameId,
          playerName: playerName.trim() || defaultName,
          points,
          detail,
          ...(isSandboxPreview && sandboxPreviewToken ? { previewToken: sandboxPreviewToken } : {}),
          ...(isSandboxPreview ? { locationType } : {}),
        },
      });
      const sign = points > 0 ? `+${points}` : `${points}`;
      setToast({
        ok: points > 0,
        text: `${sign} pts ${points > 0 ? 'added' : 'deducted'} · ${playerName.trim() || defaultName}`,
      });
      window.setTimeout(() => setToast(null), 2600);
      await loadLeaderboard();
    } catch (err) {
      setToast({
        ok: false,
        text: err instanceof Error ? err.message : 'Could not save score to scoreboard.',
      });
      window.setTimeout(() => setToast(null), 3200);
    }
  };

  // Tic-Tac-Toe handlers
  const resetTtt = () => {
    setBoard(Array(9).fill(null));
    setTurn('X');
    setTttResult(null);
  };

  const handleTttCell = (idx: number) => {
    if (!nicknameConfirmed) {
      setNicknameModalOpen(true);
      return;
    }
    if (board[idx] || tttResult) return;
    const next = [...board];
    next[idx] = turn;
    const win = checkTttWinner(next);
    setBoard(next);

    if (win) {
      setTttResult(win);
      if (win === 'X') {
        const nextStreak = botStats.winStreak + 1;
        const bonus = tttMode === 'bot' ? Math.min(10, (nextStreak - 1) * 2) : 0;
        const pts = 10 + bonus;
        if (tttMode === 'bot') {
          setBotStats((s) => ({
            gamesPlayed: s.gamesPlayed + 1,
            winStreak: s.winStreak + 1,
            lossOrDrawStreak: 0,
          }));
        }
        void submitScore(
          'tictactoe',
          pts,
          tttMode === 'bot'
            ? nextStreak > 1
              ? `Beat Bot (${nextStreak}x streak)`
              : 'Beat Bot'
            : '2P Win',
        );
      } else if (win === 'O' && tttMode === '2p') {
        void submitScore('tictactoe', 10, 'Tablemate O Win');
      } else if (win === 'draw') {
        if (tttMode === 'bot') {
          setBotStats((s) => ({
            gamesPlayed: s.gamesPlayed + 1,
            winStreak: 0,
            lossOrDrawStreak: s.lossOrDrawStreak + 1,
          }));
        }
        void submitScore('tictactoe', 2, 'Draw');
      }
      return;
    }

    if (tttMode === 'bot' && turn === 'X') {
      const botIdx = pickBotMove(next, botStats);
      if (botIdx !== -1) {
        next[botIdx] = 'O';
        const botWin = checkTttWinner(next);
        setBoard([...next]);
        if (botWin) {
          setTttResult(botWin);
          if (botWin === 'O') {
            setBotStats((s) => ({
              gamesPlayed: s.gamesPlayed + 1,
              winStreak: 0,
              lossOrDrawStreak: s.lossOrDrawStreak + 1,
            }));
            void submitScore('tictactoe', -5, 'Lost to Bot');
          } else if (botWin === 'draw') {
            setBotStats((s) => ({
              gamesPlayed: s.gamesPlayed + 1,
              winStreak: 0,
              lossOrDrawStreak: s.lossOrDrawStreak + 1,
            }));
            void submitScore('tictactoe', 2, 'Draw');
          }
          return;
        }
      }
      setTurn('X');
    } else {
      setTurn(turn === 'X' ? 'O' : 'X');
    }
  };

  // Memory Match handlers
  const resetMemory = () => {
    setDeck(createShuffledDeck());
    setSelectedIdx([]);
    setMoves(0);
    setMemoryDone(false);
    triggerMemoryPeek();
  };

  const handleFlipCard = (idx: number) => {
    if (!nicknameConfirmed) {
      setNicknameModalOpen(true);
      return;
    }
    if (memorizing || memoryDone || selectedIdx.length >= 2) return;
    const card = deck[idx];
    if (card.flipped || card.matched) return;

    const flippedDeck = deck.map((c, i) => (i === idx ? { ...c, flipped: true } : c));
    const nextSel = [...selectedIdx, idx];
    setDeck(flippedDeck);
    setSelectedIdx(nextSel);

    if (nextSel.length === 2) {
      const nextMoves = moves + 1;
      setMoves(nextMoves);
      const [a, b] = nextSel;
      if (flippedDeck[a].emoji === flippedDeck[b].emoji) {
        const matchedDeck = flippedDeck.map((c, i) =>
          i === a || i === b ? { ...c, matched: true } : c,
        );
        setDeck(matchedDeck);
        setSelectedIdx([]);
        if (matchedDeck.every((c) => c.matched)) {
          setMemoryDone(true);
          const pts = nextMoves <= 8 ? 20 : nextMoves <= 11 ? 15 : 10;
          setMemoryLastPts(pts);
          void submitScore('memory', pts, `${nextMoves} moves`);
        }
      } else {
        window.setTimeout(() => {
          setDeck((cur) =>
            cur.map((c, i) => (i === a || i === b ? { ...c, flipped: false } : c)),
          );
          setSelectedIdx([]);
        }, 650);
      }
    }
  };

  // Reflex Tap handlers (true millisecond precision via rAF + performance.now + pointerdown)
  const startReflex = () => {
    if (!nicknameConfirmed) {
      setNicknameModalOpen(true);
      return;
    }
    if (reflexTimerRef.current) window.clearTimeout(reflexTimerRef.current);
    if (reflexRafRef.current) window.cancelAnimationFrame(reflexRafRef.current);
    setReflexMs(null);
    setReflexPhase('waiting');
    const delay = 1200 + Math.floor(Math.random() * 2300);
    reflexTimerRef.current = window.setTimeout(() => {
      reflexRafRef.current = window.requestAnimationFrame(() => {
        reflexStartRef.current = performance.now();
        setReflexPhase('ready');
      });
    }, delay);
  };

  const tapReflexPad = () => {
    if (reflexPhase === 'idle' || reflexPhase === 'done' || reflexPhase === 'early') {
      startReflex();
      return;
    }
    if (reflexPhase === 'waiting') {
      if (reflexTimerRef.current) window.clearTimeout(reflexTimerRef.current);
      if (reflexRafRef.current) window.cancelAnimationFrame(reflexRafRef.current);
      setReflexPhase('early');
      void submitScore('reflex', -2, 'False start');
      return;
    }
    if (reflexPhase === 'ready') {
      const elapsed = Math.max(1, Math.round(performance.now() - reflexStartRef.current));
      setReflexMs(elapsed);
      setReflexPhase('done');
      const pts = elapsed < 250 ? 15 : elapsed < 350 ? 10 : elapsed < 500 ? 5 : 2;
      void submitScore('reflex', pts, `${elapsed} ms`);
    }
  };

  const myStandingIdx = standings.findIndex(
    (r) => r.tableNumber === tableNumber && r.locationType === locationType,
  );
  const myStanding = myStandingIdx >= 0 ? standings[myStandingIdx] : null;

  const openFullScoreboard = () => {
    setShowTapHint(false);
    setHintDismissed(true);
    try {
      window.sessionStorage.setItem(hintKey, '1');
    } catch {
      // ignore
    }
    setView('scoreboard');
  };

  // Periodic "Tap to view all" hint: shows 2s, hides 18s, repeats until clicked once per guest/player
  useEffect(() => {
    if (!hasPlayedThisSession || hintDismissed || view === 'scoreboard') {
      setShowTapHint(false);
      return;
    }
    let hideTimer: number | null = null;
    let loopTimer: number | null = null;
    const runCycle = () => {
      setShowTapHint(true);
      hideTimer = window.setTimeout(() => {
        setShowTapHint(false);
        loopTimer = window.setTimeout(runCycle, 18000);
      }, 2200);
    };
    runCycle();
    return () => {
      if (hideTimer) window.clearTimeout(hideTimer);
      if (loopTimer) window.clearTimeout(loopTimer);
    };
  }, [hasPlayedThisSession, hintDismissed, view]);

  return (
    <div className="space-y-4">
      {/* Player Name + Game Switcher */}
      <div className="bg-white rounded-[22px] ios-shadow-card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-full bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
              <Gamepad2 className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-[15px] font-bold text-black">Table Games &amp; Leaderboard</h2>
              <p className="text-[11px] text-[#3C3C43]/65">
                Win for +pts · Lose deducts pts (0 min)
              </p>
            </div>
          </div>

          {nicknameConfirmed ? (
            <button
              type="button"
              onClick={() => setNicknameModalOpen(true)}
              className="h-9 px-3.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black inline-flex items-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-auto"
              title="Change player nickname"
            >
              <UserCheck className="w-3.5 h-3.5 text-[#34C759]" />
              <span className="max-w-[140px] truncate">{playerName}</span>
              <Pencil className="w-3 h-3 opacity-55" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setNicknameModalOpen(true)}
              className="h-9 px-3.5 rounded-full bg-[#007AFF]/12 hover:bg-[#007AFF]/20 text-[#007AFF] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-auto"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Set Nickname</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(
            [
              { id: 'tictactoe', label: 'Tic-Tac-Toe' },
              { id: 'memory', label: 'Memory Match' },
              { id: 'reflex', label: 'Quick Reflex' },
              { id: 'scoreboard', label: `Scoreboard (${standings.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                if (tab.id === 'scoreboard') {
                  openFullScoreboard();
                } else {
                  setView(tab.id);
                  if (!nicknameConfirmed) setNicknameModalOpen(true);
                }
              }}
              className={`h-8 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ios-press ${
                view === tab.id
                  ? 'bg-black text-white'
                  : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {toast && (
          <div
            className={`px-3.5 py-2 rounded-full text-xs font-bold text-center ${
              toast.ok
                ? 'bg-[#34C759]/15 text-[#15803D]'
                : 'bg-[#FF3B30]/12 text-[#FF3B30]'
            }`}
          >
            {toast.text}
          </div>
        )}
      </div>

      {/* GAME 1: TIC-TAC-TOE */}
      {view === 'tictactoe' && (
        <div className="bg-white rounded-[22px] ios-shadow-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex p-1 rounded-full bg-[#F2F2F7]">
              <button
                type="button"
                onClick={() => {
                  setTttMode('bot');
                  resetTtt();
                }}
                className={`h-7 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  tttMode === 'bot' ? 'bg-white text-black shadow-xs' : 'text-[#3C3C43]'
                }`}
              >
                <Bot className="w-3.5 h-3.5" />
                vs Bot
              </button>
              <button
                type="button"
                onClick={() => {
                  setTttMode('2p');
                  resetTtt();
                }}
                className={`h-7 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  tttMode === '2p' ? 'bg-white text-black shadow-xs' : 'text-[#3C3C43]'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                2P Tablemates
              </button>
            </div>

            <button
              type="button"
              onClick={resetTtt}
              className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black inline-flex items-center gap-1 cursor-pointer ios-press"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>

          <div className="text-center text-xs font-semibold text-[#3C3C43]">
            {tttResult === 'draw'
              ? 'Draw (+2 pts) · Rematch!'
              : tttResult === 'X'
                ? 'You win! (+10 pts)'
                : tttResult === 'O'
                  ? tttMode === 'bot'
                    ? 'Bot wins (-5 pts) · Rematch!'
                    : 'Player O wins! (+10 pts)'
                  : tttMode === 'bot'
                    ? botStats.winStreak >= 1
                      ? `Your turn (X) · 🔥 ${botStats.winStreak}x Streak`
                      : 'Your turn (X) · Win +10 / Draw +2 / Lose -5'
                    : `Player ${turn}'s turn`}
          </div>

          <div className="relative max-w-[260px] mx-auto">
            <div className="grid grid-cols-3 gap-2.5">
              {board.map((cell, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleTttCell(idx)}
                  className="aspect-square rounded-2xl bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center cursor-pointer ios-press"
                >
                  {cell === 'X' ? <SvgMarkX /> : cell === 'O' ? <SvgMarkO /> : null}
                </button>
              ))}
            </div>

            <AnimatePresence>
              {tttResult && (
                <motion.button
                  type="button"
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={resetTtt}
                  className="absolute inset-0 rounded-2xl bg-white/82 backdrop-blur-[3px] border border-black/10 flex flex-col items-center justify-center gap-1.5 cursor-pointer shadow-lg"
                >
                  <span
                    className={`text-sm font-extrabold ${
                      tttResult === 'X'
                        ? 'text-[#15803D]'
                        : tttResult === 'draw'
                          ? 'text-[#007AFF]'
                          : tttMode === 'bot'
                            ? 'text-[#FF3B30]'
                            : 'text-[#9333EA]'
                    }`}
                  >
                    {tttResult === 'draw'
                      ? 'Draw · +2 pts'
                      : tttResult === 'X'
                        ? 'You Win! +10 pts'
                        : tttMode === 'bot'
                          ? 'Bot Wins · -5 pts'
                          : 'Player O Wins! +10 pts'}
                  </span>
                  <span className="h-9 px-4 rounded-full bg-white/75 hover:bg-white/90 border border-black/10 text-[#3C3C43] text-xs font-semibold inline-flex items-center gap-1.5 backdrop-blur-md shadow-xs">
                    <RotateCcw className="w-3.5 h-3.5" />
                    Tap to Restart
                  </span>
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}

      {/* GAME 2: MEMORY MATCH */}
      {view === 'memory' && (
        <div className="bg-white rounded-[22px] ios-shadow-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#3C3C43] tabular-nums">
              {memorizing ? (
                <span className="text-[#007AFF] font-bold">Memorize the cards!</span>
              ) : (
                <>
                  Moves: <strong className="text-black">{moves}</strong>{' '}
                  {memoryDone ? '· Completed!' : '· Match all 6 pairs'}
                </>
              )}
            </span>
            <button
              type="button"
              onClick={resetMemory}
              className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black inline-flex items-center gap-1 cursor-pointer ios-press"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              New Game
            </button>
          </div>

          <div className="relative max-w-[320px] mx-auto">
            <div className="grid grid-cols-4 gap-2.5">
              {deck.map((card, idx) => {
                const revealed = memorizing || card.flipped || card.matched;
                return (
                  <button
                    key={card.id}
                    type="button"
                    disabled={memorizing}
                    onClick={() => handleFlipCard(idx)}
                    className={`aspect-square rounded-2xl text-2xl font-bold flex items-center justify-center transition-all cursor-pointer ios-press ${
                      card.matched
                        ? 'bg-[#34C759]/15 border border-[#34C759]/35'
                        : revealed
                          ? 'bg-white border-2 border-[#007AFF]'
                          : 'bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#3C3C43]/35'
                    }`}
                  >
                    {revealed ? card.emoji : '?'}
                  </button>
                );
              })}
            </div>

            <AnimatePresence>
              {memoryDone && (
                <motion.button
                  type="button"
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={resetMemory}
                  className="absolute inset-0 rounded-2xl bg-white/85 backdrop-blur-[3px] border border-black/10 flex flex-col items-center justify-center gap-1.5 cursor-pointer shadow-lg"
                >
                  <span className="text-sm font-extrabold text-[#15803D]">
                    Matched in {moves} moves · +{memoryLastPts} pts!
                  </span>
                  <span className="h-9 px-4 rounded-full bg-white/75 hover:bg-white/90 border border-black/10 text-[#3C3C43] text-xs font-semibold inline-flex items-center gap-1.5 backdrop-blur-md shadow-xs">
                    <RotateCcw className="w-3.5 h-3.5" />
                    Tap to Restart
                  </span>
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}

      {/* GAME 3: QUICK REFLEX */}
      {view === 'reflex' && (
        <div className="bg-white rounded-[22px] ios-shadow-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#3C3C43] inline-flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-[#FF9500]" />
              &lt;250ms: +15 · Early tap: -2 pts
            </span>
            {reflexMs !== null && (
              <span className="text-sm font-extrabold text-[#007AFF] tabular-nums">
                {reflexMs} ms
              </span>
            )}
          </div>

          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              tapReflexPad();
            }}
            className={`w-full h-40 rounded-2xl text-base font-extrabold transition-colors cursor-pointer select-none touch-manipulation ${
              reflexPhase === 'ready'
                ? 'bg-[#34C759] text-white'
                : reflexPhase === 'waiting'
                  ? 'bg-[#FF3B30] text-white'
                  : reflexPhase === 'early'
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-[#F2F2F7] text-black hover:bg-[#E5E5EA]'
            }`}
          >
            {reflexPhase === 'idle' && 'Tap to Start Reflex Test'}
            {reflexPhase === 'waiting' && 'Wait for Green...'}
            {reflexPhase === 'ready' && 'TAP NOW!'}
            {reflexPhase === 'early' && 'Too early (-2 pts)! Tap to retry'}
            {reflexPhase === 'done' && `${reflexMs} ms — Tap to Play Again`}
          </button>
        </div>
      )}

      {/* MINI "YOUR PLACE" BAR UNDER GAMES (hidden until first play; tap opens full Scoreboard) */}
      {view !== 'scoreboard' && hasPlayedThisSession && myStanding && (
        <div className="relative">
          <button
            type="button"
            onClick={openFullScoreboard}
            className="w-full bg-white rounded-[20px] ios-shadow-card px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#F9F9FB] transition-colors cursor-pointer ios-press text-left"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-7 h-7 rounded-full bg-[#FF9500]/15 text-[#B45309] text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                #{myStandingIdx + 1}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold text-black flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-[#FF9500] shrink-0" />
                  <span className="truncate">{defaultName}</span>
                  <span className="px-1.5 py-0.5 rounded-full bg-black text-white text-[9px] font-bold">
                    YOU
                  </span>
                </div>
                <div className="text-[11px] text-[#3C3C43]/65 truncate">
                  {myStanding.wins} {myStanding.wins === 1 ? 'win' : 'wins'} · Tap for full scoreboard
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-xs font-extrabold text-black tabular-nums">
                {myStanding.totalPoints} pts
              </span>
              <ChevronRight className="w-4 h-4 text-[#8E8E93]" />
            </div>
          </button>

          {/* Full-Card Periodic Tap Hint Overlay (2s on, 18s off, stops once clicked) */}
          <AnimatePresence>
            {showTapHint && (
              <motion.button
                type="button"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22 }}
                onClick={openFullScoreboard}
                className="absolute inset-0 rounded-[20px] bg-white/80 backdrop-blur-[3px] border border-black/8 flex items-center justify-center cursor-pointer ios-press"
              >
                <span className="h-9 px-4 rounded-full bg-white/75 hover:bg-white/90 border border-black/10 text-[#3C3C43] text-xs font-semibold inline-flex items-center gap-1.5 backdrop-blur-md shadow-xs">
                  <Hand className="w-3.5 h-3.5 text-[#3C3C43]" />
                  <span>Tap to view scoreboard</span>
                </span>
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* FULL SCOREBOARD TAB (Podium #1 -> Smooth Scroll to Your Rank + Sticky Rank Bar) */}
      {view === 'scoreboard' && (
        <div className="bg-white rounded-[22px] ios-shadow-card p-5 space-y-3 relative">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-black inline-flex items-center gap-1.5">
              <Trophy className="w-4 h-4 text-[#FF9500]" />
              Live Table &amp; Room Scoreboard
            </h3>
            <span className="text-[11px] text-[#3C3C43]/65">
              {scrollLockedForPodium ? '1st Place...' : `${standings.length} ranked`}
            </span>
          </div>

          {standings.length === 0 ? (
            <p className="text-xs text-[#3C3C43]/65 py-4 text-center">
              No scores yet — play a quick round to put {defaultName} on top!
            </p>
          ) : (
            <div className="relative">
              <div
                ref={scoreboardListRef}
                className={`max-h-72 divide-y divide-black/6 pr-1 ${
                  scrollLockedForPodium ? 'overflow-hidden' : 'overflow-y-auto'
                }`}
              >
                {standings.map((row, idx) => {
                  const isMe = row.tableNumber === tableNumber && row.locationType === locationType;
                  const isRoom = row.locationType === 'room';
                  return (
                    <div
                      key={`${row.locationType}:${row.tableNumber}`}
                      ref={isMe ? myRowRef : undefined}
                      className={`py-2.5 px-2 rounded-xl flex items-center justify-between gap-3 ${
                        isMe ? 'bg-[#007AFF]/8 font-bold' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums ${
                            idx === 0
                              ? 'bg-[#FF9500] text-white'
                              : 'bg-[#F2F2F7] text-black'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-black flex items-center gap-1.5">
                            <span className={isRoom ? 'text-[#9333EA]' : 'text-[#007AFF]'}>
                              {formatLocationTitle(row.locationType, row.tableNumber)}
                            </span>
                            {isMe && (
                              <span className="px-1.5 py-0.5 rounded-full bg-black text-white text-[9px] font-bold">
                                YOU
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#3C3C43]/65 truncate">
                            {row.wins} {row.wins === 1 ? 'win' : 'wins'} · Last: {row.lastPlayer}
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-extrabold text-black tabular-nums shrink-0">
                        {row.totalPoints} pts
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Sticky "Your Place" Bar (hidden automatically when your row is visible) */}
              {myStanding && !myRowVisible && (
                <button
                  type="button"
                  onClick={() =>
                    myRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                  }
                  className="mt-2 w-full px-3.5 py-2 rounded-xl bg-black text-white text-xs font-bold flex items-center justify-between gap-2 shadow-lg cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <span className="px-1.5 py-0.5 rounded-full bg-[#007AFF] text-[10px] tabular-nums">
                      #{myStandingIdx + 1}
                    </span>
                    <span className="truncate">{defaultName} (You)</span>
                  </span>
                  <span className="tabular-nums shrink-0">{myStanding.totalPoints} pts</span>
                </button>
              )}
            </div>
          )}

          {recent.length > 0 && (
            <div className="pt-2 border-t border-black/6 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#3C3C43]/60">
                Recent Rounds
              </div>
              {recent.slice(0, 5).map((r) => (
                <div key={r.id} className="flex items-center justify-between text-xs text-[#3C3C43]">
                  <span className="truncate">
                    <strong className="text-black">{r.playerName}</strong> ({r.gameId}
                    {r.detail ? ` · ${r.detail}` : ''})
                  </span>
                  <span
                    className={`font-bold tabular-nums shrink-0 ${
                      r.points >= 0 ? 'text-[#15803D]' : 'text-[#FF3B30]'
                    }`}
                  >
                    {r.points >= 0 ? `+${r.points}` : r.points}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Centered Nickname Popup Over Table Games Sheet */}
      <AnimatePresence>
        {nicknameModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            role="dialog"
            aria-modal="true"
            aria-label="Player Nickname"
            className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => {
              if (nicknameConfirmed) setNicknameModalOpen(false);
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 8 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-[24px] bg-white border border-black/10 shadow-2xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-black">Player Nickname</h3>
                    <p className="text-xs text-[#3C3C43]/75">Pick a name to start playing.</p>
                  </div>
                </div>
                {nicknameConfirmed && (
                  <button
                    type="button"
                    onClick={() => setNicknameModalOpen(false)}
                    aria-label="Close"
                    className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center text-black cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={24}
                  value={playerName}
                  onChange={(e) => {
                    setPlayerName(e.target.value);
                    setNicknameError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      confirmNickname(playerName);
                    }
                  }}
                  placeholder="Enter nickname"
                  className="flex-1 min-w-0 h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/8 text-sm font-semibold text-black placeholder:text-[#3C3C43]/45 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const rolled = rollFunNickname();
                    setPlayerName(rolled);
                    setNicknameError(null);
                  }}
                  title="Roll a random cool nickname"
                  className="h-10 px-3.5 rounded-xl bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 ios-press"
                >
                  <Dices className="w-4 h-4 text-[#007AFF]" />
                  <span>Roll</span>
                </button>
              </div>

              {nicknameError && (
                <p className="text-xs font-semibold text-[#FF3B30]">{nicknameError}</p>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => confirmNickname(playerName)}
                  className="w-full sm:flex-1 h-11 shrink-0 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-bold cursor-pointer ios-press"
                >
                  Start Playing
                </button>
                <button
                  type="button"
                  onClick={() => confirmNickname(makeGuestNickname(tableNumber))}
                  className="w-full sm:w-auto h-11 shrink-0 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#3C3C43] text-xs font-semibold cursor-pointer ios-press"
                >
                  Play as Guest ({tableNumber})
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

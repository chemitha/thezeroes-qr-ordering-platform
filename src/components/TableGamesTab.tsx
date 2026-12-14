import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bot, Dices, Gamepad2, Pencil, RotateCcw, Sparkles, Trophy, UserCheck, Users, X, Zap } from 'lucide-react';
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

function pickBotMove(board: TttCell[]): number {
  const empty = board
    .map((v, i) => (v === null ? i : -1))
    .filter((i) => i !== -1);
  if (empty.length === 0) return -1;

  // Win if possible
  for (const idx of empty) {
    const copy = [...board];
    copy[idx] = 'O';
    if (checkTttWinner(copy) === 'O') return idx;
  }
  // Block X if needed
  for (const idx of empty) {
    const copy = [...board];
    copy[idx] = 'X';
    if (checkTttWinner(copy) === 'X') return idx;
  }
  if (board[4] === null) return 4;
  const corners = [0, 2, 6, 8].filter((i) => board[i] === null);
  if (corners.length > 0) return corners[Math.floor(Math.random() * corners.length)];
  return empty[Math.floor(Math.random() * empty.length)];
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
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  // Tic-Tac-Toe state
  const [tttMode, setTttMode] = useState<'bot' | '2p'>('bot');
  const [board, setBoard] = useState<TttCell[]>(Array(9).fill(null));
  const [turn, setTurn] = useState<'X' | 'O'>('X');
  const [tttResult, setTttResult] = useState<'X' | 'O' | 'draw' | null>(null);

  // Memory Match state
  const [deck, setDeck] = useState(() => createShuffledDeck());
  const [selectedIdx, setSelectedIdx] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [memoryDone, setMemoryDone] = useState(false);

  // Reflex Tap state
  const [reflexPhase, setReflexPhase] = useState<'idle' | 'waiting' | 'ready' | 'done' | 'early'>('idle');
  const [reflexMs, setReflexMs] = useState<number | null>(null);
  const reflexStartRef = useRef<number>(0);
  const reflexTimerRef = useRef<number | null>(null);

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
    };
  }, []);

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
    } catch {
      // ignore
    }
  };

  const submitScore = async (gameId: GameId, points: number, detail: string) => {
    if (points <= 0) return;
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
      setToast({ ok: true, text: `+${points} pts added for ${playerName.trim() || defaultName}!` });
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
    if (board[idx] || tttResult) return;
    const next = [...board];
    next[idx] = turn;
    const win = checkTttWinner(next);
    setBoard(next);

    if (win) {
      setTttResult(win);
      if (win === 'X') {
        void submitScore('tictactoe', 10, tttMode === 'bot' ? 'Beat Bot' : '2P Win');
      } else if (win === 'O' && tttMode === '2p') {
        void submitScore('tictactoe', 10, 'Tablemate O Win');
      }
      return;
    }

    if (tttMode === 'bot' && turn === 'X') {
      const botIdx = pickBotMove(next);
      if (botIdx !== -1) {
        next[botIdx] = 'O';
        const botWin = checkTttWinner(next);
        setBoard([...next]);
        if (botWin) {
          setTttResult(botWin);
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
  };

  const handleFlipCard = (idx: number) => {
    if (memoryDone || selectedIdx.length >= 2) return;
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
          const pts = nextMoves <= 8 ? 20 : nextMoves <= 12 ? 15 : 10;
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

  // Reflex Tap handlers
  const startReflex = () => {
    if (reflexTimerRef.current) window.clearTimeout(reflexTimerRef.current);
    setReflexMs(null);
    setReflexPhase('waiting');
    const delay = 1200 + Math.floor(Math.random() * 2300);
    reflexTimerRef.current = window.setTimeout(() => {
      reflexStartRef.current = performance.now();
      setReflexPhase('ready');
    }, delay);
  };

  const tapReflexPad = () => {
    if (reflexPhase === 'idle' || reflexPhase === 'done' || reflexPhase === 'early') {
      startReflex();
      return;
    }
    if (reflexPhase === 'waiting') {
      if (reflexTimerRef.current) window.clearTimeout(reflexTimerRef.current);
      setReflexPhase('early');
      return;
    }
    if (reflexPhase === 'ready') {
      const elapsed = Math.round(performance.now() - reflexStartRef.current);
      setReflexMs(elapsed);
      setReflexPhase('done');
      const pts = elapsed < 280 ? 15 : elapsed < 450 ? 10 : 5;
      void submitScore('reflex', pts, `${elapsed}ms`);
    }
  };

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
                Play solo, pass-and-play with tablemates, or climb the {defaultName} score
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
                setView(tab.id);
                if (tab.id !== 'scoreboard' && !nicknameConfirmed) {
                  setNicknameModalOpen(true);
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
              ? "It's a draw! Rematch?"
              : tttResult
                ? `${tttResult} wins! (+10 pts)`
                : tttMode === 'bot'
                  ? 'Your turn (X) — Win for +10 pts'
                  : `Player ${turn}'s turn`}
          </div>

          <div className="grid grid-cols-3 gap-2.5 max-w-[260px] mx-auto">
            {board.map((cell, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleTttCell(idx)}
                className="aspect-square rounded-2xl bg-[#F2F2F7] hover:bg-[#E5E5EA] text-3xl font-extrabold flex items-center justify-center cursor-pointer ios-press"
              >
                <span className={cell === 'X' ? 'text-[#007AFF]' : 'text-[#9333EA]'}>
                  {cell}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* GAME 2: MEMORY MATCH */}
      {view === 'memory' && (
        <div className="bg-white rounded-[22px] ios-shadow-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#3C3C43] tabular-nums">
              Moves: <strong className="text-black">{moves}</strong>{' '}
              {memoryDone ? '· Completed!' : '· Match all 6 pairs'}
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

          <div className="grid grid-cols-4 gap-2.5 max-w-[320px] mx-auto">
            {deck.map((card, idx) => {
              const revealed = card.flipped || card.matched;
              return (
                <button
                  key={card.id}
                  type="button"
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
        </div>
      )}

      {/* GAME 3: QUICK REFLEX */}
      {view === 'reflex' && (
        <div className="bg-white rounded-[22px] ios-shadow-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#3C3C43] inline-flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-[#FF9500]" />
              Fastest tap wins up to +15 pts
            </span>
            {reflexMs !== null && (
              <span className="text-sm font-extrabold text-[#007AFF] tabular-nums">
                {reflexMs} ms
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={tapReflexPad}
            className={`w-full h-44 rounded-2xl text-base font-bold transition-colors flex flex-col items-center justify-center gap-1 cursor-pointer ios-press ${
              reflexPhase === 'ready'
                ? 'bg-[#34C759] text-white'
                : reflexPhase === 'waiting'
                  ? 'bg-[#FF9500]/15 text-[#B45309] border-2 border-[#FF9500]/40'
                  : reflexPhase === 'early'
                    ? 'bg-[#FF3B30]/12 text-[#FF3B30]'
                    : 'bg-[#F2F2F7] text-black hover:bg-[#E5E5EA]'
            }`}
          >
            {reflexPhase === 'idle' && 'Tap to Start Reflex Test'}
            {reflexPhase === 'waiting' && 'Wait for Green...'}
            {reflexPhase === 'ready' && 'TAP NOW!'}
            {reflexPhase === 'early' && 'Too early! Tap to retry'}
            {reflexPhase === 'done' && `${reflexMs} ms — Tap to Play Again`}
          </button>
        </div>
      )}

      {/* LIVE RESTAURANT SCOREBOARD */}
      <div className="bg-white rounded-[22px] ios-shadow-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-black inline-flex items-center gap-1.5">
            <Trophy className="w-4 h-4 text-[#FF9500]" />
            Live Table &amp; Room Scoreboard
          </h3>
          <span className="text-[11px] text-[#3C3C43]/65">Top tables</span>
        </div>

        {standings.length === 0 ? (
          <p className="text-xs text-[#3C3C43]/65 py-3 text-center">
            No scores yet — win a quick round to put {defaultName} on top!
          </p>
        ) : (
          <div className="divide-y divide-black/6">
            {standings.map((row, idx) => {
              const isMe = row.tableNumber === tableNumber && row.locationType === locationType;
              const isRoom = row.locationType === 'room';
              return (
                <div
                  key={`${row.locationType}:${row.tableNumber}`}
                  className={`py-2.5 flex items-center justify-between gap-3 ${
                    isMe ? 'font-bold' : ''
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-full bg-[#F2F2F7] text-[11px] font-bold text-black flex items-center justify-center shrink-0 tabular-nums">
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
        )}

        {recent.length > 0 && view === 'scoreboard' && (
          <div className="pt-2 border-t border-black/6 space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#3C3C43]/60">
              Recent Wins
            </div>
            {recent.slice(0, 6).map((r) => (
              <div key={r.id} className="flex items-center justify-between text-xs text-[#3C3C43]">
                <span className="truncate">
                  <strong className="text-black">{r.playerName}</strong> ({r.gameId}
                  {r.detail ? ` · ${r.detail}` : ''})
                </span>
                <span className="font-bold text-[#15803D] tabular-nums shrink-0">
                  +{r.points}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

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

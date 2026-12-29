export type MediaType = 'text' | 'image' | 'audio' | 'video';

export interface QuestionAtom {
  type: MediaType;
  content: string; // plain text or /media/<packId>/<uuid>.<ext>
  durationMs?: number;
}

export type QuestionKind = 'simple' | 'cat' | 'auction' | 'sponsored';

export interface ParsedQuestion {
  id: string;
  price: number;
  kind: QuestionKind;
  catTheme?: string;
  catPrice?: number;
  scenario: QuestionAtom[];
  answer: QuestionAtom[];
  rightAnswers: string[];
  wrongAnswers: string[];
  comment?: string;
}

export interface ParsedTheme {
  name: string;
  comment?: string;
  questions: ParsedQuestion[];
}

export interface ParsedRound {
  name: string;
  isFinal: boolean;
  themes: ParsedTheme[];
}

export interface ParsedPack {
  title: string;
  author: string;
  date?: string;
  rounds: ParsedRound[];
}

export interface PackSummary {
  id: string;
  title: string;
  author: string;
  roundCount: number;
  questionCount: number;
  createdAt: string;
}

export interface SeriesSummary {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  packs: PackSummary[];
}

export type RoomPhase =
  | 'LOBBY'
  | 'BOARD'
  | 'QUESTION'
  | 'BUZZ_OPEN'
  | 'ANSWERING'
  | 'REVEAL'
  | 'CAT_SELECT'
  | 'AUCTION'
  | 'FINAL_TOPICS'
  | 'FINAL_BETS'
  | 'FINAL_QUESTION'
  | 'FINAL_ANSWERS'
  | 'GAME_OVER';

export interface PlayerState {
  id: string;
  name: string;
  score: number;
  seriesScore: number;
  connected: boolean;
  pingMs: number;
  lockoutUntil: number | null; // epoch ms for false-start lockout
  hasBuzzed: boolean;
  triedQuestion: boolean;
  finalBetPlaced: boolean;
  finalAnswerSubmitted: boolean;
  finalJudged?: boolean;
  finalBet?: number;       // revealed only in FINAL_ANSWERS / host
  finalAnswer?: string;    // revealed only in FINAL_ANSWERS / host
}

export interface ActiveQuestionPublic {
  themeName: string;
  price: number;
  kind: QuestionKind;
  catTheme?: string;
  scenario: QuestionAtom[];
  mediaStartedAt: number | null;
  answer?: QuestionAtom[];        // only sent to host or in REVEAL
  rightAnswers?: string[];        // only sent to host or in REVEAL
  comment?: string;               // only sent to host or in REVEAL
  targetPlayerId?: string | null; // for cat/auction
  auctionMaxBet?: number;
}

export interface BoardCell {
  themeIndex: number;
  questionIndex: number;
  price: number;
  played: boolean;
}

export interface BoardTheme {
  name: string;
  cells: BoardCell[];
}

export interface RoomSummary {
  code: string;
  title: string;
  phase: RoomPhase;
  playerCount: number;
  hasHost: boolean;
  hasPassword: boolean;
  isSeries: boolean;
  seriesProgress?: string;
}

export interface RoomStatePayload {
  code: string;
  phase: RoomPhase;
  packId: string;
  packTitle: string;
  seriesId: string | null;
  seriesTitle: string | null;
  seriesIndex: number;
  seriesTotal: number;
  roundIndex: number;
  roundCount: number;
  roundName: string;
  isFinal: boolean;
  selectorId: string | null; // player who picks next question
  hostConnected: boolean;
  hostName: string;
  hasPassword: boolean;
  players: PlayerState[];
  board: BoardTheme[];
  finalTopics: { index: number; name: string; removed: boolean }[];
  activeQuestion: ActiveQuestionPublic | null;
  answeringPlayerId: string | null;
  timerEndsAt: number | null;
  timerLabel: string | null;
  lastEvent: { id: number; text: string; tone: 'info' | 'good' | 'bad' | 'warn' } | null;
  yourRole: 'host' | 'player' | 'spectator';
  yourPlayerId: string | null;
  yourFinalBet?: number | null;
  yourFinalAnswer?: string | null;
}

export interface JoinResult {
  ok: boolean;
  error?: string;
  role?: 'host' | 'player' | 'spectator';
  playerId?: string;
  token?: string; // secret reconnect token
}

export interface ActionResult {
  ok: boolean;
  error?: string;
}

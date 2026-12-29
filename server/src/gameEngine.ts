import crypto from 'node:crypto';
import type {
  ActionResult,
  ActiveQuestionPublic,
  BoardTheme,
  JoinResult,
  ParsedPack,
  ParsedQuestion,
  PlayerState,
  RoomPhase,
  RoomStatePayload,
  RoomSummary,
} from '../../shared/types.js';

interface InternalPlayer extends PlayerState {
  token: string;
  lastBuzzAtMs: number;
  lastBuzzHr: bigint;
  socketId: string | null;
}

export interface RoomPackEntry {
  id: string;
  data: ParsedPack;
}

export interface Room {
  code: string;
  seriesId: string | null;
  seriesTitle: string | null;
  packs: RoomPackEntry[];
  seriesIndex: number;
  phase: RoomPhase;
  hostToken: string;
  passwordHash: Buffer | null;
  hostName: string;
  hostSocketId: string | null;
  hostConnected: boolean;
  players: Map<string, InternalPlayer>;
  roundIndex: number;
  playedCells: Set<string>;
  removedFinalTopics: Set<number>;
  selectorId: string | null;
  activeThemeIndex: number | null;
  activeQuestionIndex: number | null;
  activeQuestion: ParsedQuestion | null;
  activePriceOverride: number | null;
  targetPlayerId: string | null;
  mediaStartedAt: number | null;
  answeringPlayerId: string | null;
  timerEndsAt: number | null;
  timerLabel: string | null;
  eventCounter: number;
  lastEvent: { id: number; text: string; tone: 'info' | 'good' | 'bad' | 'warn' } | null;
  createdAt: number;
  lastActivityAt: number;
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const FALSE_START_LOCKOUT_MS = 1500;
const BUZZ_COOLDOWN_MS = 200;
const MAX_PLAYERS_PER_ROOM = 12;
const MAX_ROOMS = 50;

function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 5; i += 1) {
    code += ROOM_ALPHABET[crypto.randomInt(0, ROOM_ALPHABET.length)];
  }
  return code;
}

function cellKey(themeIdx: number, qIdx: number): string {
  return `${themeIdx}:${qIdx}`;
}

function hashRoomPassword(password: string): Buffer {
  return crypto.createHash('sha256').update(password, 'utf8').digest();
}

export class GameEngine {
  private readonly rooms = new Map<string, Room>();

  public createRoom(opts: {
    hostName: string;
    packs: RoomPackEntry[];
    seriesId?: string | null;
    seriesTitle?: string | null;
    password?: string | null;
  }): { room: Room; hostToken: string } {
    if (opts.packs.length === 0) {
      throw new Error('Невозможно создать комнату без паков');
    }

    if (this.rooms.size >= MAX_ROOMS) {
      // Try reclaiming idle rooms first
      this.cleanupStaleRooms(10 * 60 * 1000);
      if (this.rooms.size >= MAX_ROOMS) {
        throw new Error('Достигнут лимит активных комнат. Попробуйте позже.');
      }
    }

    let code = generateRoomCode();
    let attempts = 0;
    while (this.rooms.has(code) && attempts < 20) {
      code = generateRoomCode();
      attempts += 1;
    }

    const hostToken = crypto.randomUUID();
    const cleanPassword = (opts.password || '').trim();
    const now = Date.now();
    const room: Room = {
      code,
      seriesId: opts.seriesId ?? null,
      seriesTitle: opts.seriesTitle ?? null,
      packs: opts.packs,
      seriesIndex: 0,
      phase: 'LOBBY',
      hostToken,
      passwordHash: cleanPassword ? hashRoomPassword(cleanPassword) : null,
      hostName: opts.hostName.trim().slice(0, 32) || 'Ведущий',
      hostSocketId: null,
      hostConnected: false,
      players: new Map(),
      roundIndex: 0,
      playedCells: new Set(),
      removedFinalTopics: new Set(),
      selectorId: null,
      activeThemeIndex: null,
      activeQuestionIndex: null,
      activeQuestion: null,
      activePriceOverride: null,
      targetPlayerId: null,
      mediaStartedAt: null,
      answeringPlayerId: null,
      timerEndsAt: null,
      timerLabel: null,
      eventCounter: 0,
      lastEvent: null,
      createdAt: now,
      lastActivityAt: now,
    };

    this.rooms.set(code, room);
    return { room, hostToken };
  }

  public getRoom(code: string): Room | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  public deleteRoom(code: string): boolean {
    return this.rooms.delete(code.toUpperCase());
  }

  public listRooms(): RoomSummary[] {
    return [...this.rooms.values()]
      .sort((a, b) => b.lastActivityAt - a.lastActivityAt)
      .map((r) => {
        const pack = r.packs[r.seriesIndex];
        return {
          code: r.code,
          title: r.seriesTitle ? `${r.seriesTitle} — ${pack.data.title}` : pack.data.title,
          phase: r.phase,
          playerCount: r.players.size,
          hasHost: r.hostConnected,
          hasPassword: Boolean(r.passwordHash),
          isSeries: r.packs.length > 1,
          seriesProgress: r.packs.length > 1 ? `${r.seriesIndex + 1}/${r.packs.length}` : undefined,
        };
      });
  }

  public cleanupStaleRooms(maxIdleMs = 6 * 60 * 60 * 1000): number {
    const now = Date.now();
    let removed = 0;
    for (const [code, room] of this.rooms) {
      const anyConnected =
        room.hostConnected || [...room.players.values()].some((p) => p.connected);
      if (!anyConnected && now - room.lastActivityAt > maxIdleMs) {
        this.rooms.delete(code);
        removed += 1;
      }
    }
    return removed;
  }

  private emitEvent(room: Room, text: string, tone: 'info' | 'good' | 'bad' | 'warn' = 'info'): void {
    room.eventCounter += 1;
    room.lastEvent = { id: room.eventCounter, text, tone };
    room.lastActivityAt = Date.now();
  }

  public getCurrentPack(room: Room): RoomPackEntry {
    return room.packs[room.seriesIndex];
  }

  public getCurrentRound(room: Room) {
    return this.getCurrentPack(room).data.rounds[room.roundIndex];
  }

  public joinRoom(opts: {
    code: string;
    name: string;
    role: 'host' | 'player' | 'spectator';
    token?: string;
    password?: string;
    socketId: string;
  }): JoinResult {
    const room = this.getRoom(opts.code);
    if (!room) return { ok: false, error: 'Комната не найдена' };

    const safeName = opts.name.trim().slice(0, 32);
    room.lastActivityAt = Date.now();

    // Host authentication strictly by hostToken
    if (opts.role === 'host') {
      if (!opts.token || opts.token !== room.hostToken) {
        return { ok: false, error: 'Неверный токен ведущего' };
      }
      room.hostSocketId = opts.socketId;
      room.hostConnected = true;
      if (safeName) room.hostName = safeName;
      return { ok: true, role: 'host', token: room.hostToken };
    }

    // Check reconnect by secret player token before asking for password
    if (opts.role === 'player' && opts.token) {
      for (const p of room.players.values()) {
        if (p.token === opts.token) {
          p.socketId = opts.socketId;
          p.connected = true;
          if (safeName) p.name = safeName;
          return { ok: true, role: 'player', playerId: p.id, token: p.token };
        }
      }
    }

    // Verify room password for new players and spectators
    if (room.passwordHash) {
      const candidate = (opts.password || '').trim();
      if (!candidate || !crypto.timingSafeEqual(hashRoomPassword(candidate), room.passwordHash)) {
        return { ok: false, error: 'Неверный пароль комнаты' };
      }
    }

    if (opts.role === 'spectator') {
      return { ok: true, role: 'spectator' };
    }

    if (room.players.size >= MAX_PLAYERS_PER_ROOM) {
      return { ok: false, error: 'В комнате максимум игроков' };
    }

    if (!safeName) {
      return { ok: false, error: 'Введите имя игрока' };
    }

    const playerId = crypto.randomUUID();
    const token = crypto.randomUUID();
    const player: InternalPlayer = {
      id: playerId,
      name: safeName,
      score: 0,
      seriesScore: 0,
      connected: true,
      pingMs: 0,
      lockoutUntil: null,
      hasBuzzed: false,
      triedQuestion: false,
      finalBetPlaced: false,
      finalAnswerSubmitted: false,
      finalJudged: false,
      token,
      lastBuzzAtMs: 0,
      lastBuzzHr: 0n,
      socketId: opts.socketId,
    };

    room.players.set(playerId, player);
    if (!room.selectorId) {
      room.selectorId = playerId;
    }
    this.emitEvent(room, `${player.name} присоединился к игре`, 'info');
    return { ok: true, role: 'player', playerId, token };
  }

  public disconnectSocket(code: string, socketId: string): void {
    const room = this.getRoom(code);
    if (!room) return;
    if (room.hostSocketId === socketId) {
      room.hostConnected = false;
      room.hostSocketId = null;
      return;
    }
    for (const p of room.players.values()) {
      if (p.socketId === socketId) {
        p.connected = false;
        p.socketId = null;
        return;
      }
    }
  }

  public updatePing(code: string, playerId: string, pingMs: number): void {
    const room = this.getRoom(code);
    const p = room?.players.get(playerId);
    if (p && Number.isFinite(pingMs) && pingMs >= 0 && pingMs < 10000) {
      p.pingMs = Math.round(pingMs);
    }
  }

  private assertHost(room: Room, hostToken: string | undefined): ActionResult | null {
    if (!hostToken || hostToken !== room.hostToken) {
      return { ok: false, error: 'Действие доступно только ведущему' };
    }
    return null;
  }

  private resetQuestionFlags(room: Room): void {
    for (const p of room.players.values()) {
      p.hasBuzzed = false;
      p.triedQuestion = false;
      p.lockoutUntil = null;
    }
    room.answeringPlayerId = null;
    room.timerEndsAt = null;
    room.timerLabel = null;
    room.mediaStartedAt = null;
    room.activePriceOverride = null;
    room.targetPlayerId = null;
  }

  public startGame(code: string, hostToken: string | undefined): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const authErr = this.assertHost(room, hostToken);
    if (authErr) return authErr;

    room.roundIndex = 0;
    room.playedCells.clear();
    room.removedFinalTopics.clear();
    this.resetQuestionFlags(room);
    for (const p of room.players.values()) {
      p.finalBetPlaced = false;
      p.finalAnswerSubmitted = false;
      p.finalJudged = false;
      p.finalBet = undefined;
      p.finalAnswer = undefined;
    }

    const round = this.getCurrentRound(room);
    room.phase = round.isFinal ? 'FINAL_TOPICS' : 'BOARD';
    this.emitEvent(room, `Игра началась! Раунд: ${round.name}`, 'info');
    return { ok: true };
  }

  public selectQuestion(
    code: string,
    actor: { isHost: boolean; hostToken?: string; playerId?: string },
    themeIndex: number,
    questionIndex: number
  ): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    if (room.phase !== 'BOARD') return { ok: false, error: 'Сейчас нельзя выбирать вопрос' };

    if (actor.isHost) {
      const authErr = this.assertHost(room, actor.hostToken);
      if (authErr) return authErr;
    } else if (!actor.playerId || actor.playerId !== room.selectorId) {
      return { ok: false, error: 'Сейчас не ваша очередь выбирать вопрос' };
    }

    const round = this.getCurrentRound(room);
    const theme = round.themes[themeIndex];
    const question = theme?.questions[questionIndex];
    if (!theme || !question) return { ok: false, error: 'Вопрос не найден' };

    const key = cellKey(themeIndex, questionIndex);
    if (room.playedCells.has(key)) {
      return { ok: false, error: 'Этот вопрос уже был сыгран' };
    }

    room.playedCells.add(key);
    room.activeThemeIndex = themeIndex;
    room.activeQuestionIndex = questionIndex;
    room.activeQuestion = question;
    this.resetQuestionFlags(room);

    if (question.kind === 'cat') {
      room.phase = 'CAT_SELECT';
      this.emitEvent(room, 'Кот в мешке! Ведущий или игрок выбирает, кому отдать вопрос.', 'warn');
    } else if (question.kind === 'auction') {
      room.phase = 'AUCTION';
      this.emitEvent(room, 'Вопрос-аукцион! Определите ставку и отвечающего.', 'warn');
    } else {
      room.phase = 'QUESTION';
      room.mediaStartedAt = Date.now();
      this.emitEvent(room, `${theme.name} — ${question.price}`, 'info');
    }
    return { ok: true };
  }

  public assignSpecialQuestion(
    code: string,
    hostToken: string | undefined,
    targetPlayerId: string,
    customPrice: number
  ): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const authErr = this.assertHost(room, hostToken);
    if (authErr) return authErr;
    if (room.phase !== 'CAT_SELECT' && room.phase !== 'AUCTION') {
      return { ok: false, error: 'Нет активного спецвопроса' };
    }
    const target = room.players.get(targetPlayerId);
    if (!target) return { ok: false, error: 'Игрок не найден' };
    if (!Number.isFinite(customPrice) || customPrice < 0) {
      return { ok: false, error: 'Некорректная стоимость/ставка' };
    }

    room.targetPlayerId = targetPlayerId;
    room.activePriceOverride = Math.round(customPrice);
    room.answeringPlayerId = targetPlayerId;
    room.phase = 'QUESTION';
    room.mediaStartedAt = Date.now();
    this.emitEvent(room, `${target.name} играет за ${room.activePriceOverride}`, 'warn');
    return { ok: true };
  }

  public openBuzzer(code: string, hostToken: string | undefined): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const authErr = this.assertHost(room, hostToken);
    if (authErr) return authErr;
    if (room.phase !== 'QUESTION' && room.phase !== 'ANSWERING') {
      return { ok: false, error: 'Сейчас нельзя открыть кнопку' };
    }

    room.answeringPlayerId = null;
    room.phase = 'BUZZ_OPEN';
    room.timerEndsAt = Date.now() + 10000;
    room.timerLabel = 'Кнопка открыта';
    this.emitEvent(room, 'Жмите кнопку!', 'info');
    return { ok: true };
  }

  /**
   * Server-authoritative buzz handling with:
   * - anti-spam cooldown (200ms)
   * - false-start lockout (1.5s if pressed during QUESTION phase)
   * - high-resolution server arrival ordering
   */
  public buzz(code: string, playerId: string): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const player = room.players.get(playerId);
    if (!player) return { ok: false, error: 'Игрок не найден' };

    const nowMs = Date.now();
    const nowHr = process.hrtime.bigint();
    if (nowMs - player.lastBuzzAtMs < BUZZ_COOLDOWN_MS) {
      return { ok: false, error: 'Слишком частые нажатия' };
    }
    player.lastBuzzAtMs = nowMs;
    player.lastBuzzHr = nowHr;

    if (player.triedQuestion) {
      return { ok: false, error: 'Вы уже отвечали на этот вопрос' };
    }

    if (player.lockoutUntil && nowMs < player.lockoutUntil) {
      return { ok: false, error: 'Блокировка за фальстарт' };
    }

    if (room.phase === 'QUESTION') {
      // Only lock out for regular buzz questions (not cat/auction with assigned player)
      if (!room.targetPlayerId) {
        player.lockoutUntil = nowMs + FALSE_START_LOCKOUT_MS;
        this.emitEvent(room, `Фальстарт у ${player.name}!`, 'warn');
        return { ok: false, error: 'Фальстарт! Блокировка 1.5 сек.' };
      }
      return { ok: false, error: 'Это персональный вопрос' };
    }

    if (room.phase !== 'BUZZ_OPEN') {
      return { ok: false, error: 'Кнопка сейчас закрыта' };
    }

    // First arrival wins atomically in single-threaded Node.js event loop
    player.hasBuzzed = true;
    room.answeringPlayerId = player.id;
    room.phase = 'ANSWERING';
    room.timerEndsAt = nowMs + 10000;
    room.timerLabel = `Отвечает ${player.name}`;
    this.emitEvent(room, `${player.name} нажал первым!`, 'info');
    return { ok: true };
  }

  public judgeAnswer(
    code: string,
    hostToken: string | undefined,
    correct: boolean
  ): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const authErr = this.assertHost(room, hostToken);
    if (authErr) return authErr;

    if (!room.activeQuestion || !room.answeringPlayerId) {
      return { ok: false, error: 'Нет отвечающего игрока' };
    }

    const player = room.players.get(room.answeringPlayerId);
    if (!player) return { ok: false, error: 'Игрок не найден' };

    const value = room.activePriceOverride ?? room.activeQuestion.price;
    if (correct) {
      player.score += value;
      room.selectorId = player.id;
      room.phase = 'REVEAL';
      room.timerEndsAt = null;
      room.timerLabel = null;
      this.emitEvent(room, `Верно! ${player.name} +${value}`, 'good');
      return { ok: true };
    }

    player.score -= value;
    player.triedQuestion = true;
    room.answeringPlayerId = null;

    // Special question (cat/auction) ends immediately after wrong answer
    if (room.targetPlayerId) {
      room.phase = 'REVEAL';
      room.timerEndsAt = null;
      room.timerLabel = null;
      this.emitEvent(room, `Неверно! ${player.name} −${value}`, 'bad');
      return { ok: true };
    }

    const anyRemaining = [...room.players.values()].some((p) => !p.triedQuestion && p.connected);
    if (anyRemaining) {
      room.phase = 'BUZZ_OPEN';
      room.timerEndsAt = Date.now() + 8000;
      room.timerLabel = 'Кто ещё знает ответ?';
      this.emitEvent(room, `Неверно! ${player.name} −${value}. Кнопка снова открыта!`, 'bad');
    } else {
      room.phase = 'REVEAL';
      room.timerEndsAt = null;
      room.timerLabel = null;
      this.emitEvent(room, `Неверно! ${player.name} −${value}`, 'bad');
    }
    return { ok: true };
  }

  public revealAnswer(code: string, hostToken: string | undefined): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const authErr = this.assertHost(room, hostToken);
    if (authErr) return authErr;

    room.phase = 'REVEAL';
    room.answeringPlayerId = null;
    room.timerEndsAt = null;
    room.timerLabel = null;
    this.emitEvent(room, 'Правильный ответ', 'info');
    return { ok: true };
  }

  public backToBoard(code: string, hostToken: string | undefined): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const authErr = this.assertHost(room, hostToken);
    if (authErr) return authErr;

    room.activeQuestion = null;
    room.activeThemeIndex = null;
    room.activeQuestionIndex = null;
    this.resetQuestionFlags(room);

    const round = this.getCurrentRound(room);
    const totalCells = round.themes.reduce((sum, t) => sum + t.questions.length, 0);

    if (room.playedCells.size >= totalCells) {
      return this.advanceRound(code, hostToken);
    }

    room.phase = 'BOARD';
    return { ok: true };
  }

  public advanceRound(code: string, hostToken: string | undefined): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const authErr = this.assertHost(room, hostToken);
    if (authErr) return authErr;

    const pack = this.getCurrentPack(room).data;
    if (room.roundIndex + 1 >= pack.rounds.length) {
      return this.finishGame(room);
    }

    room.roundIndex += 1;
    room.playedCells.clear();
    room.removedFinalTopics.clear();
    room.activeQuestion = null;
    this.resetQuestionFlags(room);

    const nextRound = pack.rounds[room.roundIndex];
    room.phase = nextRound.isFinal ? 'FINAL_TOPICS' : 'BOARD';
    this.emitEvent(room, `Раунд: ${nextRound.name}`, 'info');
    return { ok: true };
  }

  public toggleFinalTopic(
    code: string,
    hostToken: string | undefined,
    topicIndex: number
  ): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const authErr = this.assertHost(room, hostToken);
    if (authErr) return authErr;
    if (room.phase !== 'FINAL_TOPICS') return { ok: false, error: 'Не этап выбора финальной темы' };

    const round = this.getCurrentRound(room);
    if (!round.themes[topicIndex]) return { ok: false, error: 'Тема не найдена' };

    if (room.removedFinalTopics.has(topicIndex)) {
      room.removedFinalTopics.delete(topicIndex);
    } else {
      room.removedFinalTopics.add(topicIndex);
    }

    const remaining = round.themes
      .map((_, i) => i)
      .filter((i) => !room.removedFinalTopics.has(i));

    if (remaining.length === 1) {
      const chosenIdx = remaining[0];
      room.activeThemeIndex = chosenIdx;
      room.activeQuestionIndex = 0;
      room.activeQuestion = round.themes[chosenIdx].questions[0];
      room.phase = 'FINAL_BETS';
      for (const p of room.players.values()) {
        p.finalBetPlaced = false;
        p.finalAnswerSubmitted = false;
        p.finalJudged = false;
        p.finalBet = undefined;
        p.finalAnswer = undefined;
      }
      this.emitEvent(room, `Финальная тема: ${round.themes[chosenIdx].name}. Делайте ставки!`, 'warn');
    }
    return { ok: true };
  }

  public submitFinalBet(code: string, playerId: string, bet: number): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    if (room.phase !== 'FINAL_BETS') return { ok: false, error: 'Сейчас не принимаются ставки' };
    const player = room.players.get(playerId);
    if (!player) return { ok: false, error: 'Игрок не найден' };

    const maxBet = Math.max(1, player.score);
    const cleanBet = Math.round(bet);
    if (!Number.isFinite(cleanBet) || cleanBet < 1 || cleanBet > maxBet) {
      return { ok: false, error: `Ставка должна быть от 1 до ${maxBet}` };
    }

    player.finalBet = cleanBet;
    player.finalBetPlaced = true;
    this.emitEvent(room, `${player.name} сделал ставку`, 'info');
    return { ok: true };
  }

  public showFinalQuestion(code: string, hostToken: string | undefined): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const authErr = this.assertHost(room, hostToken);
    if (authErr) return authErr;
    if (room.phase !== 'FINAL_BETS') return { ok: false, error: 'Не этап ставок' };

    room.phase = 'FINAL_QUESTION';
    room.mediaStartedAt = Date.now();
    room.timerEndsAt = Date.now() + 30000;
    room.timerLabel = 'Время на финальный ответ';
    this.emitEvent(room, 'Финальный вопрос!', 'warn');
    return { ok: true };
  }

  public submitFinalAnswer(code: string, playerId: string, answer: string): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    if (room.phase !== 'FINAL_QUESTION') return { ok: false, error: 'Ответы сейчас не принимаются' };
    const player = room.players.get(playerId);
    if (!player) return { ok: false, error: 'Игрок не найден' };

    player.finalAnswer = answer.trim().slice(0, 200);
    player.finalAnswerSubmitted = true;
    return { ok: true };
  }

  public openFinalAnswers(code: string, hostToken: string | undefined): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const authErr = this.assertHost(room, hostToken);
    if (authErr) return authErr;
    if (room.phase !== 'FINAL_QUESTION') return { ok: false, error: 'Финальный вопрос не активен' };

    room.phase = 'FINAL_ANSWERS';
    room.timerEndsAt = null;
    room.timerLabel = null;
    this.emitEvent(room, 'Подведение итогов финала', 'info');
    return { ok: true };
  }

  public judgeFinalPlayer(
    code: string,
    hostToken: string | undefined,
    playerId: string,
    correct: boolean
  ): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const authErr = this.assertHost(room, hostToken);
    if (authErr) return authErr;
    if (room.phase !== 'FINAL_ANSWERS') return { ok: false, error: 'Не этап проверки финала' };
    const player = room.players.get(playerId);
    if (!player) return { ok: false, error: 'Игрок не найден' };
    if (player.finalJudged) {
      return { ok: false, error: 'Ответ игрока уже оценён' };
    }

    const bet = player.finalBet ?? 0;
    player.finalJudged = true;
    if (correct) {
      player.score += bet;
      this.emitEvent(room, `${player.name}: верно (+${bet})`, 'good');
    } else {
      player.score -= bet;
      this.emitEvent(room, `${player.name}: неверно (−${bet})`, 'bad');
    }
    return { ok: true };
  }

  public finishCurrentGame(code: string, hostToken: string | undefined): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const authErr = this.assertHost(room, hostToken);
    if (authErr) return authErr;
    return this.finishGame(room);
  }

  private finishGame(room: Room): ActionResult {
    // Accumulate scores into seriesScore once per game finish
    if (room.phase !== 'GAME_OVER') {
      for (const p of room.players.values()) {
        p.seriesScore += p.score;
      }
    }
    room.phase = 'GAME_OVER';
    room.activeQuestion = null;
    room.timerEndsAt = null;
    room.timerLabel = null;
    this.emitEvent(room, 'Игра окончена!', 'good');
    return { ok: true };
  }

  public nextGameInSeries(code: string, hostToken: string | undefined): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const authErr = this.assertHost(room, hostToken);
    if (authErr) return authErr;

    if (room.seriesIndex + 1 >= room.packs.length) {
      return { ok: false, error: 'Это была последняя игра в серии' };
    }

    room.seriesIndex += 1;
    room.roundIndex = 0;
    room.playedCells.clear();
    room.removedFinalTopics.clear();
    room.activeQuestion = null;
    this.resetQuestionFlags(room);

    for (const p of room.players.values()) {
      p.score = 0;
      p.finalBetPlaced = false;
      p.finalAnswerSubmitted = false;
      p.finalJudged = false;
      p.finalBet = undefined;
      p.finalAnswer = undefined;
    }

    const pack = this.getCurrentPack(room).data;
    room.phase = pack.rounds[0].isFinal ? 'FINAL_TOPICS' : 'BOARD';
    this.emitEvent(room, `Следующая игра серии: ${pack.title}`, 'info');
    return { ok: true };
  }

  public expireTimer(code: string): boolean {
    const room = this.getRoom(code);
    if (!room || room.timerEndsAt === null) return false;
    if (Date.now() < room.timerEndsAt) return false;

    if (room.phase === 'BUZZ_OPEN') {
      room.timerEndsAt = null;
      room.timerLabel = null;
      room.phase = 'REVEAL';
      this.emitEvent(room, 'Время на кнопку вышло!', 'warn');
      return true;
    }
    if (room.phase === 'ANSWERING') {
      room.timerEndsAt = null;
      room.timerLabel = 'Время вышло';
      this.emitEvent(room, 'Время на ответ вышло! Решение за ведущим.', 'warn');
      return true;
    }
    if (room.phase === 'FINAL_QUESTION') {
      room.timerEndsAt = null;
      room.timerLabel = null;
      room.phase = 'FINAL_ANSWERS';
      this.emitEvent(room, 'Время финала вышло! Открываем ответы.', 'warn');
      return true;
    }
    return false;
  }

  public adjustScore(
    code: string,
    hostToken: string | undefined,
    playerId: string,
    newScore: number
  ): ActionResult {
    const room = this.getRoom(code);
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const authErr = this.assertHost(room, hostToken);
    if (authErr) return authErr;
    const player = room.players.get(playerId);
    if (!player) return { ok: false, error: 'Игрок не найден' };
    if (!Number.isFinite(newScore)) return { ok: false, error: 'Некорректное число' };

    player.score = Math.round(newScore);
    this.emitEvent(room, `Счёт ${player.name} изменён на ${player.score}`, 'warn');
    return { ok: true };
  }

  public buildStateFor(
    room: Room,
    role: 'host' | 'player' | 'spectator',
    playerId: string | null
  ): RoomStatePayload {
    const pack = this.getCurrentPack(room);
    const round = this.getCurrentRound(room);
    const isHost = role === 'host';
    const revealAll = isHost || room.phase === 'REVEAL' || room.phase === 'FINAL_ANSWERS' || room.phase === 'GAME_OVER';

    const board: BoardTheme[] = round.isFinal
      ? []
      : round.themes.map((t, tIdx) => ({
          name: t.name,
          cells: t.questions.map((q, qIdx) => ({
            themeIndex: tIdx,
            questionIndex: qIdx,
            price: q.price,
            played: room.playedCells.has(cellKey(tIdx, qIdx)),
          })),
        }));

    let activeQuestion: ActiveQuestionPublic | null = null;
    if (room.activeQuestion && room.activeThemeIndex !== null) {
      const theme = round.themes[room.activeThemeIndex];
      activeQuestion = {
        themeName: theme?.name ?? '',
        price: room.activePriceOverride ?? room.activeQuestion.price,
        kind: room.activeQuestion.kind,
        catTheme: room.activeQuestion.catTheme,
        scenario:
          room.phase === 'CAT_SELECT' || room.phase === 'AUCTION' || room.phase === 'FINAL_BETS'
            ? []
            : room.activeQuestion.scenario,
        mediaStartedAt: room.mediaStartedAt,
        targetPlayerId: room.targetPlayerId,
      };
      if (revealAll) {
        activeQuestion.answer = room.activeQuestion.answer;
        activeQuestion.rightAnswers = room.activeQuestion.rightAnswers;
        activeQuestion.comment = room.activeQuestion.comment;
      }
    }

    const players: PlayerState[] = [...room.players.values()].map((p) => {
      const canSeeFinal = isHost || room.phase === 'FINAL_ANSWERS' || room.phase === 'GAME_OVER';
      return {
        id: p.id,
        name: p.name,
        score: p.score,
        seriesScore: p.seriesScore,
        connected: p.connected,
        pingMs: p.pingMs,
        lockoutUntil: p.lockoutUntil,
        hasBuzzed: p.hasBuzzed,
        triedQuestion: p.triedQuestion,
        finalBetPlaced: p.finalBetPlaced,
        finalAnswerSubmitted: p.finalAnswerSubmitted,
        finalJudged: p.finalJudged,
        finalBet: canSeeFinal ? p.finalBet : undefined,
        finalAnswer: canSeeFinal ? p.finalAnswer : undefined,
      };
    });

    const self = playerId ? room.players.get(playerId) : undefined;

    return {
      code: room.code,
      phase: room.phase,
      packId: pack.id,
      packTitle: pack.data.title,
      seriesId: room.seriesId,
      seriesTitle: room.seriesTitle,
      seriesIndex: room.seriesIndex,
      seriesTotal: room.packs.length,
      roundIndex: room.roundIndex,
      roundCount: pack.data.rounds.length,
      roundName: round.name,
      isFinal: round.isFinal,
      selectorId: room.selectorId,
      hostConnected: room.hostConnected,
      hostName: room.hostName,
      hasPassword: Boolean(room.passwordHash),
      players,
      board,
      finalTopics: round.isFinal
        ? round.themes.map((t, index) => ({
            index,
            name: t.name,
            removed: room.removedFinalTopics.has(index),
          }))
        : [],
      activeQuestion,
      answeringPlayerId: room.answeringPlayerId,
      timerEndsAt: room.timerEndsAt,
      timerLabel: room.timerLabel,
      lastEvent: room.lastEvent,
      yourRole: role,
      yourPlayerId: playerId,
      yourFinalBet: self?.finalBet ?? null,
      yourFinalAnswer: self?.finalAnswer ?? null,
    };
  }
}

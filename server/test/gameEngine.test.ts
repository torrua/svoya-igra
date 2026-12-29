import test from 'node:test';
import assert from 'node:assert/strict';
import type { ParsedPack } from '../../shared/types.js';
import { GameEngine } from '../src/gameEngine.js';

function samplePack(title: string): ParsedPack {
  return {
    title,
    author: 'Tester',
    rounds: [
      {
        name: 'Раунд 1',
        isFinal: false,
        themes: [
          {
            name: 'Наука',
            questions: [
              {
                id: 'q1',
                price: 100,
                kind: 'simple',
                scenario: [{ type: 'text', content: '2+2?' }],
                answer: [],
                rightAnswers: ['4'],
                wrongAnswers: [],
              },
              {
                id: 'q2',
                price: 200,
                kind: 'simple',
                scenario: [{ type: 'text', content: '3+3?' }],
                answer: [],
                rightAnswers: ['6'],
                wrongAnswers: [],
              },
            ],
          },
        ],
      },
    ],
  };
}

test('full game flow: join, false start, buzzer, judge, reconnect, series progression', () => {
  const engine = new GameEngine();
  const { room, hostToken } = engine.createRoom({
    hostName: 'Ведущий',
    seriesId: 's1',
    seriesTitle: 'Сезон 1',
    packs: [
      { id: 'p1', data: samplePack('Игра 1') },
      { id: 'p2', data: samplePack('Игра 2') },
    ],
  });

  // Host & players join
  assert.equal(
    engine.joinRoom({ code: room.code, name: 'Ведущий', role: 'host', token: hostToken, socketId: 'h1' }).ok,
    true
  );
  // Unauthorized host attempt rejected
  assert.equal(
    engine.joinRoom({ code: room.code, name: 'Fake', role: 'host', token: 'wrong', socketId: 'h2' }).ok,
    false
  );

  const p1 = engine.joinRoom({ code: room.code, name: 'Алиса', role: 'player', socketId: 's1' });
  const p2 = engine.joinRoom({ code: room.code, name: 'Боб', role: 'player', socketId: 's2' });
  assert.ok(p1.ok && p1.playerId && p1.token);
  assert.ok(p2.ok && p2.playerId && p2.token);

  // Non-host cannot start game
  assert.equal(engine.startGame(room.code, 'bad-token').ok, false);
  assert.equal(engine.startGame(room.code, hostToken).ok, true);
  assert.equal(room.phase, 'BOARD');

  // Selector (p1) chooses question
  assert.equal(engine.selectQuestion(room.code, { isHost: false, playerId: p2.playerId }, 0, 0).ok, false);
  assert.equal(engine.selectQuestion(room.code, { isHost: false, playerId: p1.playerId }, 0, 0).ok, true);
  assert.equal(room.phase, 'QUESTION');

  // False start lockout for p1
  const falseStart = engine.buzz(room.code, p1.playerId);
  assert.equal(falseStart.ok, false);
  assert.match(falseStart.error || '', /Фальстарт/);

  // Host opens buzzer -> p2 presses and wins
  assert.equal(engine.openBuzzer(room.code, hostToken).ok, true);
  assert.equal(engine.buzz(room.code, p2.playerId).ok, true);
  assert.equal(room.phase, 'ANSWERING');
  assert.equal(room.answeringPlayerId, p2.playerId);

  // Host judges p2 wrong -> p2 loses 100, buzzer reopens
  assert.equal(engine.judgeAnswer(room.code, hostToken, false).ok, true);
  assert.equal(room.players.get(p2.playerId)?.score, -100);
  assert.equal(room.phase, 'BUZZ_OPEN');

  // Host finishes game -> seriesScore updated
  assert.equal(engine.finishCurrentGame(room.code, hostToken).ok, true);
  assert.equal(room.phase, 'GAME_OVER');
  assert.equal(room.players.get(p2.playerId)?.seriesScore, -100);

  // Next game in series resets current score but preserves seriesScore
  assert.equal(engine.nextGameInSeries(room.code, hostToken).ok, true);
  assert.equal(room.seriesIndex, 1);
  assert.equal(room.phase, 'BOARD');
  assert.equal(room.players.get(p2.playerId)?.score, 0);
  assert.equal(room.players.get(p2.playerId)?.seriesScore, -100);

  // Reconnect restores same playerId with secret token
  const rejoined = engine.joinRoom({
    code: room.code,
    name: 'Боб',
    role: 'player',
    token: p2.token,
    socketId: 's2-new',
  });
  assert.equal(rejoined.ok, true);
  assert.equal(rejoined.playerId, p2.playerId);
});

test('finalJudged prevents double-scoring and expireTimer advances phase', () => {
  const engine = new GameEngine();
  const { room, hostToken } = engine.createRoom({
    hostName: 'Ведущий',
    packs: [
      {
        id: 'pf',
        data: {
          title: 'Финал-тест',
          author: 'Tester',
          rounds: [
            {
              name: 'Финал',
              isFinal: true,
              themes: [
                {
                  name: 'Тема 1',
                  questions: [
                    {
                      id: 'f1',
                      price: 0,
                      kind: 'simple',
                      scenario: [{ type: 'text', content: 'Q1' }],
                      answer: [],
                      rightAnswers: ['A1'],
                      wrongAnswers: [],
                    },
                  ],
                },
                {
                  name: 'Тема 2',
                  questions: [
                    {
                      id: 'f2',
                      price: 0,
                      kind: 'simple',
                      scenario: [{ type: 'text', content: 'Q2' }],
                      answer: [],
                      rightAnswers: ['A2'],
                      wrongAnswers: [],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    ],
  });

  const p1 = engine.joinRoom({ code: room.code, name: 'Игрок', role: 'player', socketId: 's1' });
  assert.ok(p1.ok && p1.playerId);
  engine.startGame(room.code, hostToken);
  assert.equal(room.phase, 'FINAL_TOPICS');

  engine.adjustScore(room.code, hostToken, p1.playerId, 500);
  engine.toggleFinalTopic(room.code, hostToken, 1);
  assert.equal(room.phase, 'FINAL_BETS');

  assert.equal(engine.submitFinalBet(room.code, p1.playerId, 200).ok, true);
  assert.equal(engine.showFinalQuestion(room.code, hostToken).ok, true);
  assert.equal(room.phase, 'FINAL_QUESTION');

  // Force timer expiry -> FINAL_ANSWERS
  room.timerEndsAt = Date.now() - 10;
  assert.equal(engine.expireTimer(room.code), true);
  assert.equal(room.phase, 'FINAL_ANSWERS');

  // First judge succeeds, second judge is rejected
  assert.equal(engine.judgeFinalPlayer(room.code, hostToken, p1.playerId, true).ok, true);
  assert.equal(room.players.get(p1.playerId)?.score, 700);
  assert.equal(engine.judgeFinalPlayer(room.code, hostToken, p1.playerId, true).ok, false);
  assert.equal(room.players.get(p1.playerId)?.score, 700);
});

test('room password blocks unauthorized joins while allowing host and reconnecting players', () => {
  const engine = new GameEngine();
  const { room, hostToken } = engine.createRoom({
    hostName: 'Ведущий',
    password: 'secret-room-pass',
    packs: [{ id: 'p1', data: samplePack('Приватная игра') }],
  });

  // Host bypasses password via hostToken
  assert.equal(
    engine.joinRoom({ code: room.code, name: 'Ведущий', role: 'host', token: hostToken, socketId: 'h1' }).ok,
    true
  );

  // Player/spectator without or with wrong password rejected
  assert.equal(
    engine.joinRoom({ code: room.code, name: 'Чужой', role: 'player', socketId: 'x1' }).ok,
    false
  );
  assert.equal(
    engine.joinRoom({ code: room.code, name: 'Чужой', role: 'player', password: 'wrong', socketId: 'x2' }).ok,
    false
  );
  assert.equal(
    engine.joinRoom({ code: room.code, name: 'Зритель', role: 'spectator', password: 'wrong', socketId: 'x3' }).ok,
    false
  );

  // Right password succeeds
  const okJoin = engine.joinRoom({
    code: room.code,
    name: 'Друг',
    role: 'player',
    password: 'secret-room-pass',
    socketId: 'p1',
  });
  assert.ok(okJoin.ok && okJoin.playerId && okJoin.token);

  // Reconnect with player token works without re-entering password
  const reconnect = engine.joinRoom({
    code: room.code,
    name: 'Друг',
    role: 'player',
    token: okJoin.token,
    socketId: 'p1-new',
  });
  assert.equal(reconnect.ok, true);
  assert.equal(reconnect.playerId, okJoin.playerId);
});

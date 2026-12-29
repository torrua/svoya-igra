import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type { PackSummary, ParsedPack, SeriesSummary } from '../../shared/types.js';

export class AppDatabase {
  public readonly db: DatabaseSync;

  constructor(dbPath: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS packs (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        author TEXT NOT NULL,
        round_count INTEGER NOT NULL,
        question_count INTEGER NOT NULL,
        content_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS series (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS series_packs (
        series_id TEXT NOT NULL,
        pack_id TEXT NOT NULL,
        position INTEGER NOT NULL,
        PRIMARY KEY (series_id, pack_id),
        FOREIGN KEY (series_id) REFERENCES series(id) ON DELETE CASCADE,
        FOREIGN KEY (pack_id) REFERENCES packs(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_series_packs_order
        ON series_packs(series_id, position);
    `);
  }

  public insertPack(id: string, pack: ParsedPack): PackSummary {
    const questionCount = pack.rounds.reduce(
      (sum, r) => sum + r.themes.reduce((ts, t) => ts + t.questions.length, 0),
      0
    );
    const createdAt = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO packs (id, title, author, round_count, question_count, content_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      pack.title,
      pack.author,
      pack.rounds.length,
      questionCount,
      JSON.stringify(pack),
      createdAt
    );

    return {
      id,
      title: pack.title,
      author: pack.author,
      roundCount: pack.rounds.length,
      questionCount,
      createdAt,
    };
  }

  public listPacks(): PackSummary[] {
    const rows = this.db
      .prepare(`
        SELECT id, title, author, round_count, question_count, created_at
        FROM packs
        ORDER BY created_at DESC
      `)
      .all() as Array<{
      id: string;
      title: string;
      author: string;
      round_count: number;
      question_count: number;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      author: r.author,
      roundCount: r.round_count,
      questionCount: r.question_count,
      createdAt: r.created_at,
    }));
  }

  public getPack(id: string): { summary: PackSummary; data: ParsedPack } | null {
    const row = this.db
      .prepare(`
        SELECT id, title, author, round_count, question_count, content_json, created_at
        FROM packs
        WHERE id = ?
      `)
      .get(id) as
      | {
          id: string;
          title: string;
          author: string;
          round_count: number;
          question_count: number;
          content_json: string;
          created_at: string;
        }
      | undefined;

    if (!row) return null;

    return {
      summary: {
        id: row.id,
        title: row.title,
        author: row.author,
        roundCount: row.round_count,
        questionCount: row.question_count,
        createdAt: row.created_at,
      },
      data: JSON.parse(row.content_json) as ParsedPack,
    };
  }

  public deletePack(id: string): boolean {
    const result = this.db.prepare('DELETE FROM packs WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }

  public createSeries(id: string, title: string, description: string): SeriesSummary {
    const createdAt = new Date().toISOString();
    this.db
      .prepare('INSERT INTO series (id, title, description, created_at) VALUES (?, ?, ?, ?)')
      .run(id, title, description, createdAt);
    return { id, title, description, createdAt, packs: [] };
  }

  public listSeries(): SeriesSummary[] {
    const seriesRows = this.db
      .prepare('SELECT id, title, description, created_at FROM series ORDER BY created_at DESC')
      .all() as Array<{
      id: string;
      title: string;
      description: string;
      created_at: string;
    }>;

    const packsStmt = this.db.prepare(`
      SELECT p.id, p.title, p.author, p.round_count, p.question_count, p.created_at
      FROM series_packs sp
      JOIN packs p ON p.id = sp.pack_id
      WHERE sp.series_id = ?
      ORDER BY sp.position ASC
    `);

    return seriesRows.map((s) => {
      const pRows = packsStmt.all(s.id) as Array<{
        id: string;
        title: string;
        author: string;
        round_count: number;
        question_count: number;
        created_at: string;
      }>;
      return {
        id: s.id,
        title: s.title,
        description: s.description,
        createdAt: s.created_at,
        packs: pRows.map((p) => ({
          id: p.id,
          title: p.title,
          author: p.author,
          roundCount: p.round_count,
          questionCount: p.question_count,
          createdAt: p.created_at,
        })),
      };
    });
  }

  public getSeries(id: string): SeriesSummary | null {
    const all = this.listSeries();
    return all.find((s) => s.id === id) ?? null;
  }

  public updateSeriesPacks(seriesId: string, packIds: string[]): boolean {
    const exists = this.db.prepare('SELECT id FROM series WHERE id = ?').get(seriesId);
    if (!exists) return false;

    const deduped = [...new Set(packIds)];
    this.db.exec('BEGIN');
    try {
      this.db.prepare('DELETE FROM series_packs WHERE series_id = ?').run(seriesId);
      const insert = this.db.prepare(
        'INSERT INTO series_packs (series_id, pack_id, position) VALUES (?, ?, ?)'
      );
      deduped.forEach((packId, index) => {
        const packExists = this.db.prepare('SELECT id FROM packs WHERE id = ?').get(packId);
        if (packExists) {
          insert.run(seriesId, packId, index);
        }
      });
      this.db.exec('COMMIT');
      return true;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  public deleteSeries(id: string): boolean {
    const result = this.db.prepare('DELETE FROM series WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }

  public close(): void {
    this.db.close();
  }
}

import { describe, expect, jest, beforeEach, afterEach } from '@jest/globals';

import zlib from 'zlib';

process.env.ENV = 'test';

// Mock external dependencies before importing the app
const mockSend = jest.fn();
const mockParse = jest.fn();
const mockFetch = jest.fn();
const mockAiCalc = jest.fn();
const mockParseFromString = jest.fn();

// Mock AWS SDK
jest.unstable_mockModule('@aws-sdk/client-s3', () => ({
  S3Client: jest.fn(() => ({ send: mockSend })),
  GetObjectCommand: jest.fn(),
  PutObjectCommand: jest.fn(),
}));

const s3Body = history => ({
  Body: { transformToByteArray: async () => zlib.gzipSync(JSON.stringify(history)) },
});
const noSuchKey = () => Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' });

// Mock RSS Parser
jest.unstable_mockModule('rss-parser', () => ({
  default: jest.fn(() => ({
    parseURL: mockParse,
  })),
}));

// Mock DOMParser
jest.unstable_mockModule('../app/dom-parser.js', () => ({
  DOMParser: jest.fn(() => ({
    parseFromString: mockParseFromString,
  })),
}));

// Mock LLM
jest.unstable_mockModule('../app/llm.js', () => ({
  aiCalc: mockAiCalc,
}));

// Mock global fetch
global.fetch = mockFetch;

const { app, App } = await import('../app/index.js');

describe('News-Top Application Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSend.mockReset();
    app.history = undefined;
    mockParse.mockReset();
    mockFetch.mockReset();
    mockAiCalc.mockReset();
    mockParseFromString.mockReset().mockReturnValue({
      querySelector: jest.fn(),
      querySelectorAll: jest.fn(() => []),
    });
  });

  afterEach(() => {
    jest.clearAllTimers();
  });

  describe('App Instance', () => {
    it('should export app instance', () => {
      expect(app).toBeInstanceOf(App);
    });

    it('should export App class', () => {
      expect(App).toBeDefined();
      expect(typeof App).toBe('function');
    });
  });

  describe('Utility Methods', () => {
    describe('similarity(a, b)', () => {
      it('should return 1.0 for identical strings', () => {
        const result = app.similarity('test', 'test');
        expect(result).toBe(1);
      });

      it('should return 0.0 for completely different strings', () => {
        const result = app.similarity('abc', 'xyz');
        expect(result).toBe(0);
      });

      it('should calculate partial similarity correctly', () => {
        const result = app.similarity('hello', 'hallo');
        expect(result).toBeGreaterThan(0);
        expect(result).toBeLessThan(1);
      });

      it('should handle empty strings', () => {
        const result = app.similarity('', 'test');
        expect(result).toBe(0);
      });

      it('should handle different length strings', () => {
        const result = app.similarity('test', 'testing');
        expect(result).toBeGreaterThan(0);
        expect(result).toBeLessThan(1);
      });

      it('should calculate similarity for Japanese text', () => {
        const result = app.similarity('ニュース', 'ニュース速報');
        expect(result).toBeGreaterThan(0.5);
      });
    });

    describe('hasDuplicate(target, titles, threshold)', () => {
      it('should detect duplicate with default threshold', () => {
        const titles = ['これはテストです', '別のニュース'];
        const result = app.hasDuplicate('これはテストです', titles);
        expect(result).toBe(true);
      });

      it('should not detect duplicate for different titles', () => {
        const titles = ['経済成長率が上昇', '政治改革について'];
        const result = app.hasDuplicate('スポーツ大会で優勝', titles);
        expect(result).toBe(false);
      });

      it('should respect custom threshold', () => {
        const titles = ['テストニュース'];
        const result = app.hasDuplicate('テスト', titles, 0.9);
        expect(result).toBe(false);
      });

      it('should handle empty titles array', () => {
        const result = app.hasDuplicate('test', [], 0.5);
        expect(result).toBe(false);
      });

      it('should detect similar titles above threshold', () => {
        const titles = ['東京で大雨警報が発令されました'];
        const result = app.hasDuplicate('東京で大雨警報', titles, 0.4);
        expect(result).toBe(true);
      });
    });
  });

  describe('News Fetching Methods', () => {
    beforeEach(() => {
      // Setup common mocks for news fetching
      mockSend.mockReset();
      mockSend.mockRejectedValueOnce(noSuchKey()).mockResolvedValue({});

      mockAiCalc.mockResolvedValue({
        newsworthiness: 4.0,
        impact: 3.5,
        credibility: 4.0,
        importance: 3.8,
        urgency: 3.0,
        novelty: 4.2,
        bias: 1.0,
        personal: 0.5,
        category: ['technology'],
        location: ['Tokyo'],
        score: 7.5,
      });
    });

    describe('rss()', () => {
      it('should fetch and filter RSS news', async () => {
        mockParse.mockResolvedValue({
          items: [
            { title: 'テストニュース1', link: 'https://example.com/1' },
            { title: 'テストニュース2', link: 'https://example.com/2' },
          ],
        });

        const result = await app.rss();
        expect(Array.isArray(result)).toBe(true);
        expect(mockParse).toHaveBeenCalled();
      });

      it('should handle RSS parsing errors', async () => {
        mockParse.mockRejectedValue(new Error('Parse error'));

        const result = await app.rss();
        await expect(Array.isArray(result)).toBe(true);
      });

      it('should filter news based on AI score', async () => {
        mockParse.mockResolvedValue({
          items: [
            { title: '重要なニュース', link: 'https://example.com/1' },
          ],
        });

        mockAiCalc.mockResolvedValue({
          score: 8.0,
          newsworthiness: 5.0,
          impact: 4.5,
        });

        const result = await app.rss();
        expect(result.length).toBeGreaterThanOrEqual(0);
      });
    });

    describe('yahoo()', () => {
      it('should fetch Yahoo news', async () => {
        const mockAnchor = {
          href: 'https://news.yahoo.co.jp/test',
          textContent: 'Yahoo ニュース',
        };

        const mockDocument = {
          querySelectorAll: jest.fn(() => [mockAnchor]),
        };

        mockFetch.mockResolvedValue({
          text: () => Promise.resolve('<html></html>'),
        });

        mockParseFromString.mockReturnValue(mockDocument);

        const result = await app.yahoo();
        expect(Array.isArray(result)).toBe(true);
      });

      it('should handle fetch errors gracefully', async () => {
        mockFetch.mockRejectedValue(new Error('Network error'));

        await expect(app.yahoo()).rejects.toThrow();
      });
    });

    describe('nikkei()', () => {
      it('should fetch Nikkei news', async () => {
        const mockDocument = {
          querySelectorAll: jest.fn(() => []),
        };

        mockFetch.mockResolvedValue({
          text: () => Promise.resolve('<html></html>'),
        });

        mockParseFromString.mockReturnValue(mockDocument);

        const result = await app.nikkei();
        expect(Array.isArray(result)).toBe(true);
      });
    });

    describe('asahi()', () => {
      it('should fetch Asahi news', async () => {
        mockFetch.mockResolvedValue({
          json: () => Promise.resolve({
            item: [
              { title: 'Asahi ニュース1', link: '/news/1' },
              { title: 'Asahi ニュース2', link: '/news/2' },
            ],
          }),
        });

        const result = await app.asahi();
        expect(Array.isArray(result)).toBe(true);
      });
    });
  });

  describe('S3 Operations', () => {
    describe('filterItem(Title, media)', () => {
      it('should return empty array if title already exists in history', async () => {
        mockSend.mockResolvedValue(s3Body([
          { Title: 'Existing News', timestamp: '2999-01-01 00:00:00+09:00' },
        ]));

        const result = await app.filterItem('Existing News', 'test');
        expect(result).toEqual([]);
        expect(mockSend).toHaveBeenCalledTimes(1);
      });

      it('should start with empty history on NoSuchKey and save to S3', async () => {
        mockSend.mockRejectedValueOnce(noSuchKey()).mockResolvedValue({});
        mockAiCalc.mockResolvedValue({ newsworthiness: 4.5, score: 8.0 });

        const result = await app.filterItem('New Important News', 'test');
        expect(result).toHaveLength(2);
        expect(result[1]).toBe('New Important News');
        expect(mockSend).toHaveBeenCalledTimes(2);
      });

      it('should read S3 only once across calls and detect repeats from memory', async () => {
        mockSend.mockRejectedValueOnce(noSuchKey()).mockResolvedValue({});
        mockAiCalc.mockResolvedValue({ newsworthiness: 4.5, score: 8.0 });

        await app.filterItem('First Unique News', 'test');
        const again = await app.filterItem('First Unique News', 'test');
        expect(again).toEqual([]);
        // 1 GetObject + 1 PutObject, nothing for the repeat
        expect(mockSend).toHaveBeenCalledTimes(2);
      });

      it('should reload from S3 on refreshHistory', async () => {
        mockSend.mockResolvedValueOnce(s3Body([
          { Title: 'Remote News', timestamp: '2999-01-01 00:00:00+09:00' },
        ])).mockResolvedValue({});
        await app.refreshHistory();
        expect(await app.filterItem('Remote News', 'test')).toEqual([]);

        mockSend.mockResolvedValueOnce(s3Body([]));
        await app.refreshHistory();
        expect(app.history).toEqual([]);
        expect(mockSend).toHaveBeenCalledTimes(2);
      });

      it('should rethrow unexpected S3 errors', async () => {
        mockSend.mockRejectedValue(new Error('AccessDenied'));
        await expect(app.filterItem('Test News', 'test')).rejects.toThrow('AccessDenied');
      });

      it('should filter out low-score news', async () => {
        mockSend.mockRejectedValueOnce(noSuchKey()).mockResolvedValue({});
        mockAiCalc.mockResolvedValue({ newsworthiness: 2.0, score: 2.0 });

        const result = await app.filterItem('Low Score News', 'test');
        expect(result).toHaveLength(1);
      });

      it('should detect and filter duplicate news', async () => {
        mockSend.mockResolvedValueOnce(s3Body([
          { Title: '東京で大雨警報が発令', newsworthiness: 4.5, timestamp: '2999-01-01 00:00:00+09:00' },
        ])).mockResolvedValue({});

        const result = await app.filterItem('東京で大雨警報', 'test');
        expect(result).toHaveLength(1);
        expect(mockAiCalc).not.toHaveBeenCalled();
      });
    });
  });

  describe('Integration Tests', () => {
    it('should handle complete news flow with filtering', async () => {
      // Mock RSS parse
      mockParse.mockResolvedValue({
        items: [
          { title: '重要な経済ニュース', link: 'https://example.com/1' },
        ],
      });

      mockSend.mockResolvedValueOnce(s3Body([])).mockResolvedValue({});

      // Mock AI scoring
      mockAiCalc.mockResolvedValue({
        newsworthiness: 4.5,
        impact: 4.0,
        credibility: 4.5,
        importance: 4.2,
        urgency: 3.8,
        novelty: 4.0,
        bias: 0.5,
        personal: 0.2,
        category: ['economy'],
        location: ['Japan'],
        score: 8.5,
      });

      const result = await app.rss();
      expect(Array.isArray(result)).toBe(true);
    });

    it('should handle errors gracefully in news fetching', async () => {
      mockParse.mockRejectedValue(new Error('Network timeout'));

      const result = await app.rss();
      await expect(Array.isArray(result)).toBe(true);
    });
  });
});

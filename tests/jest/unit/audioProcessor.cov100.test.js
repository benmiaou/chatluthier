/**
 * Coverage-completion tests for srv/utils/audioProcessor.js (target: 100%).
 *
 * Strategy: mock child_process.execFileSync (no real ffmpeg needed) and spy on
 * fs for the filesystem branches, so every statement / branch / function is
 * exercised deterministically:
 *  - module load with NODE_ENV !== 'production' (dotenv) and === 'production'
 *  - checkFFmpegAvailable success + failure (ffmpeg absent)
 *  - normalizeAudio: every extension branch (.wav/.mp3/.ogg/.m4a/.aac/.flac/
 *    .wma, uppercase ext, unknown ext → no -f flag) + execFileSync failure
 *  - processUploadedAudio: missing file, missing path, uploads dir creation,
 *    success path returning { normalizedPath, originalPath }
 *  - cleanupFiles: single path vs array, existing vs missing file, unlink error
 */

jest.mock('child_process', () => ({
  execFileSync: jest.fn(),
}));

jest.mock('../../../srv/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  access: jest.fn(),
  debug: jest.fn(),
}));

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const logger = require('../../../srv/utils/logger');

const MOD = '../../../srv/utils/audioProcessor';
const audioProcessor = require(MOD);

const UPLOADS_DIR = path.join(__dirname, '../../../srv/uploads');

describe('audioProcessor cov100', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    execFileSync.mockReturnValue(Buffer.from('ok'));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('module load / NODE_ENV branch', () => {
    it('loads dotenv when NODE_ENV is not production (default test env)', () => {
      expect(process.env.NODE_ENV).not.toBe('production');
      expect(audioProcessor.ffmpegAvailable).toBe(true); // execFileSync mocked ok
    });

    it('skips dotenv when NODE_ENV === production (isolated module registry)', () => {
      const prev = process.env.NODE_ENV;
      let mod;
      process.env.NODE_ENV = 'production';
      try {
        jest.isolateModules(() => {
          mod = require(MOD);
        });
      } finally {
        process.env.NODE_ENV = prev;
      }
      expect(typeof mod.ffmpegAvailable).toBe('boolean');
      expect(typeof mod.normalizeAudio).toBe('function');
    });

    it('sets ffmpegAvailable=false when ffmpeg is missing at module load', () => {
      let mod;
      jest.isolateModules(() => {
        const cp = require('child_process');
        cp.execFileSync.mockImplementation(() => {
          throw new Error('spawn ffmpeg ENOENT');
        });
        mod = require(MOD);
      });
      expect(mod.ffmpegAvailable).toBe(false);
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('FFmpeg not found'),
        expect.anything()
      );
    });
  });

  describe('checkFFmpegAvailable', () => {
    it('returns true when ffmpeg -version succeeds', () => {
      expect(audioProcessor.checkFFmpegAvailable()).toBe(true);
      expect(execFileSync).toHaveBeenCalledWith('ffmpeg', ['-version'], { stdio: 'pipe' });
    });

    it('returns false and warns when ffmpeg is not executable', () => {
      execFileSync.mockImplementationOnce(() => {
        throw new Error('spawn ffmpeg ENOENT');
      });
      expect(audioProcessor.checkFFmpegAvailable()).toBe(false);
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('FFmpeg not found'),
        expect.objectContaining({ hint: expect.any(String) })
      );
    });
  });

  describe('normalizeAudio — extension matrix', () => {
    it.each([
      ['.wav', ['-f', 'wav']],
      ['.WAV', ['-f', 'wav']], // uppercase ext is lowercased
      ['.mp3', ['-f', 'mp3']],
      ['.ogg', ['-f', 'ogg']],
      ['.m4a', ['-f', 'ipod']],
      ['.aac', ['-f', 'ipod']],
      ['.flac', ['-f', 'flac']],
      ['.wma', ['-f', 'asf']],
    ])('adds the right format flag for %s', async (ext, expectedFlag) => {
      await expect(audioProcessor.normalizeAudio(`/tmp/in${ext}`, '/tmp/out.mp3')).resolves.toBe(
        true
      );
      const [bin, args] = execFileSync.mock.calls[0];
      expect(bin).toBe('ffmpeg');
      expect(args[0]).toBe('-i');
      expect(args[1]).toBe(`/tmp/in${ext}`);
      const fIndex = args.indexOf('-f');
      expect(args.slice(fIndex, fIndex + 2)).toEqual(expectedFlag);
      expect(args[args.length - 1]).toBe('/tmp/out.mp3');
      expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('Audio normalized'));
    });

    it('omits the -f flag for unknown extensions', async () => {
      await expect(audioProcessor.normalizeAudio('/tmp/in.xyz', '/tmp/out.xyz')).resolves.toBe(
        true
      );
      const [, args] = execFileSync.mock.calls[0];
      expect(args).not.toContain('-f');
      expect(args[args.length - 1]).toBe('/tmp/out.xyz');
    });

    it('rejects and logs when ffmpeg fails (invalid/corrupt file)', async () => {
      execFileSync.mockImplementationOnce(() => {
        throw new Error('ffmpeg exited with code 1');
      });
      await expect(audioProcessor.normalizeAudio('/tmp/bad.mp3', '/tmp/out.mp3')).rejects.toThrow(
        'ffmpeg exited with code 1'
      );
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining('Failed to normalize audio'),
        expect.objectContaining({ error: 'ffmpeg exited with code 1' })
      );
    });
  });

  describe('processUploadedAudio', () => {
    it('throws when no file is provided', async () => {
      await expect(audioProcessor.processUploadedAudio(null)).rejects.toThrow(
        'No file provided for processing'
      );
    });

    it('throws when the file has no path', async () => {
      await expect(audioProcessor.processUploadedAudio({ originalname: 'x.mp3' })).rejects.toThrow(
        'No file provided for processing'
      );
    });

    it('creates the uploads dir if missing, then normalizes and returns both paths', async () => {
      const existsSpy = jest.spyOn(fs, 'existsSync').mockReturnValue(false);
      const mkdirSpy = jest.spyOn(fs, 'mkdirSync').mockImplementation(() => {});

      const result = await audioProcessor.processUploadedAudio({
        path: '/tmp/uploads/song.mp3',
        originalname: 'song.mp3',
      });

      expect(mkdirSpy).toHaveBeenCalledWith(UPLOADS_DIR, { recursive: true });
      expect(result).toEqual({
        originalPath: '/tmp/uploads/song.mp3',
        normalizedPath: '/tmp/uploads/normalized_song.mp3',
      });
      const [, args] = execFileSync.mock.calls[0];
      expect(args[1]).toBe('/tmp/uploads/song.mp3');
      expect(args[args.length - 1]).toBe('/tmp/uploads/normalized_song.mp3');
      expect(existsSpy).toHaveBeenCalledWith(UPLOADS_DIR);
    });

    it('does not recreate the uploads dir when it already exists', async () => {
      jest.spyOn(fs, 'existsSync').mockReturnValue(true);
      const mkdirSpy = jest.spyOn(fs, 'mkdirSync').mockImplementation(() => {});

      const result = await audioProcessor.processUploadedAudio({ path: '/tmp/u/a.wav' });

      expect(mkdirSpy).not.toHaveBeenCalled();
      expect(result.normalizedPath).toBe('/tmp/u/normalized_a.wav');
    });
  });

  describe('cleanupFiles', () => {
    it('wraps a single non-array path into an array and unlinks it', () => {
      jest.spyOn(fs, 'existsSync').mockReturnValue(true);
      const unlinkSpy = jest.spyOn(fs, 'unlinkSync').mockImplementation(() => {});

      audioProcessor.cleanupFiles('/tmp/to-delete.mp3');

      expect(unlinkSpy).toHaveBeenCalledWith('/tmp/to-delete.mp3');
    });

    it('handles an array of paths and skips files that do not exist', () => {
      const existsSpy = jest
        .spyOn(fs, 'existsSync')
        .mockImplementation((p) => p === '/tmp/exists.mp3');
      const unlinkSpy = jest.spyOn(fs, 'unlinkSync').mockImplementation(() => {});

      audioProcessor.cleanupFiles(['/tmp/exists.mp3', '/tmp/gone.mp3']);

      expect(unlinkSpy).toHaveBeenCalledTimes(1);
      expect(unlinkSpy).toHaveBeenCalledWith('/tmp/exists.mp3');
      expect(existsSpy).toHaveBeenCalledWith('/tmp/gone.mp3');
    });

    it('logs an error instead of throwing when unlink fails', () => {
      jest.spyOn(fs, 'existsSync').mockReturnValue(true);
      jest.spyOn(fs, 'unlinkSync').mockImplementation(() => {
        throw new Error('EACCES: permission denied');
      });

      expect(() => audioProcessor.cleanupFiles(['/tmp/locked.mp3'])).not.toThrow();
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining('Failed to cleanup file /tmp/locked.mp3'),
        expect.objectContaining({ error: 'EACCES: permission denied' })
      );
    });
  });
});

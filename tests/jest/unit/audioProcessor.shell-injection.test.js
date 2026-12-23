/**
 * Shell-injection regression tests for audioProcessor.js
 *
 * Bug fixed: normalizeAudio built a shell command string with execSync and
 * interpolated file paths — a file name containing $( ), backticks or quotes
 * would execute arbitrary commands. Now execFileSync is used with an argument
 * array (no shell involved).
 */

jest.mock('child_process', () => ({
  execFileSync: jest.fn(),
  execSync: jest.fn(),
}));

const { execFileSync, execSync } = require('child_process');
const audioProcessor = require('../../../srv/utils/audioProcessor');

describe('audioProcessor - no shell interpolation (regression)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('checkFFmpegAvailable uses execFileSync (never execSync)', () => {
    audioProcessor.checkFFmpegAvailable();
    expect(execFileSync).toHaveBeenCalledWith('ffmpeg', ['-version'], expect.anything());
    expect(execSync).not.toHaveBeenCalled();
  });

  it('falls back to ffmpeg when FFMPEG_PATH is not set', () => {
    const saved = process.env.FFMPEG_PATH;
    delete process.env.FFMPEG_PATH;
    try {
      jest.isolateModules(() => {
        // The module loads dotenv itself; mock it so the .env cannot restore
        // FFMPEG_PATH inside the isolated registry.
        jest.doMock('dotenv', () => ({ config: jest.fn() }));
        const fresh = require('../../../srv/utils/audioProcessor');
        execFileSync.mockClear();
        fresh.checkFFmpegAvailable();
        expect(execFileSync).toHaveBeenCalledWith('ffmpeg', ['-version'], expect.anything());
      });
    } finally {
      if (saved !== undefined) {
        process.env.FFMPEG_PATH = saved;
      }
      jest.dontMock('dotenv');
    }
  });

  it('passes file paths as execFileSync arguments, not in a command string', async () => {
    const evilName = '$(rm -rf ~) `whoami` "quoted".mp3';
    await audioProcessor.normalizeAudio(`/tmp/uploads/${evilName}`, '/tmp/out.mp3');

    expect(execSync).not.toHaveBeenCalled();
    expect(execFileSync).toHaveBeenCalledTimes(1);
    const [bin, args] = execFileSync.mock.calls[0];
    expect(bin).toBe('ffmpeg');
    expect(Array.isArray(args)).toBe(true);
    // The malicious name must appear verbatim as its own argument — passed as
    // data to the ffmpeg binary, never interpreted by a shell.
    expect(args).toContain(`/tmp/uploads/${evilName}`);
    expect(args).toContain('/tmp/out.mp3');
    // Multiple distinct arguments (no single interpolated command string)
    expect(args.length).toBeGreaterThan(4);
    expect(args.some((a) => typeof a !== 'string' || a.includes(' -i '))).toBe(false);
  });

  it('adds the correct format flag per extension', async () => {
    await audioProcessor.normalizeAudio('/tmp/a/b.wav', '/tmp/out.wav');
    const [, args] = execFileSync.mock.calls[0];
    const fIndex = args.indexOf('-f');
    expect(fIndex).toBeGreaterThan(-1);
    expect(args[fIndex + 1]).toBe('wav');
  });

  it('rejects when ffmpeg fails, without using a shell', async () => {
    execFileSync.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    await expect(audioProcessor.normalizeAudio('/tmp/x.mp3', '/tmp/y.mp3')).rejects.toThrow('boom');
    expect(execSync).not.toHaveBeenCalled();
  });
});

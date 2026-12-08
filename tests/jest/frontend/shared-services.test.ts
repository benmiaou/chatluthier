/**
 * Unit tests for the shared frontend service modules:
 * - utils/socketDispatch.ts (dispatchSocketMessage: known + unknown types)
 * - services/endpoints.ts (withQuery param serialization)
 */
import { dispatchSocketMessage } from '../../../src/utils/socketDispatch';
import { EP, withQuery } from '../../../src/services/endpoints';

describe('dispatchSocketMessage', () => {
  it('calls the handler matching msg.type with msg.content', () => {
    const onPlay = jest.fn();
    const onStop = jest.fn();
    const handlers = { play: onPlay, stop: onStop };

    dispatchSocketMessage({ type: 'play', content: { volume: 0.5 } }, handlers);

    expect(onPlay).toHaveBeenCalledWith({ volume: 0.5 });
    expect(onStop).not.toHaveBeenCalled();
  });

  it('ignores unknown message types (no handler registered)', () => {
    const onPlay = jest.fn();
    const handlers = { play: onPlay };

    expect(() =>
      dispatchSocketMessage({ type: 'unknownType', content: {} }, handlers)
    ).not.toThrow();
    expect(onPlay).not.toHaveBeenCalled();
  });
});

describe('endpoints.withQuery', () => {
  it('appends query params in insertion order', () => {
    expect(withQuery(EP.getSoundOrder, { userId: 'u1', soundType: 'ambianceSounds' })).toBe(
      '/get-sound-order?userId=u1&soundType=ambianceSounds'
    );
  });

  it('encodes special characters in param values', () => {
    expect(withQuery(EP.soundboard, { userId: 'a b&c' })).toBe('/soundboard?userId=a+b%26c');
  });
});

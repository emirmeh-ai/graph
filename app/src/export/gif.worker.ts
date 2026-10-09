import { GifEncoder } from './gif';
import type { GifRequest, GifResponse } from './gifProtocol';

// tsconfig only has the DOM lib (no WebWorker lib), so `self` is typed as Window; this is the part of the worker scope used here.
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<GifRequest>) => void) | null;
  postMessage(message: GifResponse, transfer?: Transferable[]): void;
};

let encoder: GifEncoder | null = null;
let n = 0;

scope.onmessage = (e) => {
  const msg = e.data;
  try {
    switch (msg.type) {
      case 'init':
        encoder = new GifEncoder({ width: msg.width, height: msg.height, dither: msg.dither });
        n = 0;
        scope.postMessage({ type: 'ready' });
        break;
      case 'sample':
        encoder!.addSample(new Uint8ClampedArray(msg.rgba));
        scope.postMessage({ type: 'ready' });
        break;
      case 'begin':
        encoder!.begin();
        scope.postMessage({ type: 'ready' });
        break;
      case 'frame':
        encoder!.addFrame(new Uint8ClampedArray(msg.rgba), msg.delayCs);
        scope.postMessage({ type: 'frameDone', n: ++n });
        break;
      case 'finish': {
        const bytes = encoder!.finish();
        scope.postMessage({ type: 'done', bytes: bytes.buffer as ArrayBuffer }, [bytes.buffer as ArrayBuffer]);
        break;
      }
    }
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};

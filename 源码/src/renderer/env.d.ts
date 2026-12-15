/// <reference types="vite/client" />
import type { GameHostApi } from '../shared/ipc';

declare global {
  interface Window {
    gameHost?: GameHostApi;
  }
}

export {};

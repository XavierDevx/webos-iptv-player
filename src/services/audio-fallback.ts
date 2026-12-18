import { listCachedAudioFallbacks, setCachedAudioFallback } from './idb-cache';

export type FallbackState = 'none' | 'trying' | 'worked' | 'failed';

export class AudioFallbackMemory {
  private readonly states = new Map<string, FallbackState>();

  async hydrate(): Promise<void> {
    const routes = await listCachedAudioFallbacks();
    for (const route of routes) {
      if (!this.states.has(route)) this.states.set(route, 'worked');
    }
  }

  state(routeKey: string): FallbackState {
    return this.states.get(routeKey) ?? 'none';
  }

  start(routeKey: string): boolean {
    if (!routeKey || this.state(routeKey) !== 'none') return false;
    this.states.set(routeKey, 'trying');
    return true;
  }

  worked(routeKey: string): void {
    if (!routeKey) return;
    this.states.set(routeKey, 'worked');
    void setCachedAudioFallback(routeKey);
  }

  // The attempt was left unanswered (the user zapped away): the route is untried again.
  abandon(routeKey: string): void {
    if (this.state(routeKey) === 'trying') this.states.delete(routeKey);
  }

  failed(routeKey: string): void {
    if (!routeKey) return;
    this.states.set(routeKey, 'failed');
  }
}
